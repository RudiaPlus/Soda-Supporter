import { formatTime } from '../../i18n/format.ts'
import type { T } from '../../i18n/index.ts'
import { BODY_BOTTOM, BODY_TOP, FILL_BOTTOM, FILL_TOP, RING } from './tomato-shape.ts'

// ポモドーロの絵と数字の計算。DOM に触らない関数だけを置いてテストする

export const RING_LENGTH = 2 * Math.PI * RING.r

function ratioOf(remainingMs: number, totalMs: number): number {
  if (totalMs <= 0) return 0
  return Math.min(1, Math.max(0, remainingMs / totalMs))
}

/**
 * 輪の欠け（stroke-dashoffset）。区切りの初めは一周、時間が減るほど欠けていく
 * 時計回りに減らすので、輪の残りがそのまま残り時間に見える
 */
export function ringOffset(remainingMs: number, totalMs: number): number {
  return RING_LENGTH * (1 - ratioOf(remainingMs, totalMs))
}

/**
 * 実の塗りの水位（y 座標）
 * - 作業中: 輪と一緒に減っていく（炭酸を使って集中している）
 * - 休憩中: 下から満ちていく（次の作業に向けて回復している）
 * 輪はどちらも残り時間なので、塗りの向きで作業と休憩を見分けられる
 */
export function fillLevel(phase: 'work' | 'break', remainingMs: number, totalMs: number): number {
  const ratio = ratioOf(remainingMs, totalMs)
  const filled = phase === 'work' ? ratio : 1 - ratio
  return FILL_TOP + (FILL_BOTTOM - FILL_TOP) * (1 - filled)
}

/**
 * 水面の波の強さ（0〜1）。空と満タンの近くで平らにする
 * 波のままだと、空の底に塗りの頭が残り、満タンの上に隙間が空いて見えるため
 */
export function swell(level: number): number {
  return Math.min(1, Math.max(0, Math.min(level - FILL_TOP, FILL_BOTTOM - level) / 5))
}

/** mm:ss。残りが少しでもあれば 0:00 にしないよう、秒は切り上げる */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

export type PhaseNotice = { title: string; body: string }

/**
 * 区切りのブラウザ通知。通知は画面の外に出るので、何のアプリの何の知らせかを題名だけで分かるようにする
 * 本文は、始まった区切りがいつ終わるか
 */
export function phaseNotice(
  t: T,
  phase: 'work' | 'break',
  lengths: { workMinutes: number; breakMinutes: number },
  round: number,
  endsAt: Date,
  timeZone?: string,
): PhaseNotice {
  const minutes = phase === 'work' ? lengths.workMinutes : lengths.breakMinutes
  const until = formatTime(t, endsAt, timeZone)
  return phase === 'work'
    ? {
        title: t('web:pomodoro.noticeWork'),
        body: t('web:pomodoro.noticeWorkBody', { until, minutes, round }),
      }
    : {
        title: t('web:pomodoro.noticeBreak'),
        body: t('web:pomodoro.noticeBreakBody', { until, minutes }),
      }
}

export type TomatoBubble = { cx: number; cy: number; r: number; rise: number; delay: number }

// 泡の位置は毎回同じにする。開くたびに並びが変わると落ち着かないため
const SLOTS = [
  { cx: 44, r: 2.6 },
  { cx: 58, r: 1.8 },
  { cx: 71, r: 2.3 },
  { cx: 51, r: 1.5 },
  { cx: 79, r: 1.7 },
  { cx: 38, r: 1.6 },
  { cx: 65, r: 2.8 },
] as const

/**
 * 実の中の泡。下から上へ上り、塗りの水面より上は切り取られて消える
 * 作業と休憩で並びは同じにし、上る速さだけを CSS で変える（休憩はゆっくり）
 */
export function tomatoBubbles(): TomatoBubble[] {
  const depth = BODY_BOTTOM - BODY_TOP
  return SLOTS.map((slot, i) => {
    const cy = BODY_BOTTOM - 6 - ((i * 0.37) % 1) * depth * 0.5
    return { ...slot, cy, rise: BODY_TOP + 2 - cy, delay: (i * 0.53) % 2.6 }
  })
}
