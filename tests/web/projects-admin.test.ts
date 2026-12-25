import { DiscordAPIError } from 'discord.js'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import { createTeam, findTeam, getEvent, listTeams, setTeamSync } from '../../src/db/events.ts'
import {
  addDeadline,
  findDeadline,
  findProject,
  setProjectVisibility,
} from '../../src/db/projects.ts'
import { runChangeNotices } from '../../src/services/change-notices.ts'
import type {
  ApiEvent,
  ApiProject,
  CreatedResponse,
  GuildOptionsResponse,
  ProjectListResponse,
} from '../../src/web/api-types.ts'
import { createWebApp } from '../../src/web/app.ts'
import type { DiscordDirectory } from '../../src/web/directory.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'
import { fakeGateway, messageText } from '../helpers/gateway.ts'
import { type FakeGuild, fakeGuildGateway } from '../helpers/guild-gateway.ts'

// Web からプロジェクトとイベントを作る・変える・消す

const BASE = 'http://localhost:3000'
const GUILD = '100000000000000001'
const CATEGORY = '250000000000000025'
const CHANNEL = '200000000000000002'
const LOCKED = '200000000000000003'
const USER = '300000000000000003'
const OTHER = '400000000000000004'
const ROLE = '600000000000000006'

let db: Database
let perms: { manageGuild: boolean }
let userId: string
let channels: ReturnType<typeof fakeGateway>
let guild: FakeGuild | undefined

beforeEach(async () => {
  db = await memoryDatabase()
  perms = { manageGuild: false }
  userId = USER
  channels = fakeGateway()
  guild = fakeGuildGateway()
})

const directory: DiscordDirectory = {
  guilds: () => [{ id: GUILD, name: 'テストサーバー', iconUrl: null }],
  channels: () => [
    { id: CATEGORY, name: '開発', kind: 'category', parentId: null, position: 0 },
    { id: LOCKED, name: 'お知らせ', kind: 'text', parentId: CATEGORY, position: 2 },
    { id: CHANNEL, name: 'general', kind: 'text', parentId: CATEGORY, position: 1 },
  ],
  teamRoles: () => [],
  teamChannels: () => [],
  roles: () => [{ id: ROLE, name: '運営' }],
  member: async () => ({
    ...perms,
    roleIds: [],
    manageChannel: () => false,
    // お知らせには書き込めない
    canPost: (id) => id === CHANNEL,
    canView: () => true,
  }),
}

async function login() {
  const web = createWebApp({
    db,
    now: () => TEST_NOW,
    baseUrl: BASE,
    directory,
    auth: {
      kind: 'preview',
      sessionSecret: 'x'.repeat(32),
      user: { userId, username: 'テスト', avatarUrl: null, guildIds: [GUILD] },
    },
    channels,
    ...(guild ? { guild } : {}),
  })
  const response = await web.request('/auth/login')
  const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
  return (method: string, path: string, body?: unknown) =>
    web.request(`/api/guilds/${GUILD}${path}`, {
      method,
      headers: { cookie, origin: BASE, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
}

const later = (days: number) => new Date(TEST_NOW.getTime() + days * 24 * 60 * 60_000).toISOString()

async function createHere(send: Awaited<ReturnType<typeof login>>, body: object = {}) {
  const response = await send('POST', '/projects', {
    name: 'ゲームジャム',
    channelId: CHANNEL,
    ...body,
  })
  const created = (await response.json()) as CreatedResponse
  // 見られるが変えられない人の返事（403）も確かめるため、公開にしておく
  if (response.ok) await setProjectVisibility(db, created.id, 'public', TEST_NOW)
  return { response, created }
}

describe('作る画面の選択肢', () => {
  it('書き込めるチャンネルだけを、カテゴリーの中の順に並べる', async () => {
    const send = await login()
    const options = (await (await send('GET', '/options')).json()) as GuildOptionsResponse
    expect(options.channels).toEqual([{ id: CHANNEL, name: 'general', categoryName: '開発' }])
    expect(options).toMatchObject({ roles: [{ id: ROLE, name: '運営' }], canCreateEvent: false })
  })
})

describe('お気に入り', () => {
  it('付け外しが、本人の一覧に出る。無いプロジェクトと形の違うものは断る', async () => {
    const send = await login()
    const { created } = await createHere(send)
    const path = `/projects/${created.id}/favorite`
    const inList = async (as = send) =>
      ((await (await as('GET', '/project-list')).json()) as ProjectListResponse).projects[0]
        ?.favorite
    expect((await send('PUT', path, { favorite: true })).status).toBe(200)
    expect(await inList()).toBe(true)
    userId = OTHER
    expect(await inList(await login())).toBe(false)
    await send('PUT', path, { favorite: false })
    expect(await inList()).toBe(false)
    expect((await send('PUT', path, { favorite: 'yes' })).status).toBe(400)
    expect((await send('PUT', '/projects/999/favorite', { favorite: true })).status).toBe(404)
  })
})

describe('プロジェクトを作る', () => {
  it('作ってボードを出す。同じ名前は作れない', async () => {
    const send = await login()
    const { response, created } = await createHere(send)
    expect(response.status).toBe(201)
    expect(created.board).toBe('posted')
    expect(channels.send).toHaveBeenCalledWith(CHANNEL, expect.anything())
    expect((await findProject(db, created.id))?.boardMessageId).toBe('posted-1')
    expect((await createHere(send)).response.status).toBe(409)
  })

  it('書き込めないチャンネルには作れない', async () => {
    const send = await login()
    expect((await createHere(send, { channelId: LOCKED })).response.status).toBe(403)
  })

  it('ボードを出せなくても、プロジェクトはできる', async () => {
    channels.send.mockRejectedValueOnce(new Error('Missing Access'))
    const send = await login()
    const { created } = await createHere(send)
    expect(created.board).toBe('failed')
    expect(await findProject(db, created.id)).toBeDefined()
  })

  it('Bot に書き込む権限が無いときは、ほかの失敗と分けて返す', async () => {
    const denied = () =>
      new DiscordAPIError(
        { code: 50013, message: 'Missing Permissions' },
        50013,
        403,
        'POST',
        `https://discord.com/api/v10/channels/${CHANNEL}/messages`,
        {},
      )
    channels.send.mockRejectedValueOnce(denied())
    const send = await login()
    const { created } = await createHere(send)
    expect(created.board).toBe('forbidden')
    channels.send.mockRejectedValueOnce(denied())
    const moved = await send('POST', `/projects/${created.id}/board`, { channelId: CHANNEL })
    expect(moved.status).toBe(409)
    expect(await moved.json()).toEqual({ error: 'cannot-post' })
  })

  it('イベントとして作れるのはサーバーの管理者だけ', async () => {
    const event = { joinMode: 'self', maxTeamSize: 4, organizerRoleId: ROLE }
    const send = await login()
    expect((await createHere(send, { event })).response.status).toBe(403)
    perms.manageGuild = true
    const { created } = await createHere(send, { event })
    expect((await getEvent(db, created.id))?.event).toMatchObject(event)
  })
})

describe('公開範囲', () => {
  it('変えられるのは作った人と管理者。終了したあとも変えられる', async () => {
    const send = await login()
    const { created } = await createHere(send)
    const path = `/projects/${created.id}`
    userId = OTHER
    const other = await login()
    expect((await other('PATCH', path, { visibility: 'members' })).status).toBe(403)
    expect((await send('PATCH', path, { visibility: 'secret' })).status).toBe(400)
    await send('POST', `${path}/end`)
    const changed = await send('PATCH', path, { visibility: 'members' })
    expect(await changed.json()).toMatchObject({ visibility: 'members' })
    expect((await other('GET', path)).status).toBe(404)
    expect((await send('GET', path)).status).toBe(200)
  })
})

describe('プロジェクトを変える', () => {
  it('名前を変えられるのは作った人と管理者', async () => {
    const send = await login()
    const { created } = await createHere(send)
    userId = OTHER
    const other = await login()
    expect((await other('PATCH', `/projects/${created.id}`, { name: '春' })).status).toBe(403)
    const renamed = (await (
      await send('PATCH', `/projects/${created.id}`, { name: '春' })
    ).json()) as ApiProject
    expect(renamed).toMatchObject({ name: '春', canManage: true })
  })

  it('ボードを別のチャンネルに出し直すと、前のボードを消す', async () => {
    const send = await login()
    const { created } = await createHere(send)
    expect(
      (await send('POST', `/projects/${created.id}/board`, { channelId: CHANNEL })).status,
    ).toBe(200)
    expect(channels.remove).toHaveBeenCalledWith(CHANNEL, 'posted-1')
    expect((await findProject(db, created.id))?.boardMessageId).toBe('posted-2')
  })

  it('終えたら、締め切りは足せない', async () => {
    const send = await login()
    const { created } = await createHere(send)
    const ended = (await (await send('POST', `/projects/${created.id}/end`)).json()) as ApiProject
    expect(ended.status).toBe('ended')
    const add = await send('POST', `/projects/${created.id}/deadlines`, {
      title: '提出',
      dueAt: later(3),
    })
    expect(add.status).toBe(409)
  })
})

describe('締め切り', () => {
  it('足す。過ぎた日時は断る', async () => {
    const send = await login()
    const { created } = await createHere(send)
    expect(
      (await send('POST', `/projects/${created.id}/deadlines`, { title: '提出', dueAt: later(-1) }))
        .status,
    ).toBe(400)
    const view = (await (
      await send('POST', `/projects/${created.id}/deadlines`, { title: '提出', dueAt: later(3) })
    ).json()) as ApiProject
    expect(view.deadlines).toMatchObject([{ title: '提出', status: 'open', canEdit: true }])
  })

  it('完了はだれでも、取り消しと変更は足した人・作った人・管理者だけ', async () => {
    const send = await login()
    const { created } = await createHere(send)
    const deadline = await addDeadline(
      db,
      { projectId: created.id, title: '提出', dueAt: new Date(later(3)), createdBy: USER },
      TEST_NOW,
    )
    userId = OTHER
    const other = await login()
    const path = `/projects/${created.id}/deadlines/${deadline.id}`
    expect((await other('PATCH', path, { status: 'cancelled' })).status).toBe(403)
    expect((await other('PATCH', path, { dueAt: later(5) })).status).toBe(403)

    const moved = await send('PATCH', path, { title: '最終提出', dueAt: later(5) })
    expect(moved.status).toBe(200)
    expect(await findDeadline(db, deadline.id)).toMatchObject({
      title: '最終提出',
      dueAt: new Date(later(5)),
    })
    expect((await other('PATCH', path, { status: 'done' })).status).toBe(200)
    expect((await findDeadline(db, deadline.id))?.status).toBe('done')
  })
})

describe('消す', () => {
  it('イベントなら、Discord に作ったチームとボードも消す', async () => {
    perms.manageGuild = true
    const send = await login()
    const { created } = await createHere(send, {
      event: { joinMode: 'both', maxTeamSize: null, organizerRoleId: null },
    })
    const team = await createTeam(
      db,
      { projectId: created.id, name: 'Red', capacity: null, recruiting: false, createdBy: USER },
      TEST_NOW,
    )
    const roleId = await guild?.createRole(GUILD, 'Red')
    await setTeamSync(db, team?.id ?? 0, { ok: true }, TEST_NOW)
    const { saveTeamDiscord } = await import('../../src/db/events.ts')
    await saveTeamDiscord(db, team?.id ?? 0, { roleId: roleId ?? null })

    expect((await send('DELETE', `/projects/${created.id}`)).status).toBe(200)
    expect(guild?.roles.has(roleId ?? '')).toBe(false)
    expect(channels.remove).toHaveBeenCalledWith(CHANNEL, 'posted-1')
    expect(await findProject(db, created.id)).toBeUndefined()
    expect(await findTeam(db, team?.id ?? 0)).toBeUndefined()
  })

  it('Discord を操作する道具が無ければ、チームのあるイベントは消さない', async () => {
    perms.manageGuild = true
    guild = undefined
    const send = await login()
    const { created } = await createHere(send, {
      event: { joinMode: 'both', maxTeamSize: null, organizerRoleId: null },
    })
    await createTeam(
      db,
      { projectId: created.id, name: 'Red', capacity: null, recruiting: false, createdBy: USER },
      TEST_NOW,
    )
    expect((await send('DELETE', `/projects/${created.id}`)).status).toBe(503)
    expect(await findProject(db, created.id)).toBeDefined()
  })

  it('消せるのは作った人と管理者だけ', async () => {
    const send = await login()
    const { created } = await createHere(send)
    userId = OTHER
    const other = await login()
    expect((await other('DELETE', `/projects/${created.id}`)).status).toBe(403)
  })
})

describe('イベントの設定', () => {
  it('今のプロジェクトをイベントにできる（管理者だけ）', async () => {
    const send = await login()
    const { created } = await createHere(send)
    const settings = { joinMode: 'assign', maxTeamSize: 5, organizerRoleId: null }
    expect((await send('POST', `/projects/${created.id}/event`, settings)).status).toBe(403)
    perms.manageGuild = true
    expect((await send('POST', `/projects/${created.id}/event`, settings)).status).toBe(201)
    expect((await getEvent(db, created.id))?.event.joinMode).toBe('assign')
    // 2回目はできない
    expect((await send('POST', `/projects/${created.id}/event`, settings)).status).toBe(409)
  })

  it('運営ロールを変えると、チームのチャンネルの権限を作り直す', async () => {
    perms.manageGuild = true
    const send = await login()
    const { created } = await createHere(send, {
      event: { joinMode: 'both', maxTeamSize: null, organizerRoleId: null },
    })
    const team = await createTeam(
      db,
      { projectId: created.id, name: 'Red', capacity: null, recruiting: false, createdBy: USER },
      TEST_NOW,
    )
    await setTeamSync(db, team?.id ?? 0, { ok: true }, TEST_NOW)
    const updated = (await (
      await send('PATCH', `/events/${created.id}`, {
        organizerRoleId: ROLE,
        joinMode: 'self',
        maxTeamSize: 3,
      })
    ).json()) as ApiEvent
    expect(updated).toMatchObject({ organizerRoleId: ROLE, joinMode: 'self', maxTeamSize: 3 })
    expect((await listTeams(db, created.id))[0]?.syncState).toBe('pending')
    // 知らないロールは断る
    expect(
      (await send('PATCH', `/events/${created.id}`, { organizerRoleId: '600000000000000999' }))
        .status,
    ).toBe(400)
  })
})

describe('変更のお知らせ', () => {
  const run = () =>
    runChangeNotices(
      db,
      new Date(TEST_NOW.getTime() + 3 * 60_000),
      channels,
      (guildId, channelId) => ({ guildId, channelId, categoryId: null }),
    )
  const lastText = () => messageText(channels.send.mock.lastCall?.[1])

  it('締め切りの追加・変更・完了・戻す・取り消しが、ボードのチャンネルに届く', async () => {
    const send = await login()
    const { created } = await createHere(send)
    await run()
    channels.send.mockClear()
    const path = `/projects/${created.id}/deadlines`
    const added = (await (
      await send('POST', path, { title: '提出', dueAt: later(3) })
    ).json()) as ApiProject
    const id = added.deadlines[0]?.id
    await run()
    expect(channels.send).toHaveBeenCalledTimes(1)
    expect(lastText()).toContain('追加：**提出**')
    for (const [body, text] of [
      [{ dueAt: later(4) }, '日時の変更'],
      [{ status: 'done' }, '完了：'],
      [{ status: 'open' }, '未完了に戻した'],
      [{ status: 'cancelled' }, '取り消し：'],
    ] as const) {
      expect((await send('PATCH', `${path}/${id}`, body)).status).toBe(200)
      await run()
      expect(lastText()).toContain(text)
    }
    expect(channels.send).toHaveBeenCalledTimes(5)
  })

  it('名前の変更・終了・再開が届き、削除はすぐに知らせる', async () => {
    const send = await login()
    const { created } = await createHere(send)
    const path = `/projects/${created.id}`
    for (const [method, sub, body, text] of [
      ['PATCH', '', { name: '春' }, 'プロジェクト名の変更'],
      ['POST', '/end', undefined, '終了しました'],
      ['POST', '/reopen', undefined, '再開しました'],
    ] as const) {
      await send(method, path + sub, body)
      await run()
      expect(lastText()).toContain(text)
    }
    channels.send.mockClear()
    expect((await send('DELETE', path)).status).toBe(200)
    expect(channels.send).toHaveBeenCalledTimes(1)
    expect(lastText()).toContain('「春」は削除されました')
  })
})
