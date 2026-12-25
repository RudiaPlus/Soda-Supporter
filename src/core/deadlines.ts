// 締め切りまでの時間にまつわる計算。Discord にも DB にも依存しない

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/**
 * 締め切りの何分前に知らせるか。0 は締め切りちょうど
 * 数か月の長いプロジェクトでも通知で埋もれないよう、1週間前から段階的に増やす程度にとどめる
 */
export const ALERT_OFFSETS_MINUTES = [7 * 24 * 60, 3 * 24 * 60, 24 * 60, 3 * 60, 0] as const

export type AlertPlan = { offsetMinutes: number; at: Date }

/**
 * これから送るお知らせの一覧
 * 締め切りの直前に登録した場合など、もう過ぎてしまった段階は送らない（まとめて何通も届くのを防ぐため）
 */
export function planAlerts(
  dueAt: Date,
  now: Date,
  offsets: readonly number[] = ALERT_OFFSETS_MINUTES,
): AlertPlan[] {
  return offsets
    .map((offsetMinutes) => ({
      offsetMinutes,
      at: new Date(dueAt.getTime() - offsetMinutes * MINUTE),
    }))
    .filter((plan) => plan.at.getTime() > now.getTime())
}

/**
 * 締め切りの近さ
 * - calm: まだ余裕がある
 * - soon: 24時間を切った。レモン色で目立たせる
 * - overdue: 過ぎたのに完了になっていない
 */
export type Urgency = 'calm' | 'soon' | 'overdue'

export const SOON_MS = DAY

export function urgencyOf(dueAt: Date, now: Date): Urgency {
  const left = dueAt.getTime() - now.getTime()
  if (left <= 0) return 'overdue'
  if (left <= SOON_MS) return 'soon'
  return 'calm'
}

/**
 * 炭酸ゲージ。締め切りを登録してから締め切りまでの時間のうち、残っている割合を泡の数で表す
 * 炭酸が抜けていくように時間が減っていく見せ方で、深刻になりすぎずに残り時間を伝えるのが狙い
 * 「進捗」をタスクの完了数で測る案もあるが、タスク管理が入るまでは時間で表す（docs/features/projects.md）
 */
export type Fizz = {
  // 残っている泡の数（0〜cells）
  bubbles: number
  cells: number
  // 残り時間の割合（0〜1）
  ratio: number
  // 画面に出す「残り ○%」。Discord と Web で同じ数字になるよう、ここで1回だけ丸める
  percent: number
}

export const FIZZ_CELLS = 10

export function fizzOf(startAt: Date, dueAt: Date, now: Date, cells: number = FIZZ_CELLS): Fizz {
  const total = dueAt.getTime() - startAt.getTime()
  const left = dueAt.getTime() - now.getTime()
  const ratio = total <= 0 ? 0 : Math.min(1, Math.max(0, left / total))
  // 少しでも時間が残っているうちは泡を1つ残す。0個だと「もう終わった」と読めてしまうため
  const bubbles = ratio === 0 ? 0 : Math.max(1, Math.round(ratio * cells))
  // 泡と同じく、時間が残っているうちは 0% と出さない
  const percent = ratio === 0 ? 0 : Math.max(1, Math.round(ratio * 100))
  return { bubbles, cells, ratio, percent }
}

export type OffsetParts = { unit: 'now' | 'weeks' | 'days' | 'hours' | 'minutes'; count: number }

/**
 * お知らせの見出しに使う「あと○日」の単位と数。言葉にするのは画面の側（言語ごとに言い方が違うため）
 * 割り切れるいちばん大きい単位を選ぶ
 */
export function offsetParts(offsetMinutes: number): OffsetParts {
  if (offsetMinutes <= 0) return { unit: 'now', count: 0 }
  if (offsetMinutes % (7 * 24 * 60) === 0)
    return { unit: 'weeks', count: offsetMinutes / (7 * 24 * 60) }
  if (offsetMinutes % (24 * 60) === 0) return { unit: 'days', count: offsetMinutes / (24 * 60) }
  if (offsetMinutes % 60 === 0) return { unit: 'hours', count: offsetMinutes / 60 }
  return { unit: 'minutes', count: offsetMinutes }
}
