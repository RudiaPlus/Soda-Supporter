import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import { createEvent, createTeam } from '../../src/db/events.ts'
import { createHelpRequest } from '../../src/db/help-requests.ts'
import { addDeadline, createProject } from '../../src/db/projects.ts'
import {
  deadlines,
  events,
  helpRequests,
  projectFavorites,
  projectMembers,
  projects,
  submissions,
  tasks,
  teamMembers,
  teams,
} from '../../src/db/schema.ts'
import { createTask, joinProject } from '../../src/db/tasks.ts'
import { submitWork } from '../../src/services/change-notices.ts'
import { createWebApp } from '../../src/web/app.ts'
import type { MemberPermissions } from '../../src/web/directory.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'

// ほかのサーバーのものを、URL を直に打っても見たり変えたりできないこと
// 道は1つずつ書き並べず、実際に登録されているものから作る。足した道を書き忘れても、ここで確かめられるため

const BASE = 'http://localhost:3000'
const MINE = '100000000000000001'
const THEIRS = '100000000000000009'
const CHANNEL = '200000000000000002'
const ME = '300000000000000003'
const OWNER = '400000000000000004'
const HIDDEN = 'よそのサーバー'

type Ids = {
  project: number
  event: number
  team: number
  task: number
  deadline: number
  help: number
}

let db: Database
let theirs: Ids
let mine: Ids

/** ふつうのプロジェクトとイベントを1つずつ、中身を付けて作る */
async function seed(guildId: string, label: string, joined = guildId === MINE): Promise<Ids> {
  const make = async (name: string) => {
    const row = await createProject(
      db,
      { guildId, channelId: CHANNEL, name: `${label} ${name}`, createdBy: OWNER },
      TEST_NOW,
    )
    if (!row) throw new Error('プロジェクトを作れませんでした')
    return row
  }
  const project = await make('制作')
  const jam = await make('ジャム')
  await createEvent(
    db,
    {
      projectId: jam.id,
      guildId,
      joinMode: 'both',
      maxTeamSize: null,
      organizerRoleId: null,
      createdBy: OWNER,
    },
    TEST_NOW,
  )
  const team = await createTeam(
    db,
    {
      projectId: jam.id,
      name: `${label} 班`,
      capacity: null,
      recruiting: true,
      createdBy: OWNER,
    },
    TEST_NOW,
  )
  if (!team) throw new Error('チームを作れませんでした')
  const deadline = await addDeadline(
    db,
    {
      projectId: project.id,
      title: `${label} 締め切り`,
      description: null,
      dueAt: new Date(TEST_NOW.getTime() + 86_400_000),
      createdBy: OWNER,
    },
    TEST_NOW,
  )
  // 提出の確認は、提出が無いだけでも 404 になる。サーバーの確かめで止まったと分かるように、出しておく
  await submitWork(
    db,
    { project, deadlineId: deadline.id, teamId: null, url: 'https://example.com/', by: OWNER },
    TEST_NOW,
  )
  // 自分のほうではリーダーにして、入っていないことが理由で先に断られないようにする
  if (joined) {
    await joinProject(
      db,
      { projectId: project.id, userId: ME, displayName: 'わたし', role: 'leader' },
      TEST_NOW,
    )
  }
  const task = await createTask(
    db,
    {
      projectId: project.id,
      guildId,
      teamId: null,
      deadlineId: deadline.id,
      title: `${label} タスク`,
      description: null,
      assigneeId: null,
      createdBy: OWNER,
    },
    TEST_NOW,
  )
  const { request } = await createHelpRequest(
    db,
    {
      projectId: project.id,
      guildId,
      teamId: null,
      taskId: null,
      content: `${label} 相談`,
      createdBy: OWNER,
    },
    TEST_NOW,
  )
  return {
    project: project.id,
    event: jam.id,
    team: team.id,
    task: task.id,
    deadline: deadline.id,
    help: request.id,
  }
}

/** member: よそのサーバーにいまもいるか。listed: ログインしたときにいたか */
function site({
  member,
  listed,
  manageGuild = true,
}: {
  member: boolean
  listed: boolean
  manageGuild?: boolean
}) {
  // 自分のサーバーでは何でもできる人にして、権限の不足ではなくサーバーの違いで止まることを見る
  const permissions: MemberPermissions = {
    manageGuild,
    roleIds: [],
    manageChannel: () => true,
    canPost: () => true,
    canView: () => true,
  }
  return createWebApp({
    db,
    now: () => TEST_NOW,
    baseUrl: BASE,
    directory: {
      guilds: () => [MINE, THEIRS].map((id) => ({ id, name: id, iconUrl: null })),
      channels: () => [{ id: CHANNEL, name: 'general', kind: 'text', parentId: null, position: 0 }],
      roles: () => [],
      teamRoles: () => [],
      teamChannels: () => [],
      member: async (guildId) => (guildId === MINE || member ? permissions : undefined),
    },
    auth: {
      kind: 'preview',
      sessionSecret: 'x'.repeat(32),
      user: {
        userId: ME,
        username: 'わたし',
        avatarUrl: null,
        guildIds: listed ? [MINE, THEIRS] : [MINE],
      },
    },
  })
}

type Site = ReturnType<typeof site>

// use('*') などの下準備は、道ではないので除く
const routesOf = (web: Site) => [
  ...new Map(
    web.routes
      .filter((route) => route.method !== 'ALL' && route.path.startsWith('/api/'))
      .map((route) => [`${route.method} ${route.path}`, route]),
  ).values(),
]

const guildRoutes = (web: Site) =>
  routesOf(web).filter((route) => route.path.startsWith('/api/guilds/:guildId'))

function fill(path: string, guildId: string, projectId: number, ids: Ids) {
  return path
    .replace(':guildId', guildId)
    .replace(':projectId', String(projectId))
    .replace(':teamId', String(ids.team))
    .replace(':taskId', String(ids.task))
    .replace(':deadlineId', String(ids.deadline))
    .replace(':helpId', String(ids.help))
    .replace(':userId', OWNER)
}

// どの道でも読める項目を1つにまとめたもの。形の間違いで先に断られると、サーバーの確かめを見られないため
const body = (ids: Ids) => ({
  name: '書き換え',
  title: '書き換え',
  description: '書き換え',
  content: '書き換え',
  dueAt: new Date(TEST_NOW.getTime() + 2 * 86_400_000).toISOString(),
  channelId: CHANNEL,
  isEvent: false,
  joinMode: 'both',
  registrationOpen: false,
  status: 'done',
  version: 0,
  url: 'https://example.com/',
  leader: true,
  timeZone: 'Asia/Tokyo',
  favorite: true,
  role: 'leader',
  teamId: ids.team,
  taskId: ids.task,
  deadlineId: ids.deadline,
})

async function cookieOf(web: Site) {
  return (await web.request('/auth/login')).headers.get('set-cookie')?.split(';')[0] ?? ''
}

const send = (web: Site, method: string, path: string, cookie: string, ids: Ids) =>
  web.request(path, {
    method,
    headers: { cookie, origin: BASE, 'content-type': 'application/json' },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body(ids)) }),
  })

const everything = async () =>
  JSON.stringify(
    await Promise.all(
      [
        projects,
        events,
        teams,
        teamMembers,
        deadlines,
        tasks,
        submissions,
        helpRequests,
        projectMembers,
        projectFavorites,
      ].map((table) => db.select().from(table)),
    ),
  )

beforeEach(async () => {
  db = await memoryDatabase()
  theirs = await seed(THEIRS, HIDDEN)
  mine = await seed(MINE, '自分のサーバー')
})

describe('ほかのサーバーのもの', () => {
  it('ログインしていなければ、どの API も 401', async () => {
    const web = site({ member: false, listed: false })
    const routes = routesOf(web)
    expect(routes.length).toBeGreaterThan(30)
    for (const route of routes) {
      const path = fill(route.path, MINE, mine.project, mine)
      const response = await send(web, route.method, path, '', mine)
      expect(response.status, `${route.method} ${route.path}`).toBe(401)
    }
  })

  it.each([
    ['ログインしたときからいない', { member: true, listed: false }],
    ['ログインしたあとに外された', { member: false, listed: true }],
  ])('%sサーバーの ID を打っても 404 で、何も変わらない', async (_label, state) => {
    const web = site(state)
    const cookie = await cookieOf(web)
    const before = await everything()
    for (const route of guildRoutes(web)) {
      for (const projectId of [theirs.project, theirs.event]) {
        const path = fill(route.path, THEIRS, projectId, theirs)
        const response = await send(web, route.method, path, cookie, theirs)
        expect(response.status, `${route.method} ${route.path}`).toBe(404)
      }
    }
    expect(await everything()).toBe(before)
  })

  it('自分のサーバーの URL に、よそのプロジェクトの ID を入れても 404 で、何も変わらない', async () => {
    const web = site({ member: false, listed: false })
    const cookie = await cookieOf(web)
    const before = await everything()
    for (const route of guildRoutes(web).filter((r) => r.path.includes(':projectId'))) {
      for (const projectId of [theirs.project, theirs.event]) {
        const path = fill(route.path, MINE, projectId, theirs)
        const response = await send(web, route.method, path, cookie, theirs)
        expect(response.status, `${route.method} ${route.path}`).toBe(404)
      }
    }
    expect(await everything()).toBe(before)
  })

  it('自分のプロジェクトの URL に、よそのタスクやチームの ID を入れても、よそのものは変わらない', async () => {
    const web = site({ member: false, listed: false })
    const cookie = await cookieOf(web)
    // よそのものだけを取り出す。自分のほうは、道によっては正しく変わるため
    const others = async () => ({
      teams: (await db.select().from(teams)).filter((row) => row.id === theirs.team),
      tasks: (await db.select().from(tasks)).filter((row) => row.id === theirs.task),
      deadlines: (await db.select().from(deadlines)).filter((row) => row.id === theirs.deadline),
      help: (await db.select().from(helpRequests)).filter((row) => row.id === theirs.help),
      members: (await db.select().from(teamMembers)).filter((row) => row.teamId === theirs.team),
      submissions: (await db.select().from(submissions)).filter(
        (row) => row.deadlineId === theirs.deadline,
      ),
    })
    const before = await others()
    const child = /:(teamId|taskId|deadlineId|helpId)/
    // 形の間違いや、ほかの項目のせいで先に断られないように、その道の項目だけを送る
    const bodyFor = (path: string): unknown => {
      if (path.endsWith('/tasks/:taskId')) return { title: '書き換え', version: 0 }
      if (path.endsWith('/submission/review')) return { status: 'approved' }
      if (path.endsWith('/members/:userId')) return { teamId: theirs.team, leader: true }
      return body(theirs)
    }
    // 本文でよそのものを指す道。タスクの作成は締め切り、ヘルプはタスク、割り振りはチーム
    const pointing = /\/(tasks|help)$|events\/:projectId\/members\/:userId$/
    // プロジェクトを終える・消す道を先に通すと、残りが「もう無い」で止まって確かめにならない
    const routes = guildRoutes(web).filter(
      (r) => child.test(r.path) || pointing.test(r.path) || r.method === 'POST',
    )
    const lasting = routes.filter((r) => !/\/(end|event)$/.test(r.path))
    expect(lasting.filter((r) => child.test(r.path)).length).toBeGreaterThan(5)
    for (const route of lasting) {
      for (const projectId of [mine.project, mine.event]) {
        const path = fill(route.path, MINE, projectId, theirs)
        const response = await web.request(path, {
          method: route.method,
          headers: { cookie, origin: BASE, 'content-type': 'application/json' },
          ...(['GET', 'DELETE'].includes(route.method)
            ? {}
            : { body: JSON.stringify(bodyFor(route.path)) }),
        })
        const text = await response.text()
        expect(text, `${route.method} ${route.path}`).not.toContain(HIDDEN)
        if (child.test(route.path) || (pointing.test(route.path) && route.method !== 'GET')) {
          expect(response.ok, `${route.method} ${route.path}`).toBe(false)
        }
      }
    }
    expect(await others()).toEqual(before)
  })
})

describe('同じサーバーの、メンバーだけが見られるプロジェクト', () => {
  it('メンバーでなければ、一覧に出ず、どの API も 404 で、何も変わらない', async () => {
    const hidden = await seed(MINE, '入っていない', false)
    const web = site({ member: false, listed: false, manageGuild: false })
    const cookie = await cookieOf(web)
    const before = await everything()
    for (const route of guildRoutes(web).filter((r) => r.path.includes(':projectId'))) {
      for (const projectId of [hidden.project, hidden.event]) {
        const path = fill(route.path, MINE, projectId, hidden)
        const response = await send(web, route.method, path, cookie, hidden)
        expect(response.status, `${route.method} ${route.path}`).toBe(404)
      }
    }
    const list = await web.request(`/api/guilds/${MINE}/project-list`, { headers: { cookie } })
    expect(await list.text()).not.toContain('入っていない')
    expect(await everything()).toBe(before)
  })
})
