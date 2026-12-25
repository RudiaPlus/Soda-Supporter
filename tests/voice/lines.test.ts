import { describe, expect, it } from 'vitest'
import { formatDateTime } from '../../src/i18n/format.ts'
import { tJa } from '../../src/i18n/index.ts'
import voice from '../../src/i18n/locales/ja/voice.json' with { type: 'json' }
import { discordTimestamp, hourIn, offsetMinutes } from '../../src/utils/time.ts'
import { greetingFor, say } from '../../src/voice/lines.ts'

describe('say', () => {
  it('乱数に応じてセリフを選ぶ', () => {
    expect(say(tJa, 'poke', () => 0)).toBe(voice.poke[0])
    expect(say(tJa, 'poke', () => 0.99)).toBe(voice.poke.at(-1))
  })

  it('乱数が 1 を返しても範囲外にならない', () => {
    expect(say(tJa, 'hello', () => 1)).toBe(voice.hello.at(-1))
  })
})

describe('greetingFor', () => {
  it.each([
    [6, 'おはようございます'],
    [12, 'こんにちは'],
    [20, 'こんばんは'],
    [2, '夜遅くまでおつかれさまです'],
  ])('%i時は「%s」', (hour, expected) => {
    expect(greetingFor(tJa, hour)).toBe(expected)
  })
})

describe('offsetMinutes / formatDateTime', () => {
  const date = new Date('2026-12-01T06:00:00Z')

  it('タイムゾーンのずれを分で返す', () => {
    expect(offsetMinutes(date, 'Asia/Tokyo')).toBe(540)
    expect(offsetMinutes(date, 'UTC')).toBe(0)
    expect(offsetMinutes(date, 'America/New_York')).toBe(-300)
  })

  it('日本語の短い日時にする', () => {
    expect(formatDateTime(tJa, date, 'Asia/Tokyo')).toBe('12月1日(火) 15:00')
  })

  it('Discord のタイムスタンプ記法にする', () => {
    expect(discordTimestamp(date, 'R')).toBe('<t:1796104800:R>')
  })
})

describe('hourIn', () => {
  it('実行マシンに関係なく指定タイムゾーンの時刻を返す', () => {
    const date = new Date('2026-11-30T00:30:00Z')
    expect(hourIn(date, 'Asia/Tokyo')).toBe(9)
    expect(hourIn(date, 'UTC')).toBe(0)
  })
})
