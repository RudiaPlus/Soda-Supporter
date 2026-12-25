import { describe, expect, it } from 'vitest'
import { leaders, respondents, splitCandidates, tally } from '../../src/core/polls.ts'

const answers = [
  { candidateId: 1, userId: 'a', kind: 'yes' as const },
  { candidateId: 1, userId: 'b', kind: 'maybe' as const },
  { candidateId: 2, userId: 'a', kind: 'yes' as const },
  { candidateId: 2, userId: 'b', kind: 'yes' as const },
  { candidateId: 3, userId: 'c', kind: 'yes' as const },
  { candidateId: 3, userId: 'd', kind: 'yes' as const },
]

describe('tally / leaders', () => {
  it('候補ごとに ○ と △ を分けて数える', () => {
    expect(tally([1, 2], answers)).toEqual([
      { candidateId: 1, yes: ['a'], maybe: ['b'] },
      { candidateId: 2, yes: ['a', 'b'], maybe: [] },
    ])
  })

  it('○ が同じなら △ の多いほう、それも同じなら全部を返す', () => {
    expect(leaders(tally([1, 2, 3], answers))).toEqual([2, 3])
    const withMaybe = [...answers, { candidateId: 3, userId: 'e', kind: 'maybe' as const }]
    expect(leaders(tally([1, 2, 3], withMaybe))).toEqual([3])
  })

  it('誰も ○ を付けていなければ決まりにしない', () => {
    expect(leaders(tally([1], [{ candidateId: 1, userId: 'a', kind: 'maybe' }]))).toEqual([])
  })

  it('回答した人は重複なく数える', () => {
    expect(respondents(answers)).toBe(4)
  })
})

describe('splitCandidates', () => {
  it('1行に1つ読み、空行・重複・行頭の記号を除く', () => {
    expect(splitCandidates('・12/5 20時\n\n- 12/6 14時\n12/5 20時\n')).toEqual({
      ok: true,
      labels: ['12/5 20時', '12/6 14時'],
    })
  })

  it.each([
    ['12/5', 'too-few'],
    [Array.from({ length: 11 }, (_, i) => `${i + 1}日`).join('\n'), 'too-many'],
    [`${'あ'.repeat(81)}\n12/6`, 'too-long'],
  ])('数や長さが合わなければ断る（%#）', (text, reason) => {
    expect(splitCandidates(text)).toEqual({ ok: false, reason })
  })
})
