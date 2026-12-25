import {
  InteractionContextType,
  type MessageComponentInteraction,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js'
import {
  CANDIDATE_LABEL_MAX,
  CANDIDATES_MAX,
  CANDIDATES_MIN,
  splitCandidates,
} from '../../core/polls.ts'
import { parseWhen } from '../../core/when.ts'
import {
  clearAnswers,
  closePoll,
  createPoll,
  loadPoll,
  type PollView,
  setAnswers,
  setPollMessage,
} from '../../db/polls.ts'
import { createReminder } from '../../db/reminders.ts'
import { localized } from '../../i18n/discord.ts'
import { customIdKeys, fieldIds } from '../../ui/custom-ids.ts'
import { asUpdate } from '../../ui/message.ts'
import { buildTextNotice } from '../../ui/notice.ts'
import {
  buildPollClosedNotice,
  buildPollMessage,
  buildPollModal,
  candidateOption,
  POLL_REMIND_BEFORE_MINUTES,
} from '../../ui/polls.ts'
import { buildReminderCreated } from '../../ui/reminders.ts'
import type { AppContext, CommandModule, ComponentModule, ModalModule } from '../router.ts'

// 予定合わせ。候補を並べて、チームの都合のつく日時を探す

const CANDIDATE_LIMITS = {
  'too-few': { min: CANDIDATES_MIN },
  'too-many': { max: CANDIDATES_MAX },
  'too-long': { max: CANDIDATE_LABEL_MAX },
} as const

export const pollCommand: CommandModule = {
  feature: 'polls',
  data: new SlashCommandBuilder()
    .setName('poll')
    .setNameLocalizations(localized((t) => t('polls:command.name')))
    .setDescription('Find a time that works for everyone')
    .setDescriptionLocalizations(localized((t) => t('polls:command.description')))
    .setContexts(InteractionContextType.Guild)
    .toJSON(),
  // 候補は複数行で書きたいので、コマンドのオプションではなくモーダルで受け取る
  async execute(interaction, ctx) {
    await interaction.showModal(buildPollModal(ctx.t))
  },
}

export const pollCreateModal: ModalModule = {
  key: customIdKeys.pollCreate,
  async execute(interaction, _args, ctx) {
    if (!interaction.channelId) throw new Error('チャンネルの外で予定合わせが作られました')
    const lines = splitCandidates(interaction.fields.getTextInputValue(fieldIds.candidates))
    if (!lines.ok) {
      await interaction.reply(
        buildTextNotice(
          ctx.t(`polls:candidateErrors.${lines.reason}`, CANDIDATE_LIMITS[lines.reason]),
        ),
      )
      return
    }

    const now = ctx.now()
    const view = await createPoll(
      ctx.db,
      {
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        title: interaction.fields.getTextInputValue(fieldIds.title).trim(),
        createdBy: interaction.user.id,
        candidates: lines.labels.map((label) => {
          // 時刻まで書いてあるときだけ日時として扱う。「12/5」だけなら書いたままを見せる
          const when = parseWhen(label, now, ctx.timeZone)
          return { label, startsAt: when.ok && when.exactTime ? when.at : null }
        }),
      },
      now,
    )
    const response = await interaction.reply({
      ...buildPollMessage(ctx.tPublic, view, ctx.timeZone),
      withResponse: true,
    })
    const messageId = response.resource?.message?.id
    if (messageId) await setPollMessage(ctx.db, view.poll.id, messageId)
  },
}

/** 受け付け中の予定合わせを読む。締め切り後のボタンには、その旨を伝えて終える */
async function openPoll(
  interaction: MessageComponentInteraction,
  ctx: AppContext,
  pollId: string | undefined,
): Promise<PollView | undefined> {
  const view = await loadPoll(ctx.db, Number(pollId))
  if (view?.poll.guildId === interaction.guildId && view.poll.status === 'open') return view
  await interaction.reply(buildTextNotice(ctx.t('polls:closedAlready')))
  return undefined
}

async function redraw(interaction: MessageComponentInteraction, ctx: AppContext, pollId: number) {
  const view = await loadPoll(ctx.db, pollId)
  if (view) await interaction.update(asUpdate(buildPollMessage(ctx.tPublic, view, ctx.timeZone)))
}

function answerSelect(kind: 'yes' | 'maybe'): ComponentModule {
  return {
    key: kind === 'yes' ? customIdKeys.pollYes : customIdKeys.pollMaybe,
    async execute(interaction, [pollId], ctx) {
      if (!interaction.isStringSelectMenu()) return
      const view = await openPoll(interaction, ctx, pollId)
      if (!view) return
      await setAnswers(
        ctx.db,
        view.poll.id,
        interaction.user.id,
        kind,
        interaction.values.map(Number),
        ctx.now(),
      )
      await redraw(interaction, ctx, view.poll.id)
    },
  }
}

export const pollYesSelect = answerSelect('yes')
export const pollMaybeSelect = answerSelect('maybe')

export const pollClearButton: ComponentModule = {
  key: customIdKeys.pollClear,
  async execute(interaction, [pollId], ctx) {
    const view = await openPoll(interaction, ctx, pollId)
    if (!view) return
    await clearAnswers(ctx.db, view.poll.id, interaction.user.id)
    await redraw(interaction, ctx, view.poll.id)
  },
}

/** 締め切る。結果がひと目で分かる表示に変え、締め切った人にはお知らせの設定を勧める */
export const pollCloseButton: ComponentModule = {
  key: customIdKeys.pollClose,
  async execute(interaction, [pollId], ctx) {
    const view = await openPoll(interaction, ctx, pollId)
    if (!view) return
    const allowed =
      interaction.user.id === view.poll.createdBy ||
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) === true
    if (!allowed) {
      await interaction.reply(buildTextNotice(ctx.t('polls:cannotClose')))
      return
    }
    await closePoll(ctx.db, view.poll.id, ctx.now())
    const closed = await loadPoll(ctx.db, view.poll.id)
    if (!closed) return
    await interaction.update(asUpdate(buildPollMessage(ctx.tPublic, closed, ctx.timeZone)))
    await interaction.followUp(buildPollClosedNotice(ctx.t, closed, ctx.now()))
  },
}

/** 決まった日時の少し前に、予定合わせのチャンネルでお知らせする */
export const pollRemindButton: ComponentModule = {
  key: customIdKeys.pollRemind,
  async execute(interaction, [pollId, candidateId], ctx) {
    const view = await loadPoll(ctx.db, Number(pollId))
    const candidate = view?.candidates.find((c) => c.id === Number(candidateId))
    const now = ctx.now()
    if (
      view?.poll.guildId !== interaction.guildId ||
      !candidate?.startsAt ||
      candidate.startsAt.getTime() <= now.getTime()
    ) {
      await interaction.reply(buildTextNotice(ctx.t('polls:past')))
      return
    }
    // 30分前がもう過ぎていたら、開始の時刻に知らせる
    const before = candidate.startsAt.getTime() - POLL_REMIND_BEFORE_MINUTES * 60_000
    const dueAt = new Date(before > now.getTime() ? before : candidate.startsAt.getTime())
    const reminder = await createReminder(
      ctx.db,
      {
        kind: 'remind',
        guildId: view.poll.guildId,
        channelId: view.poll.channelId,
        userId: interaction.user.id,
        deliver: 'channel',
        // チャンネルに出すお知らせなので、サーバーの言語で書いて保存する
        content: ctx.tPublic('polls:reminderContent', {
          title: view.poll.title,
          candidate: candidateOption(ctx.tPublic, candidate, ctx.timeZone),
        }),
        dueAt,
        // チャンネルに出すお知らせなので、サーバーの言語で送る
        locale: ctx.publicLocale,
      },
      now,
    )
    await interaction.update(asUpdate(buildReminderCreated(ctx.t, reminder)))
  },
}
