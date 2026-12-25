import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import { addDeadline, closeDeadline, createProject, ensureIcsToken } from '../../src/db/projects.ts'
import { createPomodoroEvents } from '../../src/services/pomodoro-events.ts'
import type {
  PomodoroResponse,
  ProjectDetailResponse,
  SettingsResponse,
} from '../../src/web/api-types.ts'
import { BODY_MAX_BYTES, createWebApp, EVENT_STREAMS_MAX, type WebAuth } from '../../src/web/app.ts'
import type { DiscordDirectory, MemberPermissions } from '../../src/web/directory.ts'
import { LOGIN_LIMIT_PER_CLIENT } from '../../src/web/login-limit.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'
import { fakeDm } from '../helpers/gateway.ts'

const BASE = 'http://localhost:3000'
const GUILD = '100000000000000001'
const OTHER_GUILD = '100000000000000009'
const CATEGORY = '250000000000000025'
const CHANNEL = '200000000000000002'
const LOOSE = '200000000000000003'
const USER = '300000000000000003'
const SECRET = 'x'.repeat(32)

const user = {
  userId: USER,
  username: 'ソーダ好き',
  avatarUrl: null,
  guildIds: [GUILD, OTHER_GUILD],
}

let db: Database
let perms: { manageGuild: boolean; channels: Set<string>; roleIds: string[] }
let directory: DiscordDirectory

beforeEach(async () => {
  db = await memoryDatabase()
  perms = { manageGuild: false, channels: new Set(), roleIds: [] }
  directory = {
    // OTHER_GUILD には Bot がいない
    guilds: () => [{ id: GUILD, name: 'テストサーバー', iconUrl: null }],
    teamRoles: () => [],
    teamChannels: () => [],
    roles: () => [],
    channels: () => [
      { id: CATEGORY, name: '開発', kind: 'category', parentId: null, position: 0 },
      { id: CHANNEL, name: 'general', kind: 'text', parentId: CATEGORY, position: 1 },
      { id: LOOSE, name: 'random', kind: 'text', parentId: null, position: 2 },
    ],
    member: async (): Promise<MemberPermissions> => ({
      manageGuild: perms.manageGuild,
      roleIds: perms.roleIds,
      manageChannel: (id) => perms.channels.has(id),
      canPost: () => true,
      canView: () => true,
    }),
  }
})

function app(
  auth: WebAuth = { kind: 'preview', sessionSecret: SECRET, user },
  fetch?: typeof globalThis.fetch,
) {
  return createWebApp({
    db,
    now: () => TEST_NOW,
    baseUrl: BASE,
    directory,
    auth,
    ...(fetch ? { fetch } : {}),
  })
}

/** プレビューのログインで Cookie を受け取る */
async function login(web = app()) {
  const response = await web.request('/auth/login')
  const cookie = response.headers.get('set-cookie')?.split(';')[0]
  if (!cookie) throw new Error('Cookie がありません')
  return { web, cookie }
}

describe('ログインが要るところ', () => {
  it('Cookie が無ければ 401', async () => {
    const response = await app().request('/api/me')
    expect(response.status).toBe(401)
  })

  it('ログインの設定が無ければ 503 と理由を返す', async () => {
    const response = await app({ kind: 'none' }).request('/api/me')
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'login-disabled' })
  })

  it('自分と、Bot もいるサーバーだけを返す', async () => {
    const { web, cookie } = await login()
    const response = await web.request('/api/me', { headers: { cookie } })
    expect(await response.json()).toEqual({
      user: { id: USER, username: 'ソーダ好き', avatarUrl: null },
      guilds: [{ id: GUILD, name: 'テストサーバー', iconUrl: null }],
      limited: false,
      hostGuideUrl: null,
    })
  })

  it('使えるサーバーを限っているときは、画面で案内を出し分けられるように知らせる', async () => {
    const auth: WebAuth = { kind: 'preview', sessionSecret: SECRET, user }
    const { web, cookie } = await login(
      createWebApp({
        db,
        now: () => TEST_NOW,
        baseUrl: BASE,
        directory,
        auth,
        allowedGuilds: [GUILD],
        guideUrl: 'https://example.com/guides',
      }),
    )
    const response = await web.request('/api/me', { headers: { cookie } })
    expect(await response.json()).toMatchObject({
      limited: true,
      hostGuideUrl: 'https://example.com/guides/host-your-own.md',
    })
  })

  it('ログアウトすると同じ Cookie は使えなくなる', async () => {
    const { web, cookie } = await login()
    await web.request('/auth/logout', { method: 'POST', headers: { cookie, origin: BASE } })
    expect((await web.request('/api/me', { headers: { cookie } })).status).toBe(401)
  })
})

describe('要求の受け付け', () => {
  it('ログアウトも、ほかのサイトからの送信は断る', async () => {
    const { web, cookie } = await login()
    const logout = await web.request('/auth/logout', {
      method: 'POST',
      headers: { cookie, origin: 'https://evil.example' },
    })
    expect(logout.status).toBe(403)
    expect((await web.request('/api/me', { headers: { cookie } })).status).toBe(200)
  })

  it('大きすぎる本文は、読まずに断る', async () => {
    const { web, cookie } = await login()
    const text = JSON.stringify({ action: 'x'.repeat(BODY_MAX_BYTES) })
    const response = await web.request('/api/me/pomodoro', {
      method: 'POST',
      headers: { cookie, origin: BASE, 'content-length': String(text.length) },
      body: text,
    })
    expect(response.status).toBe(413)
  })

  it('本人にだけ見せる返事は、残させない', async () => {
    const { web, cookie } = await login()
    for (const headers of [{ cookie }, new Headers()]) {
      const response = await web.request('/api/me', { headers })
      expect(response.headers.get('cache-control')).toBe('no-store')
    }
  })
})

describe('機能スイッチの API', () => {
  async function put(body: unknown, headers: Record<string, string>) {
    const { web, cookie } = await login()
    return web.request(`/api/guilds/${GUILD}/features`, {
      method: 'PUT',
      headers: { cookie, origin: BASE, 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  }

  it('カテゴリの下にチャンネルを並べ、実際に効いている値を添える', async () => {
    const { web, cookie } = await login()
    const response = await web.request(`/api/guilds/${GUILD}/settings`, { headers: { cookie } })
    const body = (await response.json()) as SettingsResponse
    expect(body.categories.map((c) => [c.name, c.channels.map((ch) => ch.name)])).toEqual([
      ['開発', ['general']],
    ])
    expect(body.channels.map((ch) => ch.name)).toEqual(['random'])
    expect(body.categories[0]?.channels[0]?.effective.remind).toEqual({
      enabled: true,
      source: 'default',
    })
  })

  it('権限があればチャンネルの値を書き、結果の一覧を返す', async () => {
    perms.channels.add(CHANNEL)
    const response = await put(
      { scope: 'channel', scopeId: CHANNEL, feature: 'polls', enabled: false },
      {},
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as SettingsResponse
    expect(body.categories[0]?.channels[0]?.effective.polls).toEqual({
      enabled: false,
      source: 'channel',
    })
  })

  it('チャンネルの管理権限が無ければ 403', async () => {
    const response = await put(
      { scope: 'channel', scopeId: CHANNEL, feature: 'polls', enabled: false },
      {},
    )
    expect(response.status).toBe(403)
  })

  it('別のサイトからの書き換えは、権限があっても断る', async () => {
    perms.manageGuild = true
    const response = await put(
      { scope: 'guild', scopeId: GUILD, feature: 'polls', enabled: false },
      { origin: 'https://evil.example.com' },
    )
    expect(response.status).toBe(403)
  })

  it('範囲の種類と ID が合わなければ 400', async () => {
    perms.manageGuild = true
    perms.channels.add(CHANNEL)
    expect(
      (await put({ scope: 'category', scopeId: CHANNEL, feature: 'polls', enabled: false }, {}))
        .status,
    ).toBe(400)
    expect(
      (await put({ scope: 'guild', scopeId: GUILD, feature: 'nope', enabled: false }, {})).status,
    ).toBe(400)
  })

  it('タイムゾーンは既定値を返し、サーバーの管理者だけが変えられる', async () => {
    const { web, cookie } = await login()
    const read = async () =>
      (
        (await (
          await web.request(`/api/guilds/${GUILD}/settings`, { headers: { cookie } })
        ).json()) as SettingsResponse
      ).timeZone
    expect(await read()).toEqual({ current: 'Asia/Tokyo', canEdit: false })

    const change = (timeZone: string) =>
      web.request(`/api/guilds/${GUILD}/preferences`, {
        method: 'PUT',
        headers: { cookie, origin: BASE, 'content-type': 'application/json' },
        body: JSON.stringify({ timeZone }),
      })
    expect((await change('America/New_York')).status).toBe(403)

    perms.manageGuild = true
    expect((await change('Not/AZone')).status).toBe(400)
    const response = await change('America/New_York')
    expect(response.status).toBe(200)
    expect(((await response.json()) as SettingsResponse).timeZone).toEqual({
      current: 'America/New_York',
      canEdit: true,
    })
  })

  it('Bot のいないサーバーは見せない', async () => {
    const { web, cookie } = await login()
    const response = await web.request(`/api/guilds/${OTHER_GUILD}/settings`, {
      headers: { cookie },
    })
    expect(response.status).toBe(404)
  })
})

describe('プロジェクトとカレンダー', () => {
  beforeEach(async () => {
    const project = await createProject(
      db,
      { guildId: GUILD, channelId: CHANNEL, name: 'ハッカソン', createdBy: USER },
      new Date(TEST_NOW.getTime() - 5 * 24 * 60 * 60_000),
    )
    if (!project) throw new Error('作れませんでした')
    const done = await addDeadline(
      db,
      { projectId: project.id, title: 'α', dueAt: TEST_NOW, createdBy: USER },
      new Date(TEST_NOW.getTime() - 4 * 24 * 60 * 60_000),
    )
    await closeDeadline(db, done.id, 'done', USER, new Date(TEST_NOW.getTime() - 24 * 60 * 60_000))
    await addDeadline(
      db,
      {
        projectId: project.id,
        title: 'β',
        dueAt: new Date(TEST_NOW.getTime() + 3 * 24 * 60 * 60_000),
        createdBy: USER,
      },
      new Date(TEST_NOW.getTime() - 3 * 24 * 60 * 60_000),
    )
  })

  it('締め切りと、グラフの元データを返す', async () => {
    const { web, cookie } = await login()
    const body = (await (
      await web.request(`/api/guilds/${GUILD}/projects/1`, { headers: { cookie } })
    ).json()) as ProjectDetailResponse
    const { project } = body
    expect(project?.channelName).toBe('general')
    expect(project?.deadlines.map((d) => [d.title, d.status, d.urgency])).toEqual([
      ['α', 'done', 'done'],
      ['β', 'open', 'calm'],
    ])
  })

  it('購読 URL を作り、その URL でカレンダーが読める', async () => {
    const { web, cookie } = await login()
    const response = await web.request(`/api/guilds/${GUILD}/projects/1/calendar`, {
      method: 'POST',
      headers: { cookie, origin: BASE, 'content-type': 'application/json' },
      body: '{}',
    })
    const { url } = (await response.json()) as { url: string }
    expect(url).toMatch(/^http:\/\/localhost:3000\/ics\/[\w-]{32}\.ics$/)

    const ics = await web.request(new URL(url).pathname)
    expect(ics.headers.get('content-type')).toContain('text/calendar')
    expect(await ics.text()).toContain('SUMMARY:β')
  })

  it('登録していないサーバーのカレンダーは、URL を知っていても 404', async () => {
    const token = await ensureIcsToken(db, 1)
    const status = async (allowedGuilds: string[]) => {
      const auth: WebAuth = { kind: 'preview', sessionSecret: SECRET, user }
      const web = createWebApp({
        db,
        now: () => TEST_NOW,
        baseUrl: BASE,
        directory,
        auth,
        allowedGuilds,
      })
      return (await web.request(`/ics/${token}.ics`)).status
    }
    expect(await status([OTHER_GUILD])).toBe(404)
    expect(await status([GUILD])).toBe(200)
  })

  it('でたらめな URL のカレンダーは 404', async () => {
    await ensureIcsToken(db, 1)
    expect((await app().request(`/ics/${'a'.repeat(32)}.ics`)).status).toBe(404)
    expect((await app().request('/ics/short.ics')).status).toBe(404)
  })
})

describe('Discord でのログイン', () => {
  const discordAuth: WebAuth = {
    kind: 'discord',
    clientId: '999999999999999999',
    clientSecret: 'client-secret',
    sessionSecret: SECRET,
  }

  function fakeDiscord() {
    return vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 })
      if (url.endsWith('/oauth2/token')) return json({ access_token: 'access' })
      if (url.endsWith('/users/@me'))
        return json({ id: USER, username: 'soda', global_name: 'ソーダ', avatar: 'abc' })
      if (url.endsWith('/users/@me/guilds')) return json([{ id: GUILD }])
      return json({})
    }) as unknown as typeof globalThis.fetch
  }

  it('行きと帰りの state が合えばログインし、トークンを無効にする', async () => {
    const fetch = fakeDiscord()
    const web = app(discordAuth, fetch)
    const start = await web.request('/auth/login')
    const location = new URL(start.headers.get('location') ?? '')
    expect(location.origin).toBe('https://discord.com')
    expect(location.searchParams.get('scope')).toBe('identify guilds')
    const state = location.searchParams.get('state') ?? ''
    const stateCookie = start.headers.get('set-cookie')?.split(';')[0] ?? ''

    const back = await web.request(`/auth/callback?code=c&state=${state}`, {
      headers: { cookie: stateCookie },
    })
    expect(back.headers.get('location')).toBe('/')
    const session = back.headers
      .getSetCookie()
      .find((c) => c.startsWith('soda_session='))
      ?.split(';')[0]
    const me = await web.request('/api/me', { headers: { cookie: session ?? '' } })
    expect(((await me.json()) as { user: { username: string } }).user.username).toBe('ソーダ')
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith('/revoke'))).toBe(true)
  })

  it('でたらめなコードのログインが続くと、Discord に問い合わせる前に止める', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 400 }))
    const web = app(discordAuth, fetch as unknown as typeof globalThis.fetch)
    const attempt = async () => {
      const start = await web.request('/auth/login')
      const state = new URL(start.headers.get('location') ?? '').searchParams.get('state')
      const cookie = start.headers.get('set-cookie')?.split(';')[0] ?? ''
      const back = await web.request(`/auth/callback?code=x&state=${state}`, {
        headers: { cookie },
      })
      return back.headers.get('location')
    }
    for (let i = 0; i < LOGIN_LIMIT_PER_CLIENT; i++) expect(await attempt()).toBe('/?login=failed')
    expect(await attempt()).toBe('/?login=busy')
    expect(fetch).toHaveBeenCalledTimes(LOGIN_LIMIT_PER_CLIENT)
  })

  it('state が合わなければログインしない', async () => {
    const fetch = fakeDiscord()
    const web = app(discordAuth, fetch)
    const back = await web.request('/auth/callback?code=c&state=forged')
    expect(back.headers.get('location')).toBe('/?login=failed')
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('規約とプライバシーポリシー', () => {
  it('公開した場所を設定していれば、ログインの前に読める場所を伝える', async () => {
    const auth: WebAuth = { kind: 'preview', sessionSecret: SECRET, user }
    const ask = async (policyUrl?: string) => {
      const web = createWebApp({
        db,
        now: () => TEST_NOW,
        baseUrl: BASE,
        directory,
        auth,
        ...(policyUrl ? { policyUrl } : {}),
      })
      return (await web.request('/api/me')).json()
    }
    expect(await ask()).toEqual({ error: 'unauthorized' })
    expect(await ask('https://example.com/p')).toEqual({
      error: 'unauthorized',
      policies: {
        terms: 'https://example.com/p/terms.md',
        privacy: 'https://example.com/p/privacy.md',
      },
    })
  })
})

describe('セキュリティのヘッダー', () => {
  const headersOf = async (baseUrl: string) => {
    const auth: WebAuth = { kind: 'none' }
    const web = createWebApp({ db, now: () => TEST_NOW, baseUrl, directory, auth })
    return (await web.request('/api/me')).headers
  }

  it('ほかのサイトへの埋め込みと、外のプログラムの読み込みを断る', async () => {
    const headers = await headersOf(BASE)
    const policy = headers.get('content-security-policy') ?? ''
    expect(policy).toContain("frame-ancestors 'none'")
    expect(policy).toContain("default-src 'self'")
    // スクリプトは default-src に従う。緩める指定が紛れ込んでいないか
    expect(policy).not.toContain('script-src')
    expect(headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('https を覚えさせるのは、https で開くときだけ', async () => {
    expect((await headersOf(BASE)).get('strict-transport-security')).toBeNull()
    expect((await headersOf('https://a.example')).get('strict-transport-security')).toContain(
      'max-age=',
    )
  })
})

describe('ポモドーロ', () => {
  const post = (web: ReturnType<typeof app>, cookie: string, body: unknown, origin = BASE) =>
    web.request('/api/me/pomodoro', {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  it('変わったことを Server-Sent Events で知らせる', async () => {
    const events = createPomodoroEvents()
    const web = createWebApp({
      db,
      now: () => TEST_NOW,
      baseUrl: BASE,
      directory,
      auth: { kind: 'preview', sessionSecret: SECRET, user },
      pomodoro: { dm: fakeDm(), events },
    })
    const { cookie } = await login(web)
    const controller = new AbortController()
    const response = await web.request('/api/me/pomodoro/events', {
      headers: { cookie },
      signal: controller.signal,
    })
    expect(response.headers.get('content-type')).toContain('text/event-stream')
    const reader = response.body?.getReader()
    if (!reader) throw new Error('本文がありません')
    const decoder = new TextDecoder()
    let text = ''
    // 最初の ping のあとに、Discord での操作の知らせが届く
    text += decoder.decode((await reader.read()).value)
    events.notify(user.userId, 'action')
    while (!text.includes('event: change')) text += decoder.decode((await reader.read()).value)
    expect(text).toContain('data: action')
    controller.abort()
    await reader.cancel()
  })

  it('つないでおける画面の数を1人ごとに限り、閉じた分はまた使える', async () => {
    const events = createPomodoroEvents()
    const web = createWebApp({
      db,
      now: () => TEST_NOW,
      baseUrl: BASE,
      directory,
      auth: { kind: 'preview', sessionSecret: SECRET, user },
      pomodoro: { dm: fakeDm(), events },
    })
    const { cookie } = await login(web)
    const open = () => web.request('/api/me/pomodoro/events', { headers: { cookie } })
    const opened = await Promise.all(Array.from({ length: EVENT_STREAMS_MAX }, open))
    expect(opened.every((response) => response.status === 200)).toBe(true)
    expect((await open()).status).toBe(429)
    await opened[0]?.body?.cancel()
    await vi.waitFor(() => expect(events.watching(USER)).toBe(EVENT_STREAMS_MAX - 1))
    const again = await open()
    expect(again.status).toBe(200)
    await Promise.all([...opened.slice(1), again].map((response) => response.body?.cancel()))
  })

  it('まだ使っていなければ null', async () => {
    const { web, cookie } = await login()
    const response = await web.request('/api/me/pomodoro', { headers: { cookie } })
    expect(((await response.json()) as PomodoroResponse).pomodoro).toBeNull()
  })

  it('始めると残り時間を返し、DM の道具が無ければ送れなかったと返す', async () => {
    const { web, cookie } = await login()
    const response = await post(web, cookie, { action: 'start', workMinutes: 30, breakMinutes: 5 })
    const body = (await response.json()) as PomodoroResponse
    expect(body.pomodoro).toMatchObject({
      status: 'running',
      phase: 'work',
      remainingMs: 30 * 60_000,
      dmFailed: true,
    })
  })

  it('一時停止すると止まった残りを返す', async () => {
    const { web, cookie } = await login()
    await post(web, cookie, { action: 'start' })
    const body = (await (await post(web, cookie, { action: 'pause' })).json()) as PomodoroResponse
    expect(body.pomodoro?.status).toBe('paused')
  })

  it('知らない操作は 400、ほかのサイトからの送信は 403', async () => {
    const { web, cookie } = await login()
    expect((await post(web, cookie, { action: 'explode' })).status).toBe(400)
    expect((await post(web, cookie, { action: 'start' }, 'https://evil.example.com')).status).toBe(
      403,
    )
  })

  it('ログインしていなければ 401', async () => {
    expect((await app().request('/api/me/pomodoro')).status).toBe(401)
  })
})

describe('予期しないエラー', () => {
  it('同じ番号を、画面への返事とログの両方に出す', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { web, cookie } = await login()
    directory.guilds = () => {
      throw new Error('boom')
    }
    const response = await web.request('/api/me', { headers: { cookie } })
    expect(response.status).toBe(500)
    const body = (await response.json()) as { error: string; id: string }
    expect(body).toEqual({ error: 'internal', id: expect.stringMatching(/^E-/) })
    expect(log.mock.calls[0]?.[0]).toContain(body.id)
    log.mockRestore()
  })
})
