import { DiscordAPIError, HTTPError } from 'discord.js'

// 予期しないエラーを、使う人が次に何をすればよいかで分ける
// 分け方が場所ごとに違うと、同じ失敗に違う案内が出るので、ここだけで決める

/** 案内で名前を出す権限。翻訳ファイルの events:permission にある名前 */
export type NamedPermission =
  | 'ViewChannel'
  | 'SendMessages'
  | 'ManageRoles'
  | 'ManageChannels'
  | 'PinMessages'

export type ErrorCause =
  // Bot の権限が足りない。Discord の返事には権限の名前が無いので、分からないことがある
  | { kind: 'permission'; permission: NamedPermission | null; channelId: string | null }
  // 相手の設定で DM を送れない
  | { kind: 'dm' }
  // 相手のメッセージやチャンネルが消されている
  | { kind: 'gone'; what: 'message' | 'channel' }
  // Discord が応答しない
  | { kind: 'discord' }
  | { kind: 'internal' }

// Discord のエラー番号
const UNKNOWN_CHANNEL = 10003
const UNKNOWN_MESSAGE = 10008
const MISSING_ACCESS = 50001
const CANNOT_DM = 50007
const MISSING_PERMISSIONS = 50013

// つながらないときに Node と undici が付ける番号
const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
])

/** 失敗した操作の URL から、要る権限を決める。決められないものは null にし、推測で名前を出さない */
function permissionOf(error: DiscordAPIError): NamedPermission | null {
  if (error.code === MISSING_ACCESS) return /\/channels\/\d+/.test(error.url) ? 'ViewChannel' : null
  if (/\/roles(\/|$)/.test(error.url)) return 'ManageRoles'
  if (/\/pins(\/|$)/.test(error.url)) return 'PinMessages'
  if (error.method === 'POST' && /\/channels\/\d+\/messages$/.test(error.url)) return 'SendMessages'
  if (/\/guilds\/\d+\/channels$/.test(error.url) || /\/channels\/\d+$/.test(error.url))
    return 'ManageChannels'
  return null
}

function isUnreachable(error: unknown): boolean {
  if (error instanceof HTTPError || error instanceof DiscordAPIError) return error.status >= 500
  if (!(error instanceof Error)) return false
  // discord.js は、返事を待つ時間を過ぎると AbortError を投げる
  if (error.name === 'AbortError' || error.name === 'TimeoutError') return true
  if ('code' in error && NETWORK_CODES.has(String(error.code))) return true
  // fetch は「fetch failed」だけを投げ、本当の理由を cause に入れる
  return error.cause !== undefined && isUnreachable(error.cause)
}

export function causeOf(error: unknown): ErrorCause {
  if (isUnreachable(error)) return { kind: 'discord' }
  if (error instanceof DiscordAPIError) {
    switch (error.code) {
      case MISSING_PERMISSIONS:
      case MISSING_ACCESS:
        return {
          kind: 'permission',
          permission: permissionOf(error),
          channelId: error.url.match(/\/channels\/(\d+)/)?.[1] ?? null,
        }
      case CANNOT_DM:
        return { kind: 'dm' }
      case UNKNOWN_MESSAGE:
        return { kind: 'gone', what: 'message' }
      case UNKNOWN_CHANNEL:
        return { kind: 'gone', what: 'channel' }
    }
  }
  return { kind: 'internal' }
}

// 0 と O、1 と I と L のように読み違える字を除く
const ID_LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

/**
 * エラーの番号（例: E-7K3Q）。使う人への表示とログの両方に出し、番号からログの行を探せるようにする
 * 口で伝えたり打ち直したりするので短くする。ログの中で探せれば足り、重なりを完全に防ぐ必要は無い
 */
export function newErrorId(random: () => number = Math.random): string {
  const letters = Array.from(
    { length: 4 },
    () => ID_LETTERS[Math.floor(random() * ID_LETTERS.length)] ?? ID_LETTERS[0],
  )
  return `E-${letters.join('')}`
}
