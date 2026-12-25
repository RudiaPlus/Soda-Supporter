import { beforeEach, describe, expect, it } from 'vitest'
import type { Viewer } from '../../src/core/events.ts'
import { summarizeMember } from '../../src/core/member-summary.ts'
import type { Database } from '../../src/db/client.ts'
import { createEvent, createTeam, joinTeam, registerParticipant } from '../../src/db/events.ts'
import { loadMemberSummaryInput } from '../../src/db/member-summary.ts'
import { loadProjectList, setFavorite } from '../../src/db/project-list.ts'
import {
  addDeadline,
  closeDeadline,
  createProject,
  deleteProject,
  endProject,
  setProjectVisibility,
} from '../../src/db/projects.ts'
import { projectFavorites } from '../../src/db/schema.ts'
import { joinProject, saveSubmission } from '../../src/db/tasks.ts'
import { buildProjectList } from '../../src/web/project-list-view.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'

const GUILD = '100000000000000001'
const ME = '300000000000000003'
const OTHER = '300000000000000005'
const ROLE = '600000000000000001'
const days = (n: number) => new Date(TEST_NOW.getTime() + n * 86_400_000)

let db: Database
beforeEach(async () => {
  db = await memoryDatabase()
})

const list = async (viewer: Viewer = { manageGuild: false, roleIds: [] }) =>
  buildProjectList(
    await loadProjectList(db, GUILD, { ...viewer, userId: ME }),
    ME,
    viewer,
    TEST_NOW,
  )

async function project(name: string, guildId = GUILD) {
  const row = await createProject(
    db,
    { guildId, channelId: '200000000000000002', name, createdBy: OTHER },
    TEST_NOW,
  )
  if (!row) throw new Error('作れませんでした')
  // 参加していないものも並べて見比べるため、公開にしておく
  await setProjectVisibility(db, row.id, 'public', TEST_NOW)
  return row.id
}

const deadline = (projectId: number, due: number) =>
  addDeadline(db, { projectId, title: '提出', dueAt: days(due), createdBy: OTHER }, TEST_NOW)

const rules = {
  joinMode: 'assign' as const,
  maxTeamSize: null,
  registrationOpen: true,
  formationLocked: false,
  organizerRoleId: ROLE,
}

async function event(name: string) {
  const id = await project(name)
  await createEvent(
    db,
    {
      projectId: id,
      guildId: GUILD,
      joinMode: rules.joinMode,
      maxTeamSize: null,
      organizerRoleId: ROLE,
      createdBy: OTHER,
    },
    TEST_NOW,
  )
  return id
}

const join = (projectId: number, role: 'leader' | 'member') =>
  joinProject(db, { projectId, userId: ME, displayName: 'わたし', role }, TEST_NOW)

const submit = async (projectId: number, teamId: number | null) =>
  saveSubmission(
    db,
    {
      projectId,
      deadlineId: (await deadline(projectId, 3)).id,
      teamId,
      url: 'https://example.com/',
      by: OTHER,
    },
    TEST_NOW,
  )

describe('一覧の API', () => {
  it('メンバーのみのものは、参加するまで出ない', async () => {
    const id = await project('ひみつ')
    await setProjectVisibility(db, id, 'members', TEST_NOW)
    expect((await list()).projects).toEqual([])
    expect((await list({ manageGuild: true, roleIds: [] })).projects).toHaveLength(1)
    await join(id, 'member')
    expect((await list()).projects.map((row) => row.name)).toEqual(['ひみつ'])
  })

  it('次の締め切りには、先のものがあれば過ぎたものを入れず、完了したものは数えない', async () => {
    const later = await project('来週')
    await deadline(later, 7)
    const tomorrow = await project('もうすぐ')
    await deadline(tomorrow, -1)
    await closeDeadline(db, (await deadline(tomorrow, 0.1)).id, 'done', OTHER, TEST_NOW)
    await deadline(tomorrow, 0.5)
    const ended = await project('終わり')
    await deadline(ended, 0.2)
    await endProject(db, ended, TEST_NOW)
    await deadline(await event('ジャム'), 3)
    const late = await project('過ぎただけ')
    await deadline(late, -9)
    await deadline(late, -2)
    await project('締め切りなし')
    await project('ほかのサーバー', '100000000000000009')

    const body = await list()
    const rows = new Map(body.projects.map((row) => [row.name, [row.isEvent, row.next]]))
    expect(Object.fromEntries(rows)).toEqual({
      もうすぐ: [false, { dueAt: days(0.5).toISOString(), urgency: 'soon' }],
      ジャム: [true, { dueAt: days(3).toISOString(), urgency: 'calm' }],
      来週: [false, { dueAt: days(7).toISOString(), urgency: 'calm' }],
      終わり: [false, null],
      過ぎただけ: [false, { dueAt: days(-2).toISOString(), urgency: 'overdue' }],
      締め切りなし: [false, null],
    })
  })

  it('入っているのは、メンバー・参加者・いまも運営の人', async () => {
    await join(await project('メンバー'), 'member')
    await project('関係なし')
    await registerParticipant(db, await event('参加'), ME, 'わたし', TEST_NOW)
    await join(await event('運営'), 'member')
    const joined = async (viewer?: Viewer) => {
      const { projects } = await list(viewer)
      return projects
        .filter((row) => row.joined)
        .map((row) => row.name)
        .sort()
    }
    expect(await joined()).toEqual(['メンバー', '参加'].sort())
    expect(await joined({ manageGuild: false, roleIds: [ROLE] })).toEqual(
      ['メンバー', '参加', '運営'].sort(),
    )
  })

  it('確認待ちは、リーダーには自分の分だけ、運営には全チームの分を知らせる', async () => {
    const plain = await project('メンバー')
    await join(plain, 'member')
    await submit(plain, null)
    expect(await list()).toMatchObject({ canReview: false, projects: [{ toReview: 0 }] })

    const jam = await event('ジャム')
    const team = async (name: string) => {
      const row = await createTeam(
        db,
        { projectId: jam, name, capacity: null, recruiting: false, createdBy: OTHER },
        TEST_NOW,
      )
      if (!row) throw new Error('作れませんでした')
      return row.id
    }
    const [mine, theirs] = [await team('わたしの'), await team('となりの')]
    await registerParticipant(db, jam, ME, 'わたし', TEST_NOW)
    await joinTeam(
      db,
      { teamId: mine, userId: ME, role: 'leader', addedBy: OTHER, by: 'assign', event: rules },
      TEST_NOW,
    )
    const jamOf = async (viewer?: Viewer) =>
      (await list(viewer)).projects.find((row) => row.id === jam)
    await submit(jam, theirs)
    expect((await list()).canReview).toBe(true)
    expect((await jamOf())?.toReview).toBe(0)
    expect((await jamOf({ manageGuild: true, roleIds: [] }))?.toReview).toBe(1)
    await submit(jam, mine)
    expect((await jamOf())?.toReview).toBe(1)
    expect((await jamOf({ manageGuild: true, roleIds: [] }))?.toReview).toBe(2)

    // リーダーの分は、ホームの「確認待ちの提出物」と同じ数になる
    const home = summarizeMember(await loadMemberSummaryInput(db, ME, [GUILD]), TEST_NOW)
    const listed = (await list()).projects.reduce((sum, row) => sum + row.toReview, 0)
    expect(home.reviews).toHaveLength(listed)
  })

  it('お気に入りは本人の分だけ。プロジェクトを削除すると一緒に消える', async () => {
    const mine = await project('わたしの')
    const theirs = await project('ほかの人の')
    await setFavorite(db, { userId: ME, projectId: mine }, true, TEST_NOW)
    // 続けて付けても増えない
    await setFavorite(db, { userId: ME, projectId: mine }, true, TEST_NOW)
    await setFavorite(db, { userId: OTHER, projectId: theirs }, true, TEST_NOW)
    const favorites = async () =>
      (await list()).projects.filter((row) => row.favorite).map((row) => row.name)
    expect(await favorites()).toEqual(['わたしの'])
    await setFavorite(db, { userId: ME, projectId: mine }, false, TEST_NOW)
    expect(await favorites()).toEqual([])
    await deleteProject(db, theirs)
    expect(await db.select().from(projectFavorites)).toEqual([])
  })
})
