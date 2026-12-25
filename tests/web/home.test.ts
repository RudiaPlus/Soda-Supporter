import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import { createEvent, createTeam, joinTeam, registerParticipant } from '../../src/db/events.ts'
import { addDeadline, createProject, endProject } from '../../src/db/projects.ts'
import { createTask, joinProject, saveSubmission } from '../../src/db/tasks.ts'
import type { ApiDigest, HomeResponse, MenuResponse } from '../../src/web/api-types.ts'
import { createWebApp } from '../../src/web/app.ts'
import type { DiscordDirectory, MemberPermissions } from '../../src/web/directory.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'

const BASE = 'http://localhost:3000'
const GUILD = '100000000000000001'
const ELSEWHERE = '100000000000000009'
const CHANNEL = '200000000000000002'
const ME = '300000000000000003'
const OTHER = '300000000000000005'
const SECRET = 'x'.repeat(32)
const hours = (n: number) => new Date(TEST_NOW.getTime() + n * 60 * 60_000)

let db: Database
let perms: { manageGuild: boolean; channels: string[] }

beforeEach(async () => {
  db = await memoryDatabase()
  perms = { manageGuild: false, channels: [] }
})

const directory = (): DiscordDirectory => ({
  guilds: () => [
    { id: GUILD, name: 'テストサーバー', iconUrl: null },
    { id: ELSEWHERE, name: 'ほかのサーバー', iconUrl: null },
  ],
  teamRoles: () => [],
  teamChannels: () => [],
  roles: () => [],
  channels: () => [{ id: CHANNEL, name: 'general', kind: 'text', parentId: null, position: 0 }],
  member: async (): Promise<MemberPermissions> => ({
    manageGuild: perms.manageGuild,
    roleIds: [],
    manageChannel: (id) => perms.channels.includes(id),
    canPost: () => true,
    canView: () => true,
  }),
})

async function login() {
  const web = createWebApp({
    db,
    now: () => TEST_NOW,
    baseUrl: BASE,
    directory: directory(),
    auth: {
      kind: 'preview',
      sessionSecret: SECRET,
      user: { userId: ME, username: 'わたし', avatarUrl: null, guildIds: [GUILD, ELSEWHERE] },
    },
  })
  const response = await web.request('/auth/login')
  const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
  const call = async <T>(path: string) => {
    const res = await web.request(`/api/guilds/${GUILD}${path}`, { headers: { cookie } })
    return { status: res.status, body: (await res.json()) as T }
  }
  // 毎日のまとめは1人1つの設定なので、サーバーの下ではなく /api/me に置いている
  const putDigest = async (body: unknown) => {
    const res = await web.request('/api/me/digest', {
      method: 'PUT',
      headers: { cookie, origin: BASE, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    return { status: res.status, body: (await res.json()) as ApiDigest }
  }
  return Object.assign(call, { putDigest })
}

async function project(name: string, guildId = GUILD) {
  const row = await createProject(
    db,
    { guildId, channelId: CHANNEL, name, createdBy: OTHER },
    TEST_NOW,
  )
  if (!row) throw new Error('プロジェクトを作れませんでした')
  return row
}

const newTask = (projectId: number, title: string, extra: object = {}) =>
  createTask(
    db,
    {
      projectId,
      guildId: GUILD,
      teamId: null,
      deadlineId: null,
      title,
      assigneeId: ME,
      createdBy: OTHER,
      ...extra,
    },
    TEST_NOW,
  )

describe('ホーム', () => {
  it('運営のタスクは、いま運営の人にだけ出す', async () => {
    const jam = await project('ジャム')
    await createEvent(
      db,
      {
        projectId: jam.id,
        guildId: GUILD,
        joinMode: 'assign',
        maxTeamSize: null,
        organizerRoleId: null,
        createdBy: OTHER,
      },
      TEST_NOW,
    )
    await joinProject(
      db,
      { projectId: jam.id, userId: ME, displayName: 'わたし', role: 'member' },
      TEST_NOW,
    )
    await newTask(jam.id, '会場を押さえる')
    const call = await login()
    expect((await call<HomeResponse>('/home')).body).toMatchObject({ tasks: [], places: [] })
    perms.manageGuild = true
    const { body } = await call<HomeResponse>('/home')
    expect(body.tasks).toMatchObject([{ title: '会場を押さえる', place: { organizer: true } }])
    expect(body.places).toHaveLength(1)
  })

  it('このサーバーの、自分が担当の未完了タスクと入っている場所だけを返す', async () => {
    const game = await project('ゲーム')
    await joinProject(
      db,
      { projectId: game.id, userId: ME, displayName: 'わたし', role: 'member' },
      TEST_NOW,
    )
    const alpha = await addDeadline(
      db,
      { projectId: game.id, title: 'α版', dueAt: hours(30), createdBy: OTHER },
      TEST_NOW,
    )
    await newTask(game.id, '絵を描く', { deadlineId: alpha.id })
    await newTask(game.id, '人の分', { assigneeId: OTHER })

    // ほかのサーバーのものは出さない
    const away = await project('よそ', ELSEWHERE)
    await joinProject(
      db,
      { projectId: away.id, userId: ME, displayName: 'わたし', role: 'member' },
      TEST_NOW,
    )
    // 終わったプロジェクトのものは出さない
    const old = await project('むかし')
    await joinProject(
      db,
      { projectId: old.id, userId: ME, displayName: 'わたし', role: 'member' },
      TEST_NOW,
    )
    await newTask(old.id, '昔のタスク')
    await endProject(db, old.id, TEST_NOW)

    const call = await login()
    const { status, body } = await call<HomeResponse>('/home')
    expect(status).toBe(200)
    expect(body.tasks.map((task) => [task.title, task.deadline?.title])).toEqual([
      ['絵を描く', 'α版'],
    ])
    expect(body.places.map((place) => place.projectName)).toEqual(['ゲーム'])
    // 登録したばかりなので、残りは 100%
    expect(body.deadlines).toMatchObject([
      { title: 'α版', urgency: 'calm', submitted: null, percent: 100, bubbles: 10 },
    ])
    expect(body.nextDeadlineId).toBe(alpha.id)
  })

  it('イベントは自分のチームと、そのチームの提出の様子を出す', async () => {
    const jam = await project('ジャム')
    const event = await createEvent(
      db,
      {
        projectId: jam.id,
        guildId: GUILD,
        joinMode: 'assign',
        maxTeamSize: null,
        organizerRoleId: null,
        createdBy: OTHER,
      },
      TEST_NOW,
    )
    const team = await createTeam(
      db,
      { projectId: jam.id, name: 'ソーダ', capacity: null, recruiting: false, createdBy: OTHER },
      TEST_NOW,
    )
    if (!team) throw new Error('チームを作れませんでした')
    await registerParticipant(db, jam.id, ME, 'わたし', TEST_NOW)
    await joinTeam(
      db,
      { teamId: team.id, userId: ME, role: 'leader', addedBy: OTHER, by: 'assign', event },
      TEST_NOW,
    )
    const deadline = await addDeadline(
      db,
      { projectId: jam.id, title: '提出', dueAt: hours(5), createdBy: OTHER },
      TEST_NOW,
    )
    await saveSubmission(
      db,
      {
        projectId: jam.id,
        deadlineId: deadline.id,
        teamId: team.id,
        url: 'https://example.com/a',
        by: ME,
      },
      TEST_NOW,
    )

    const call = await login()
    const { body } = await call<HomeResponse>('/home')
    expect(body.places).toEqual([
      {
        projectId: jam.id,
        projectName: 'ジャム',
        isEvent: true,
        teamId: team.id,
        teamName: 'ソーダ',
        leader: true,
        organizer: false,
      },
    ])
    expect(body.deadlines).toMatchObject([{ title: '提出', urgency: 'soon', submitted: true }])
    // もう提出していて、自分のタスクも無い
    expect(body.nextDeadlineId).toBeNull()
  })
})

describe('毎日のまとめの設定', () => {
  it('ガイドの場所を設定していなければ、メニューにガイドを渡さない', async () => {
    expect((await (await login())<MenuResponse>('/menu')).body.guideUrl).toBeNull()
  })

  it('まだ設定していなければ、オフ・9時・このサーバーのタイムゾーン', async () => {
    const call = await login()
    const { body } = await call<MenuResponse>('/menu')
    expect(body.digest).toEqual({
      enabled: false,
      hour: 9,
      timeZone: 'Asia/Tokyo',
      dmFailed: false,
    })
  })

  it('保存すると、どのサーバーのメニューにも同じ設定が出る', async () => {
    const call = await login()
    const saved = await call.putDigest({ enabled: true, hour: 18, timeZone: 'Europe/London' })
    expect(saved).toEqual({
      status: 200,
      body: { enabled: true, hour: 18, timeZone: 'Europe/London', dmFailed: false },
    })
    expect((await call<MenuResponse>('/menu')).body.digest).toMatchObject({
      enabled: true,
      hour: 18,
      timeZone: 'Europe/London',
    })
  })

  it('時刻やタイムゾーンがおかしければ 400', async () => {
    const call = await login()
    for (const body of [
      { enabled: true, hour: 24, timeZone: 'Asia/Tokyo' },
      { enabled: true, hour: 9.5, timeZone: 'Asia/Tokyo' },
      { enabled: 'yes', hour: 9, timeZone: 'Asia/Tokyo' },
      { enabled: true, hour: 9, timeZone: 'Mars/Base' },
      null,
    ]) {
      expect((await call.putDigest(body)).status).toBe(400)
    }
  })
})

describe('メニュー', () => {
  it('サーバーの設定は、変えられるものがある人にだけ出す', async () => {
    const seen = async () => (await (await login())<MenuResponse>('/menu')).body.canConfigure
    expect(await seen()).toBe(false)
    perms.channels = [CHANNEL]
    expect(await seen()).toBe(true)
    perms = { manageGuild: true, channels: [] }
    expect(await seen()).toBe(true)
  })

  it('報告用の情報に、人や場所の分かるものを入れない', async () => {
    const { body } = await (await login())<MenuResponse>('/menu')
    expect(body.report).toMatchObject({ off: [], webAvailable: true, timeZone: 'Asia/Tokyo' })
    const text = JSON.stringify(body.report)
    for (const secret of [ME, 'わたし', GUILD, 'テストサーバー', CHANNEL, BASE]) {
      expect(text).not.toContain(secret)
    }
  })
})
