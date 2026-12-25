import { describe, expect, it } from 'vitest'
import { availablePresets, DEADLINE_PRESETS, parseWhen } from '../../src/core/when.ts'

// 2026-11-30（月）12:00 JST に固定
const now = new Date('2026-11-30T03:00:00Z')

function at(input: string) {
  const result = parseWhen(input, now, 'Asia/Tokyo')
  return result.ok ? result.at.toISOString() : result.reason
}

describe('parseWhen', () => {
  it.each([
    ['明日の15時', '2026-12-01T06:00:00.000Z'],
    ['明日15時', '2026-12-01T06:00:00.000Z'],
    ['12月3日 19:00', '2026-12-03T10:00:00.000Z'],
    ['12/5 10時', '2026-12-05T01:00:00.000Z'],
    ['15:30', '2026-11-30T06:30:00.000Z'],
    ['今夜8時', '2026-11-30T11:00:00.000Z'],
  ])('「%s」を読める', (input, expected) => {
    expect(at(input)).toBe(expected)
  })

  it.each([
    ['30分後', '2026-11-30T03:30:00.000Z'],
    ['３０分後', '2026-11-30T03:30:00.000Z'],
    ['2時間後', '2026-11-30T05:00:00.000Z'],
    ['1時間半後', '2026-11-30T04:30:00.000Z'],
    ['3日後', '2026-12-03T03:00:00.000Z'],
    ['1週間後', '2026-12-07T03:00:00.000Z'],
  ])('相対表現「%s」を読める', (input, expected) => {
    expect(at(input)).toBe(expected)
  })

  it.each([
    ['あさって', '2026-12-02T00:00:00.000Z'],
    ['あさっての18時', '2026-12-02T09:00:00.000Z'],
    ['金曜日の夜', '2026-12-04T11:00:00.000Z'],
    ['明日の朝', '2026-12-01T00:00:00.000Z'],
    ['12月3日', '2026-12-03T00:00:00.000Z'],
  ])('時刻が無い「%s」は場面に合った時刻を補う', (input, expected) => {
    expect(at(input)).toBe(expected)
  })

  it('読めない言葉は unparsed', () => {
    expect(at('そのうち')).toBe('unparsed')
    expect(at('   ')).toBe('unparsed')
  })

  it('過去の日時は past', () => {
    expect(at('0分後')).toBe('past')
  })
})

describe('availablePresets', () => {
  it('昼なら全部の候補が出る', () => {
    expect(availablePresets(now).map((preset) => preset.label)).toEqual([
      '30分後',
      '1時間後',
      '3時間後',
      '今日の20時',
      '明日の9時',
    ])
  })

  it('夜は過ぎた「今日の20時」を出さない', () => {
    const night = new Date('2026-11-30T12:30:00Z') // 21:30 JST
    const labels = availablePresets(night).map((preset) => preset.label)
    expect(labels).not.toContain('今日の20時')
    expect(labels).toContain('明日の9時')
  })
})

describe('chrono が苦手な週・月末の表現', () => {
  it.each([
    ['来週の金曜日', '2026-12-11T00:00:00.000Z'],
    ['来週金曜', '2026-12-11T00:00:00.000Z'],
    ['来週の金曜日の15時', '2026-12-11T06:00:00.000Z'],
    ['今週の水曜', '2026-12-02T00:00:00.000Z'],
    ['再来週の月曜日', '2026-12-14T00:00:00.000Z'],
    ['来月末', '2026-12-31T00:00:00.000Z'],
    ['月末の18時', '2026-11-30T09:00:00.000Z'],
  ])('「%s」を読める', (input, expected) => {
    expect(at(input)).toBe(expected)
  })

  it('年末の「来週」は翌年として読む', () => {
    const result = parseWhen('来週の金曜日', new Date('2026-12-28T03:00:00Z'), 'Asia/Tokyo')
    expect(result.ok && result.at.toISOString()).toBe('2027-01-08T00:00:00.000Z')
  })

  it('今週の過ぎた曜日は past', () => {
    // 2026-11-30 は月曜。今週の月曜の朝9時はもう過ぎている
    expect(at('今週の月曜')).toBe('past')
  })
})

describe('締め切り向けの読み方（dateOnly: endOfDay）', () => {
  const deadline = (input: string) => {
    const result = parseWhen(input, now, 'Asia/Tokyo', { dateOnly: 'endOfDay' })
    return result.ok ? result.at.toISOString() : result.reason
  }

  it('日付だけならその日の 23:59 にする', () => {
    expect(deadline('12/20')).toBe('2026-12-20T14:59:00.000Z')
    expect(deadline('月末')).toBe('2026-11-30T14:59:00.000Z')
  })

  it('時刻や「夜」が書いてあればそちらを使う', () => {
    expect(deadline('12/20 18時')).toBe('2026-12-20T09:00:00.000Z')
    expect(deadline('金曜日の夜')).toBe('2026-12-04T11:00:00.000Z')
  })

  it('締め切りの候補はすべて読める', () => {
    expect(
      availablePresets(now, 'Asia/Tokyo', DEADLINE_PRESETS, { dateOnly: 'endOfDay' }).map(
        (preset) => preset.label,
      ),
    ).toEqual([...DEADLINE_PRESETS])
  })
})
