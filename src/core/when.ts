import * as chrono from 'chrono-node'
import { DEFAULT_TIME_ZONE, offsetMinutes } from '../utils/time.ts'

// 「いつ知らせるか」の日本語を日時に変換する
// 基本は chrono-node の日本語パーサーに任せ、苦手な表現だけここで補う（車輪の再発明を避けるため）

/**
 * exactTime: 時刻まで書かれていたか（「12/5 20時」「30分後」）。「12/5」「金曜日の夜」のように補ったときは false
 * 予定合わせの候補で、補った時刻をあたかも決まっているかのように見せないため
 */
export type WhenResult =
  | { ok: true; at: Date; exactTime: boolean }
  | { ok: false; reason: 'unparsed' | 'past' }

/**
 * 時刻が書かれていない日付をどう補うか
 * - morning: 朝9時。リマインダー向け（その日の始めに思い出したい）
 * - endOfDay: 23時59分。締め切り向け（「12月20日まで」はその日いっぱいと受け取る人が多い）
 */
export type DateOnly = 'morning' | 'endOfDay'
export type WhenOptions = { dateOnly?: DateOnly }

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// chrono は「30分後」のような相対表現を読めないので自前で扱う
// 「1時間半後」「2日3時間後」のような組み合わせも受け付ける
const RELATIVE =
  /^(?:(\d+)\s*週間?)?\s*(?:(\d+)\s*日)?\s*(?:(\d+)\s*時間(半)?)?\s*(?:(\d+)\s*分)?\s*(?:後|あと)$/

// chrono は「あさって」を読めないので、基準日を2日ずらして「今日」として読ませる
const DAY_AFTER_TOMORROW = /^(あさって|明後日)(の)?/

// chrono は「来週の金曜日」の「来週」を読み飛ばして今週の金曜日にしてしまうので、日付に置き換えてから渡す
const WEEK_DAY = /^(今週|来週|再来週)の?([月火水木金土日])(?:曜日?)?/
const WEEK_SHIFT: Record<string, number> = { 今週: 0, 来週: 1, 再来週: 2 }
// 月曜始まり。日本の手帳やカレンダーで多い数え方に合わせる
const WEEKDAYS_FROM_MONDAY = ['月', '火', '水', '木', '金', '土', '日']

// chrono は「月末」を読めないので、その月の最後の日に置き換える
const MONTH_END = /^(今月末|月末|来月末)/

// 時刻が書かれていないときの既定。「金曜日の夜」なら20時
const TIME_OF_DAY: [RegExp, number][] = [
  [/(夜中|深夜)/, 23],
  [/(夜|晩)/, 20],
  [/夕方/, 17],
  [/(昼|正午)/, 12],
  [/朝/, 9],
]
const DATE_ONLY_TIME: Record<DateOnly, [hour: number, minute: number]> = {
  morning: [9, 0],
  endOfDay: [23, 59],
}

export function parseWhen(
  input: string,
  now: Date,
  timeZone: string = DEFAULT_TIME_ZONE,
  { dateOnly = 'morning' }: WhenOptions = {},
): WhenResult {
  // 全角数字やスペースを半角にそろえる（「３０分後」も読めるように）
  const text = input.normalize('NFKC').trim()
  if (!text) return { ok: false, reason: 'unparsed' }

  const relative = parseRelative(text, now)
  if (relative) return relative

  let instant = now
  let body = text
  if (DAY_AFTER_TOMORROW.test(body)) {
    instant = new Date(now.getTime() + 2 * DAY)
    body = body.replace(DAY_AFTER_TOMORROW, '今日の')
  }
  body = replaceWeekDay(body, now, timeZone)
  body = replaceMonthEnd(body, now, timeZone)

  const result = chrono.ja.parse(
    body,
    { instant, timezone: offsetMinutes(instant, timeZone) },
    { forwardDate: true },
  )[0]
  if (!result) return { ok: false, reason: 'unparsed' }

  const timeOfDay = TIME_OF_DAY.find(([pattern]) => pattern.test(text))?.[1]
  const exactTime = result.start.isCertain('hour')
  const at = exactTime
    ? result.start.date()
    : atTimeOfDay(
        result.start,
        timeOfDay === undefined ? DATE_ONLY_TIME[dateOnly] : [timeOfDay, 0],
        timeZone,
      )
  if (at.getTime() <= now.getTime()) return { ok: false, reason: 'past' }
  return { ok: true, at, exactTime }
}

/**
 * 読み取った日付はそのままに、時刻だけ差し替える
 * chrono の公開型には時刻を書き換える手段が無いため、年月日を取り出して組み立て直す
 */
function atTimeOfDay(
  start: chrono.ParsedComponents,
  [hour, minute]: [number, number],
  timeZone: string,
): Date {
  const wallClock = Date.UTC(
    start.get('year') ?? 0,
    (start.get('month') ?? 1) - 1,
    start.get('day') ?? 1,
    hour,
    minute,
  )
  return new Date(wallClock - offsetMinutes(new Date(wallClock), timeZone) * MINUTE)
}

type WallDate = { year: number; month: number; day: number }

const WEEKDAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** そのタイムゾーンでの「今日」の年月日と曜日（0 = 月曜） */
function wallDate(now: Date, timeZone: string): WallDate & { weekdayFromMonday: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  )
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekdayFromMonday: WEEKDAY_NAMES.indexOf(parts.weekday ?? 'Mon'),
  }
}

/** 年月日に日数を足す。月またぎや年またぎは Date.UTC に任せる */
function addDays({ year, month, day }: WallDate, days: number): WallDate {
  const date = new Date(Date.UTC(year, month - 1, day + days))
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

// 年まで書くのは、年末に「来週」と言ったとき翌年として読ませるため
const dateText = ({ year, month, day }: WallDate) => `${year}年${month}月${day}日`

/** 置き換えた日付のあとに続く「の15時」などを、chrono が読める形でつなぐ */
const withRest = (date: WallDate, rest: string) => dateText(date) + rest.replace(/^の?/, 'の')

function replaceWeekDay(body: string, now: Date, timeZone: string): string {
  const match = body.match(WEEK_DAY)
  if (!match) return body
  const [whole, week = '今週', weekday = '月'] = match
  const today = wallDate(now, timeZone)
  const target = addDays(
    today,
    -today.weekdayFromMonday + (WEEK_SHIFT[week] ?? 0) * 7 + WEEKDAYS_FROM_MONDAY.indexOf(weekday),
  )
  return withRest(target, body.slice(whole.length))
}

function replaceMonthEnd(body: string, now: Date, timeZone: string): string {
  const match = body.match(MONTH_END)
  if (!match) return body
  const today = wallDate(now, timeZone)
  const monthShift = match[1] === '来月末' ? 1 : 0
  // 翌月の0日 = その月の最後の日
  const last = new Date(Date.UTC(today.year, today.month + monthShift, 0))
  const target = {
    year: last.getUTCFullYear(),
    month: last.getUTCMonth() + 1,
    day: last.getUTCDate(),
  }
  return withRest(target, body.slice(match[0].length))
}

function parseRelative(text: string, now: Date): WhenResult | undefined {
  const match = text.match(RELATIVE)
  if (!match) return undefined
  const [, weeks, days, hours, half, minutes] = match
  if (!weeks && !days && !hours && !minutes) return undefined

  const ms =
    Number(weeks ?? 0) * 7 * DAY +
    Number(days ?? 0) * DAY +
    Number(hours ?? 0) * HOUR +
    (half ? 30 * MINUTE : 0) +
    Number(minutes ?? 0) * MINUTE
  if (ms <= 0) return { ok: false, reason: 'past' }
  return { ok: true, at: new Date(now.getTime() + ms), exactTime: true }
}

/**
 * よく使う「いつ」の候補。自然な日本語で持っておき、parseWhen に通して日時にする
 * 過ぎてしまったもの（夜に「今日の20時」など）は除く
 */
export const WHEN_PRESETS = ['30分後', '1時間後', '3時間後', '今日の20時', '明日の9時'] as const

/** 締め切り向けの候補。時刻を書かなければその日の 23:59 になる */
export const DEADLINE_PRESETS = ['明日', '金曜日', '来週の金曜日', '月末'] as const

export function availablePresets(
  now: Date,
  timeZone: string = DEFAULT_TIME_ZONE,
  presets: readonly string[] = WHEN_PRESETS,
  options: WhenOptions = {},
): { label: string; at: Date }[] {
  return presets.flatMap((label) => {
    const result = parseWhen(label, now, timeZone, options)
    return result.ok ? [{ label, at: result.at }] : []
  })
}
