import { timingSafeEqual } from 'node:crypto'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'
import { secureHeaders } from 'hono/secure-headers'
import { streamSSE } from 'hono/streaming'
import { FEATURE_DEFAULT, isFeatureKey } from '../config/features.ts'
import { SODA_VERSION } from '../config/version.ts'
import { DIGEST_DEFAULT_HOUR } from '../core/digest.ts'
import { isOrganizer } from '../core/events.ts'
import { guidePageUrl } from '../core/guide.ts'
import { type AllowedGuilds, isGuildAllowed } from '../core/guild-access.ts'
import { summarizeMember } from '../core/member-summary.ts'
import { SCOPES, type Scope } from '../core/settings.ts'
import { type ChannelPlace, chosenId, placesOf, type TeamPlaces } from '../core/team-places.ts'
import type { Database } from '../db/client.ts'
import { getDigest, saveDigest } from '../db/digests.ts'
import {
  createEvent,
  createTeam,
  type EventView,
  findTeam,
  getEvent,
  joinTeam,
  leaveTeam,
  listParticipants,
  listTeams,
  membershipOf,
  placesInUse,
  registerParticipant,
  requeueEventTeams,
  setMemberRole,
  updateEvent,
  updateTeam,
} from '../db/events.ts'
import { countKeyPoints, listKeyPoints } from '../db/key-points.ts'
import { loadMemberSummaryInput } from '../db/member-summary.ts'
import { getPomodoro } from '../db/pomodoros.ts'
import { getGuildPreferences, setGuildPreferences } from '../db/preferences.ts'
import { canSeeProject } from '../db/project-access.ts'
import { loadProjectList, setFavorite } from '../db/project-list.ts'
import {
  addDeadline,
  closeDeadline,
  createProject,
  endProject,
  ensureIcsToken,
  findDeadline,
  findProject,
  findProjectByIcsToken,
  listAllDeadlines,
  listCalendarDeadlines,
  renameProject,
  reopenDeadline,
  reopenProject,
  setProjectVisibility,
  updateDeadline,
} from '../db/projects.ts'
import { listForHome } from '../db/reminders.ts'
import type { KeyPoint, Project, Team, WebSession } from '../db/schema.ts'
import { listGuildOverrides, writeOverride } from '../db/settings.ts'
import {
  joinProject,
  listProjectMembers,
  listTasks,
  moveMembersToParticipants,
} from '../db/tasks.ts'
import {
  createSession,
  deleteSession,
  findSession,
  type NewSession,
  SESSION_TTL_MS,
} from '../db/web-sessions.ts'
import { offFeatures } from '../i18n/report.ts'
import {
  announceDeleted,
  noteDeadline,
  noteProject,
  type ScopeOf,
} from '../services/change-notices.ts'
import type { GuildGateway } from '../services/discord-guild.ts'
import type { ChannelGateway } from '../services/gateway.ts'
import { guildTranslator } from '../services/locale.ts'
import { changePomodoro, type PomodoroDeps } from '../services/pomodoro.ts'
import { CannotRemoveTeams, postBoard, removeProject } from '../services/project-admin.ts'
import { refreshProjectBoard } from '../services/project-board.ts'
import { cancelReminderFromWeb, completeReminderFromWeb } from '../services/reminders.ts'
import { CannotRelink, relinkTeam, removeTeam } from '../services/team-sync.ts'
import { boardUrl } from '../ui/projects.ts'
import { causeOf, newErrorId } from '../utils/errors.ts'
import { DEFAULT_TIME_ZONE } from '../utils/time.ts'
import type {
  ApiDigest,
  ApiError,
  ApiKeyPoint,
  ApiProject,
  ApiTaskPlaces,
  BoardResult,
  CalendarResponse,
  CreatedResponse,
  EventPreviewResponse,
  FavoriteResponse,
  FeatureUpdate,
  GuildOptionsResponse,
  HomeResponse,
  KeyPointsResponse,
  MenuResponse,
  MeResponse,
  PomodoroResponse,
  ProjectDetailResponse,
  ProjectListResponse,
  RemindersResponse,
  TeamPlacesResponse,
} from './api-types.ts'
import type { DiscordDirectory, MemberPermissions } from './directory.ts'
import {
  buildEventView,
  isUserId,
  parseAssignInput,
  parseBoardMove,
  parseDeadlineInput,
  parseEventSettings,
  parseEventUpdate,
  parseProjectCreate,
  parseProjectUpdate,
  parseTeamInput,
} from './event-views.ts'
import { buildHomeView, buildReminderView, parseDigestUpdate } from './home-views.ts'
import { buildProjectCalendar, calendarUrl } from './ics.ts'
import { createLoginLimit } from './login-limit.ts'
import { buildProjectList } from './project-list-view.ts'
import { registerTaskRoutes } from './task-routes.ts'
import {
  buildPomodoroView,
  buildProjectView,
  buildSettingsView,
  canManageProject,
  parsePomodoroUpdate,
  parsePreferencesUpdate,
  type Viewer,
} from './views.ts'

// Web ダッシュボードの API とログイン、カレンダーの配信
// 必要なもの（DB、Discord の情報、ログインの方法）は外から受け取る。テストやプレビューで差し替えるため

/**
 * ログインの方法
 * - discord: Discord の OAuth2。本番と普段の開発で使う
 * - preview: 決まった利用者として即ログインする。デモ（scripts/demo/）だけが使う（Bot 本体からは作らない）
 * - none: ログインの設定が無い。カレンダーの配信だけ動かす
 */
export type WebAuth =
  | { kind: 'discord'; clientId: string; clientSecret: string; sessionSecret: string }
  | { kind: 'preview'; sessionSecret: string; user: NewSession }
  | { kind: 'none' }

export type WebDeps = {
  db: Database
  now: () => Date
  baseUrl: string
  directory: DiscordDirectory
  auth: WebAuth
  // Discord の API を呼ぶ関数。テストで偽物にする
  fetch?: typeof fetch
  // ポモドーロの DM を送る道具。無ければ DM は送れなかった扱いになる
  pomodoro?: Omit<PomodoroDeps, 'db'>
  // サーバーでタイムゾーンを決めていないときの値（SODA_DEFAULT_TIME_ZONE）
  defaultTimeZone?: string
  // 使い方のガイドを公開している場所（SODA_GUIDE_URL）。無ければリンクを出さない
  guideUrl?: string
  // 規約（terms.md）とプライバシーポリシー（privacy.md）を公開している場所（SODA_POLICY_URL）
  policyUrl?: string
  /** 使えるサーバー。サーバーの一覧は directory が絞るので、ログインの要らないカレンダーで使う */
  allowedGuilds?: AllowedGuilds
  /** 接続元。ログインの試しすぎを数えるのに使う。無ければ全員を同じ接続元とみなす */
  clientOf?: (c: Context) => string
  // イベントのチームを消すときに Discord のロールとチャンネルも消す道具。無ければチームは消せない
  guild?: GuildGateway
  // 変えたあとに Discord のボードを描き直す道具。無ければ見回りが描き直すのを待つ
  channels?: ChannelGateway
  // Bot のアプリケーション ID。権限が足りないときに「イベントも使う」の招待 URL を出すのに使う
  applicationId?: string
}

// カードに出す要点の数と、「すべて見る」で出す上限
const KEY_POINTS_ON_CARD = 3
const KEY_POINTS_MAX = 100

const keyPointView = (row: KeyPoint): ApiKeyPoint => ({
  id: row.id,
  note: row.note,
  messageUrl: row.messageUrl,
  createdAt: row.createdAt.toISOString(),
})

// DM を送る道具が無いとき。タイマーは動かし、送れなかったことだけ画面に出す
const NO_DM: PomodoroDeps['dm'] = {
  send: () => Promise.reject(new Error('DM を送る道具がありません')),
  edit: () => Promise.reject(new Error('DM を送る道具がありません')),
  remove: () => Promise.resolve(),
}

type AppEnv = { Variables: { session: WebSession } }

export const SESSION_COOKIE = 'soda_session'
const KEEPALIVE_MS = 25_000
// 1人が同時につないでおける画面の数。つないだままにする要求なので、限らないと1人で全部ふさげてしまう
export const EVENT_STREAMS_MAX = 10
// 受け取る本文の大きさ。いちばん長い入力（説明）でも数 KB なので十分に余る。限らないと、大きな本文1つでメモリが足りなくなる
export const BODY_MAX_BYTES = 64 * 1024
const STATE_COOKIE = 'soda_oauth_state'
const DISCORD_API = 'https://discord.com/api/v10'
// カレンダーの秘密の文字列の形。ensureIcsToken が作る base64url の 32 文字
const ICS_TOKEN = /^[\w-]{32}$/

const error = (
  c: Context,
  status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 503,
  code: ApiError['error'],
) => c.json<ApiError>({ error: code }, status)

function sameText(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a)
  const right = new TextEncoder().encode(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export function createWebApp(deps: WebDeps) {
  const { db, now, baseUrl, directory, auth, allowedGuilds } = deps
  const fetcher = deps.fetch ?? fetch
  const app = new Hono<AppEnv>()
  const origin = new URL(baseUrl).origin
  const secure = baseUrl.startsWith('https:')
  const sessionSecret = auth.kind === 'none' ? undefined : auth.sessionSecret
  // Discord にも手を入れる操作に渡す道具
  const tools = {
    ...(deps.guild ? { guild: deps.guild } : {}),
    ...(deps.channels ? { channels: deps.channels } : {}),
  }

  const policies = deps.policyUrl
    ? {
        policies: {
          terms: `${deps.policyUrl}/terms.md`,
          privacy: `${deps.policyUrl}/privacy.md`,
        },
      }
    : {}

  // 番号を画面とログの両方に出し、番号からログの行を探せるようにする
  app.onError((cause, c) => {
    const id = newErrorId()
    console.error(`[soda] Web の処理に失敗しました（番号: ${id}）`, cause)
    return c.json<ApiError>({ error: 'internal', id }, 500)
  })

  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        // ビルドした画面は、小さな画像や文字の形をファイルの中に埋め込むことがある
        imgSrc: ["'self'", 'data:', 'https://cdn.discordapp.com'],
        fontSrc: ["'self'", 'data:'],
        mediaSrc: ["'self'", 'data:'],
        // React Aria が、動かしている間だけ <style> を足す
        styleSrc: ["'self'", "'unsafe-inline'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        // ほかのサイトに埋め込んで、気づかずに押させるのを防ぐ
        frameAncestors: ["'none'"],
      },
      xFrameOptions: 'DENY',
      // http で開いたときに覚えさせると、手元で動かす人がその後 http で開けなくなる
      strictTransportSecurity: secure ? 'max-age=15552000' : false,
    }),
  )

  app.use('*', bodyLimit({ maxSize: BODY_MAX_BYTES, onError: (c) => error(c, 413, 'bad-request') }))

  app.get('/healthz', (c) => c.text('ok'))

  // カレンダーの配信。ログインは要らない（URL の秘密の部分を知っていることが鍵になる）
  app.get('/ics/:file', async (c) => {
    const token = c.req.param('file').replace(/\.ics$/, '')
    const project = ICS_TOKEN.test(token) ? await findProjectByIcsToken(db, token) : undefined
    if (!project || !isGuildAllowed(allowedGuilds, project.guildId)) {
      return c.text('Not Found', 404)
    }
    // カレンダーはサーバーのみんなが読むので、サーバーの言語で書く
    const t = await guildTranslator(db, project.guildId)
    const body = buildProjectCalendar(
      t,
      project,
      await listCalendarDeadlines(db, project.id),
      now(),
      boardUrl(project),
    )
    return c.body(body, 200, {
      'content-type': 'text/calendar; charset=utf-8',
      // 秘密の URL なので、途中の共有キャッシュには残さない
      'cache-control': 'private, max-age=300',
    })
  })

  // --- ログイン ---

  async function startSession(c: Context, user: NewSession) {
    if (!sessionSecret) throw new Error('ログインが無効なのにセッションを作ろうとしました')
    const session = await createSession(db, user, now())
    await setSignedCookie(c, SESSION_COOKIE, session.id, sessionSecret, {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      path: '/',
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    })
  }

  app.get('/auth/login', async (c) => {
    if (auth.kind === 'none') return c.redirect('/?login=disabled')
    if (auth.kind === 'preview') {
      await startSession(c, auth.user)
      return c.redirect('/')
    }
    // 別のサイトから勝手にログインを完了させられないよう、行きと帰りで同じ値を照らし合わせる
    const state = crypto.randomUUID()
    await setSignedCookie(c, STATE_COOKIE, state, auth.sessionSecret, {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      path: '/auth',
      maxAge: 600,
    })
    const params = new URLSearchParams({
      client_id: auth.clientId,
      redirect_uri: `${baseUrl}/auth/callback`,
      response_type: 'code',
      // 名前と参加しているサーバーだけ。メッセージなどは読まない
      scope: 'identify guilds',
      state,
      prompt: 'none',
    })
    return c.redirect(`https://discord.com/oauth2/authorize?${params}`)
  })

  const loginLimit = createLoginLimit()

  app.get('/auth/callback', async (c) => {
    if (auth.kind !== 'discord') return c.redirect('/')
    const expected = await getSignedCookie(c, auth.sessionSecret, STATE_COOKIE)
    deleteCookie(c, STATE_COOKIE, { path: '/auth' })
    const { code, state } = c.req.query()
    if (!code || !state || !expected || !sameText(state, expected)) {
      return c.redirect('/?login=failed')
    }
    const succeeded = loginLimit.begin(deps.clientOf?.(c) ?? '', now())
    if (!succeeded) return c.redirect('/?login=busy')

    const tokenResponse = await fetcher(`${DISCORD_API}/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: auth.clientId,
        client_secret: auth.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: `${baseUrl}/auth/callback`,
      }),
    })
    if (!tokenResponse.ok) return c.redirect('/?login=failed')
    const { access_token: accessToken } = (await tokenResponse.json()) as { access_token: string }
    const headers = { authorization: `Bearer ${accessToken}` }
    const [userResponse, guildsResponse] = await Promise.all([
      fetcher(`${DISCORD_API}/users/@me`, { headers }),
      fetcher(`${DISCORD_API}/users/@me/guilds`, { headers }),
    ])
    if (!userResponse.ok || !guildsResponse.ok) return c.redirect('/?login=failed')
    const user = (await userResponse.json()) as {
      id: string
      username: string
      global_name?: string | null
      avatar?: string | null
    }
    const guilds = (await guildsResponse.json()) as { id: string }[]
    succeeded()

    // 参加サーバーを確かめたらトークンは要らないので、Discord 側でも無効にしておく
    void fetcher(`${DISCORD_API}/oauth2/token/revoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: auth.clientId,
        client_secret: auth.clientSecret,
        token: accessToken,
      }),
    }).catch(() => {})

    await startSession(c, {
      userId: user.id,
      username: user.global_name || user.username,
      avatarUrl: user.avatar
        ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`
        : null,
      guildIds: guilds.map((guild) => guild.id),
    })
    return c.redirect('/')
  })

  app.post('/auth/logout', async (c) => {
    if (c.req.header('origin') !== origin) return error(c, 403, 'forbidden')
    if (sessionSecret) {
      const id = await getSignedCookie(c, sessionSecret, SESSION_COOKIE)
      if (id) await deleteSession(db, id)
    }
    deleteCookie(c, SESSION_COOKIE, { path: '/' })
    return c.body(null, 204)
  })

  // --- API ---

  app.use('/api/*', async (c, next) => {
    // 本人にだけ見せる内容なので、共有の PC や途中の機器に残さない
    c.header('cache-control', 'no-store')
    // 書き換えの要求は、このサイトの画面から来たものだけ受け付ける（他のサイトに仕込まれた送信を防ぐ）
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.header('origin') !== origin) {
      return error(c, 403, 'forbidden')
    }
    if (!sessionSecret) return error(c, 503, 'login-disabled')
    const id = await getSignedCookie(c, sessionSecret, SESSION_COOKIE)
    const session = id ? await findSession(db, id, now()) : undefined
    if (!session) return c.json<ApiError>({ error: 'unauthorized', ...policies }, 401)
    c.set('session', session)
    await next()
  })

  app.get('/api/me', (c) => {
    const session = c.get('session')
    const guilds = directory.guilds().filter((guild) => session.guildIds.includes(guild.id))
    return c.json<MeResponse>({
      user: { id: session.userId, username: session.username, avatarUrl: session.avatarUrl },
      guilds,
      limited: allowedGuilds !== undefined,
      hostGuideUrl: (allowedGuilds && guidePageUrl(deps.guideUrl, 'hostYourOwn')) ?? null,
    })
  })

  /**
   * そのサーバーを見てよいか。ログイン時に参加していて、Bot もいて、いまもメンバーであること
   * 権限はログイン時ではなく開くたびに Bot から確かめる。役職が変わったらすぐ反映させるため
   */
  async function memberOf(c: Context<AppEnv>, guildId: string) {
    const session = c.get('session')
    if (!session.guildIds.includes(guildId)) return undefined
    if (!directory.guilds().some((guild) => guild.id === guildId)) return undefined
    return directory.member(guildId, session.userId)
  }

  async function settingsFor(
    guildId: string,
    member: NonNullable<Awaited<ReturnType<typeof memberOf>>>,
  ) {
    const prefs = await getGuildPreferences(db, guildId)
    return buildSettingsView(
      guildId,
      directory.channels(guildId),
      await listGuildOverrides(db, guildId),
      member,
      prefs?.timeZone ?? deps.defaultTimeZone ?? DEFAULT_TIME_ZONE,
    )
  }

  // サーバー全体の設定（タイムゾーン）。Discord の設定パネルと同じく、サーバーの管理者だけが変えられる
  app.put('/api/guilds/:guildId/preferences', async (c) => {
    const guildId = c.req.param('guildId')
    const member = await memberOf(c, guildId)
    if (!member) return error(c, 404, 'not-found')
    const update = parsePreferencesUpdate(await c.req.json().catch(() => undefined))
    if (!update) return error(c, 400, 'bad-request')
    if (!member.manageGuild) return error(c, 403, 'forbidden')
    await setGuildPreferences(db, guildId, update, c.get('session').userId, now())
    return c.json(await settingsFor(guildId, member))
  })

  // ホーム。そのサーバーでの自分のタスク・1週間以内の締め切り・入っている場所（docs/features/home.md）
  app.get('/api/guilds/:guildId/home', async (c) => {
    const guildId = c.req.param('guildId')
    const member = await memberOf(c, guildId)
    if (!member) return error(c, 404, 'not-found')
    const userId = c.get('session').userId
    const input = await loadMemberSummaryInput(db, userId, [guildId], async (event) =>
      isOrganizer(member, event),
    )
    return c.json<HomeResponse>(buildHomeView(summarizeMember(input, now())))
  })

  // メニューに出す自分とサーバーの値（docs/features/web-dashboard.md の「メニュー」）
  app.get('/api/guilds/:guildId/menu', async (c) => {
    const guildId = c.req.param('guildId')
    const member = await memberOf(c, guildId)
    if (!member) return error(c, 404, 'not-found')
    const timeZone =
      (await getGuildPreferences(db, guildId))?.timeZone ??
      deps.defaultTimeZone ??
      DEFAULT_TIME_ZONE
    const row = await getDigest(db, c.get('session').userId)
    const digest: ApiDigest = row
      ? { enabled: row.enabled, hour: row.hour, timeZone: row.timeZone, dmFailed: row.dmFailed }
      : {
          enabled: false,
          hour: DIGEST_DEFAULT_HOUR,
          timeZone,
          dmFailed: false,
        }
    const settings = buildSettingsView(
      guildId,
      directory.channels(guildId),
      await listGuildOverrides(db, guildId),
      member,
      timeZone,
    )
    return c.json<MenuResponse>({
      digest,
      canConfigure: settings.canConfigure,
      guideUrl: deps.guideUrl ?? null,
      report: {
        version: SODA_VERSION,
        nodeVersion: process.versions.node,
        off: offFeatures((key) => settings.guild.overrides[key] ?? FEATURE_DEFAULT),
        webAvailable: true,
        timeZone,
      },
    })
  })

  // 自分のリマインダー。本人だけのもので、どのサーバーから開いても同じ（docs/features/reminders.md）
  const remindersOf = async (userId: string) => ({
    reminders: (await listForHome(db, userId, now()))
      .map(buildReminderView)
      .filter((row) => row !== undefined),
  })

  app.get('/api/me/reminders', async (c) =>
    c.json<RemindersResponse>(await remindersOf(c.get('session').userId)),
  )

  // 完了・取り消し。本人のもの以外と、もうできない状態のものは見つからない扱いにする（あるかどうかを教えない）
  app.post('/api/me/reminders/:id/:action{done|cancel}', async (c) => {
    const id = Number(c.req.param('id'))
    if (!Number.isSafeInteger(id) || id <= 0) return error(c, 400, 'bad-request')
    const userId = c.get('session').userId
    const changed =
      c.req.param('action') === 'done'
        ? await completeReminderFromWeb(db, deps.channels, id, userId, now())
        : await cancelReminderFromWeb(db, id, userId, now())
    if (!changed) return error(c, 404, 'not-found')
    return c.json<RemindersResponse>(await remindersOf(userId))
  })

  // 毎日のまとめの設定。本人だけのもので、どのサーバーから開いても同じ
  app.put('/api/me/digest', async (c) => {
    const update = parseDigestUpdate(await c.req.json().catch(() => undefined))
    if (!update) return error(c, 400, 'bad-request')
    const userId = c.get('session').userId
    const before = await getDigest(db, userId)
    const row = await saveDigest(db, userId, { ...update, locale: before?.locale ?? null }, now())
    return c.json<ApiDigest>({
      enabled: row.enabled,
      hour: row.hour,
      timeZone: row.timeZone,
      dmFailed: row.dmFailed,
    })
  })

  app.get('/api/guilds/:guildId/settings', async (c) => {
    const guildId = c.req.param('guildId')
    const member = await memberOf(c, guildId)
    if (!member) return error(c, 404, 'not-found')
    return c.json(await settingsFor(guildId, member))
  })

  app.put('/api/guilds/:guildId/features', async (c) => {
    const guildId = c.req.param('guildId')
    const member = await memberOf(c, guildId)
    if (!member) return error(c, 404, 'not-found')

    const update = parseFeatureUpdate(await c.req.json().catch(() => undefined))
    if (!update) return error(c, 400, 'bad-request')

    // 範囲の ID がこのサーバーのもので、種類も合っているか
    const channel = directory.channels(guildId).find((ch) => ch.id === update.scopeId)
    const validScope =
      update.scope === 'guild'
        ? update.scopeId === guildId
        : channel?.kind === (update.scope === 'category' ? 'category' : 'text')
    if (!validScope) return error(c, 400, 'bad-request')

    const allowed =
      update.scope === 'guild' ? member.manageGuild : member.manageChannel(update.scopeId)
    if (!allowed) return error(c, 403, 'forbidden')

    await writeOverride(db, { ...update, guildId, userId: c.get('session').userId }, now())
    return c.json(await settingsFor(guildId, member))
  })

  // プロジェクトのチャンネルの要点をすべて（カードの「すべて見る」）
  app.get('/api/guilds/:guildId/projects/:projectId/key-points', async (c) => {
    const found = await projectFor(c)
    if (!found) return error(c, 404, 'not-found')
    const keyPoints = await keyPointsFor(found.project, found.viewer)
    if (!keyPoints) return error(c, 404, 'not-found')
    const rows = await listKeyPoints(db, found.project.channelId, KEY_POINTS_MAX)
    return c.json<KeyPointsResponse>({ keyPoints: rows.map(keyPointView) })
  })

  // 「プロジェクト」のタブの一覧。イベントとプロジェクトをまとめて返す
  app.get('/api/guilds/:guildId/project-list', async (c) => {
    const guildId = c.req.param('guildId')
    const member = await memberOf(c, guildId)
    if (!member) return error(c, 404, 'not-found')
    const { userId } = c.get('session')
    const rows = await loadProjectList(db, guildId, { ...member, userId })
    return c.json<ProjectListResponse>(buildProjectList(rows, userId, member, now()))
  })

  // お気に入り。本人の一覧だけが変わるので、見られる人ならだれでも付けられる
  app.put('/api/guilds/:guildId/projects/:projectId/favorite', async (c) => {
    const found = await projectFor(c)
    if (!found) return error(c, 404, 'not-found')
    const body = (await c.req.json().catch(() => ({}))) as { favorite?: unknown }
    if (typeof body.favorite !== 'boolean') return error(c, 400, 'bad-request')
    const key = { userId: found.viewer.userId, projectId: found.project.id }
    await setFavorite(db, key, body.favorite, now())
    return c.json<FavoriteResponse>({ favorite: body.favorite })
  })

  // 一覧で選んだものの中身。見出しを切り替えるたびに読み直さなくて済むよう、1回で返す（タスクだけは別に読む）
  app.get('/api/guilds/:guildId/projects/:projectId', async (c) => {
    const found = await projectFor(c)
    if (!found) return error(c, 404, 'not-found')
    const { project, member, viewer } = found
    const view = await getEvent(db, project.id)
    return c.json<ProjectDetailResponse>({
      project: await projectResponse(project, viewer),
      event: view ? await eventResponse(c, view, member) : null,
      tasks: await taskPlaces(project.id, viewer.userId, view && isOrganizer(member, view.event)),
    })
  })

  /** 見られるタスクの場所。organizer はイベントのときだけ渡す */
  async function taskPlaces(
    projectId: number,
    userId: string,
    organizer: boolean | undefined,
  ): Promise<ApiTaskPlaces | null> {
    if (organizer === undefined) return { teams: [], own: null, canOverview: false }
    const own = (await membershipOf(db, projectId, userId))?.teamId ?? null
    // チームに入っていない参加者には、見られるタスクが無い
    if (!organizer && own === null) return null
    const teams = (await listTeams(db, projectId)).filter((team) => organizer || team.id === own)
    return {
      teams: teams.map((team) => ({ id: team.id, name: team.name })),
      own,
      canOverview: organizer,
    }
  }

  app.post('/api/guilds/:guildId/projects/:projectId/calendar', async (c) => {
    const found = await projectFor(c)
    if (!found) return error(c, 404, 'not-found')
    const { project, member } = found

    const body = (await c.req.json().catch(() => ({}))) as { renew?: unknown }
    const renew = body.renew === true
    // 作り直しは古い URL を使えなくするので、Discord のコマンドと同じ人だけに許す
    if (renew && project.createdBy !== c.get('session').userId && !member.manageGuild) {
      return error(c, 403, 'forbidden')
    }
    const token = await ensureIcsToken(db, project.id, renew)
    if (!token) return error(c, 404, 'not-found')
    return c.json<CalendarResponse>({ url: calendarUrl(baseUrl, token) })
  })

  /** 公開範囲の外の人には、ほかのサーバーのものと同じく「無い」と返す */
  const canSee = (c: Context<AppEnv>, member: MemberPermissions, projectId: number) =>
    canSeeProject(db, projectId, { ...member, userId: c.get('session').userId })

  // --- プロジェクトを作る・変える ---

  const viewerOf = (c: Context<AppEnv>, member: MemberPermissions): Viewer => ({
    userId: c.get('session').userId,
    manageGuild: member.manageGuild,
    canView: member.canView,
  })

  async function projectResponse(project: Project, viewer: Viewer): Promise<ApiProject> {
    const channel = directory.channels(project.guildId).find((ch) => ch.id === project.channelId)
    return buildProjectView(
      project,
      await listAllDeadlines(db, project.id),
      channel?.name ?? null,
      now(),
      viewer,
      (await getEvent(db, project.id)) !== undefined,
      await keyPointsFor(project, viewer),
    )
  }

  /** カードに出す要点。チャンネルを見られる人だけに、進行中のものだけ出す */
  async function keyPointsFor(project: Project, viewer: Viewer): Promise<ApiProject['keyPoints']> {
    if (project.status !== 'active' || !viewer.canView?.(project.channelId)) return null
    const [latest, total] = await Promise.all([
      listKeyPoints(db, project.channelId, KEY_POINTS_ON_CARD),
      countKeyPoints(db, project.channelId),
    ])
    return { total, latest: latest.map(keyPointView) }
  }

  /** プロジェクトと見ている人。ほかのサーバーのものと、公開範囲の外のものは見えない */
  async function projectFor(c: Context<AppEnv>) {
    const guildId = c.req.param('guildId') ?? ''
    const member = await memberOf(c, guildId)
    const project = await findProject(db, Number(c.req.param('projectId')))
    if (!member || !project || project.guildId !== guildId) return undefined
    if (!(await canSee(c, member, project.id))) return undefined
    const event = (await getEvent(db, project.id))?.event
    const viewer = viewerOf(c, member)
    // 終える・名前を変えるのは、作った人と管理者。イベントなら運営も
    const canManage =
      canManageProject(viewer, project) || (event !== undefined && isOrganizer(member, event))
    return { project, member, viewer, event, canManage }
  }

  /** ボードを出す。出せなくても投げず、権限のせいかどうかを返す（プロジェクトはもうできているため） */
  async function publishBoard(project: Project, channelId: string): Promise<BoardResult> {
    if (!deps.channels) return 'failed'
    try {
      await postBoard(db, deps.channels, project, channelId, now())
      return 'posted'
    } catch (cause) {
      console.error('[soda] Web からボードを出せませんでした', cause)
      return causeOf(cause).kind === 'permission' ? 'forbidden' : 'failed'
    }
  }

  /** 変更のお知らせのスイッチを確かめるための、チャンネルの位置 */
  const scopeOf: ScopeOf = (guildId, channelId) => ({
    guildId,
    channelId,
    categoryId: directory.channels(guildId).find((ch) => ch.id === channelId)?.parentId ?? null,
  })

  /** 変えたあとにボードを描き直す。描き直せなくても変更は済んでいるので、エラーにはしない */
  async function refreshQuietly(projectId: number) {
    const latest = await findProject(db, projectId)
    if (!latest || !deps.channels) return latest
    await refreshProjectBoard(db, deps.channels, latest, now()).catch((cause) =>
      console.error('[soda] Web から変えたあとにボードを描き直せませんでした', cause),
    )
    return findProject(db, projectId)
  }

  /** ボードを出せるチャンネル。このサーバーのテキストチャンネルで、本人が書き込めること */
  const postable = (guildId: string, member: MemberPermissions, channelId: string) =>
    directory
      .channels(guildId)
      .some((ch) => ch.id === channelId && ch.kind === 'text' && member.canPost(ch.id))

  /** カテゴリーの順、その中はチャンネルの順。Discord の左の並びと同じにし、カテゴリーの名前を付ける */
  function inDiscordOrder<Item extends { parentId: string | null; position: number }>(
    guildId: string,
    items: readonly Item[],
  ) {
    const all = directory.channels(guildId)
    const parentOf = (item: Item) => all.find((ch) => ch.id === item.parentId)
    const orderOf = (item: Item) => parentOf(item)?.position ?? -1
    return [...items]
      .sort((a, b) => orderOf(a) - orderOf(b) || a.position - b.position)
      .map((item) => ({ ...item, categoryName: parentOf(item)?.name ?? null }))
  }

  // 作る画面の選択肢
  app.get('/api/guilds/:guildId/options', async (c) => {
    const guildId = c.req.param('guildId')
    const member = await memberOf(c, guildId)
    if (!member) return error(c, 404, 'not-found')
    const channels = inDiscordOrder(
      guildId,
      directory.channels(guildId).filter((ch) => ch.kind === 'text' && member.canPost(ch.id)),
    ).map(({ id, name, categoryName }) => ({ id, name, categoryName }))
    return c.json<GuildOptionsResponse>({
      channels,
      roles: directory.roles(guildId),
      canCreateEvent: member.manageGuild,
    })
  })

  app.post('/api/guilds/:guildId/projects', async (c) => {
    const guildId = c.req.param('guildId')
    const member = await memberOf(c, guildId)
    if (!member) return error(c, 404, 'not-found')
    const input = parseProjectCreate(await c.req.json().catch(() => undefined))
    if (!input) return error(c, 400, 'bad-request')
    // イベントを作れるのはサーバーの管理者だけ（Discord の /イベント 作成 と同じ）
    if (input.event && !member.manageGuild) return error(c, 403, 'forbidden')
    if (!postable(guildId, member, input.channelId)) return error(c, 403, 'forbidden')
    const roleId = input.event?.organizerRoleId
    if (roleId && !directory.roles(guildId).some((role) => role.id === roleId)) {
      return error(c, 400, 'bad-request')
    }
    const userId = c.get('session').userId
    const at = now()
    const project = await createProject(
      db,
      { guildId, channelId: input.channelId, name: input.name, createdBy: userId },
      at,
    )
    if (!project) return error(c, 409, 'conflict')
    if (input.event) {
      await createEvent(
        db,
        { projectId: project.id, guildId, ...input.event, createdBy: userId },
        at,
      )
    } else {
      // 作った人は最初からリーダー。タスクを割り当てられるように
      const { username } = c.get('session')
      await joinProject(
        db,
        { projectId: project.id, userId, displayName: username, role: 'leader' },
        at,
      )
    }
    const board = await publishBoard(project, input.channelId)
    return c.json<CreatedResponse>({ id: project.id, board }, 201)
  })

  app.patch('/api/guilds/:guildId/projects/:projectId', async (c) => {
    const found = await projectFor(c)
    if (!found) return error(c, 404, 'not-found')
    if (!found.canManage) return error(c, 403, 'forbidden')
    const input = parseProjectUpdate(await c.req.json().catch(() => undefined))
    if (!input) return error(c, 400, 'bad-request')
    if ('visibility' in input) {
      const saved = await setProjectVisibility(db, found.project.id, input.visibility, now())
      return c.json(await projectResponse(saved ?? found.project, found.viewer))
    }
    if (found.project.status !== 'active') return error(c, 409, 'conflict')
    const renamed = await renameProject(db, found.project.id, input.name, now())
    if (!renamed) return error(c, 409, 'conflict')
    // チームのロールの名前に「イベント名」が入るので、付け直す
    await requeueEventTeams(db, renamed.id, now())
    await noteProject(db, found.project, { by: found.viewer.userId, now: now() })
    const latest = (await refreshQuietly(renamed.id)) ?? renamed
    return c.json(await projectResponse(latest, found.viewer))
  })

  // ボードを出し直す・別のチャンネルに移す
  app.post('/api/guilds/:guildId/projects/:projectId/board', async (c) => {
    const found = await projectFor(c)
    if (!found) return error(c, 404, 'not-found')
    // イベントのボードは運営だけ（Discord の /イベント ボード と同じ）。プロジェクトはだれでも
    if (found.event && !isOrganizer(found.member, found.event)) return error(c, 403, 'forbidden')
    if (found.project.status !== 'active') return error(c, 409, 'conflict')
    const input = parseBoardMove(await c.req.json().catch(() => undefined))
    if (!input) return error(c, 400, 'bad-request')
    if (!postable(found.project.guildId, found.member, input.channelId)) {
      return error(c, 403, 'forbidden')
    }
    if (!deps.channels) return error(c, 503, 'unavailable')
    try {
      await postBoard(db, deps.channels, found.project, input.channelId, now())
    } catch (cause) {
      if (causeOf(cause).kind !== 'permission') throw cause
      return error(c, 409, 'cannot-post')
    }
    await noteProject(db, found.project, { by: found.viewer.userId, now: now() })
    const latest = (await findProject(db, found.project.id)) ?? found.project
    return c.json(await projectResponse(latest, found.viewer))
  })

  app.post('/api/guilds/:guildId/projects/:projectId/end', async (c) => {
    const found = await projectFor(c)
    if (!found) return error(c, 404, 'not-found')
    if (!found.canManage) return error(c, 403, 'forbidden')
    if (await endProject(db, found.project.id, now())) {
      await noteProject(db, found.project, { by: found.viewer.userId, now: now() })
    }
    const latest = (await refreshQuietly(found.project.id)) ?? found.project
    return c.json(await projectResponse(latest, found.viewer))
  })

  // 終了を取り消す。終了と同じ人だけ
  app.post('/api/guilds/:guildId/projects/:projectId/reopen', async (c) => {
    const found = await projectFor(c)
    if (!found) return error(c, 404, 'not-found')
    if (!found.canManage) return error(c, 403, 'forbidden')
    if (found.project.status !== 'ended') return error(c, 409, 'conflict')
    if (await reopenProject(db, found.project.id, now())) {
      await noteProject(db, found.project, { by: found.viewer.userId, now: now() })
    }
    const latest = (await refreshQuietly(found.project.id)) ?? found.project
    return c.json(await projectResponse(latest, found.viewer))
  })

  app.delete('/api/guilds/:guildId/projects/:projectId', async (c) => {
    const found = await projectFor(c)
    if (!found) return error(c, 404, 'not-found')
    // 消すのは作った人と管理者だけ。運営ロールの人でも、イベントごと消すことはできない
    if (!canManageProject(found.viewer, found.project)) return error(c, 403, 'forbidden')
    try {
      await removeProject(db, tools, found.project)
    } catch (cause) {
      if (cause instanceof CannotRemoveTeams) return error(c, 503, 'unavailable')
      throw cause
    }
    if (deps.channels) {
      await announceDeleted(db, deps.channels, scopeOf, found.project, found.viewer.userId)
    }
    return c.json({ ok: true })
  })

  /** イベントにしたときに運営になる人と、変わるタスクの数 */
  async function eventChange(project: Project, organizerRoleId: string | null) {
    const open = (await listTasks(db, project.id, null)).filter((task) => task.status === 'open')
    const people = new Set([
      ...(await listProjectMembers(db, project.id)).map((row) => row.userId),
      ...open.flatMap((task) => task.assigneeId ?? []),
    ])
    const checked = await Promise.all(
      [...people].map(async (userId) => {
        const perms = await directory.member(project.guildId, userId)
        return perms && isOrganizer(perms, { organizerRoleId }) ? [userId] : []
      }),
    )
    const organizerIds = checked.flat()
    return {
      organizerIds,
      preview: {
        tasks: open.length,
        unassigned: open.filter(
          (task) => task.assigneeId !== null && !organizerIds.includes(task.assigneeId),
        ).length,
      } satisfies EventPreviewResponse,
    }
  }

  // イベントにする前の確認に出す数。運営ロールで変わるので、選んだロールを受け取る
  app.get('/api/guilds/:guildId/projects/:projectId/event-preview', async (c) => {
    const found = await projectFor(c)
    if (!found) return error(c, 404, 'not-found')
    if (!found.member.manageGuild) return error(c, 403, 'forbidden')
    if (found.event || found.project.status !== 'active') return error(c, 409, 'conflict')
    const { preview } = await eventChange(found.project, c.req.query('role') || null)
    return c.json<EventPreviewResponse>(preview)
  })

  // 今のプロジェクトをイベントにする
  app.post('/api/guilds/:guildId/projects/:projectId/event', async (c) => {
    const found = await projectFor(c)
    if (!found) return error(c, 404, 'not-found')
    if (!found.member.manageGuild) return error(c, 403, 'forbidden')
    if (found.event || found.project.status !== 'active') return error(c, 409, 'conflict')
    const settings = parseEventSettings(await c.req.json().catch(() => undefined))
    if (!settings) return error(c, 400, 'bad-request')
    const roleId = settings.organizerRoleId
    if (roleId && !directory.roles(found.project.guildId).some((role) => role.id === roleId)) {
      return error(c, 400, 'bad-request')
    }
    const { organizerIds } = await eventChange(found.project, roleId)
    await createEvent(
      db,
      {
        projectId: found.project.id,
        guildId: found.project.guildId,
        ...settings,
        createdBy: found.viewer.userId,
      },
      now(),
    )
    // 参加者の表はイベントを指すので、イベントを作ってから移す
    await moveMembersToParticipants(db, found.project.id, organizerIds, now())
    await refreshQuietly(found.project.id)
    return c.json<CreatedResponse>({ id: found.project.id, board: 'posted' }, 201)
  })

  // 締め切りを足す。だれでも足せる（Discord と同じ）
  app.post('/api/guilds/:guildId/projects/:projectId/deadlines', async (c) => {
    const found = await projectFor(c)
    if (!found) return error(c, 404, 'not-found')
    if (found.project.status !== 'active') return error(c, 409, 'conflict')
    const input = parseDeadlineInput(await c.req.json().catch(() => undefined), true)
    if (!input?.title || !input.dueAt) return error(c, 400, 'bad-request')
    const dueAt = new Date(input.dueAt)
    // 過ぎた日時は受け付けない（Discord と同じ）
    if (dueAt.getTime() <= now().getTime()) return error(c, 400, 'bad-request')
    const added = await addDeadline(
      db,
      {
        projectId: found.project.id,
        title: input.title,
        description: input.description ?? null,
        dueAt,
        createdBy: found.viewer.userId,
      },
      now(),
    )
    await noteDeadline(db, found.project, added.id, null, {
      by: found.viewer.userId,
      now: now(),
    })
    const latest = (await refreshQuietly(found.project.id)) ?? found.project
    return c.json(await projectResponse(latest, found.viewer))
  })

  // 締め切りを完了にする・取り消す・名前や日時を変える
  app.patch('/api/guilds/:guildId/projects/:projectId/deadlines/:deadlineId', async (c) => {
    const found = await projectFor(c)
    if (!found) return error(c, 404, 'not-found')
    if (found.project.status !== 'active') return error(c, 409, 'conflict')
    const deadline = await findDeadline(db, Number(c.req.param('deadlineId')))
    if (deadline?.projectId !== found.project.id) return error(c, 404, 'not-found')
    const input = parseDeadlineInput(await c.req.json().catch(() => undefined), false)
    if (!input) return error(c, 400, 'bad-request')
    const noteChange = () =>
      noteDeadline(db, found.project, deadline.id, deadline, {
        by: found.viewer.userId,
        now: now(),
      })
    // 未完了に戻す。完了と同じく、だれでも（押し間違えた人が直せるように）
    if (input.status === 'open') {
      if (!(await reopenDeadline(db, deadline.id, now()))) return error(c, 409, 'conflict')
      await noteChange()
      const latest = (await refreshQuietly(found.project.id)) ?? found.project
      return c.json(await projectResponse(latest, found.viewer))
    }
    if (deadline.status !== 'open') return error(c, 409, 'conflict')
    // 完了はだれでも（片付けた人が押せばいいので）。それ以外は、足した人・作った人・管理者
    const canEdit =
      canManageProject(found.viewer, found.project) || deadline.createdBy === found.viewer.userId
    if (input.status !== 'done' && !canEdit) return error(c, 403, 'forbidden')
    const at = now()
    if (input.status === 'done' || input.status === 'cancelled') {
      await closeDeadline(db, deadline.id, input.status, found.viewer.userId, at)
    } else {
      const dueAt = input.dueAt ? new Date(input.dueAt) : undefined
      if (dueAt && dueAt.getTime() <= at.getTime()) return error(c, 400, 'bad-request')
      await updateDeadline(
        db,
        deadline.id,
        {
          ...(input.title ? { title: input.title } : {}),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(dueAt ? { dueAt } : {}),
        },
        at,
      )
    }
    await noteChange()
    const latest = (await refreshQuietly(found.project.id)) ?? found.project
    return c.json(await projectResponse(latest, found.viewer))
  })

  // ポモドーロはサーバーに関係なく本人のものなので、memberOf は使わない
  const pomodoroDeps: PomodoroDeps = { db, dm: NO_DM, ...deps.pomodoro }

  app.get('/api/me/pomodoro', async (c) => {
    const row = await getPomodoro(db, c.get('session').userId)
    return c.json<PomodoroResponse>({ pomodoro: row ? buildPomodoroView(row, now()) : null })
  })

  // 区切りが進んだり Discord で操作されたりしたら、開いている画面に知らせる（Server-Sent Events）
  // 画面は知らせを受けたら /api/me/pomodoro を取り直す。中身を送らないのは、取り直す道を1つにするため
  app.get('/api/me/pomodoro/events', (c) => {
    const events = pomodoroDeps.events
    if (!events) return error(c, 404, 'not-found')
    const { id: sessionId, userId } = c.get('session')
    if (events.watching(userId) >= EVENT_STREAMS_MAX) return error(c, 429, 'bad-request')
    return streamSSE(c, async (stream) => {
      const unsubscribe = events.subscribe(userId, (change) => {
        void stream.writeSSE({ event: 'change', data: change })
      })
      stream.onAbort(unsubscribe)
      // 途中の機器に切られないよう、ときどき空の知らせを送る。切れてもブラウザがつなぎ直す
      // つないだまま期限が切れた・ログアウトしたときは、ここで終える
      while (!stream.aborted && (await findSession(db, sessionId, now()))) {
        await stream.writeSSE({ event: 'ping', data: '' })
        await stream.sleep(KEEPALIVE_MS)
      }
      unsubscribe()
    })
  })

  app.post('/api/me/pomodoro', async (c) => {
    const update = parsePomodoroUpdate(await c.req.json().catch(() => undefined))
    if (!update) return error(c, 400, 'bad-request')
    const userId = c.get('session').userId
    const at = now()
    await changePomodoro(pomodoroDeps, userId, update.action, at, {
      lengths: update,
      ...(update.locale ? { locale: update.locale } : {}),
    })
    // 止まっているのに一時停止を押したなど、何も変わらなかったときも今の状態を返す。画面はそれで描き直せば済む
    const row = await getPomodoro(db, userId)
    return c.json<PomodoroResponse>({ pomodoro: row ? buildPomodoroView(row, at) : null })
  })

  // --- イベント ---

  /** イベントと、見ている人。ほかのサーバーのものと、公開範囲の外のものは見えない */
  async function eventFor(c: Context<AppEnv>) {
    const guildId = c.req.param('guildId') ?? ''
    const member = await memberOf(c, guildId)
    const view = await getEvent(db, Number(c.req.param('projectId')))
    if (!member || !view || view.project.guildId !== guildId) return undefined
    if (!(await canSee(c, member, view.project.id))) return undefined
    return { view, member }
  }

  async function eventResponse(c: Context<AppEnv>, view: EventView, member: MemberPermissions) {
    const channel = directory
      .channels(view.project.guildId)
      .find((ch) => ch.id === view.project.channelId)
    return buildEventView({
      view,
      teams: await listTeams(db, view.project.id),
      participants: await listParticipants(db, view.project.id),
      channelName: channel?.name ?? null,
      canManage: isOrganizer(member, view.event),
      canEditRole: member.manageGuild,
      canDelete: canManageProject(viewerOf(c, member), view.project),
      applicationId: deps.applicationId,
    })
  }

  /** 変えたあと。Discord のボードを描き直し、最新のイベントを返す */
  async function afterChange(c: Context<AppEnv>, projectId: number, member: MemberPermissions) {
    await refreshQuietly(projectId)
    const latest = await getEvent(db, projectId)
    if (!latest) return error(c, 404, 'not-found')
    return c.json(await eventResponse(c, latest, member))
  }

  /** 運営が操作できる、進行中のイベント。だめなら返すエラー */
  async function managedEvent(c: Context<AppEnv>) {
    const found = await eventFor(c)
    if (!found) return { refused: error(c, 404, 'not-found') }
    if (!isOrganizer(found.member, found.view.event)) return { refused: error(c, 403, 'forbidden') }
    if (found.view.project.status !== 'active') return { refused: error(c, 409, 'conflict') }
    return found
  }

  /** このイベントのチーム */
  async function teamIn(c: Context<AppEnv>, projectId: number) {
    const team = await findTeam(db, Number(c.req.param('teamId')))
    return team?.projectId === projectId ? team : undefined
  }

  app.patch('/api/guilds/:guildId/events/:projectId', async (c) => {
    const found = await managedEvent(c)
    if ('refused' in found) return found.refused
    const { view, member } = found
    const update = parseEventUpdate(await c.req.json().catch(() => undefined))
    if (!update) return error(c, 400, 'bad-request')
    const roleChanged =
      update.organizerRoleId !== undefined && update.organizerRoleId !== view.event.organizerRoleId
    if (roleChanged) {
      // 運営ロールを変えると、運営になる人が変わる。サーバーの管理者だけ（イベントを作れる人と同じ）
      if (!member.manageGuild) return error(c, 403, 'forbidden')
      const roleId = update.organizerRoleId
      if (roleId && !directory.roles(view.project.guildId).some((role) => role.id === roleId)) {
        return error(c, 400, 'bad-request')
      }
    }
    const at = now()
    const saved = await updateEvent(db, view.event.projectId, update, view.event.version, at)
    if (!saved) return error(c, 409, 'conflict')
    // チャンネルの権限に運営ロールが入っているので、チームを作り直しの列に戻す
    if (roleChanged) await requeueEventTeams(db, view.project.id, at)
    return afterChange(c, view.project.id, member)
  })

  /**
   * チームに使える既存のロールとチャンネル。画面の選択肢と、送られてきたものの確認の両方に使う
   * 本人が見られないチャンネルは、名前も出さない
   */
  async function teamPlaces(
    view: EventView,
    member: MemberPermissions,
    teamId?: number,
  ): Promise<TeamPlacesResponse> {
    const { guildId } = view.project
    const used = await placesInUse(db, guildId, teamId)
    const usedBy = (id: string) => used.get(id) ?? null
    const channels = inDiscordOrder(
      guildId,
      directory.teamChannels(guildId).filter((ch) => member.canView(ch.id)),
    )
    const ofKind = (kind: ChannelPlace) =>
      channels
        .filter((ch) => ch.kind === kind)
        .map((ch) => ({
          id: ch.id,
          name: ch.name,
          categoryName: ch.categoryName,
          blocked: used.has(ch.id) ? ('used' as const) : ch.usable ? null : ('no-access' as const),
          usedBy: usedBy(ch.id),
        }))
    return {
      roles: directory.teamRoles(guildId).map((role) => ({
        id: role.id,
        name: role.name,
        blocked: used.has(role.id)
          ? 'used'
          : role.id === view.event.organizerRoleId
            ? 'organizer'
            : role.blocked,
        usedBy: usedBy(role.id),
      })),
      text: ofKind('text'),
      voice: ofKind('voice'),
    }
  }

  /**
   * 選んだロールとチャンネルを使ってよいか。だめなら返すエラー
   * サーバーの管理者だけ。運営ロールの人に許すと、選んだロールを自分に付けたり、見られないチャンネルを開けたりできるため
   */
  async function refusePlaces(
    c: Context<AppEnv>,
    found: { view: EventView; member: MemberPermissions },
    places: TeamPlaces,
    team?: Team,
  ) {
    if (!found.member.manageGuild) return error(c, 403, 'forbidden')
    const options = await teamPlaces(found.view, found.member, team?.id)
    const current = team && placesOf(team)
    const allowed = (key: keyof TeamPlaces, list: { id: string; blocked: string | null }[]) => {
      const id = chosenId(places[key])
      // 前から選んでいるものは、あとで使えなくなっていても、名前や定員だけを変えられるようにする
      if (id === null || current?.[key] === id) return true
      return list.some((option) => option.id === id && option.blocked === null)
    }
    const fine =
      allowed('role', options.roles) &&
      allowed('text', options.text) &&
      allowed('voice', options.voice)
    return fine ? undefined : error(c, 400, 'bad-request')
  }

  // 既存のロールとチャンネルの候補。?team= は、いま編集しているチーム
  app.get('/api/guilds/:guildId/events/:projectId/places', async (c) => {
    const found = await managedEvent(c)
    if ('refused' in found) return found.refused
    if (!found.member.manageGuild) return error(c, 403, 'forbidden')
    const teamId = Number(c.req.query('team')) || undefined
    return c.json<TeamPlacesResponse>(await teamPlaces(found.view, found.member, teamId))
  })

  app.post('/api/guilds/:guildId/events/:projectId/teams', async (c) => {
    const found = await managedEvent(c)
    if ('refused' in found) return found.refused
    const { view, member } = found
    const input = parseTeamInput(await c.req.json().catch(() => undefined), true)
    if (!input?.name) return error(c, 400, 'bad-request')
    const refused = input.places && (await refusePlaces(c, found, input.places))
    if (refused) return refused
    const created = await createTeam(
      db,
      {
        projectId: view.project.id,
        name: input.name,
        capacity: input.capacity ?? null,
        recruiting: input.recruiting ?? false,
        createdBy: c.get('session').userId,
        ...(input.places ? { places: input.places } : {}),
      },
      now(),
    )
    if (!created) return error(c, 409, 'conflict')
    return afterChange(c, view.project.id, member)
  })

  app.patch('/api/guilds/:guildId/events/:projectId/teams/:teamId', async (c) => {
    const found = await managedEvent(c)
    if ('refused' in found) return found.refused
    const { view, member } = found
    const team = await teamIn(c, view.project.id)
    if (!team) return error(c, 404, 'not-found')
    const input = parseTeamInput(await c.req.json().catch(() => undefined), false)
    if (!input) return error(c, 400, 'bad-request')
    const { places, ...rest } = input
    const refused = places && (await refusePlaces(c, found, places, team))
    if (refused) return refused
    // 同じ名前があれば、表の決まり（イベントの中で名前は重ならない）で書き換えに失敗する
    const saved = await updateTeam(db, team.id, rest, now()).catch(() => undefined)
    if (!saved) return error(c, 409, 'conflict')
    // 前のロールを消すこともあるので、名前が通ってから選び直す
    if (places) {
      try {
        await relinkTeam(db, tools, team.id, places, now())
      } catch (cause) {
        if (cause instanceof CannotRelink) return error(c, 503, 'unavailable')
        throw cause
      }
    }
    return afterChange(c, view.project.id, member)
  })

  app.delete('/api/guilds/:guildId/events/:projectId/teams/:teamId', async (c) => {
    const found = await managedEvent(c)
    if ('refused' in found) return found.refused
    const { view, member } = found
    const team = await teamIn(c, view.project.id)
    if (!team) return error(c, 404, 'not-found')
    // Discord のロールとチャンネルを残したまま表から消すと、あとから消せなくなる
    if (!deps.guild) return error(c, 503, 'unavailable')
    await removeTeam(db, deps.guild, team, deps.channels)
    return afterChange(c, view.project.id, member)
  })

  // 参加者をチームに割り振る・外す
  app.put('/api/guilds/:guildId/events/:projectId/members/:userId', async (c) => {
    const found = await managedEvent(c)
    if ('refused' in found) return found.refused
    const { view, member } = found
    const userId = c.req.param('userId')
    const input = parseAssignInput(await c.req.json().catch(() => undefined))
    if (!input || !isUserId(userId)) return error(c, 400, 'bad-request')
    const projectId = view.project.id

    if (input.teamId === null) {
      await leaveTeam(db, projectId, userId)
      return afterChange(c, projectId, member)
    }
    const team = await findTeam(db, input.teamId)
    if (team?.projectId !== projectId) return error(c, 404, 'not-found')
    const role = input.leader ? 'leader' : 'member'
    const result = await joinTeam(
      db,
      {
        teamId: team.id,
        userId,
        role,
        addedBy: c.get('session').userId,
        by: 'assign',
        event: view.event,
      },
      now(),
    )
    if (!result.ok) {
      // もう入っているなら、リーダーかどうかだけを変える
      const membership = await membershipOf(db, projectId, userId)
      if (membership && input.leader !== undefined) await setMemberRole(db, membership.id, role)
      return afterChange(c, projectId, member)
    }
    // 運営が入れた人も参加者にする。表示名は分からないので、控えが無ければ ID を入れておく
    const participants = await listParticipants(db, projectId)
    if (!participants.some((p) => p.userId === userId)) {
      await registerParticipant(db, projectId, userId, userId, now())
    }
    return afterChange(c, projectId, member)
  })

  registerTaskRoutes(app, {
    db,
    now,
    error,
    memberOf,
    permissionsOf: directory.member,
    userOf: (c) => ({ userId: c.get('session').userId, username: c.get('session').username }),
    timeZoneOf: async (guildId) =>
      (await getGuildPreferences(db, guildId))?.timeZone ??
      deps.defaultTimeZone ??
      DEFAULT_TIME_ZONE,
    refresh: refreshQuietly,
    channels: deps.channels,
    baseUrl,
    guideUrl: deps.guideUrl,
  })

  app.all('/api/*', (c) => error(c, 404, 'not-found'))

  return app
}

function parseFeatureUpdate(value: unknown): FeatureUpdate | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { scope, scopeId, feature, enabled } = value as Record<string, unknown>
  if (typeof scope !== 'string' || !(SCOPES as readonly string[]).includes(scope)) return undefined
  if (typeof scopeId !== 'string' || !/^\d{17,20}$/.test(scopeId)) return undefined
  if (typeof feature !== 'string' || !isFeatureKey(feature)) return undefined
  if (enabled !== null && typeof enabled !== 'boolean') return undefined
  return { scope: scope as Scope, scopeId, feature, enabled }
}

export type WebApp = ReturnType<typeof createWebApp>
