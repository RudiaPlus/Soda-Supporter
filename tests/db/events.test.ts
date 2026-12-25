import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import {
  createEvent,
  createTeam,
  joinTeam,
  listParticipants,
  listTeams,
  membershipOf,
  registerParticipant,
  withdrawParticipant,
} from '../../src/db/events.ts'
import { deleteUserData } from '../../src/db/guild-data.ts'
import { createProject } from '../../src/db/projects.ts'
import type { EventRow, Team } from '../../src/db/schema.ts'
import { memoryDatabase } from '../helpers/db.ts'

const now = new Date('2026-11-30T03:00:00Z')

let db: Database
let event: EventRow
let red: Team
let blue: Team

beforeEach(async () => {
  db = await memoryDatabase()
  const project = await createProject(
    db,
    { guildId: 'g', channelId: 'c', name: 'ジャム', createdBy: 'o' },
    now,
  )
  if (!project) throw new Error('プロジェクトを作れませんでした')
  event = await createEvent(
    db,
    {
      projectId: project.id,
      guildId: 'g',
      joinMode: 'both',
      maxTeamSize: 2,
      organizerRoleId: null,
      createdBy: 'o',
    },
    now,
  )
  const make = async (name: string) => {
    const team = await createTeam(
      db,
      { projectId: project.id, name, capacity: null, recruiting: true, createdBy: 'o' },
      now,
    )
    if (!team) throw new Error('チームを作れませんでした')
    return team
  }
  red = await make('Red')
  blue = await make('Blue')
})

const selfJoin = (teamId: number, userId: string) =>
  joinTeam(db, { teamId, userId, role: 'member', addedBy: userId, by: 'self', event }, now)

describe('チームに入る', () => {
  it('同じイベントで同じ名前のチームは作れない', async () => {
    expect(
      await createTeam(
        db,
        {
          projectId: event.projectId,
          name: 'Red',
          capacity: null,
          recruiting: false,
          createdBy: 'o',
        },
        now,
      ),
    ).toBeUndefined()
  })

  it('定員ちょうどで同時に押しても、定員を超えない', async () => {
    const results = await Promise.all(['a', 'b', 'c', 'd'].map((user) => selfJoin(red.id, user)))
    expect(results.filter((r) => r.ok)).toHaveLength(2)
    expect(results.filter((r) => !r.ok).map((r) => !r.ok && r.reason)).toEqual(['full', 'full'])
    expect((await listTeams(db, event.projectId))[0]?.members).toHaveLength(2)
  })

  it('1つのイベントで1人1チーム。別のチームに入ると移る', async () => {
    await selfJoin(red.id, 'a')
    const moved = await selfJoin(blue.id, 'a')
    expect(moved).toMatchObject({ ok: true, movedFrom: red.id })
    expect((await membershipOf(db, event.projectId, 'a'))?.teamId).toBe(blue.id)
    const [redTeam, blueTeam] = await listTeams(db, event.projectId)
    expect(redTeam?.members).toHaveLength(0)
    expect(blueTeam?.members.map((m) => m.userId)).toEqual(['a'])
  })

  it('同じチームにもう一度は入らない', async () => {
    await selfJoin(red.id, 'a')
    expect(await selfJoin(red.id, 'a')).toEqual({ ok: false, reason: 'already' })
  })

  it('運営の割り振りは定員を超えても入れる', async () => {
    for (const user of ['a', 'b', 'c']) {
      await joinTeam(
        db,
        { teamId: red.id, userId: user, role: 'member', addedBy: 'o', by: 'assign', event },
        now,
      )
    }
    expect((await listTeams(db, event.projectId))[0]?.members).toHaveLength(3)
  })
})

describe('参加の受け付け', () => {
  it('2回押しても1人1行で、表示名は新しくなる', async () => {
    await registerParticipant(db, event.projectId, 'a', '古い名前', now)
    await registerParticipant(db, event.projectId, 'a', '新しい名前', now)
    expect((await listParticipants(db, event.projectId)).map((p) => p.displayName)).toEqual([
      '新しい名前',
    ])
  })

  it('参加をやめるとチームからも抜ける', async () => {
    await registerParticipant(db, event.projectId, 'a', 'A', now)
    await selfJoin(red.id, 'a')
    expect(await withdrawParticipant(db, event.projectId, 'a')).toBe(true)
    expect(await membershipOf(db, event.projectId, 'a')).toBeUndefined()
    expect(await listParticipants(db, event.projectId)).toEqual([])
  })

  it('自分のデータを消すと、参加とチームからも外れる', async () => {
    await registerParticipant(db, event.projectId, 'a', 'A', now)
    await selfJoin(red.id, 'a')
    expect((await deleteUserData(db, 'a')).events).toBe(1)
    expect(await membershipOf(db, event.projectId, 'a')).toBeUndefined()
  })
})
