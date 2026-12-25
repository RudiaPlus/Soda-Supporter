import {
  ChannelType,
  type Client,
  DiscordAPIError,
  type Guild,
  type OverwriteResolvable,
  OverwriteType,
  PermissionFlagsBits,
  type PermissionsString,
} from 'discord.js'
import { invitePermissions } from '../config/invite.ts'

// サーバーの中にロールとチャンネルを作る操作（イベントのチーム用）
// discord.js の型をそのまま使わず、使う操作だけの形にする。テストで偽物に差し替えるため

export type Permission = PermissionsString

export type Overwrite = {
  id: string
  type: 'role' | 'member'
  allow?: readonly Permission[]
  deny?: readonly Permission[]
}

export type GuildCapabilities = {
  // Bot に足りない権限。空なら作れる
  missing: Permission[]
  channels: number
  roles: number
  // Bot のいちばん上のロールの位置。これより上のロールは扱えない
  topRolePosition: number
  // @everyone のロール ID（= サーバー ID）と Bot 自身の ID。チャンネルの権限を書くのに使う
  everyoneRoleId: string
  botUserId: string
}

export type ChannelSpec = {
  name: string
  kind: 'category' | 'text' | 'voice'
  parentId?: string
  overwrites: readonly Overwrite[]
}

// 付け外しの結果。gone はその人がもうサーバーにいない（特権インテントを使わないので、抜けた通知は来ない）
export type MemberRoleResult = 'ok' | 'gone'

export type GuildGateway = {
  capabilities(guildId: string): Promise<GuildCapabilities>
  rolePosition(guildId: string, roleId: string): Promise<number | null>
  createRole(guildId: string, name: string): Promise<string>
  renameRole(guildId: string, roleId: string, name: string): Promise<void>
  deleteRole(guildId: string, roleId: string): Promise<void>
  createChannel(guildId: string, spec: ChannelSpec): Promise<string>
  renameChannel(guildId: string, channelId: string, name: string): Promise<void>
  setOverwrites(guildId: string, channelId: string, overwrites: readonly Overwrite[]): Promise<void>
  deleteChannel(guildId: string, channelId: string): Promise<void>
  exists(guildId: string, kind: 'role' | 'channel', id: string): Promise<boolean>
  /** 既存のチャンネルを、そのロールの人が使えるようにする。すでにロールの設定があれば変えずに false を返す */
  grantRole(
    guildId: string,
    channelId: string,
    roleId: string,
    allow: readonly Permission[],
  ): Promise<boolean>
  /** grantRole で足した許可を外す */
  revokeRole(guildId: string, channelId: string, roleId: string): Promise<void>
  addRole(guildId: string, userId: string, roleId: string): Promise<MemberRoleResult>
  removeRole(guildId: string, userId: string, roleId: string): Promise<MemberRoleResult>
}

// イベントのチームを作るのに要る、Bot の権限。招待の「イベントも使う」と同じ組にする
export const TEAM_PERMISSIONS: readonly Permission[] = invitePermissions('events').map(
  ({ name }) => name,
)

/**
 * 既存のチャンネルを使うときに、チームのロールに足す許可
 * Bot が渡せるのは自分が持っている許可だけなので、選べるチャンネルを絞るのにも使う（src/web/directory.ts）
 */
export const LINK_ALLOW: Record<'text' | 'voice', readonly Permission[]> = {
  text: ['ViewChannel', 'SendMessages', 'ReadMessageHistory'],
  voice: ['ViewChannel', 'Connect', 'Speak'],
}

const MISSING = 'missing-permissions'

/** 権限が足りないときの理由。画面で足りない権限を名指しできるよう、名前を後ろに付けて保存する */
export function missingPermissionsError(missing: readonly Permission[]): string {
  return `${MISSING}:${missing.join(',')}`
}

// place-missing: 選んだ既存のロールかチャンネルが、Discord で消されている / no-access: Bot が入れないチャンネル
const PLAIN_REASONS = ['limit', 'place-missing', 'no-access'] as const

export type SyncErrorReason = 'missing-permissions' | (typeof PLAIN_REASONS)[number] | 'unknown'

/** 保存した理由を、画面で使う形に戻す。名前の無い古い記録は、足りない権限が分からない扱いにする */
export function parseSyncError(value: string): { reason: SyncErrorReason; missing: Permission[] } {
  const [reason, names] = value.split(':', 2)
  if (reason === MISSING) {
    const missing = (names ?? '')
      .split(',')
      .filter((name): name is Permission => (TEAM_PERMISSIONS as readonly string[]).includes(name))
    return { reason: MISSING, missing }
  }
  return { reason: PLAIN_REASONS.find((known) => known === reason) ?? 'unknown', missing: [] }
}

// 見つからなかったときの Discord のエラー番号（Unknown Channel / Unknown Member / Unknown Role）
const UNKNOWN_CHANNEL = 10003
const UNKNOWN_MEMBER = 10007
const UNKNOWN_OVERWRITE = 10009
const UNKNOWN_ROLE = 10011
// Bot がそのチャンネルに入れない / 権限が足りない（ロールの順位が Bot より上のときもこれになる）
const MISSING_ACCESS = 50001
const MISSING_PERMISSIONS = 50013

/** 失敗の理由を、画面で言葉にできる決まった値にする */
export function syncErrorOf(error: unknown): string {
  if (error instanceof DiscordAPIError) {
    if (error.code === MISSING_PERMISSIONS) return MISSING
    if (error.code === MISSING_ACCESS) return 'no-access'
    // 30005: ロールが多すぎる / 30013: チャンネルが多すぎる
    if (error.code === 30005 || error.code === 30013) return 'limit'
  }
  if (error instanceof SyncError) return error.reason
  return 'unknown'
}

export class SyncError extends Error {
  override name = 'SyncError'
  readonly reason: string
  constructor(reason: string) {
    super(reason)
    this.reason = reason
  }
}

const isCode = (error: unknown, ...codes: number[]) =>
  error instanceof DiscordAPIError && typeof error.code === 'number' && codes.includes(error.code)

/** Bot の権限が足りずに断られたか */
export const isRefused = (error: unknown) => isCode(error, MISSING_ACCESS, MISSING_PERMISSIONS)

function toDiscordOverwrites(overwrites: readonly Overwrite[]): OverwriteResolvable[] {
  return overwrites.map((overwrite) => ({
    id: overwrite.id,
    type: overwrite.type === 'role' ? 0 : 1,
    allow: (overwrite.allow ?? []).map((name) => PermissionFlagsBits[name]),
    deny: (overwrite.deny ?? []).map((name) => PermissionFlagsBits[name]),
  }))
}

const CHANNEL_TYPES = {
  category: ChannelType.GuildCategory,
  text: ChannelType.GuildText,
  voice: ChannelType.GuildVoice,
} as const

// 監査ログに残す理由。サーバーの管理者が、だれが何のために作ったかを追えるようにする
const REASON = 'Soda: event team'

export function discordGuildGateway(client: Client<true>): GuildGateway {
  const guildOf = async (guildId: string): Promise<Guild> =>
    client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId))

  const memberRole = async (
    guildId: string,
    userId: string,
    roleId: string,
    add: boolean,
  ): Promise<MemberRoleResult> => {
    const guild = await guildOf(guildId)
    try {
      if (add) await guild.members.addRole({ user: userId, role: roleId, reason: REASON })
      else await guild.members.removeRole({ user: userId, role: roleId, reason: REASON })
      return 'ok'
    } catch (error) {
      if (isCode(error, UNKNOWN_MEMBER)) return 'gone'
      throw error
    }
  }

  return {
    async capabilities(guildId) {
      const guild = await guildOf(guildId)
      const me = guild.members.me ?? (await guild.members.fetchMe())
      const roles = await guild.roles.fetch()
      return {
        missing: TEAM_PERMISSIONS.filter((name) => !me.permissions.has(PermissionFlagsBits[name])),
        // 取得し直すと、Bot が見られないチャンネルが数から漏れる。上限はそれも含めて数えられる
        channels: guild.channels.cache.filter((channel) => !channel.isThread()).size,
        roles: roles.size,
        topRolePosition: me.roles.highest.position,
        everyoneRoleId: guild.roles.everyone.id,
        botUserId: me.id,
      }
    },
    async rolePosition(guildId, roleId) {
      const role = await (await guildOf(guildId)).roles.fetch(roleId).catch(() => null)
      return role?.position ?? null
    },
    async createRole(guildId, name) {
      const role = await (await guildOf(guildId)).roles.create({
        name,
        mentionable: true,
        reason: REASON,
      })
      return role.id
    },
    async renameRole(guildId, roleId, name) {
      await (await guildOf(guildId)).roles.edit(roleId, { name, reason: REASON })
    },
    async deleteRole(guildId, roleId) {
      await (await guildOf(guildId)).roles.delete(roleId, REASON).catch((error) => {
        if (!isCode(error, UNKNOWN_ROLE)) throw error
      })
    },
    async createChannel(guildId, spec) {
      const channel = await (await guildOf(guildId)).channels.create({
        name: spec.name,
        type: CHANNEL_TYPES[spec.kind],
        ...(spec.parentId ? { parent: spec.parentId } : {}),
        permissionOverwrites: toDiscordOverwrites(spec.overwrites),
        reason: REASON,
      })
      return channel.id
    },
    async renameChannel(guildId, channelId, name) {
      await (await guildOf(guildId)).channels.edit(channelId, { name, reason: REASON })
    },
    async setOverwrites(guildId, channelId, overwrites) {
      await (await guildOf(guildId)).channels.edit(channelId, {
        permissionOverwrites: toDiscordOverwrites(overwrites),
        reason: REASON,
      })
    },
    async deleteChannel(guildId, channelId) {
      await (await guildOf(guildId)).channels.delete(channelId, REASON).catch((error) => {
        if (!isCode(error, UNKNOWN_CHANNEL)) throw error
      })
    },
    async exists(guildId, kind, id) {
      const guild = await guildOf(guildId)
      try {
        const found = kind === 'role' ? await guild.roles.fetch(id) : await guild.channels.fetch(id)
        return found !== null
      } catch (error) {
        if (isCode(error, UNKNOWN_CHANNEL, UNKNOWN_ROLE)) return false
        throw error
      }
    },
    async grantRole(guildId, channelId, roleId, allow) {
      const channel = await (await guildOf(guildId)).channels.fetch(channelId)
      if (!channel || channel.isThread()) throw new SyncError('place-missing')
      if (channel.permissionOverwrites.cache.has(roleId)) return false
      await channel.permissionOverwrites.create(
        roleId,
        Object.fromEntries(allow.map((name) => [name, true])),
        { type: OverwriteType.Role, reason: REASON },
      )
      return true
    },
    async revokeRole(guildId, channelId, roleId) {
      try {
        const channel = await (await guildOf(guildId)).channels.fetch(channelId)
        if (channel && !channel.isThread())
          await channel.permissionOverwrites.delete(roleId, REASON)
      } catch (error) {
        // もう外れているか、チャンネルごと消えている
        if (!isCode(error, UNKNOWN_OVERWRITE, UNKNOWN_CHANNEL, UNKNOWN_ROLE)) throw error
      }
    },
    addRole: (guildId, userId, roleId) => memberRole(guildId, userId, roleId, true),
    removeRole: (guildId, userId, roleId) => memberRole(guildId, userId, roleId, false),
  }
}
