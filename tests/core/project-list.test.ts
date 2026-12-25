import { describe, expect, it } from 'vitest'
import {
  arrangeListed,
  type Listed,
  type ListScope,
  type ListSort,
  sortListed,
} from '../../src/core/project-list.ts'

const NOW = new Date('2026-12-08T03:00:00Z')
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString()

let nextId = 0
const row = (name: string, next: number | null, more: Partial<Listed> = {}): Listed => {
  nextId += 1
  return {
    id: nextId,
    name,
    status: 'active',
    createdAt: days(-10),
    next: next === null ? null : { dueAt: days(next) },
    joined: false,
    favorite: false,
    toReview: 0,
    ...more,
  }
}
const names = (items: readonly Listed[]) => items.map((item) => item.name)

describe('一覧の並び', () => {
  const items = [
    row('10月のジャム', null, { createdAt: days(-1) }),
    row('来週', 7, { toReview: 1 }),
    row('終了（新しい）', null, { status: 'ended', createdAt: days(0) }),
    row('2月のジャム', null, { createdAt: days(-20) }),
    row('終了（古い）', null, { status: 'ended', createdAt: days(-90), toReview: 9 }),
    row('期限切れ', -3),
    row('あした', 1, { toReview: 3 }),
    row('あしたと同じ日時で新しい', 1, { createdAt: days(-2), toReview: 1 }),
  ]
  const sorted = (sort: ListSort) => names(sortListed(items, sort)).slice(0, -2)

  it('近い順は、期限切れ → 近い順 → 締め切りの無いもの（新しい順）', () => {
    expect(sorted('due')).toEqual([
      '期限切れ',
      'あしたと同じ日時で新しい',
      'あした',
      '来週',
      '10月のジャム',
      '2月のジャム',
    ])
  })

  it('確認待ちが多い順は、同じ数なら締め切りが近い順', () => {
    expect(sorted('review').slice(0, 4)).toEqual([
      'あした',
      'あしたと同じ日時で新しい',
      '来週',
      '期限切れ',
    ])
  })

  it('新しい順と名前順。名前の数字は大きさで比べる', () => {
    expect(sorted('newest').slice(0, 2)).toEqual(['10月のジャム', 'あしたと同じ日時で新しい'])
    const byName = sorted('name')
    expect(byName.indexOf('2月のジャム')).toBeLessThan(byName.indexOf('10月のジャム'))
  })

  it('終了したものは、どの並びでも最後', () => {
    for (const sort of ['due', 'review', 'newest', 'name'] as const) {
      const last = sortListed(items, sort).slice(-2)
      expect(
        last.every((item) => item.status === 'ended'),
        sort,
      ).toBe(true)
    }
  })
})

describe('一覧の絞り込み', () => {
  const items = [
    row('冬のジャム', 1, { joined: true, favorite: true }),
    row('夏のジャム', 2),
    row('秋のジャム', null, { status: 'ended', joined: true }),
    row('春のジャム', null, { status: 'ended', favorite: true }),
    row('サウンド', 3, { joined: true }),
  ]
  const view = (scope: ListScope, joinedOnly = false, query = '') => {
    const listed = arrangeListed(items, { scope, sort: 'due', joinedOnly, query })
    return {
      favorites: names(listed.favorites),
      rows: names(listed.rows),
      others: names(listed.others),
      counts: Object.values(listed.counts),
    }
  }

  it('見る対象ごとに、お気に入りを分けて返す。件数にはお気に入りも入れる', () => {
    expect(view('active')).toEqual({
      favorites: ['冬のジャム'],
      rows: ['夏のジャム', 'サウンド'],
      others: [],
      counts: [3, 2],
    })
    expect(view('ended')).toMatchObject({ favorites: ['春のジャム'], rows: ['秋のジャム'] })
  })

  it('「参加中のみ表示」は件数にも当て、件数と行の数を合わせる', () => {
    expect(view('active', true)).toEqual({
      favorites: ['冬のジャム'],
      rows: ['サウンド'],
      others: [],
      counts: [2, 1],
    })
    expect(view('ended', true)).toMatchObject({ favorites: [], rows: ['秋のジャム'] })
  })

  it('検索は件数を変えず、対象の外で当たったものを別に返す', () => {
    expect(view('active', false, 'じゃむ')).toEqual({
      favorites: ['冬のジャム'],
      rows: ['夏のジャム'],
      others: ['春のジャム', '秋のジャム'],
      counts: [3, 2],
    })
    expect(view('ended', true, 'ジャム')).toMatchObject({
      rows: ['秋のジャム'],
      others: ['冬のジャム', '夏のジャム', '春のジャム'],
    })
    expect(view('active', false, 'コーラ')).toMatchObject({ rows: [], others: [] })
    expect(view('active', false, '  ').others).toEqual([])
  })
})
