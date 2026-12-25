import { describe, expect, it } from 'vitest'
import {
  DIGEST_LATE_MS,
  digestSections,
  isDigestHour,
  isTooLate,
  nextDigestAt,
} from '../../src/core/digest.ts'
import { type SummaryPlace, summarizeMember } from '../../src/core/member-summary.ts'

const at = (iso: string) => new Date(iso)

describe('nextDigestAt', () => {
  it('その日の時刻がまだ先なら今日、過ぎていれば明日（Asia/Tokyo）', () => {
    // 2026-11-30 12:00 JST
    const now = at('2026-11-30T03:00:00Z')
    expect(nextDigestAt(15, 'Asia/Tokyo', now).toISOString()).toBe('2026-11-30T06:00:00.000Z')
    expect(nextDigestAt(9, 'Asia/Tokyo', now).toISOString()).toBe('2026-12-01T00:00:00.000Z')
  })

  it('ちょうどその時刻なら次の日にする（同じ時刻に二度送らない）', () => {
    const now = at('2026-12-01T00:00:00Z')
    expect(nextDigestAt(9, 'Asia/Tokyo', now).toISOString()).toBe('2026-12-02T00:00:00.000Z')
  })

  it('0時は、日付が変わった直後の0時', () => {
    // 2026-11-30 23:30 JST
    const now = at('2026-11-30T14:30:00Z')
    expect(nextDigestAt(0, 'Asia/Tokyo', now).toISOString()).toBe('2026-11-30T15:00:00.000Z')
    expect(nextDigestAt(23, 'Asia/Tokyo', now).toISOString()).toBe('2026-12-01T14:00:00.000Z')
  })

  it('夏時間が始まる日も、終わる日も、その土地の9時', () => {
    // 2026-03-07 10:00 EST。翌日の 3/8 から夏時間（UTC-4）
    expect(nextDigestAt(9, 'America/New_York', at('2026-03-07T15:00:00Z')).toISOString()).toBe(
      '2026-03-08T13:00:00.000Z',
    )
    // 2026-10-31 10:00 EDT。翌日の 11/1 から標準時（UTC-5）
    expect(nextDigestAt(9, 'America/New_York', at('2026-10-31T14:00:00Z')).toISOString()).toBe(
      '2026-11-01T14:00:00.000Z',
    )
  })

  it('UTC でも同じ考え', () => {
    expect(nextDigestAt(9, 'UTC', at('2026-11-30T08:59:59Z')).toISOString()).toBe(
      '2026-11-30T09:00:00.000Z',
    )
  })

  it('どの時間帯・時刻でも、now より後で24時間以内', () => {
    const now = at('2026-03-08T06:30:00Z')
    for (const zone of ['America/New_York', 'Europe/London', 'Australia/Sydney', 'Asia/Kolkata']) {
      for (let hour = 0; hour < 24; hour++) {
        const next = nextDigestAt(hour, zone, now).getTime()
        expect(next, `${zone} ${hour}`).toBeGreaterThan(now.getTime())
        expect(next - now.getTime(), `${zone} ${hour}`).toBeLessThanOrEqual(25 * 60 * 60_000)
      }
    }
  })
})

describe('isTooLate', () => {
  it('2時間までは送り、それより遅れたら送らない', () => {
    const scheduled = at('2026-12-01T00:00:00Z')
    expect(isTooLate(scheduled, new Date(scheduled.getTime() + DIGEST_LATE_MS))).toBe(false)
    expect(isTooLate(scheduled, new Date(scheduled.getTime() + DIGEST_LATE_MS + 1))).toBe(true)
  })
})

describe('isDigestHour', () => {
  it('0〜23 の整数だけ', () => {
    expect([0, 9, 23].every(isDigestHour)).toBe(true)
    expect([-1, 24, 9.5, '9', null].some(isDigestHour)).toBe(false)
  })
})

describe('digestSections', () => {
  const place = (guildId: string, projectId: number): SummaryPlace => ({
    guildId,
    projectId,
    projectName: `p${projectId}`,
    isEvent: false,
    teamId: null,
    teamName: null,
    leader: false,
    organizer: false,
  })
  const now = at('2026-11-30T03:00:00Z')

  it('サーバーごとに分け、伝えることの無いサーバーは入れない', () => {
    const summary = summarizeMember(
      {
        places: [place('a', 1), place('b', 2), place('c', 3)],
        tasks: [
          { id: 1, version: 0, title: 't1', projectId: 2, teamId: null, deadlineId: null },
          { id: 2, version: 0, title: 't2', projectId: 1, teamId: null, deadlineId: null },
        ],
        deadlines: [
          {
            id: 9,
            projectId: 2,
            title: 'd',
            dueAt: at('2026-12-01T03:00:00Z'),
            createdAt: at('2026-11-01T00:00:00Z'),
          },
        ],
        submissions: [],
      },
      now,
    )
    const sections = digestSections(summary)
    expect(sections.map((s) => [s.guildId, s.tasks.length, s.deadlines.length])).toEqual([
      ['b', 1, 1],
      ['a', 1, 0],
    ])
  })

  it('何も無ければ空（その日は送らない）', () => {
    const summary = summarizeMember(
      { places: [place('a', 1)], tasks: [], deadlines: [], submissions: [] },
      now,
    )
    expect(digestSections(summary)).toEqual([])
  })
})
