import { InteractionContextType, SlashCommandBuilder } from 'discord.js'
import {
  BREAK_MINUTES_RANGE,
  type PomodoroAction,
  pomodoroActions,
  WORK_MINUTES_RANGE,
} from '../../core/pomodoro.ts'
import { stateOf } from '../../db/pomodoros.ts'
import { localized } from '../../i18n/discord.ts'
import {
  changePomodoro,
  type DmClient,
  dmGateway,
  type PomodoroDeps,
} from '../../services/pomodoro.ts'
import { customIdKeys } from '../../ui/custom-ids.ts'
import { asUpdate } from '../../ui/message.ts'
import { buildPomodoroNotice, buildPomodoroReply } from '../../ui/pomodoro.ts'
import type { AppContext, CommandModule, ComponentModule } from '../router.ts'

// ポモドーロタイマー。1人1つで、区切りは DM で知らせる。操作は DM のボタンと Web から

function depsOf(client: DmClient, ctx: AppContext): PomodoroDeps {
  return {
    db: ctx.db,
    dm: dmGateway(client),
    decor: () => ({ tomato: ctx.tomatoEmoji }),
    events: ctx.pomodoroEvents,
  }
}

const data = new SlashCommandBuilder()
  .setName('pomodoro')
  .setNameLocalizations(localized((t) => t('pomodoro:command.pomodoro.name')))
  .setDescription('Pomodoro timer')
  .setDescriptionLocalizations(localized((t) => t('pomodoro:command.pomodoro.description')))
  // 機能スイッチはチャンネルごとなので、サーバーの中で使えるようにする。DM ではボタンで操作できる
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) =>
    sub
      .setName('start')
      .setNameLocalizations(localized((t) => t('pomodoro:command.start.name')))
      .setDescription('Start (25 min work / 5 min break by default)')
      .setDescriptionLocalizations(localized((t) => t('pomodoro:command.start.description')))
      .addIntegerOption((option) =>
        option
          .setName('work')
          .setNameLocalizations(localized((t) => t('pomodoro:command.work.name')))
          .setDescription('Work minutes')
          .setDescriptionLocalizations(localized((t) => t('pomodoro:command.work.description')))
          .setMinValue(WORK_MINUTES_RANGE.min)
          .setMaxValue(WORK_MINUTES_RANGE.max),
      )
      .addIntegerOption((option) =>
        option
          .setName('break')
          .setNameLocalizations(localized((t) => t('pomodoro:command.break.name')))
          .setDescription('Break minutes')
          .setDescriptionLocalizations(localized((t) => t('pomodoro:command.break.description')))
          .setMinValue(BREAK_MINUTES_RANGE.min)
          .setMaxValue(BREAK_MINUTES_RANGE.max),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('stop')
      .setNameLocalizations(localized((t) => t('pomodoro:command.stop.name')))
      .setDescription('Stop the timer')
      .setDescriptionLocalizations(localized((t) => t('pomodoro:command.stop.description'))),
  )
  .toJSON()

export const pomodoroCommand: CommandModule = {
  data,
  feature: 'pomodoro',
  async execute(interaction, ctx) {
    const deps = depsOf(interaction.client, ctx)
    const userId = interaction.user.id
    if (interaction.options.getSubcommand() === 'stop') {
      const result = await changePomodoro(deps, userId, 'stop', ctx.now())
      await interaction.reply(buildPomodoroReply(ctx.t, result.ok ? 'stopped' : 'none'))
      return
    }
    const result = await changePomodoro(deps, userId, 'start', ctx.now(), {
      lengths: {
        workMinutes: interaction.options.getInteger('work') ?? undefined,
        breakMinutes: interaction.options.getInteger('break') ?? undefined,
      },
      locale: ctx.locale,
    })
    await interaction.reply(
      buildPomodoroReply(ctx.t, result.ok && result.row.dmFailed ? 'dm-failed' : 'started'),
    )
  },
}

const isAction = (value: string | undefined): value is PomodoroAction =>
  (pomodoroActions as readonly string[]).includes(value ?? '')

/**
 * DM のボタン。押した人のタイマーを操作する（DM のボタンは本人にしか見えない）
 * 押したメッセージをその場で書き換え、新しい DM は送らない。自分で押したのに通知が来ないようにするため
 */
export const pomodoroButton: ComponentModule = {
  key: customIdKeys.pomodoro,
  async execute(interaction, [action], ctx) {
    if (!isAction(action)) return
    const now = ctx.now()
    const here = { channelId: interaction.channelId, messageId: interaction.message.id }
    const result = await changePomodoro(
      depsOf(interaction.client, ctx),
      interaction.user.id,
      action,
      now,
      {
        updatedInPlace: here,
      },
    )
    if (!result.ok) {
      await interaction.reply(buildPomodoroReply(ctx.t, 'none'))
      return
    }
    await interaction.update(
      asUpdate(buildPomodoroNotice(ctx.t, stateOf(result.row), now, { tomato: ctx.tomatoEmoji })),
    )
  },
}
