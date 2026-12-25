import { describe, expect, it } from 'vitest'
import { fizzOf, offsetParts, planAlerts, urgencyOf } from '../../src/core/deadlines.ts'

const now = new Date('2026-11-30T03:00:00Z')
const days = (n: number) => new Date(now.getTime() + n * 24 * 60 * 60_000)

describe('planAlerts', () => {
  it('締め切りが十分先なら1週間前から締め切りちょうどまで全部予約する', () => {
    expect(planAlerts(days(20), now).map((plan) => plan.offsetMinutes)).toEqual([
      10080, 4320, 1440, 180, 0,
    ])
  })

  it('もう過ぎた段階は送らない', () => {
    // 2日後の締め切りなら、1週間前と3日前は飛ばす
    expect(planAlerts(days(2), now).map((plan) => plan.offsetMinutes)).toEqual([1440, 180, 0])
  })

  it('お知らせの時刻は締め切りから逆算する', () => {
    const [first] = planAlerts(days(2), now)
    expect(first?.at.toISOString()).toBe(days(1).toISOString())
  })
})

describe('urgencyOf', () => {
  it.each([
    [days(3), 'calm'],
    [days(0.5), 'soon'],
    [days(-0.1), 'overdue'],
  ] as const)('%s は %s', (dueAt, expected) => {
    expect(urgencyOf(dueAt, now)).toBe(expected)
  })
})

describe('fizzOf（炭酸ゲージ）', () => {
  const start = days(-6)
  const due = days(4)

  it('残り時間の割合を泡の数にする', () => {
    expect(fizzOf(start, due, now)).toEqual({ bubbles: 4, cells: 10, ratio: 0.4, percent: 40 })
  })

  it('少しでも時間が残っていれば泡を1つ残す', () => {
    expect(fizzOf(start, due, new Date(due.getTime() - 60_000)).bubbles).toBe(1)
    expect(fizzOf(start, due, new Date(due.getTime() - 60_000)).percent).toBe(1)
  })

  it('泡は10段階に丸めても、残り ○% の数字は丸めない', () => {
    // 残り 98%。泡は10個（満タン）になるが、数字まで 100% にしてはいけない
    const fizz = fizzOf(days(-0.2), days(9.8), now)
    expect(fizz.bubbles).toBe(10)
    expect(fizz.percent).toBe(98)
  })

  it('過ぎたら泡は0、登録したばかりなら満タン', () => {
    expect(fizzOf(start, due, days(5)).bubbles).toBe(0)
    expect(fizzOf(now, due, now).bubbles).toBe(10)
  })
})

describe('offsetParts', () => {
  it.each([
    [10080, { unit: 'weeks', count: 1 }],
    [4320, { unit: 'days', count: 3 }],
    [1440, { unit: 'days', count: 1 }],
    [180, { unit: 'hours', count: 3 }],
    [45, { unit: 'minutes', count: 45 }],
    [0, { unit: 'now', count: 0 }],
  ])('%i 分前は %o', (minutes, expected) => {
    expect(offsetParts(minutes)).toEqual(expected)
  })
})
