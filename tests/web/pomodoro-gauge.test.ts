import { describe, expect, it } from 'vitest'
import { tJa } from '../../src/i18n/index.ts'
import {
  fillLevel,
  formatClock,
  phaseNotice,
  RING_LENGTH,
  ringOffset,
  swell,
  tomatoBubbles,
} from '../../src/web/client/pomodoro-gauge.ts'
import {
  BODY_BOTTOM,
  BODY_TOP,
  FILL_BOTTOM,
  FILL_TOP,
  RING,
  TOMATO_VIEWBOX,
} from '../../src/web/client/tomato-shape.ts'

describe('ringOffset（残り時間の輪）', () => {
  it('区切りの初めは一周、終わりは欠けきる', () => {
    expect(ringOffset(25, 25)).toBe(0)
    expect(ringOffset(0, 25)).toBe(RING_LENGTH)
    expect(ringOffset(12.5, 25)).toBeCloseTo(RING_LENGTH / 2)
  })

  it('範囲の外でも輪の長さを超えない', () => {
    expect(ringOffset(-5, 25)).toBe(RING_LENGTH)
    expect(ringOffset(50, 25)).toBe(0)
  })
})

describe('formatClock', () => {
  it('分:秒で、秒は切り上げる', () => {
    expect(formatClock(25 * 60_000)).toBe('25:00')
    expect(formatClock(59_001)).toBe('1:00')
    expect(formatClock(400)).toBe('0:01')
    expect(formatClock(0)).toBe('0:00')
  })

  it('60分を超えても分で数える', () => {
    expect(formatClock(120 * 60_000)).toBe('120:00')
  })
})

describe('輪の位置', () => {
  it('線の太さを含めて絵の中に収まる', () => {
    const half = 2
    expect(RING.cy - RING.r - half).toBeGreaterThanOrEqual(0)
    expect(RING.cy + RING.r + half).toBeLessThanOrEqual(TOMATO_VIEWBOX)
    expect(RING.cx - RING.r - half).toBeGreaterThanOrEqual(0)
    expect(RING.cx + RING.r + half).toBeLessThanOrEqual(TOMATO_VIEWBOX)
  })
})

describe('fillLevel（実の塗り）', () => {
  it('作業中は満タンから減っていく', () => {
    expect(fillLevel('work', 25, 25)).toBe(FILL_TOP)
    expect(fillLevel('work', 0, 25)).toBe(FILL_BOTTOM)
    expect(fillLevel('work', 12.5, 25)).toBeCloseTo((FILL_TOP + FILL_BOTTOM) / 2)
  })

  it('休憩中は空から満ちていく', () => {
    expect(fillLevel('break', 5, 5)).toBe(FILL_BOTTOM)
    expect(fillLevel('break', 0, 5)).toBe(FILL_TOP)
  })

  it('範囲の外でも実からはみ出さない', () => {
    expect(fillLevel('work', 50, 25)).toBe(FILL_TOP)
    expect(fillLevel('work', -5, 25)).toBe(FILL_BOTTOM)
  })
})

describe('swell（水面の波の強さ）', () => {
  it('空と満タンでは平らで、途中では波が立つ', () => {
    expect(swell(FILL_TOP)).toBe(0)
    expect(swell(FILL_BOTTOM)).toBe(0)
    expect(swell((FILL_TOP + FILL_BOTTOM) / 2)).toBe(1)
  })
})

describe('phaseNotice（ブラウザ通知）', () => {
  const lengths = { workMinutes: 25, breakMinutes: 5 }
  const now = new Date('2026-11-30T01:30:00Z')

  it('題名でポモドーロの知らせだと分かり、本文で終わる時刻が分かる', () => {
    expect(
      phaseNotice(tJa, 'break', lengths, 1, new Date(now.getTime() + 5 * 60_000), 'Asia/Tokyo'),
    ).toEqual({
      title: 'ポモドーロ: 休憩の時間です',
      body: '10:35 まで5分',
    })
    expect(
      phaseNotice(tJa, 'work', lengths, 2, new Date(now.getTime() + 25 * 60_000), 'Asia/Tokyo'),
    ).toEqual({
      title: 'ポモドーロ: 作業の時間です',
      body: '10:55 まで25分・2回目',
    })
  })
})

describe('tomatoBubbles（実の中の泡）', () => {
  it('実の中から上へ上る', () => {
    for (const bubble of tomatoBubbles()) {
      expect(bubble.cy).toBeLessThan(BODY_BOTTOM)
      expect(bubble.cy).toBeGreaterThan(BODY_TOP)
      expect(bubble.rise).toBeLessThan(0)
    }
  })
})
