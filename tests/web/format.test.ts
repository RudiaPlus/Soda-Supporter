import { describe, expect, it } from 'vitest'
import { tJa } from '../../src/i18n/index.ts'
import { formatDateTime, formatRelative, withoutEmoji } from '../../src/web/client/format.ts'

describe('画面の文字の整え方', () => {
  it('機能名の先頭の絵文字を外す', () => {
    expect(withoutEmoji('🔔 リマインダー')).toBe('リマインダー')
    expect(withoutEmoji('🗓️ 予定合わせ')).toBe('予定合わせ')
    expect(withoutEmoji('要点')).toBe('要点')
  })

  it('日時を見る人のタイムゾーンで書く', () => {
    expect(formatDateTime(tJa, '2026-12-20T14:59:00Z', 'Asia/Tokyo')).toBe('12月20日(日) 23:59')
  })

  it('相対時刻は「あと」と「前」で書き分ける', () => {
    const now = new Date('2026-11-30T03:00:00Z')
    expect(formatRelative(tJa, '2026-12-03T03:00:00Z', now)).toBe('あと3日')
    expect(formatRelative(tJa, '2026-11-30T05:00:00Z', now)).toBe('あと2時間')
    expect(formatRelative(tJa, '2026-11-30T02:30:00Z', now)).toBe('30分前')
  })
})
