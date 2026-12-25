import { offsetMinutes } from '../utils/time.ts'
import {
  hasNews,
  type MemberSummary,
  type SummaryDeadline,
  type SummaryTask,
} from './member-summary.ts'

// 毎日のまとめの DM（docs/features/digest.md）。時刻の計算と、送る中身の選び方
// 時刻は引数で受け取る。テストで夏時間の切り替えや日付の境目を固定できるようにするため

// オンにしたときの時刻。朝のうちに今日やることが分かるように
export const DIGEST_DEFAULT_HOUR = 9

// これより遅れたら送らずに次の日へ。Bot が止まっていて、朝のまとめが夜に届くのを避ける
export const DIGEST_LATE_MS = 2 * 60 * 60_000

export function isDigestHour(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 23
}

/** その時間帯での日付（年・月・日） */
function localDate(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(at)
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  return { year: part('year'), month: part('month'), day: part('day') }
}

/**
 * その時間帯の「年月日 hour:00」の UTC の時刻
 * ずれ（offset）は夏時間で変わるので、求めた時刻でのずれで1回計算し直す
 */
function zonedHour(year: number, month: number, day: number, hour: number, timeZone: string) {
  const wall = Date.UTC(year, month - 1, day, hour)
  const first = wall - offsetMinutes(new Date(wall), timeZone) * 60_000
  return new Date(wall - offsetMinutes(new Date(first), timeZone) * 60_000)
}

/** 次に送る時刻。本人の時間帯で、now より後の最初の hour:00 */
export function nextDigestAt(hour: number, timeZone: string, now: Date): Date {
  const today = localDate(now, timeZone)
  const candidate = zonedHour(today.year, today.month, today.day, hour, timeZone)
  if (candidate.getTime() > now.getTime()) return candidate
  // 次の日。24時間足すと夏時間の切り替え日にずれるので、日付を1つ進めてから時刻を決め直す
  // 月末は Date.UTC が繰り上げる
  const next = zonedHour(today.year, today.month, today.day + 1, hour, timeZone)
  // 夏時間で hour:00 が飛ばされる日などに、今より前を選ばないよう念のため確かめる
  return next.getTime() > now.getTime()
    ? next
    : zonedHour(today.year, today.month, today.day + 2, hour, timeZone)
}

export function isTooLate(scheduledAt: Date, now: Date): boolean {
  return now.getTime() - scheduledAt.getTime() > DIGEST_LATE_MS
}

export type DigestSection = {
  guildId: string
  tasks: SummaryTask[]
  deadlines: SummaryDeadline[]
}

/**
 * サーバーごとに分ける。伝えることの無いサーバーは入れない
 * 何も無ければ空の配列（その日は送らない）
 */
export function digestSections(summary: MemberSummary): DigestSection[] {
  if (!hasNews(summary)) return []
  const order: string[] = []
  const sections = new Map<string, DigestSection>()
  const sectionOf = (guildId: string) => {
    let section = sections.get(guildId)
    if (!section) {
      section = { guildId, tasks: [], deadlines: [] }
      sections.set(guildId, section)
      order.push(guildId)
    }
    return section
  }
  for (const task of summary.tasks) sectionOf(task.place.guildId).tasks.push(task)
  for (const deadline of summary.deadlines)
    sectionOf(deadline.place.guildId).deadlines.push(deadline)
  return order.flatMap((guildId) => {
    const section = sections.get(guildId)
    return section ? [section] : []
  })
}
