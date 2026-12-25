import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import {
  claimDueReminders,
  createReminder,
  findReminder,
  markSent,
  type NewReminder,
} from '../../src/db/reminders.ts'
import type { RemindersResponse } from '../../src/web/api-types.ts'
import { createWebApp } from '../../src/web/app.ts'
import type { DiscordDirectory } from '../../src/web/directory.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'
import { fakeGateway, messageText } from '../helpers/gateway.ts'

const BASE = 'http://localhost:3000'
const GUILD = '100000000000000001'
const CHANNEL = '200000000000000002'
const ME = '300000000000000003'
const OTHER = '300000000000000005'
const hours = (n: number) => new Date(TEST_NOW.getTime() + n * 60 * 60_000)

let db: Database
let channels: ReturnType<typeof fakeGateway>

beforeEach(async () => {
  db = await memoryDatabase()
  channels = fakeGateway()
})

const directory: DiscordDirectory = {
  guilds: () => [{ id: GUILD, name: 'テストサーバー', iconUrl: null }],
  teamRoles: () => [],
  teamChannels: () => [],
  roles: () => [],
  channels: () => [],
  member: async () => ({
    manageGuild: false,
    roleIds: [],
    manageChannel: () => false,
    canPost: () => true,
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
      user: { userId: ME, username: 'わたし', avatarUrl: null, guildIds: [GUILD] },
    },
    channels,
  })
  const response = await web.request('/auth/login')
  const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
  const list = async () =>
    (
      (await (
        await web.request('/api/me/reminders', { headers: { cookie } })
      ).json()) as RemindersResponse
    ).reminders
  const post = (id: number, action: string, origin = BASE) =>
    web.request(`/api/me/reminders/${id}/${action}`, {
      method: 'POST',
      headers: { cookie, origin },
    })
  return { list, post }
}

const reminder = (input: Partial<NewReminder> & { dueAt?: Date }) =>
  createReminder(
    db,
    {
      kind: 'remind',
      guildId: GUILD,
      channelId: CHANNEL,
      userId: ME,
      deliver: 'channel',
      content: 'リマインダー',
      ...input,
    },
    hours(-48),
  )

/** 時間が来て届いた状態にする */
async function deliver(at: Date) {
  for (const row of await claimDueReminders(db, at)) {
    await markSent(db, row.id, { channelId: CHANNEL, messageId: `msg-${row.id}` }, at)
  }
}

describe('自分のリマインダーの API', () => {
  it('本人のものだけを、届いたもの（7日まで）→ これから届くもの（近い順）で返す', async () => {
    await reminder({ content: '来週', dueAt: hours(24 * 7) })
    await reminder({ content: '明日', dueAt: hours(24) })
    await reminder({ content: 'ほかの人の', userId: OTHER, dueAt: hours(1) })
    await reminder({
      kind: 'later-reply',
      content: '返事する',
      sourceUrl: 'https://discord.com/channels/1/2/3',
      dueAt: hours(-2),
    })
    await reminder({ content: '古い', dueAt: hours(-24 * 8) })
    await reminder({ content: '下書き' })
    await deliver(hours(-24 * 8))
    await deliver(hours(-2))

    const rows = await (await login()).list()
    expect(rows.map((row) => row.content)).toEqual(['返事する', '明日', '来週'])
    expect(rows[0]).toMatchObject({
      kind: 'later-reply',
      delivered: true,
      sourceUrl: 'https://discord.com/channels/1/2/3',
    })
    expect(rows[1]).toMatchObject({ delivered: false, sourceUrl: null })
  })

  it('完了にすると、届いたお知らせを「対応済み」に描き直す', async () => {
    const row = await reminder({ content: '返事する', dueAt: hours(-1) })
    await deliver(hours(-1))
    const { post } = await login()

    const response = await post(row.id, 'done')
    expect(response.status).toBe(200)
    expect(((await response.json()) as RemindersResponse).reminders).toEqual([])
    expect((await findReminder(db, row.id))?.status).toBe('done')
    expect(channels.edit).toHaveBeenCalledWith(CHANNEL, `msg-${row.id}`, expect.anything())
    expect(messageText(channels.edit.mock.calls[0]?.[2])).toContain('返事する')
  })

  it('取り消せるのは届く前のものだけ。届いたものは完了にする', async () => {
    const later = await reminder({ dueAt: hours(3) })
    const delivered = await reminder({ dueAt: hours(-1) })
    await deliver(hours(-1))
    const { post } = await login()

    expect((await post(later.id, 'cancel')).status).toBe(200)
    expect((await findReminder(db, later.id))?.status).toBe('cancelled')
    expect((await post(delivered.id, 'cancel')).status).toBe(404)
    expect((await findReminder(db, delivered.id))?.status).toBe('sent')
  })

  it('ほかの人のものは完了にも取り消しにもできない', async () => {
    const theirs = await reminder({ userId: OTHER, dueAt: hours(3) })
    const { post } = await login()
    expect((await post(theirs.id, 'done')).status).toBe(404)
    expect((await post(theirs.id, 'cancel')).status).toBe(404)
    expect((await findReminder(db, theirs.id))?.status).toBe('scheduled')
  })

  it('ほかのサイトからの操作と、知らない操作は断る', async () => {
    const mine = await reminder({ dueAt: hours(3) })
    const { post } = await login()
    expect((await post(mine.id, 'done', 'https://evil.example')).status).toBe(403)
    expect((await post(mine.id, 'snooze')).status).toBe(404)
    expect((await findReminder(db, mine.id))?.status).toBe('scheduled')
  })
})
