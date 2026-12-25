import type { Client } from 'discord.js'
import {
  advanceTimer,
  applyAction,
  type PomodoroAction,
  type PomodoroLengths,
} from '../core/pomodoro.ts'
import type { Database } from '../db/client.ts'
import { type DmRef, getPomodoro, recordDm, savePomodoro, stateOf } from '../db/pomodoros.ts'
import type { Pomodoro } from '../db/schema.ts'
import { translatorFor } from '../i18n/index.ts'
import type { PublicMessage } from '../ui/message.ts'
import { buildPomodoroNotice, type PomodoroDecor } from '../ui/pomodoro.ts'
import { isGone } from './gateway.ts'
import type { PomodoroEvents } from './pomodoro-events.ts'

// ポモドーロタイマーの操作と DM の出し方。Discord のコマンド・ボタン、Web、スケジューラーがすべてここを通る
// どこから操作しても、同じ状態と同じ DM になるようにするため

export type DmGateway = {
  send: (userId: string, message: PublicMessage) => Promise<DmRef>
  edit: (ref: DmRef, message: PublicMessage) => Promise<void>
  remove: (ref: DmRef) => Promise<void>
}

export type DmClient = {
  users: Pick<Client['users'], 'fetch'>
  channels: Pick<Client['channels'], 'fetch'>
}

export function dmGateway(client: DmClient): DmGateway {
  const channel = async (channelId: string) => {
    const found = await client.channels.fetch(channelId)
    if (!found?.isSendable()) throw new Error(`送信できない DM: ${channelId}`)
    return found
  }
  return {
    async send(userId, message) {
      const sent = await (await client.users.fetch(userId)).send(message)
      return { channelId: sent.channelId, messageId: sent.id }
    },
    async edit(ref, message) {
      await (await channel(ref.channelId)).messages.edit(ref.messageId, message)
    },
    async remove(ref) {
      await (await channel(ref.channelId)).messages.delete(ref.messageId)
    },
  }
}

export type PomodoroDeps = {
  db: Database
  dm: DmGateway
  // 絵文字は Bot の起動後に分かるので、使うときに読む
  decor?: () => PomodoroDecor
  // 開いている Web の画面に変わったことを知らせる。無ければ画面は自分で取り直すまで気づかない
  events?: PomodoroEvents
}

const dmOf = (row: Pomodoro): DmRef | null =>
  row.dmChannelId && row.dmMessageId
    ? { channelId: row.dmChannelId, messageId: row.dmMessageId }
    : null

const sameRef = (a: DmRef | null, b: DmRef | null) =>
  a?.channelId === b?.channelId && a?.messageId === b?.messageId

/**
 * 新しい DM を送り、前の DM を消す。区切りが来て、スマホにも通知を出したいとき
 * 送れなかったら記録だけしてタイマーは進め続ける。DM を閉じている人も Web では使えるため
 */
async function sendFresh(deps: PomodoroDeps, row: Pomodoro, now: Date): Promise<Pomodoro> {
  const previous = dmOf(row)
  try {
    const ref = await deps.dm.send(
      row.userId,
      buildPomodoroNotice(translatorFor(row.locale), stateOf(row), now, deps.decor?.()),
    )
    await recordDm(deps.db, row.userId, ref, false)
    // 消せなくても（もう消されていたなど）新しい通知は届いているので、そのまま進める
    if (previous) await deps.dm.remove(previous).catch(() => {})
    return { ...row, dmChannelId: ref.channelId, dmMessageId: ref.messageId, dmFailed: false }
  } catch {
    await recordDm(deps.db, row.userId, previous, true)
    return { ...row, dmFailed: true }
  }
}

/** 今の DM をその場で書き換える。自分で操作したときは、通知を鳴らさないため */
async function editCurrent(deps: PomodoroDeps, row: Pomodoro, now: Date): Promise<Pomodoro> {
  const current = dmOf(row)
  if (!current) return sendFresh(deps, row, now)
  try {
    await deps.dm.edit(
      current,
      buildPomodoroNotice(translatorFor(row.locale), stateOf(row), now, deps.decor?.()),
    )
    return row
  } catch (error) {
    // 利用者が DM を消していたら、新しく送り直す
    if (isGone(error)) return sendFresh(deps, { ...row, dmChannelId: null, dmMessageId: null }, now)
    return row
  }
}

export type ChangeResult = { ok: true; row: Pomodoro } | { ok: false; reason: 'none' | 'busy' }

export type ChangeOptions = {
  lengths?: Partial<PomodoroLengths>
  // Discord のボタンから押したとき、そのメッセージは呼び出し側が interaction.update で書き換える
  // ここでは DM を触らず、そのメッセージを「今の DM」として覚えるだけにする
  updatedInPlace?: DmRef
  // 始めた人の言語。区切りの DM をこの言語で作る
  locale?: string
}

export async function changePomodoro(
  deps: PomodoroDeps,
  userId: string,
  action: PomodoroAction,
  now: Date,
  options: ChangeOptions = {},
): Promise<ChangeResult> {
  // 同時にほかから書き換えられていたら、読み直してやり直す
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const row = await getPomodoro(deps.db, userId)
    const next = applyAction(row ? stateOf(row) : null, action, now, options.lengths)
    if (!next || (row?.status === 'stopped' && action !== 'start')) {
      return { ok: false, reason: 'none' }
    }
    const locale = action === 'start' ? options.locale : undefined
    const saved = await savePomodoro(deps.db, userId, next, row?.version ?? null, now, locale)
    if (!saved) continue

    const here = options.updatedInPlace
    if (here) {
      const previous = dmOf(saved)
      if (!sameRef(previous, here)) {
        await recordDm(deps.db, userId, here, false)
        if (previous) await deps.dm.remove(previous).catch(() => {})
      }
      deps.events?.notify(userId, 'action')
      return {
        ok: true,
        row: { ...saved, dmChannelId: here.channelId, dmMessageId: here.messageId },
      }
    }
    const synced =
      action === 'start' ? await sendFresh(deps, saved, now) : await editCurrent(deps, saved, now)
    deps.events?.notify(userId, 'action')
    return { ok: true, row: synced }
  }
  return { ok: false, reason: 'busy' }
}

/** 区切りの時刻が来たタイマーを進めて、新しい DM で知らせる。スケジューラーから呼ぶ */
export async function advancePomodoro(deps: PomodoroDeps, row: Pomodoro, now: Date) {
  const state = stateOf(row)
  const next = advanceTimer(state, now)
  if (next === state) return
  const saved = await savePomodoro(deps.db, row.userId, next, row.version, now)
  // ほかで先に書き換えられていたら、そちらの操作を優先する（次の見回りでまた確かめる）
  if (!saved) return
  await sendFresh(deps, saved, now)
  deps.events?.notify(row.userId, 'phase')
}
