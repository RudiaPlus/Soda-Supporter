import { describe, expect, it } from 'vitest'
import {
  bubbleLayout,
  INNER_BOTTOM,
  INNER_TOP,
  isSpilled,
  liquidTop,
} from '../../src/web/client/gauge.ts'

describe('liquidTop（ソーダの水位）', () => {
  it('満タンならグラスの口まで、空なら底', () => {
    expect(liquidTop(100)).toBe(INNER_TOP)
    expect(liquidTop(0)).toBe(INNER_BOTTOM)
  })

  it('残り時間に比例して下がる', () => {
    expect(liquidTop(50)).toBeCloseTo((INNER_TOP + INNER_BOTTOM) / 2)
    expect(liquidTop(98)).toBeLessThan(liquidTop(90))
  })

  it('少しでも残っていれば、水面と泡1つが見える高さを残す', () => {
    expect(liquidTop(1)).toBeLessThanOrEqual(INNER_BOTTOM - 6)
    expect(bubbleLayout(1, liquidTop(1))).toHaveLength(1)
  })
})

describe('bubbleLayout（泡の並び）', () => {
  it('泡の数だけ並べ、空なら泡を出さない', () => {
    expect(bubbleLayout(7, liquidTop(70))).toHaveLength(7)
    expect(bubbleLayout(0, liquidTop(70))).toEqual([])
    expect(bubbleLayout(3, liquidTop(0))).toEqual([])
  })

  it('泡は水の中にあり、水面まで上っていく', () => {
    const top = liquidTop(40)
    for (const bubble of bubbleLayout(4, top)) {
      expect(bubble.cy).toBeGreaterThan(top)
      expect(bubble.cy + bubble.rise).toBeGreaterThan(top)
      expect(bubble.rise).toBeLessThanOrEqual(0)
    }
  })

  it('毎回同じ並びになる', () => {
    expect(bubbleLayout(5, liquidTop(60))).toEqual(bubbleLayout(5, liquidTop(60)))
  })
})

describe('isSpilled（グラスが倒れるか）', () => {
  it('最後の24時間で、残りが1割以下なら倒れる', () => {
    expect(isSpilled(10, 'soon')).toBe(true)
    expect(isSpilled(3, 'soon')).toBe(true)
  })

  it('24時間を切っても、残りが1割より多ければ立ったまま（短い締め切り）', () => {
    expect(isSpilled(42, 'soon')).toBe(false)
  })

  it('残りが1割以下でも、24時間より先なら立ったまま（長い締め切り）', () => {
    expect(isSpilled(5, 'calm')).toBe(false)
  })
})
