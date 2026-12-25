import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import { addKeyPoint } from '../../src/db/key-points.ts'
import { createProject, endProject } from '../../src/db/projects.ts'
import type { KeyPointsResponse, ProjectDetailResponse } from '../../src/web/api-types.ts'
import { createWebApp } from '../../src/web/app.ts'
import type { DiscordDirectory } from '../../src/web/directory.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'

const BASE = 'http://localhost:3000'
const GUILD = '100000000000000001'
const OPEN = '200000000000000002'
const SECRET_CHANNEL = '200000000000000003'
const ME = '300000000000000003'
const minutes = (n: number) => new Date(TEST_NOW.getTime() + n * 60_000)

let db: Database
let visible: string[]

beforeEach(async () => {
  db = await memoryDatabase()
  visible = [OPEN]
})

const directory: DiscordDirectory = {
  guilds: () => [{ id: GUILD, name: 'テストサーバー', iconUrl: null }],
  teamRoles: () => [],
  teamChannels: () => [],
  roles: () => [],
  channels: () => [
    { id: OPEN, name: 'general', kind: 'text', parentId: null, position: 0 },
    { id: SECRET_CHANNEL, name: 'staff', kind: 'text', parentId: null, position: 1 },
  ],
  member: async () => ({
    manageGuild: false,
    roleIds: [],
    manageChannel: () => false,
    canPost: () => true,
    canView: (id) => visible.includes(id),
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
      user: { userId: ME, username: 'わたし', avatarUrl: null, guildIds: [GUILD] },
    },
  })
  const cookie = (await web.request('/auth/login')).headers.get('set-cookie')?.split(';')[0] ?? ''
  const get = (path: string) => web.request(`/api/guilds/${GUILD}${path}`, { headers: { cookie } })
  const card = async (id: number) =>
    ((await (await get(`/projects/${id}`)).json()) as ProjectDetailResponse).project
  return { get, card }
}

async function project(name: string, channelId: string) {
  const row = await createProject(db, { guildId: GUILD, channelId, name, createdBy: ME }, TEST_NOW)
  if (!row) throw new Error('プロジェクトを作れませんでした')
  return row
}

async function points(channelId: string, count: number) {
  for (let i = 0; i < count; i += 1) {
    await addKeyPoint(
      db,
      {
        guildId: GUILD,
        channelId,
        messageId: `${channelId}-${i}`,
        messageUrl: `https://discord.com/channels/${GUILD}/${channelId}/${i}`,
        authorId: ME,
        addedBy: ME,
        note: `要点${i}`,
      },
      minutes(i),
    )
  }
}

describe('プロジェクトのカードの要点', () => {
  it('新しい順に3件と全部の件数を出し、「すべて見る」で全部を返す', async () => {
    const jam = await project('ジャム', OPEN)
    await points(OPEN, 5)
    const { get, card } = await login()

    const { keyPoints } = await card(jam.id)
    expect(keyPoints?.total).toBe(5)
    expect(keyPoints?.latest.map((p) => p.note)).toEqual(['要点4', '要点3', '要点2'])
    expect(keyPoints?.latest[0]?.messageUrl).toBe(`https://discord.com/channels/${GUILD}/${OPEN}/4`)

    const all = (await (await get(`/projects/${jam.id}/key-points`)).json()) as KeyPointsResponse
    expect(all.keyPoints).toHaveLength(5)
  })

  it('そのチャンネルを見られない人には出さない', async () => {
    const staff = await project('運営', SECRET_CHANNEL)
    await points(SECRET_CHANNEL, 2)
    const { get, card } = await login()

    expect((await card(staff.id)).keyPoints).toBeNull()
    expect((await get(`/projects/${staff.id}/key-points`)).status).toBe(404)

    visible = [OPEN, SECRET_CHANNEL]
    expect((await card(staff.id)).keyPoints?.total).toBe(2)
  })

  it('終わったプロジェクトには出さない', async () => {
    const jam = await project('ジャム', OPEN)
    await points(OPEN, 1)
    await endProject(db, jam.id, TEST_NOW)
    const { card } = await login()
    expect((await card(jam.id)).keyPoints).toBeNull()
  })
})
