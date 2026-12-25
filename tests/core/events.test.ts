import { describe, expect, it } from 'vitest'
import {
  canSelfJoin,
  type EventRules,
  isOrganizer,
  selfJoinRefusal,
  teamChannelName,
} from '../../src/core/events.ts'
import {
  budgetProblem,
  categoryIndexFor,
  categoryName,
  TEAMS_PER_CATEGORY,
} from '../../src/core/team-layout.ts'

const rules: EventRules = {
  joinMode: 'both',
  maxTeamSize: 3,
  registrationOpen: true,
  formationLocked: false,
  organizerRoleId: 'org',
}

describe('運営かどうか', () => {
  it('サーバーの管理権限か、運営ロールがあれば運営', () => {
    expect(isOrganizer({ manageGuild: true, roleIds: [] }, rules)).toBe(true)
    expect(isOrganizer({ manageGuild: false, roleIds: ['org'] }, rules)).toBe(true)
    expect(isOrganizer({ manageGuild: false, roleIds: ['x'] }, rules)).toBe(false)
    expect(isOrganizer({ manageGuild: false, roleIds: [] }, { organizerRoleId: null })).toBe(false)
  })
})

describe('自分でチームに入れるか', () => {
  const recruiting = { capacity: null, recruiting: true }

  it('定員ちょうどまで入れる', () => {
    expect(selfJoinRefusal(rules, recruiting, 2)).toBeNull()
    expect(selfJoinRefusal(rules, recruiting, 3)).toBe('full')
    expect(selfJoinRefusal(rules, { capacity: 5, recruiting: true }, 3)).toBeNull()
  })

  it('入れない理由を返す', () => {
    expect(selfJoinRefusal({ ...rules, formationLocked: true }, recruiting, 0)).toBe('locked')
    expect(selfJoinRefusal({ ...rules, joinMode: 'assign' }, recruiting, 0)).toBe('assign-only')
    expect(selfJoinRefusal({ ...rules, registrationOpen: false }, recruiting, 0)).toBe('closed')
    expect(selfJoinRefusal(rules, { capacity: null, recruiting: false }, 0)).toBe('not-recruiting')
  })

  it('割り振りだけのイベントや確定したあとは、自分では入れない', () => {
    expect(canSelfJoin(rules)).toBe(true)
    expect(canSelfJoin({ ...rules, joinMode: 'assign' })).toBe(false)
    expect(canSelfJoin({ ...rules, formationLocked: true })).toBe(false)
  })
})

describe('チャンネル名', () => {
  it.each([
    ['Red Team', 'red-team'],
    ['チーム ソーダ', 'チーム-ソーダ'],
    ['  !!  ', 'team'],
    ['A / B', 'a-b'],
  ])('「%s」は「%s」', (name, expected) => {
    expect(teamChannelName(name)).toBe(expected)
  })

  it('100文字に収める', () => {
    expect(teamChannelName('あ'.repeat(150))).toHaveLength(100)
  })
})

describe('カテゴリーと上限', () => {
  it('25チームごとに次のカテゴリーへ', () => {
    expect(categoryIndexFor(0)).toBe(0)
    expect(categoryIndexFor(TEAMS_PER_CATEGORY - 1)).toBe(0)
    expect(categoryIndexFor(TEAMS_PER_CATEGORY)).toBe(1)
    expect(categoryName('ジャム', 0)).toBe('ジャム')
    expect(categoryName('ジャム', 1)).toBe('ジャム (2)')
  })

  it('サーバーのチャンネルとロールの上限を超えるなら知らせる', () => {
    expect(budgetProblem({ channels: 498, roles: 10 }, 1, 1)).toBe('channels')
    expect(budgetProblem({ channels: 497, roles: 10 }, 1, 1)).toBeNull()
    expect(budgetProblem({ channels: 10, roles: 250 }, 1, 0)).toBe('roles')
  })
})
