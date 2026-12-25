import { offsetMinutes } from '../utils/time.ts'
import type { T } from './index.ts'

// 日時の書き方。Bot と Web の両方で使うので、Node とブラウザのどちらでも動く関数だけを置く
// 並び（「12月20日(日) 23:59」など）は翻訳ファイルの common に、曜日などの名前は Intl に任せる
// Intl に渡す言語（ja-JP など）も翻訳ファイル（common.intlLocale）で決める

const DAY = 24 * 60 * 60_000
const HOUR = 60 * 60_000

function partsOf(
  t: T,
  date: Date,
  options: Intl.DateTimeFormatOptions,
  timeZone?: string,
): Record<string, string> {
  return Object.fromEntries(
    new Intl.DateTimeFormat(t('intlLocale'), { ...options, ...(timeZone ? { timeZone } : {}) })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  )
}

/** 「12月20日(日) 23:59」。Discord のタイムスタンプ記法が使えない場所（候補・Web）向け */
export function formatDateTime(t: T, date: Date, timeZone?: string): string {
  const parts = partsOf(
    t,
    date,
    {
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    },
    timeZone,
  )
  return t('dateTime', {
    month: parts.month,
    day: parts.day,
    weekday: parts.weekday,
    hour: parts.hour,
    minute: parts.minute,
  })
}

/** 「12:30」 */
export function formatTime(t: T, date: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat(t('intlLocale'), {
    hour: '2-digit',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  }).format(date)
}

/** 「あと3日」「2時間前」。Discord の相対時刻と同じ感覚で読めるようにする */
export function formatRelative(t: T, target: Date, now: Date): string {
  const diff = target.getTime() - now.getTime()
  const abs = Math.abs(diff)
  const [count, unit] =
    abs >= DAY
      ? [Math.round(abs / DAY), 'days' as const]
      : abs >= HOUR
        ? [Math.round(abs / HOUR), 'hours' as const]
        : [Math.max(1, Math.round(abs / 60_000)), 'minutes' as const]
  return diff >= 0 ? t(`relative.future.${unit}`, { count }) : t(`relative.past.${unit}`, { count })
}

/**
 * タイムゾーンの見せ方。「日本標準時（UTC+9）」のように、地域の呼び方とずれを並べる
 * 同じ呼び方になる地域（ベルリンとパリなど）は、選べる一覧に片方だけを入れる
 * Asia/Tokyo のような名前は作る側の呼び方なので、画面には出さない
 */
export function timeZoneLabel(t: T, timeZone: string, now: Date): string {
  // UTC は地域の名前が無い（Intl は GMT と出す）ので、決まった呼び方にする
  if (timeZone === 'UTC') return t('timeZoneUtc')
  const name =
    new Intl.DateTimeFormat(t('intlLocale'), { timeZone, timeZoneName: 'longGeneric' })
      .formatToParts(now)
      .find((part) => part.type === 'timeZoneName')?.value ?? timeZone
  const offset = offsetMinutes(now, timeZone)
  const sign = offset < 0 ? '-' : '+'
  const hours = Math.floor(Math.abs(offset) / 60)
  const minutes = Math.abs(offset) % 60
  const utc = `UTC${sign}${hours}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''}`
  return t('timeZone', { name, utc })
}
