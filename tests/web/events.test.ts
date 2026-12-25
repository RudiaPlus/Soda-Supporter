import { beforeEach, describe, expect, it } from 'vitest'
import { botPermissions } from '../../src/config/invite.ts'
import type { Database } from '../../src/db/client.ts'
import {
  createEvent,
  createTeam,
  listParticipants,
  listTeams,
  registerParticipant,
  setTeamSync,
} from '../../src/db/events.ts'
import { createProject, endProject } from '../../src/db/projects.ts'
import { missingPermissionsError } from '../../src/services/discord-guild.ts'
import type {
  ApiEvent,
  ProjectDetailResponse,
  TeamPlacesResponse,
} from '../../src/web/api-types.ts'
import { createWebApp } from '../../src/web/app.ts'
import type { DiscordDirectory } from '../../src/web/directory.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'
import { fakeGuildGateway } from '../helpers/guild-gateway.ts'

const BASE = 'http://localhost:3000'
const GUILD = '100000000000000001'
const CHANNEL = '200000000000000002'
const USER = '300000000000000003'
const PLAYER = '400000000000000004'
const ORG_ROLE = '600000000000000006'
const APP_ID = '700000000000000007'
const TEAM_ROLE = '800000000000000001'
const ADMIN_ROLE = '800000000000000002'
const TEAM_TEXT = '800000000000000003'
const TEAM_VOICE = '800000000000000004'
const HIDDEN = '800000000000000005'
const LOCKED = '800000000000000006'

let db: Database
let perms: { manageGuild: boolean; roleIds: string[] }
let projectId: number
let withGuild: boolean

beforeEach(async () => {
  db = await memoryDatabase()
  perms = { manageGuild: false, roleIds: [] }
  withGuild = true
  const project = await createProject(
    db,
    { guildId: GUILD, channelId: CHANNEL, name: 'ゲームジャム', createdBy: USER },
    TEST_NOW,
  )
  if (!project) throw new Error('プロジェクトを作れませんでした')
  projectId = project.id
  await createEvent(
    db,
    {
      projectId,
      guildId: GUILD,
      joinMode: 'both',
      maxTeamSize: 2,
      organizerRoleId: ORG_ROLE,
      createdBy: USER,
    },
    TEST_NOW,
  )
  await registerParticipant(db, projectId, PLAYER, 'あおい', TEST_NOW)
})

const directory: DiscordDirectory = {
  guilds: () => [{ id: GUILD, name: 'テストサーバー', iconUrl: null }],
  channels: () => [{ id: CHANNEL, name: 'general', kind: 'text', parentId: null, position: 0 }],
  teamRoles: () => [
    { id: ADMIN_ROLE, name: '管理者', blocked: 'powerful' },
    { id: ORG_ROLE, name: '運営', blocked: null },
    { id: TEAM_ROLE, name: '1班', blocked: null },
  ],
  teamChannels: () => [
    { id: TEAM_TEXT, name: '1班', kind: 'text', parentId: null, position: 1, usable: true },
    { id: HIDDEN, name: '秘密', kind: 'text', parentId: null, position: 2, usable: true },
    { id: LOCKED, name: '2班', kind: 'text', parentId: null, position: 3, usable: false },
    { id: TEAM_VOICE, name: '通話', kind: 'voice', parentId: null, position: 4, usable: true },
  ],
  roles: () => [{ id: ORG_ROLE, name: '運営' }],
  member: async () => ({
    ...perms,
    manageChannel: () => false,
    canPost: () => true,
    canView: (id) => id !== HIDDEN,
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
      user: { userId: USER, username: '運営', avatarUrl: null, guildIds: [GUILD] },
    },
    ...(withGuild ? { guild: fakeGuildGateway() } : {}),
    applicationId: APP_ID,
  })
  const response = await web.request('/auth/login')
  const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
  const send = (method: string, path: string, body?: unknown, origin = BASE) =>
    web.request(`/api/guilds/${GUILD}/events${path}`, {
      method,
      headers: { cookie, origin, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const list = async () =>
    (
      (await (
        await web.request(`/api/guilds/${GUILD}/projects/${projectId}`, { headers: { cookie } })
      ).json()) as ProjectDetailResponse
    ).event as ApiEvent
  return { send, list }
}

describe('イベントの API', () => {
  it('運営でない人にはチームだけを見せ、参加者の一覧と操作は断る', async () => {
    const { send, list } = await login()
    const event = await list()
    expect(event).toMatchObject({ name: 'ゲームジャム', canManage: false, participants: null })
    expect((await send('POST', `/${projectId}/teams`, { name: 'Red' })).status).toBe(403)
    expect((await send('PATCH', `/${projectId}`, { registrationOpen: false })).status).toBe(403)
  })

  it('運営ロールを持つ人は、チームを作り参加者を割り振れる', async () => {
    perms.roleIds = [ORG_ROLE]
    const { send, list } = await login()
    expect((await list()).participants).toEqual([{ userId: PLAYER, name: 'あおい', teamId: null }])

    const created = (await (
      await send('POST', `/${projectId}/teams`, { name: 'Red' })
    ).json()) as ApiEvent
    const red = created.teams[0]
    expect(red).toMatchObject({ name: 'Red', effectiveCapacity: 2, sync: 'pending' })
    // 同じ名前は作れない
    expect((await send('POST', `/${projectId}/teams`, { name: 'Red' })).status).toBe(409)

    const assigned = (await (
      await send('PUT', `/${projectId}/members/${PLAYER}`, { teamId: red?.id, leader: true })
    ).json()) as ApiEvent
    expect(assigned.teams[0]?.members).toEqual([{ userId: PLAYER, name: 'あおい', leader: true }])
    expect(assigned.participants?.[0]?.teamId).toBe(red?.id)

    // 外す
    const removed = (await (
      await send('PUT', `/${projectId}/members/${PLAYER}`, { teamId: null })
    ).json()) as ApiEvent
    expect(removed.teams[0]?.members).toEqual([])
  })

  it('Bot の権限が足りずに作れなければ、足りない権限と招待し直す URL を運営にだけ見せる', async () => {
    const red = await createTeam(
      db,
      { projectId, name: 'Red', capacity: null, recruiting: false, createdBy: USER },
      TEST_NOW,
    )
    if (!red) throw new Error('チームを作れませんでした')
    await setTeamSync(
      db,
      red.id,
      { ok: false, error: missingPermissionsError(['ManageRoles', 'Connect']) },
      TEST_NOW,
    )

    const asPlayer = await (await login()).list()
    expect(asPlayer.teams[0]).toMatchObject({
      sync: 'error',
      syncError: 'missing-permissions',
      missingPermissions: ['ManageRoles', 'Connect'],
    })
    expect(asPlayer.eventsInviteUrl).toBeNull()

    perms.roleIds = [ORG_ROLE]
    const asOrganizer = await (await login()).list()
    const url = new URL(asOrganizer.eventsInviteUrl ?? '')
    expect(url.searchParams.get('client_id')).toBe(APP_ID)
    expect(url.searchParams.get('permissions')).toBe(botPermissions('events').bitfield.toString())
  })

  it('「参加する」を押していない人を入れると、参加者になる', async () => {
    perms.manageGuild = true
    const { send } = await login()
    const team = await createTeam(
      db,
      { projectId, name: 'Blue', capacity: null, recruiting: false, createdBy: USER },
      TEST_NOW,
    )
    const newcomer = '500000000000000005'
    expect(
      (await send('PUT', `/${projectId}/members/${newcomer}`, { teamId: team?.id })).status,
    ).toBe(200)
    expect((await listParticipants(db, projectId)).map((p) => p.userId)).toContain(newcomer)
  })

  it('受け付けと確定を切り替え、名前と定員を変え、チームを消せる', async () => {
    perms.manageGuild = true
    const { send } = await login()
    const toggled = (await (
      await send('PATCH', `/${projectId}`, { registrationOpen: false, formationLocked: true })
    ).json()) as ApiEvent
    expect(toggled).toMatchObject({ registrationOpen: false, formationLocked: true })

    const team = await createTeam(
      db,
      { projectId, name: 'Red', capacity: null, recruiting: false, createdBy: USER },
      TEST_NOW,
    )
    const renamed = (await (
      await send('PATCH', `/${projectId}/teams/${team?.id}`, { name: 'Crimson', capacity: 5 })
    ).json()) as ApiEvent
    expect(renamed.teams[0]).toMatchObject({ name: 'Crimson', capacity: 5, effectiveCapacity: 5 })
    // 定員は 1〜99 人
    expect((await send('PATCH', `/${projectId}/teams/${team?.id}`, { capacity: 0 })).status).toBe(
      400,
    )

    expect((await send('DELETE', `/${projectId}/teams/${team?.id}`)).status).toBe(200)
    expect(await listTeams(db, projectId)).toEqual([])
  })

  it('サーバーの管理者は、既存のロールとチャンネルでチームを作れる', async () => {
    perms.manageGuild = true
    const { send } = await login()
    const options = (await (await send('GET', `/${projectId}/places`)).json()) as TeamPlacesResponse
    expect(options.roles.map((role) => role.blocked)).toEqual(['powerful', 'organizer', null])
    // 本人が見られないチャンネルは、名前も出さない
    expect(options.text.map((ch) => [ch.id, ch.blocked])).toEqual([
      [TEAM_TEXT, null],
      [LOCKED, 'no-access'],
    ])

    const places = { role: TEAM_ROLE, text: TEAM_TEXT, voice: 'none' }
    const made = await send('POST', `/${projectId}/teams`, { name: 'Red', places })
    expect(made.status).toBe(200)
    const red = ((await made.json()) as ApiEvent).teams[0]
    expect(red).toMatchObject({ places, textChannelId: TEAM_TEXT })

    // ほかのチームは同じものを使えないが、自分のチームは保存し直せる
    const again = await send('POST', `/${projectId}/teams`, { name: 'Blue', places })
    expect(again.status).toBe(400)
    expect((await send('PATCH', `/${projectId}/teams/${red?.id}`, { places })).status).toBe(200)
    const own = (await (
      await send('GET', `/${projectId}/places?team=${red?.id}`)
    ).json()) as TeamPlacesResponse
    expect(own.text[0]).toMatchObject({ blocked: null, usedBy: null })
  })

  it('使ってはいけないものと、形の合わないものは断る', async () => {
    perms.manageGuild = true
    const { send } = await login()
    const ok = { role: TEAM_ROLE, text: TEAM_TEXT, voice: TEAM_VOICE }
    for (const wrong of [
      { role: ADMIN_ROLE },
      { role: ORG_ROLE },
      { role: 'none' },
      { role: '999999999999999999' },
      { text: HIDDEN },
      { text: LOCKED },
      { text: TEAM_VOICE },
      { voice: undefined },
    ]) {
      const response = await send('POST', `/${projectId}/teams`, {
        name: 'Red',
        places: { ...ok, ...wrong },
      })
      expect([wrong, response.status]).toEqual([wrong, 400])
    }
    expect(await listTeams(db, projectId)).toEqual([])
  })

  it('運営ロールの人は、既存のロールとチャンネルを選べない', async () => {
    perms.roleIds = [ORG_ROLE]
    const { send } = await login()
    const places = { role: TEAM_ROLE, text: TEAM_TEXT, voice: TEAM_VOICE }
    expect((await send('GET', `/${projectId}/places`)).status).toBe(403)
    expect((await send('POST', `/${projectId}/teams`, { name: 'Red', places })).status).toBe(403)
  })

  it('名前が重なって保存できないときは、ロールとチャンネルも選び直さない', async () => {
    perms.manageGuild = true
    const { send } = await login()
    await send('POST', `/${projectId}/teams`, { name: 'Red' })
    await send('POST', `/${projectId}/teams`, { name: 'Blue' })
    const blue = (await listTeams(db, projectId))[1]
    const response = await send('PATCH', `/${projectId}/teams/${blue?.id}`, {
      name: 'Red',
      places: { role: TEAM_ROLE, text: 'create', voice: 'create' },
    })
    expect(response.status).toBe(409)
    expect((await listTeams(db, projectId))[1]?.roleSource).toBe('created')
  })

  it('Discord を操作する道具が無ければ、チームは消さない', async () => {
    perms.manageGuild = true
    withGuild = false
    const { send } = await login()
    const team = await createTeam(
      db,
      { projectId, name: 'Red', capacity: null, recruiting: false, createdBy: USER },
      TEST_NOW,
    )
    expect((await send('DELETE', `/${projectId}/teams/${team?.id}`)).status).toBe(503)
    expect(await listTeams(db, projectId)).toHaveLength(1)
  })

  it('ほかのサイトからの書き換えと、終わったイベントの書き換えは断る', async () => {
    perms.manageGuild = true
    const { send } = await login()
    const evil = await send('POST', `/${projectId}/teams`, { name: 'Red' }, 'https://evil.example')
    expect(evil.status).toBe(403)
    await endProject(db, projectId, TEST_NOW)
    expect((await send('POST', `/${projectId}/teams`, { name: 'Red' })).status).toBe(409)
  })
})
