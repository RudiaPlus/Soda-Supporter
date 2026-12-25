import {
  formatDateTime as formatDateTimeOf,
  formatRelative as formatRelativeOf,
} from '../../i18n/format.ts'
import type { T } from '../../i18n/index.ts'

// 画面で使う文字の整え方。DOM に触らない関数だけを置き、テストしやすくする

/**
 * Discord 向けの機能名から先頭の絵文字を外す
 * Web では絵文字を多用しない方針なので、代わりにアイコン（lucide）を付ける（docs/design.md）
 */
export function withoutEmoji(label: string): string {
  return label.replace(/^\p{Extended_Pictographic}️?\s*/u, '')
}

/** 「12月20日(日) 23:59」。見る人の端末のタイムゾーンで出す */
export function formatDateTime(t: T, iso: string, timeZone?: string): string {
  return formatDateTimeOf(t, new Date(iso), timeZone)
}

/** 「あと3日」「2時間前」。Discord の相対時刻と同じ感覚で読めるようにする */
export function formatRelative(t: T, iso: string, now: Date): string {
  return formatRelativeOf(t, new Date(iso), now)
}
