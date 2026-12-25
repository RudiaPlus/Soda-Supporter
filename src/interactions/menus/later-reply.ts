import {
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  InteractionContextType,
} from 'discord.js'
import { availablePresets, parseWhen } from '../../core/when.ts'
import { createReminder, findReminder, scheduleReminder } from '../../db/reminders.ts'
import type { Reminder } from '../../db/schema.ts'
import { localized } from '../../i18n/discord.ts'
import type { T } from '../../i18n/index.ts'
import { customIdKeys, fieldIds } from '../../ui/custom-ids.ts'
import { buildLaterReplyModal, buildLaterReplyPicker } from '../../ui/later-reply.ts'
import { asUpdate, truncate } from '../../ui/message.ts'
import { buildReminderCreated, buildReminderGone, buildWhenError } from '../../ui/reminders.ts'
import type { AppContext, ComponentModule, MessageMenuModule, ModalModule } from '../router.ts'

// 元の発言は全文ではなく、思い出すのに十分な長さだけ残す
export const SNIPPET_MAX = 200

/** 操作できなかったとき。押す直前に状態が変わったこともあるので、読み直してから伝える */
async function gone(id: string | undefined, userId: string, ctx: AppContext) {
  const latest = await findOwnDraft(id, userId, ctx)
  return buildReminderGone(ctx.t, latest, ctx.t('reminders:laterReply.gone'))
}

/** お知らせに載せる文。誰のどの発言か分かるよう、発言者を先頭に書く（メンションは飛ばさない） */
// 保存する文なので、作った人の言語で書く（あとで送るときも同じ文を使う）
export function laterReplyContent(t: T, authorId: string, content: string): string {
  const body = content.trim()
    ? truncate(content.trim(), SNIPPET_MAX)
    : t('reminders:laterReply.noText')
  return t('reminders:laterReply.content', { authorId, body })
}

export const laterReplyMenu: MessageMenuModule = {
  feature: 'later-reply',
  data: new ContextMenuCommandBuilder()
    .setName('Reply later')
    .setNameLocalizations(localized((t) => t('reminders:laterReply.command')))
    .setType(ApplicationCommandType.Message)
    .setContexts(InteractionContextType.Guild)
    .toJSON(),

  async execute(interaction, ctx) {
    const now = ctx.now()
    const message = interaction.targetMessage
    // 時刻を選ぶ前の下書きとして保存しておく。ボタンの customId に本文は載せられないため
    const draft = await createReminder(
      ctx.db,
      {
        kind: 'later-reply',
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        userId: interaction.user.id,
        // 返信は個人の用事なので、チャンネルではなく DM で知らせる
        deliver: 'dm',
        content: laterReplyContent(ctx.t, message.author.id, message.content),
        sourceUrl: message.url,
        locale: ctx.locale,
      },
      now,
    )
    await interaction.reply(
      buildLaterReplyPicker(ctx.t, draft, availablePresets(now, ctx.timeZone)),
    )
  },
}

async function findOwnDraft(id: string | undefined, userId: string, ctx: AppContext) {
  const reminder = await findReminder(ctx.db, Number(id))
  return reminder && reminder.userId === userId ? reminder : undefined
}

async function confirm(reminder: Reminder, dueAt: Date, userId: string, ctx: AppContext) {
  return scheduleReminder(ctx.db, reminder.id, userId, dueAt, ctx.now())
}

export const laterAtButton: ComponentModule = {
  key: customIdKeys.laterAt,
  async execute(interaction, [id, label = ''], ctx) {
    const draft = await findOwnDraft(id, interaction.user.id, ctx)
    if (!draft) return void (await interaction.reply(await gone(id, interaction.user.id, ctx)))

    // 画面を開いてから時間がたっていても、押した瞬間を基準に計算し直す
    const result = parseWhen(label, ctx.now(), ctx.timeZone)
    if (!result.ok)
      return void (await interaction.reply(buildWhenError(ctx.t, label, result.reason)))

    const scheduled = await confirm(draft, result.at, interaction.user.id, ctx)
    if (!scheduled) return void (await interaction.reply(await gone(id, interaction.user.id, ctx)))
    await interaction.update(asUpdate(buildReminderCreated(ctx.t, scheduled)))
  },
}

export const laterCustomButton: ComponentModule = {
  key: customIdKeys.laterCustom,
  async execute(interaction, [id], ctx) {
    const draft = await findOwnDraft(id, interaction.user.id, ctx)
    if (!draft) return void (await interaction.reply(await gone(id, interaction.user.id, ctx)))
    await interaction.showModal(buildLaterReplyModal(ctx.t, draft.id))
  },
}

export const laterWhenModal: ModalModule = {
  key: customIdKeys.laterWhen,
  async execute(interaction, [id], ctx) {
    const draft = await findOwnDraft(id, interaction.user.id, ctx)
    if (!draft) return void (await interaction.reply(await gone(id, interaction.user.id, ctx)))

    const input = interaction.fields.getTextInputValue(fieldIds.when)
    const result = parseWhen(input, ctx.now(), ctx.timeZone)
    // 読めなかったときは選ぶ画面を残したまま案内し、もう一度選べるようにする
    if (!result.ok)
      return void (await interaction.reply(buildWhenError(ctx.t, input, result.reason)))

    const scheduled = await confirm(draft, result.at, interaction.user.id, ctx)
    if (!scheduled) return void (await interaction.reply(await gone(id, interaction.user.id, ctx)))
    const message = buildReminderCreated(ctx.t, scheduled)
    if (interaction.isFromMessage()) await interaction.update(asUpdate(message))
    else await interaction.reply(message)
  },
}
