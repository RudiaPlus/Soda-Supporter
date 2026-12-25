import { fileURLToPath } from 'node:url'
import { config } from 'dotenv'
import { DEFAULT_TIME_ZONE, isTimeZone } from '../utils/time.ts'

export type WebEnv = {
  // 外から見える URL（例: https://soda.example.com）。カレンダーの購読 URL やログインの戻り先に使う
  baseUrl: string
  port: number
  // Discord でのログイン。両方そろったときだけ有効にする
  login?: { clientSecret: string; sessionSecret: string }
  // 前に立つサーバー（Fly.io など）が、本当の接続元を書いてくれるヘッダーの名前
  clientIpHeader?: string
}

export type Env = {
  discordToken: string
  devGuildId?: string
  // ソーダを使えるサーバー。無ければ限らない。公開の Bot を、登録したサーバーだけで動かすため
  allowedGuildIds?: readonly string[]
  // サーバーでタイムゾーンを決めていないときに使う。自分で Bot を動かす人が、地域に合わせて変えられるように
  defaultTimeZone: string
  database: { url: string; authToken?: string }
  // 使い方のガイド（docs/guides/）を公開している場所。空なら、ガイドのリンクはどこにも出さない
  guideUrl?: string
  // 規約とプライバシーポリシーを公開している場所。空なら、ログインの画面にリンクを出さない
  policyUrl?: string
  // 空なら Web（ダッシュボードとカレンダー）は動かさない
  web?: WebEnv
}

export class EnvError extends Error {
  override name = 'EnvError'
}

// 変数名に SODA_ を付けるのは、同じマシンにある別Botの DISCORD_TOKEN などを誤って拾わないため
export const ENV_KEYS = {
  token: 'SODA_DISCORD_TOKEN',
  devGuildId: 'SODA_DEV_GUILD_ID',
  allowedGuildIds: 'SODA_ALLOWED_GUILD_IDS',
  databaseUrl: 'SODA_DATABASE_URL',
  databaseAuthToken: 'SODA_DATABASE_AUTH_TOKEN',
  webBaseUrl: 'SODA_WEB_BASE_URL',
  webPort: 'SODA_WEB_PORT',
  webClientIpHeader: 'SODA_WEB_CLIENT_IP_HEADER',
  clientSecret: 'SODA_DISCORD_CLIENT_SECRET',
  sessionSecret: 'SODA_WEB_SESSION_SECRET',
  defaultTimeZone: 'SODA_DEFAULT_TIME_ZONE',
  guideUrl: 'SODA_GUIDE_URL',
  policyUrl: 'SODA_POLICY_URL',
} as const

export const DEFAULT_WEB_PORT = 3000
// セッションの署名鍵の最短の長さ。短い鍵は総当たりで破られやすいため
export const SESSION_SECRET_MIN = 32

// プロジェクト直下の .env。どのフォルダから起動しても同じファイルを読むよう、このファイルの位置から決める
export const ENV_FILE = fileURLToPath(new URL('../../.env', import.meta.url))

// 既定はプロジェクト直下の data/soda.db。クラウドでは libsql://...（Turso など）を指定する
export const DEFAULT_DATABASE_URL = `file:${fileURLToPath(new URL('../../data/soda.db', import.meta.url))}`

// Discord の ID（Snowflake）は 17〜20 桁の数字。打ち間違いを起動時に気づけるよう形だけ検査する
const SNOWFLAKE = /^\d{17,20}$/

/**
 * 環境変数を検証して型付きの設定にする
 * process.env を直接読まずに引数で受け取るのは、テストで任意の値を渡せるようにするため
 */
export function parseEnv(source: Readonly<Record<string, string | undefined>>): Env {
  const discordToken = source[ENV_KEYS.token]?.trim()
  if (!discordToken) {
    // 汎用名の DISCORD_TOKEN だけがある場合は、別Botのものかもしれないので使わずに理由を伝える
    const hint = source.DISCORD_TOKEN
      ? `（DISCORD_TOKEN は別Botのものを誤用しないよう、意図的に読みません）`
      : ''
    throw new EnvError(
      `${ENV_KEYS.token} が設定されていません。.env.example をコピーして .env を作ってください${hint}`,
    )
  }

  const devGuildId = source[ENV_KEYS.devGuildId]?.trim() || undefined
  if (devGuildId && !SNOWFLAKE.test(devGuildId)) {
    throw new EnvError(
      `${ENV_KEYS.devGuildId} の形式が正しくありません（数字17〜20桁）: ${devGuildId}`,
    )
  }

  const allowedGuildIds = parseGuildIds(source[ENV_KEYS.allowedGuildIds]?.trim())

  const authToken = source[ENV_KEYS.databaseAuthToken]?.trim() || undefined
  const database = {
    url: source[ENV_KEYS.databaseUrl]?.trim() || DEFAULT_DATABASE_URL,
    ...(authToken ? { authToken } : {}),
  }

  const defaultTimeZone = source[ENV_KEYS.defaultTimeZone]?.trim() || DEFAULT_TIME_ZONE
  if (!isTimeZone(defaultTimeZone)) {
    throw new EnvError(
      `${ENV_KEYS.defaultTimeZone} はタイムゾーンの名前（例: Asia/Tokyo）にしてください: ${defaultTimeZone}`,
    )
  }

  const guideUrl = parseFolderUrl(ENV_KEYS.guideUrl, 'ガイド', source)
  const policyUrl = parseFolderUrl(ENV_KEYS.policyUrl, '規約とプライバシーポリシー', source)
  const web = parseWebEnv(source)
  return {
    discordToken,
    database,
    defaultTimeZone,
    ...(devGuildId ? { devGuildId } : {}),
    ...(allowedGuildIds ? { allowedGuildIds } : {}),
    ...(guideUrl ? { guideUrl } : {}),
    ...(policyUrl ? { policyUrl } : {}),
    ...(web ? { web } : {}),
  }
}

function parseGuildIds(raw: string | undefined): readonly string[] | undefined {
  if (!raw) return undefined
  const ids = raw.split(/[\s,]+/).filter((id) => id !== '')
  const wrong = ids.filter((id) => !SNOWFLAKE.test(id))
  // 読めないものを飛ばすと、「,」だけのときに制限が外れ、だれのサーバーでも動いてしまう
  if (ids.length === 0 || wrong.length > 0) {
    throw new EnvError(
      `${ENV_KEYS.allowedGuildIds} はサーバーの ID（数字17〜20桁）をカンマで区切って書いてください: ${wrong.join(', ') || raw}`,
    )
  }
  return [...new Set(ids)]
}

function parseFolderUrl(
  key: string,
  what: string,
  source: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const raw = source[key]?.trim()
  if (!raw) return undefined
  // 後ろにページのファイル名をつなぐので、? や # の付いたものは使えない
  if (!URL.canParse(raw) || !/^https:\/\/[^?#]+$/i.test(raw)) {
    throw new EnvError(
      `${key} は https:// で始まる、${what}のフォルダの URL にしてください: ${raw}`,
    )
  }
  // Discord では [文字](URL) の形で出すので、URL の中のかっこで途中から切れないようにする
  return new URL(raw).href.replace(/\/+$/, '').replace(/\(/g, '%28').replace(/\)/g, '%29')
}

function parseWebEnv(source: Readonly<Record<string, string | undefined>>): WebEnv | undefined {
  const raw = source[ENV_KEYS.webBaseUrl]?.trim()
  if (!raw) return undefined
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new EnvError(`${ENV_KEYS.webBaseUrl} が URL として読めません: ${raw}`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new EnvError(`${ENV_KEYS.webBaseUrl} は http:// か https:// で始めてください: ${raw}`)
  }

  const portText = source[ENV_KEYS.webPort]?.trim()
  const port = portText ? Number(portText) : DEFAULT_WEB_PORT
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new EnvError(`${ENV_KEYS.webPort} は 1〜65535 の数字にしてください: ${portText}`)
  }

  const clientSecret = source[ENV_KEYS.clientSecret]?.trim()
  const sessionSecret = source[ENV_KEYS.sessionSecret]?.trim()
  if (Boolean(clientSecret) !== Boolean(sessionSecret)) {
    throw new EnvError(
      `Discord でのログインには ${ENV_KEYS.clientSecret} と ${ENV_KEYS.sessionSecret} の両方が必要です`,
    )
  }
  if (sessionSecret && sessionSecret.length < SESSION_SECRET_MIN) {
    throw new EnvError(`${ENV_KEYS.sessionSecret} は ${SESSION_SECRET_MIN} 文字以上にしてください`)
  }

  const clientIpHeader = source[ENV_KEYS.webClientIpHeader]?.trim()
  if (clientIpHeader && !/^[\w-]+$/.test(clientIpHeader)) {
    throw new EnvError(
      `${ENV_KEYS.webClientIpHeader} はヘッダーの名前（例: Fly-Client-IP）にしてください: ${clientIpHeader}`,
    )
  }

  // 末尾の / を外しておくと、パスをつなぐときに // にならない
  const baseUrl = url.toString().replace(/\/+$/, '')
  return {
    baseUrl,
    port,
    ...(clientIpHeader ? { clientIpHeader } : {}),
    ...(clientSecret && sessionSecret ? { login: { clientSecret, sessionSecret } } : {}),
  }
}

/**
 * プロジェクトの .env を読み込んでから検証する
 * 同名の環境変数が既にあればそちらを優先する（dotenv の既定動作）。クラウドでは .env を置かずに環境変数で渡すため
 */
export function loadEnv(): Env {
  config({ path: ENV_FILE, quiet: true })
  return parseEnv(process.env)
}

/**
 * 起動時用。設定ミスはスタックトレースではなく、直し方の分かる一文だけを出して終了する
 */
export function loadEnvOrExit(): Env {
  try {
    return loadEnv()
  } catch (error) {
    if (!(error instanceof EnvError)) throw error
    console.error(`[soda] ${error.message}`)
    process.exit(1)
  }
}
