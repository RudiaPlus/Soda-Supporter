import {
  type ApplicationCommandOptionChoiceData,
  InteractionContextType,
  SlashCommandBuilder,
} from 'discord.js'
import { availablePresets, parseWhen, WHEN_PRESETS, type WhenOptions } from '../../core/when.ts'
import { createReminder, listUpcoming } from '../../db/reminders.ts'
import type { DeliveryTarget } from '../../db/schema.ts'
import { localized } from '../../i18n/discord.ts'
import { formatDateTime } from '../../i18n/format.ts'
import { truncate } from '../../ui/message.ts'
import {
  buildReminderCreated,
  buildReminderList,
  buildWhenError,
  LIST_LIMIT,
} from '../../ui/reminders.ts'
import type { AppContext, CommandModule } from '../router.ts'

export const REMIND_CONTENT_MAX = 500
// オートコンプリートの候補名・値は100文字まで
const CHOICE_MAX = 100

const remindData = new SlashCommandBuilder()
  .setName('remind')
  .setNameLocalizations(localized((t) => t('reminders:command.remind.name')))
  .setDescription('Set a reminder')
  .setDescriptionLocalizations(localized((t) => t('reminders:command.remind.description')))
  // DM ではチャンネルに送る先が無いので、いまはサーバー内だけにする
  .setContexts(InteractionContextType.Guild)
  .addStringOption((option) =>
    option
      .setName('when')
      .setNameLocalizations(localized((t) => t('reminders:command.when.name')))
      // いまは日本語の日時だけを読めるので、英語の説明にもそう書く
      .setDescription('When (written in Japanese for now)')
      .setDescriptionLocalizations(localized((t) => t('reminders:command.when.description')))
      .setRequired(true)
      .setAutocomplete(true)
      .setMaxLength(CHOICE_MAX),
  )
  .addStringOption((option) =>
    option
      .setName('what')
      .setNameLocalizations(localized((t) => t('reminders:command.what.name')))
      .setDescription('What to remind')
      .setDescriptionLocalizations(localized((t) => t('reminders:command.what.description')))
      .setRequired(true)
      .setMaxLength(REMIND_CONTENT_MAX),
  )
  .addStringOption((option) =>
    option
      .setName('to')
      .setNameLocalizations(localized((t) => t('reminders:command.to.name')))
      .setDescription('Where to send (default: this channel)')
      .setDescriptionLocalizations(localized((t) => t('reminders:command.to.description')))
      .addChoices(
        {
          name: 'This channel',
          name_localizations: localized((t) => t('reminders:command.to.channel')),
          value: 'channel',
        },
        {
          name: 'DM (only me)',
          name_localizations: localized((t) => t('reminders:command.to.dm')),
          value: 'dm',
        },
      ),
  )
  .toJSON()

/**
 * 入力中の「いつ」を解釈して、実際の日時を候補として見せる
 * 送信前に「何時になるか」が分かると、読み違いに気づける
 */
export function whenChoices(
  focused: string,
  ctx: AppContext,
  { presets = WHEN_PRESETS, ...options }: WhenOptions & { presets?: readonly string[] } = {},
): ApplicationCommandOptionChoiceData<string>[] {
  const now = ctx.now()
  const text = focused.trim()
  if (!text) {
    return availablePresets(now, ctx.timeZone, presets, options).map(({ label, at }) => ({
      name: ctx.t('reminders:choicePreset', { label, at: formatDateTime(ctx.t, at, ctx.timeZone) }),
      value: label,
    }))
  }

  const value = truncate(text, CHOICE_MAX)
  const result = parseWhen(text, now, ctx.timeZone, options)
  if (result.ok) {
    return [
      {
        name: truncate(
          ctx.t('reminders:choiceParsed', {
            at: formatDateTime(ctx.t, result.at, ctx.timeZone),
            input: text,
          }),
          CHOICE_MAX,
        ),
        value,
      },
    ]
  }
  const name =
    result.reason === 'past' ? ctx.t('reminders:choicePast') : ctx.t('reminders:choiceUnparsed')
  return [{ name, value }]
}

export const remindCommand: CommandModule = {
  data: remindData,
  feature: 'remind',

  async autocomplete(interaction, ctx) {
    await interaction.respond(whenChoices(interaction.options.getFocused(), ctx))
  },

  async execute(interaction, ctx) {
    const when = interaction.options.getString('when', true)
    const content = interaction.options.getString('what', true)
    const deliver = (interaction.options.getString('to') ?? 'channel') as DeliveryTarget

    const now = ctx.now()
    const result = parseWhen(when, now, ctx.timeZone)
    if (!result.ok) {
      await interaction.reply(buildWhenError(ctx.t, when, result.reason))
      return
    }

    const reminder = await createReminder(
      ctx.db,
      {
        kind: 'remind',
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        userId: interaction.user.id,
        deliver,
        content,
        dueAt: result.at,
        locale: ctx.locale,
      },
      now,
    )
    await interaction.reply(buildReminderCreated(ctx.t, reminder))
  },
}

const remindersData = new SlashCommandBuilder()
  .setName('reminders')
  .setNameLocalizations(localized((t) => t('reminders:command.reminders.name')))
  .setDescription('Show your reminders')
  .setDescriptionLocalizations(localized((t) => t('reminders:command.reminders.description')))
  .toJSON()

export const remindersCommand: CommandModule = {
  data: remindersData,
  feature: 'remind',
  async execute(interaction, ctx) {
    const reminders = await listUpcoming(ctx.db, interaction.user.id, LIST_LIMIT)
    await interaction.reply(buildReminderList(ctx.t, reminders))
  },
}
