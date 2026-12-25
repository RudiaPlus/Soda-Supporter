import { DiscordAPIError } from 'discord.js'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import {
  createEvent,
  createTeam,
  joinTeam,
  listParticipants,
  registerParticipant,
} from '../../src/db/events.ts'
import { addDeadline, createProject, setProjectVisibility } from '../../src/db/projects.ts'
import {
  type EventRow,
  type Project,
  projects,
  type Team,
  tasks as tasksTable,
  teamMembers,
  teams,
} from '../../src/db/schema.ts'
import { joinProject, saveSubmission } from '../../src/db/tasks.ts'
import { runChangeNotices } from '../../src/services/change-notices.ts'
import type { ChannelGateway } from '../../src/services/gateway.ts'
import type {
  ApiTaskBoard,
  ApiTaskOverview,
  ProjectDetailResponse,
} from '../../src/web/api-types.ts'
import { createWebApp } from '../../src/web/app.ts'
import type { DiscordDirectory, MemberPermissions } from '../../src/web/directory.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'
import { fakeGateway, messageText } from '../helpers/gateway.ts'

const BASE = 'http://localhost:3000'
const GUILD = '100000000000000001'
const CHANNEL = '200000000000000002'
const ME = '300000000000000003'
const FRIEND = '300000000000000004'
const OTHER = '300000000000000005'
const TEAM_CHANNEL = '200000000000000009'
const SECRET = 'x'.repeat(32)

let db: Database
let perms: { manageGuild: boolean; roleIds: string[] }
// ほかの人の権限。書かなければ perms と同じ
let others: Record<string, { manageGuild: boolean; roleIds: string[] }>
let project: Project

beforeEach(async () => {
  db = await memoryDatabase()
  perms = { manageGuild: false, roleIds: [] }
  others = {}
  const row = await createProject(
    db,
    { guildId: GUILD, channelId: CHANNEL, name: 'ゲーム', createdBy: OTHER },
    TEST_NOW,
  )
  if (!row) throw new Error('プロジェクトを作れませんでした')
  project = row
})

const directory = (): DiscordDirectory => ({
  guilds: () => [{ id: GUILD, name: 'テストサーバー', iconUrl: null }],
  teamRoles: () => [],
  teamChannels: () => [],
  roles: () => [],
  channels: () => [{ id: CHANNEL, name: 'general', kind: 'text', parentId: null, position: 0 }],
  member: async (_guildId, userId): Promise<MemberPermissions> => ({
    ...(others[userId] ?? perms),
    manageChannel: () => false,
    canPost: () => true,
    canView: () => true,
  }),
})

async function login(channels?: ChannelGateway, guideUrl?: string) {
  const web = createWebApp({
    db,
    ...(guideUrl ? { guideUrl } : {}),
    ...(channels ? { channels } : {}),
    now: () => TEST_NOW,
    baseUrl: BASE,
    directory: directory(),
    auth: {
      kind: 'preview',
      sessionSecret: SECRET,
      user: { userId: ME, username: 'わたし', avatarUrl: null, guildIds: [GUILD] },
    },
  })
  const response = await web.request('/auth/login')
  const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
  const call = (path: string, init: { method?: string; body?: unknown; origin?: string } = {}) =>
    web.request(`/api/guilds/${GUILD}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        cookie,
        origin: init.origin ?? BASE,
        'content-type': 'application/json',
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    })
  return call
}

/** 参加していなくても見られるようにする */
const open = () => setProjectVisibility(db, project.id, 'public', TEST_NOW)

const base = () => `/projects/${project.id}`

describe('提出のガイド', () => {
  it('提出したことの無い人にだけ渡し、提出すると無くなる。場所を設定していなければ渡さない', async () => {
    await open()
    const deadline = await addDeadline(
      db,
      { projectId: project.id, title: '提出', dueAt: TEST_NOW, createdBy: OTHER },
      TEST_NOW,
    )
    const read = async (response: Response | Promise<Response>) =>
      ((await (await response).json()) as ApiTaskBoard).submitGuideUrl
    expect(await read((await login())(`${base()}/members/me`, { method: 'POST' }))).toBeNull()
    const call = await login(undefined, 'https://example.com/guides')
    expect(await read(call(`${base()}/tasks`))).toBe(
      'https://example.com/guides/submit-and-review.md',
    )
    expect(
      await read(
        call(`${base()}/deadlines/${deadline.id}/submission`, {
          method: 'PUT',
          body: { url: 'https://drive.google.com/x' },
        }),
      ),
    ).toBeNull()
  })
})

describe('ふつうのプロジェクトのタスク', () => {
  it('メンバーでなければ作れず、参加すると作れる', async () => {
    await open()
    const call = await login()
    expect((await call(`${base()}/tasks`, { method: 'POST', body: { title: 'a' } })).status).toBe(
      403,
    )
    const joined = (await (
      await call(`${base()}/members/me`, { method: 'POST' })
    ).json()) as ApiTaskBoard
    expect(joined.me).toMatchObject({ member: true, leader: false, canJoin: false })
    expect(joined.members.map((m) => m.name)).toEqual(['わたし'])
    const created = (await (
      await call(`${base()}/tasks`, { method: 'POST', body: { title: '絵を描く' } })
    ).json()) as ApiTaskBoard
    expect(created.tasks.map((task) => task.title)).toEqual(['絵を描く'])
    expect(created.remaining).toEqual([{ day: '2026-11-30', remaining: 1 }])
  })

  it('説明を付けて作れ、名前を変えられる人だけが直せる。空にすると消える', async () => {
    await open()
    const call = await login()
    await call(`${base()}/members/me`, { method: 'POST' })
    const read = async (response: Response | Promise<Response>) =>
      ((await (await response).json()) as ApiTaskBoard).tasks[0]
    const create = (description: unknown) =>
      call(`${base()}/tasks`, { method: 'POST', body: { title: 'a', description } })
    expect((await create('あ'.repeat(501))).status).toBe(400)
    const made = await read(create(' 歩く\r\n止まる '))
    expect(made?.description).toBe('歩く\n止まる')
    const patch = (version: number, description: unknown) =>
      call(`${base()}/tasks/${made?.id}`, { method: 'PATCH', body: { version, description } })
    const changed = await read(patch(made?.version ?? 0, '走る'))
    expect(changed).toMatchObject({ title: 'a', description: '走る' })
    // 作った人でもリーダーでもないメンバーは直せない
    await db.update(tasksTable).set({ createdBy: OTHER })
    expect((await patch(changed?.version ?? 0, 'x')).status).toBe(403)
    await db.update(tasksTable).set({ createdBy: ME })
    expect((await read(patch(changed?.version ?? 0, null)))?.description).toBeNull()
  })

  it('割り当てはリーダーだけ。担当は完了にできる', async () => {
    await joinProject(
      db,
      { projectId: project.id, userId: ME, displayName: 'わたし', role: 'member' },
      TEST_NOW,
    )
    await joinProject(
      db,
      { projectId: project.id, userId: FRIEND, displayName: 'ともだち', role: 'member' },
      TEST_NOW,
    )
    const call = await login()
    const board = (await (
      await call(`${base()}/tasks`, { method: 'POST', body: { title: 'a' } })
    ).json()) as ApiTaskBoard
    const task = board.tasks[0]
    if (!task) throw new Error('タスクがありません')
    const assign = (version: number) =>
      call(`${base()}/tasks/${task.id}`, {
        method: 'PATCH',
        body: { version, assigneeId: FRIEND },
      })
    expect((await assign(task.version)).status).toBe(403)

    perms.manageGuild = true
    const assigned = (await (await assign(task.version)).json()) as ApiTaskBoard
    expect(assigned.tasks[0]?.assigneeId).toBe(FRIEND)
    // 古い version のままでは変えられない
    expect((await assign(task.version)).status).toBe(409)
  })

  it('メンバーでない人は担当にできない。提出は https だけ', async () => {
    perms.manageGuild = true
    await joinProject(
      db,
      { projectId: project.id, userId: ME, displayName: 'わたし', role: 'leader' },
      TEST_NOW,
    )
    const call = await login()
    expect(
      (
        await call(`${base()}/tasks`, {
          method: 'POST',
          body: { title: 'a', assigneeId: FRIEND },
        })
      ).status,
    ).toBe(400)

    const deadline = await addDeadline(
      db,
      {
        projectId: project.id,
        title: '提出',
        dueAt: new Date(TEST_NOW.getTime() + 86_400_000),
        createdBy: OTHER,
      },
      TEST_NOW,
    )
    const submit = (url: string) =>
      call(`${base()}/deadlines/${deadline.id}/submission`, { method: 'PUT', body: { url } })
    expect((await submit('http://example.com')).status).toBe(400)
    const board = (await (await submit('https://drive.google.com/x')).json()) as ApiTaskBoard
    expect(board.deadlines[0]?.submission).toMatchObject({
      url: 'https://drive.google.com/x',
      late: false,
      by: 'わたし',
    })
  })

  it('作った人も、メンバーに入るまでは提出できない。入るとリーダーになる', async () => {
    const mine = await createProject(
      db,
      { guildId: GUILD, channelId: CHANNEL, name: '自分の', createdBy: ME },
      TEST_NOW,
    )
    if (!mine) throw new Error('プロジェクトを作れませんでした')
    const deadline = await addDeadline(
      db,
      {
        projectId: mine.id,
        title: '提出',
        dueAt: new Date(TEST_NOW.getTime() + 86_400_000),
        createdBy: ME,
      },
      TEST_NOW,
    )
    const call = await login()
    const path = `/projects/${mine.id}`
    const before = (await (await call(`${path}/tasks`)).json()) as ApiTaskBoard
    expect(before.me).toMatchObject({ member: false, canJoin: true, canSubmit: false })
    const submit = () =>
      call(`${path}/deadlines/${deadline.id}/submission`, {
        method: 'PUT',
        body: { url: 'https://drive.google.com/x' },
      })
    expect((await submit()).status).toBe(403)
    const joined = (await (
      await call(`${path}/members/me`, { method: 'POST' })
    ).json()) as ApiTaskBoard
    expect(joined.me).toMatchObject({ member: true, leader: true, canSubmit: true })
    expect((await submit()).status).toBe(200)
  })

  it('タスクへの提出は、出すと完了になる。完了と一緒でなければ受け付けない', async () => {
    await joinProject(
      db,
      { projectId: project.id, userId: ME, displayName: 'わたし', role: 'member' },
      TEST_NOW,
    )
    const call = await login()
    const board = (await (
      await call(`${base()}/tasks`, { method: 'POST', body: { title: '絵を描く' } })
    ).json()) as ApiTaskBoard
    const task = board.tasks[0]
    if (!task) throw new Error('タスクがありません')
    const patch = (body: Record<string, unknown>) =>
      call(`${base()}/tasks/${task.id}`, {
        method: 'PATCH',
        body: { version: task.version, ...body },
      })
    expect((await patch({ submissionUrl: 'https://drive.google.com/a' })).status).toBe(400)
    expect((await patch({ status: 'done', submissionUrl: 'http://example.com' })).status).toBe(400)
    const done = (await (
      await patch({ status: 'done', submissionUrl: 'https://drive.google.com/a' })
    ).json()) as ApiTaskBoard
    expect(done.tasks[0]).toMatchObject({
      status: 'done',
      submissionUrl: 'https://drive.google.com/a',
    })
  })

  it('ほかのサイトからの書き換えは受け付けない', async () => {
    const call = await login()
    const response = await call(`${base()}/members/me`, {
      method: 'POST',
      origin: 'https://evil.example',
    })
    expect(response.status).toBe(403)
  })

  it('イベントにすると、タスクは運営のタスクになり、運営でない人の担当だけが外れる', async () => {
    perms.manageGuild = true
    others = { [FRIEND]: { manageGuild: false, roleIds: [] } }
    for (const [userId, displayName] of [
      [ME, 'わたし'],
      [FRIEND, 'ともだち'],
    ] as const) {
      await joinProject(
        db,
        { projectId: project.id, userId, displayName, role: 'leader' },
        TEST_NOW,
      )
    }
    const call = await login()
    const add = (title: string, assigneeId: string | null) =>
      call(`${base()}/tasks`, { method: 'POST', body: { title, assigneeId } })
    await add('運営の分', ME)
    await add('ともだちの分', FRIEND)
    const board = (await (await add('終わった分', FRIEND)).json()) as ApiTaskBoard
    const finished = board.tasks.find((task) => task.title === '終わった分')
    await call(`${base()}/tasks/${finished?.id}`, {
      method: 'PATCH',
      body: { version: finished?.version, status: 'done' },
    })

    const preview = async () => (await call(`${base()}/event-preview`)).json()
    expect(await preview()).toEqual({ tasks: 2, unassigned: 1 })
    const response = await call(`${base()}/event`, {
      method: 'POST',
      body: { joinMode: 'assign', maxTeamSize: null, organizerRoleId: null },
    })
    expect(response.status).toBe(201)

    const after = (await (await call(`${base()}/tasks`)).json()) as ApiTaskBoard
    expect(after.tasks.map((task) => [task.title, task.assigneeName])).toEqual([
      ['運営の分', 'わたし'],
      ['ともだちの分', null],
      ['終わった分', 'ともだち'],
    ])
    expect(after.members).toEqual([{ userId: ME, name: 'わたし', leader: false }])
    expect((await listParticipants(db, project.id)).map((row) => row.userId)).toEqual([ME, FRIEND])
  })

  it('イベントにしたときの数を見られるのは、イベントにできる管理者だけ', async () => {
    await open()
    const call = await login()
    expect((await call(`${base()}/event-preview`)).status).toBe(403)
  })
})

describe('イベントの運営のタスク', () => {
  const ROLE = '600000000000000001'
  beforeEach(async () => {
    await createEvent(
      db,
      {
        projectId: project.id,
        guildId: GUILD,
        joinMode: 'assign',
        maxTeamSize: null,
        organizerRoleId: ROLE,
        createdBy: OTHER,
      },
      TEST_NOW,
    )
  })

  it('運営ロールの人と管理者だけが見られる。参加者は、一覧に名前が残っていても見られない', async () => {
    await registerParticipant(db, project.id, ME, 'わたし', TEST_NOW)
    await joinProject(
      db,
      { projectId: project.id, userId: ME, displayName: 'わたし', role: 'leader' },
      TEST_NOW,
    )
    const call = await login()
    const create = () => call(`${base()}/tasks`, { method: 'POST', body: { title: '会場' } })
    expect((await call(`${base()}/tasks`)).status).toBe(403)
    expect((await create()).status).toBe(403)
    expect((await call(`${base()}/members/me`, { method: 'POST' })).status).toBe(403)

    perms.roleIds = [ROLE]
    expect((await create()).status).toBe(200)
    perms = { manageGuild: true, roleIds: [] }
    expect((await call(`${base()}/tasks`)).status).toBe(200)
  })

  it('運営は自分で入って担当になれる。リーダーは無く、締め切りへの提出もできない', async () => {
    perms.roleIds = [ROLE]
    const deadline = await addDeadline(
      db,
      { projectId: project.id, title: '提出', dueAt: TEST_NOW, createdBy: OTHER },
      TEST_NOW,
    )
    const call = await login()
    const joined = (await (
      await call(`${base()}/members/me`, { method: 'POST' })
    ).json()) as ApiTaskBoard
    expect(joined.me).toMatchObject({ canJoin: false, canLeave: true, canSubmit: false })
    const mine = await call(`${base()}/tasks`, {
      method: 'POST',
      body: { title: '会場', assigneeId: ME },
    })
    expect(mine.status).toBe(200)
    expect(
      (await call(`${base()}/members/${ME}`, { method: 'PATCH', body: { leader: true } })).status,
    ).toBe(409)
    const submitted = await call(`${base()}/deadlines/${deadline.id}/submission`, {
      method: 'PUT',
      body: { url: 'https://drive.google.com/x' },
    })
    expect(submitted.status).toBe(403)
  })

  it('一覧にいても、もう運営でない人は担当にできない', async () => {
    perms.roleIds = [ROLE]
    others = { [FRIEND]: { manageGuild: false, roleIds: [ROLE] } }
    await joinProject(
      db,
      { projectId: project.id, userId: FRIEND, displayName: 'ともだち', role: 'member' },
      TEST_NOW,
    )
    const call = await login()
    const add = () =>
      call(`${base()}/tasks`, { method: 'POST', body: { title: '会場', assigneeId: FRIEND } })
    expect((await add()).status).toBe(200)
    others = { [FRIEND]: { manageGuild: false, roleIds: [] } }
    expect((await add()).status).toBe(400)
  })
})

describe('提出の確認', () => {
  const addSubmission = async () => {
    const deadline = await addDeadline(
      db,
      { projectId: project.id, title: '中間', dueAt: TEST_NOW, createdBy: OTHER },
      TEST_NOW,
    )
    const resubmit = () =>
      saveSubmission(
        db,
        {
          projectId: project.id,
          deadlineId: deadline.id,
          teamId: null,
          url: 'https://drive.google.com/x',
          by: FRIEND,
        },
        TEST_NOW,
      )
    await resubmit()
    return { deadline, resubmit }
  }
  const join = (role: 'leader' | 'member') =>
    joinProject(db, { projectId: project.id, userId: ME, displayName: 'わたし', role }, TEST_NOW)

  it('リーダーが確認すると状態が変わり、出した人にチャンネルで知らせる', async () => {
    await join('leader')
    const { deadline, resubmit } = await addSubmission()
    const gateway = fakeGateway()
    const call = await login(gateway)
    const review = (body: unknown) =>
      call(`${base()}/deadlines/${deadline.id}/submission/review`, { method: 'PUT', body })

    const before = (await (await call(`${base()}/tasks`)).json()) as ApiTaskBoard
    expect(before.me.canReview).toBe(true)
    expect(before.deadlines[0]?.submission?.review.status).toBe('pending')
    // 直してほしいときは、何を直すのかが要る
    expect((await review({ status: 'changes' })).status).toBe(400)
    expect((await review({ status: 'changes', note: ' ' })).status).toBe(400)
    expect((await review({ status: 'changes', note: 'x'.repeat(201) })).status).toBe(400)

    const board = (await (
      await review({ status: 'changes', note: '音量を下げてください' })
    ).json()) as ApiTaskBoard
    expect(board.deadlines[0]?.submission?.review).toMatchObject({
      status: 'changes',
      note: '音量を下げてください',
      by: 'わたし',
    })
    expect(gateway.send).toHaveBeenCalledTimes(1)
    const [channelId, message] = gateway.send.mock.calls[0] ?? []
    expect(channelId).toBe(CHANNEL)
    expect(message?.allowedMentions).toEqual({ parse: [], users: [FRIEND] })
    expect(messageText(message)).toContain('音量を下げてください')

    // 出し直したら、もう一度見てもらう
    await resubmit()
    const after = (await (await call(`${base()}/tasks`)).json()) as ApiTaskBoard
    expect(after.deadlines[0]?.submission?.review).toEqual({
      status: 'pending',
      note: null,
      by: null,
      at: null,
    })
    expect((await review({ status: 'approved' })).status).toBe(200)
  })

  it('メンバーと運営は見られるが確認できない', async () => {
    await join('member')
    perms.manageGuild = true
    const { deadline } = await addSubmission()
    const call = await login()
    const board = (await (await call(`${base()}/tasks`)).json()) as ApiTaskBoard
    expect(board.me.canReview).toBe(false)
    expect(board.deadlines[0]?.submission?.url).toBe('https://drive.google.com/x')
    const response = await call(`${base()}/deadlines/${deadline.id}/submission/review`, {
      method: 'PUT',
      body: { status: 'approved' },
    })
    expect(response.status).toBe(403)
  })

  it('まだ出していなければ確認できない', async () => {
    await join('leader')
    const deadline = await addDeadline(
      db,
      { projectId: project.id, title: '中間', dueAt: TEST_NOW, createdBy: OTHER },
      TEST_NOW,
    )
    const call = await login()
    const response = await call(`${base()}/deadlines/${deadline.id}/submission/review`, {
      method: 'PUT',
      body: { status: 'approved' },
    })
    expect(response.status).toBe(404)
  })
})

describe('イベントのタスク', () => {
  let event: EventRow
  let red: Team
  let blue: Team

  beforeEach(async () => {
    event = await createEvent(
      db,
      {
        projectId: project.id,
        guildId: GUILD,
        joinMode: 'assign',
        maxTeamSize: null,
        organizerRoleId: null,
        createdBy: OTHER,
      },
      TEST_NOW,
    )
    const make = async (name: string) => {
      const team = await createTeam(
        db,
        { projectId: project.id, name, capacity: null, recruiting: false, createdBy: OTHER },
        TEST_NOW,
      )
      if (!team) throw new Error('チームを作れませんでした')
      return team
    }
    red = await make('red')
    blue = await make('blue')
    await registerParticipant(db, project.id, ME, 'わたし', TEST_NOW)
    await joinTeam(
      db,
      { teamId: red.id, userId: ME, role: 'member', addedBy: OTHER, by: 'assign', event },
      TEST_NOW,
    )
  })

  it('自分のチームだけが選べ、ほかのチームは見られない', async () => {
    const call = await login()
    const { tasks } = (await (await call(base())).json()) as ProjectDetailResponse
    expect(tasks).toEqual({
      teams: [{ id: red.id, name: 'red' }],
      own: red.id,
      canOverview: false,
    })
    expect((await call(`${base()}/tasks?team=${red.id}`)).status).toBe(200)
    expect((await call(`${base()}/tasks?team=${blue.id}`)).status).toBe(403)
    expect((await call(`${base()}/overview`)).status).toBe(403)
  })

  it('チームに入っていない人には、見られるタスクが無い。ほかのサーバーからは中身も見えない', async () => {
    await db.delete(teamMembers)
    const call = await login()
    const detail = (await (await call(base())).json()) as ProjectDetailResponse
    expect(detail.event?.name).toBe(detail.project.name)
    expect(detail.tasks).toBeNull()
    await db.update(projects).set({ guildId: '100000000000000009' })
    expect((await call(base())).status).toBe(404)
  })

  it('運営は全チームと一覧を見られるが、提出はできない', async () => {
    perms.manageGuild = true
    const call = await login()
    const { tasks } = (await (await call(base())).json()) as ProjectDetailResponse
    expect(tasks?.canOverview).toBe(true)
    expect(tasks?.teams.map((team) => team.name)).toEqual(['red', 'blue'])
    await call(`${base()}/tasks?team=${blue.id}`, { method: 'POST', body: { title: 'x' } })
    const overview = (await (await call(`${base()}/overview`)).json()) as ApiTaskOverview
    expect(overview.teams.map((team) => [team.name, team.open])).toEqual([
      ['red', 0],
      ['blue', 1],
    ])
    const board = (await (await call(`${base()}/tasks?team=${blue.id}`)).json()) as ApiTaskBoard
    expect(board.me.canSubmit).toBe(false)
    expect(board.me.canReview).toBe(false)
  })

  it('確認できるのはチームのリーダーだけ。お知らせはチームのチャンネルへ', async () => {
    await db.update(teams).set({ textChannelId: TEAM_CHANNEL }).where(eq(teams.id, red.id))
    const deadline = await addDeadline(
      db,
      { projectId: project.id, title: '中間', dueAt: TEST_NOW, createdBy: OTHER },
      TEST_NOW,
    )
    await saveSubmission(
      db,
      {
        projectId: project.id,
        deadlineId: deadline.id,
        teamId: red.id,
        url: 'https://drive.google.com/x',
        by: FRIEND,
      },
      TEST_NOW,
    )
    const gateway = fakeGateway()
    const call = await login(gateway)
    const review = () =>
      call(`${base()}/deadlines/${deadline.id}/submission/review?team=${red.id}`, {
        method: 'PUT',
        body: { status: 'approved' },
      })
    expect((await review()).status).toBe(403)

    await db
      .update(teamMembers)
      .set({ role: 'leader' })
      .where(and(eq(teamMembers.teamId, red.id), eq(teamMembers.userId, ME)))
    expect((await review()).status).toBe(200)
    expect(gateway.send.mock.calls[0]?.[0]).toBe(TEAM_CHANNEL)
  })
})

describe('ヘルプを依頼', () => {
  type Asked = { board: ApiTaskBoard; posting: string }

  async function team() {
    const event = await createEvent(
      db,
      {
        projectId: project.id,
        guildId: GUILD,
        joinMode: 'assign',
        maxTeamSize: null,
        organizerRoleId: null,
        createdBy: OTHER,
      },
      TEST_NOW,
    )
    const rows: Team[] = []
    for (const name of ['ソーダ', 'ラムネ']) {
      const row = await createTeam(
        db,
        { projectId: project.id, name, capacity: null, recruiting: false, createdBy: OTHER },
        TEST_NOW,
      )
      if (!row) throw new Error('チームを作れませんでした')
      rows.push(row)
    }
    const [mine, theirs] = rows as [Team, Team]
    await db.update(teams).set({ textChannelId: TEAM_CHANNEL }).where(eq(teams.id, mine.id))
    await registerParticipant(db, project.id, ME, 'わたし', TEST_NOW)
    await joinTeam(
      db,
      { teamId: mine.id, userId: ME, role: 'member', addedBy: OTHER, by: 'assign', event },
      TEST_NOW,
    )
    return { mine, theirs }
  }

  it('依頼するとチームのチャンネルに投稿し、解決すると投稿を描き直す。全チームの表には未解決の件数が出る', async () => {
    const { mine } = await team()
    const gateway = fakeGateway()
    const call = await login(gateway)
    const body = { content: ' 動かない ', taskId: null }
    const asked = (await (
      await call(`${base()}/help?team=${mine.id}`, { method: 'POST', body })
    ).json()) as Asked
    expect(asked.posting).toBe('posted')
    expect(gateway.send.mock.calls[0]?.[0]).toBe(TEAM_CHANNEL)
    const [help] = asked.board.help
    expect(help).toMatchObject({
      content: '動かない',
      by: 'わたし',
      url: `https://discord.com/channels/${GUILD}/${TEAM_CHANNEL}/posted-1`,
    })

    perms = { manageGuild: true, roleIds: [] }
    const overview = async () =>
      ((await (await call(`${base()}/overview`)).json()) as ApiTaskOverview).teams.map(
        (row) => row.help,
      )
    expect(await overview()).toEqual([1, 0])

    const resolved = await call(`${base()}/help/${help?.id}/resolve?team=${mine.id}`, {
      method: 'POST',
    })
    expect(((await resolved.json()) as ApiTaskBoard).help).toEqual([])
    expect(messageText(gateway.edit.mock.calls.at(-1)?.[2])).toContain('解決済みにしました')
    expect(await overview()).toEqual([0, 0])
    // もう一度送っても、したいことは済んでいるのでエラーにしない
    const again = await call(`${base()}/help/${help?.id}/resolve?team=${mine.id}`, {
      method: 'POST',
    })
    expect(again.status).toBe(200)
  })

  it('投稿できなくても保存し、理由を返す。元の投稿が消えていても解決済みにできる', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { mine } = await team()
    const gateway = fakeGateway()
    const call = await login(gateway)
    const ask = async (content: string) =>
      (await (
        await call(`${base()}/help?team=${mine.id}`, { method: 'POST', body: { content } })
      ).json()) as Asked
    gateway.send.mockRejectedValueOnce(
      new DiscordAPIError(
        { code: 50013, message: 'Missing Permissions' },
        50013,
        403,
        'POST',
        `https://discord.com/api/v10/channels/${TEAM_CHANNEL}/messages`,
        {},
      ),
    )
    const first = await ask('1つめ')
    expect(first.posting).toBe('no-permission')
    expect(first.board.help[0]).toMatchObject({ content: '1つめ', url: null })

    const second = await ask('2つめ')
    gateway.edit.mockRejectedValue(new Error('消されている'))
    const id = second.board.help[1]?.id
    const response = await call(`${base()}/help/${id}/resolve?team=${mine.id}`, { method: 'POST' })
    expect(response.status).toBe(200)
    expect(((await response.json()) as ApiTaskBoard).help.map((row) => row.content)).toEqual([
      '1つめ',
    ])
    log.mockRestore()
  })

  it('同じタスクの2つめは 409。タスクを完了にすると依頼も解決済みになる', async () => {
    const { mine } = await team()
    const call = await login(fakeGateway())
    const created = (await (
      await call(`${base()}/tasks?team=${mine.id}`, { method: 'POST', body: { title: '歩き' } })
    ).json()) as ApiTaskBoard
    const task = created.tasks[0]
    const ask = () =>
      call(`${base()}/help?team=${mine.id}`, {
        method: 'POST',
        body: { content: '助けて', taskId: task?.id },
      })
    expect((await ask()).status).toBe(200)
    expect((await ask()).status).toBe(409)
    const done = (await (
      await call(`${base()}/tasks/${task?.id}?team=${mine.id}`, {
        method: 'PATCH',
        body: { version: task?.version, status: 'done' },
      })
    ).json()) as ApiTaskBoard
    expect(done.help).toEqual([])
    expect((await ask()).status).toBe(409)
  })

  it('入っていないチームには依頼も解決もできず、運営は依頼だけできない。長すぎる内容は 400', async () => {
    const { mine, theirs } = await team()
    const call = await login(fakeGateway())
    const ask = (teamId: number, content: string, taskId: number | null = null) =>
      call(`${base()}/help?team=${teamId}`, { method: 'POST', body: { content, taskId } })
    expect((await ask(theirs.id, 'x')).status).toBe(403)
    expect((await ask(mine.id, 'あ'.repeat(301))).status).toBe(400)
    expect((await ask(mine.id, ' ')).status).toBe(400)
    expect((await ask(mine.id, 'x', 9999)).status).toBe(404)
    const { board } = (await (await ask(mine.id, 'あ'.repeat(300))).json()) as Asked
    // ほかのチームの番号で、よそのチームの依頼は触れない
    perms = { manageGuild: true, roleIds: [] }
    expect((await ask(theirs.id, 'x')).status).toBe(403)
    const wrong = await call(`${base()}/help/${board.help[0]?.id}/resolve?team=${theirs.id}`, {
      method: 'POST',
    })
    expect(wrong.status).toBe(404)
  })
})

describe('変更のお知らせ', () => {
  it('担当を決めたときと提出したときに届き、作成・完了だけでは届かない', async () => {
    const gateway = fakeGateway()
    const run = () =>
      runChangeNotices(
        db,
        new Date(TEST_NOW.getTime() + 3 * 60_000),
        gateway,
        (guildId, channelId) => ({ guildId, channelId, categoryId: null }),
      )
    await joinProject(
      db,
      { projectId: project.id, userId: ME, displayName: 'わたし', role: 'leader' },
      TEST_NOW,
    )
    await joinProject(
      db,
      { projectId: project.id, userId: FRIEND, displayName: '友だち', role: 'member' },
      TEST_NOW,
    )
    const deadline = await addDeadline(
      db,
      {
        projectId: project.id,
        title: '体験版',
        dueAt: new Date(TEST_NOW.getTime() + 86_400_000),
        createdBy: OTHER,
      },
      TEST_NOW,
    )
    const call = await login()
    const board = (await (
      await call(`${base()}/tasks`, { method: 'POST', body: { title: '絵を描く' } })
    ).json()) as ApiTaskBoard
    const task = board.tasks[0]
    if (!task) throw new Error('タスクがありません')
    expect(await run()).toBe(0)

    const patch = (body: object) => call(`${base()}/tasks/${task.id}`, { method: 'PATCH', body })
    expect((await patch({ assigneeId: FRIEND, version: task.version })).status).toBe(200)
    expect(await run()).toBe(1)
    expect(gateway.send.mock.lastCall?.[0]).toBe(CHANNEL)
    expect(gateway.send.mock.lastCall?.[1].allowedMentions.users).toEqual([FRIEND])

    expect((await patch({ status: 'done', version: task.version + 1 })).status).toBe(200)
    expect(await run()).toBe(0)

    await call(`${base()}/deadlines/${deadline.id}/submission`, {
      method: 'PUT',
      body: { url: 'https://drive.google.com/x' },
    })
    expect(await run()).toBe(1)
    expect(messageText(gateway.send.mock.lastCall?.[1])).toContain('提出：**体験版**')
  })
})
