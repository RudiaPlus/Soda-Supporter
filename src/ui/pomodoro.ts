import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder } from 'discord.js'
import { sodaColors } from '../config/theme.ts'
import { type PomodoroState, remainingMs } from '../core/pomodoro.ts'
import type { T } from '../i18n/index.ts'
import { discordTimestamp } from '../utils/time.ts'
import { type Random, say } from '../voice/lines.ts'
import { customIds } from './custom-ids.ts'
import { type PrivateMessage, type PublicMessage, publicMessage } from './message.ts'
import { buildTextNotice } from './notice.ts'

// ポモドーロタイマーの DM。区切りごとに新しく送り、前のものは消す（docs/features/pomodoro.md）

export type PomodoroDecor = {
  // Bot に登録した青いトマトの絵文字（<:soda_tomato:id>）。登録していなければ付けない
  tomato?: string
  random?: Random
  // Web を使えるときの URL（SODA_WEB_BASE_URL）
  webBaseUrl?: string
}

function title(t: T, state: PomodoroState, tomato: string | undefined): string {
  const phase = t(`pomodoro:phase.${state.phase}`)
  const head =
    state.status === 'stopped'
      ? t('pomodoro:stoppedTitle')
      : state.status === 'paused'
        ? t('pomodoro:pausedTitle', { phase })
        : t('pomodoro:runningTitle', { phase })
  return `### ${tomato ? `${tomato} ` : ''}${head}`
}

function detail(t: T, state: PomodoroState, now: Date, random?: Random): string {
  if (state.status === 'stopped') return say(t, 'pomodoroStopped', random)
  if (state.status === 'paused') {
    // 止めている間は時刻が決まらないので、残りの長さで見せる。1分未満でも「0分」と出さないよう切り上げる
    const minutes = Math.max(1, Math.ceil(remainingMs(state, now) / 60_000))
    return t('pomodoro:pausedDetail', { minutes, round: state.round })
  }
  const end = state.phaseEndsAt ?? now
  // <t:…:R> は Discord が「あと○分」を自動で数え直すので、メッセージを書き換え続けなくて済む
  return t('pomodoro:runningDetail', {
    until: discordTimestamp(end, 't'),
    relative: discordTimestamp(end, 'R'),
    round: state.round,
    line: say(t, state.phase === 'work' ? 'pomodoroWork' : 'pomodoroBreak', random),
  })
}

function button(action: Parameters<typeof customIds.pomodoro>[0], label: string, primary = false) {
  return new ButtonBuilder()
    .setCustomId(customIds.pomodoro(action))
    .setStyle(primary ? ButtonStyle.Primary : ButtonStyle.Secondary)
    .setLabel(label)
}

function buttons(t: T, state: PomodoroState): ButtonBuilder[] {
  if (state.status === 'stopped') return [button('start', t('pomodoro:startAgain'), true)]
  // 「次へ」だと何に進むのか分からないので、行き先を書く
  const skip = button(
    'skip',
    state.phase === 'work' ? t('pomodoro:skipToBreak') : t('pomodoro:skipToWork'),
  )
  const stop = button('stop', t('pomodoro:stop'))
  return state.status === 'paused'
    ? [button('resume', t('pomodoro:resume'), true), skip, stop]
    : [button('pause', t('pomodoro:pause')), skip, stop]
}

export function buildPomodoroNotice(
  t: T,
  state: PomodoroState,
  now: Date,
  decor: PomodoroDecor = {},
): PublicMessage {
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents(
      (text) => text.setContent(title(t, state, decor.tomato)),
      (text) => text.setContent(detail(t, state, now, decor.random)),
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().setComponents([
        ...buttons(t, state),
        ...(decor.webBaseUrl
          ? [
              new ButtonBuilder()
                .setStyle(ButtonStyle.Link)
                .setURL(`${decor.webBaseUrl}/?focus=pomodoro`)
                .setLabel(t('pomodoro:openWeb')),
            ]
          : []),
      ]),
    )
  return publicMessage([container])
}

/** コマンドを使った本人への返事。区切りの知らせは DM なので、ここでは一言だけ */
export function buildPomodoroReply(
  t: T,
  kind: 'started' | 'stopped' | 'none' | 'dm-failed',
): PrivateMessage {
  switch (kind) {
    case 'started':
      return buildTextNotice(t('pomodoro:replyStarted'))
    case 'stopped':
      return buildTextNotice(t('pomodoro:replyStopped'))
    case 'none':
      return buildTextNotice(t('pomodoro:replyNone'))
    case 'dm-failed':
      return buildTextNotice(t('pomodoro:replyDmFailed', { dmFailed: t('dmFailed') }))
  }
}
