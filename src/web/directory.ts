import {
  ChannelType,
  type Client,
  type Guild,
  type GuildBasedChannel,
  type GuildMember,
  PermissionFlagsBits,
} from 'discord.js'
import { type AllowedGuilds, isGuildAllowed } from '../core/guild-access.ts'
import type { ChannelPlace } from '../core/team-places.ts'
import { LINK_ALLOW } from '../services/discord-guild.ts'

// Web から見る Discord の情報（サーバー・チャンネル・権限）
// Bot がつながっている discord.js の Client から読む。テストやプレビューでは偽物に差し替える

export type GuildSummary = { id: string; name: string; iconUrl: string | null }

export type ChannelKind = 'category' | 'text'

export type ChannelSummary = {
  id: string
  name: string
  kind: ChannelKind
  parentId: string | null
  position: number
}

export type MemberPermissions = {
  manageGuild: boolean
  // 持っているロール。イベントの運営ロールを確かめるのに使う
  roleIds: readonly string[]
  manageChannel: (channelId: string) => boolean
  // そのチャンネルを見て書き込めるか。Web からボードを出す先を、本人が書き込める所に限るため
  canPost: (channelId: string) => boolean
  // そのチャンネルの過去の発言を読めるか。チャンネルの要点を Web に出してよい人に限るため
  canView: (channelId: string) => boolean
}

export type RoleSummary = { id: string; name: string }

/**
 * チームに使えるかもしれないロールとチャンネル。使えないものも、理由を付けて返す
 * 黙って外すと、あるはずのものが選べない理由が分からないため
 */
export type TeamRoleOption = RoleSummary & {
  // above-bot: Bot より上にあって付け外しできない / powerful: 参加者に渡すと危ない権限がある
  blocked: 'above-bot' | 'powerful' | null
}
export type TeamChannelOption = {
  id: string
  name: string
  kind: ChannelPlace
  parentId: string | null
  position: number
  // Bot がチームのロールに許可を渡せるか
  usable: boolean
}

// 参加者が自分で入れるチームのロールになるので、サーバーを動かせる権限を持つものは選べないようにする
const POWERFUL = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ModerateMembers,
]

export type DiscordDirectory = {
  // Bot が参加しているサーバー
  guilds: () => GuildSummary[]
  channels: (guildId: string) => ChannelSummary[]
  // イベントの運営ロールに選べるロール（@everyone と、Bot や連携が持つロールは除く）。上の順
  roles: (guildId: string) => RoleSummary[]
  // イベントのチームに使う、既存のロールとチャンネルの候補
  teamRoles: (guildId: string) => TeamRoleOption[]
  teamChannels: (guildId: string) => TeamChannelOption[]
  // サーバーにいなければ undefined
  member: (guildId: string, userId: string) => Promise<MemberPermissions | undefined>
}

// 機能スイッチの対象にするチャンネル。ボイスやステージはコマンドを使う場所ではないので出さない
const TEXT_LIKE = new Set<ChannelType>([
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildForum,
])

// Discord の CHANNEL_OBFUSCATED。discord.js にはまだ名前が無い
const OBFUSCATED = 1 << 17

/** Bot が見られないチャンネルは、名前が「___hidden___」に置き換わって届く。選んでも使えないので除く */
const visibleChannels = (guild: Guild): GuildBasedChannel[] =>
  [...guild.channels.cache.values()].filter((channel) => !channel.flags.has(OBFUSCATED))

// 同じ人をもう一度 Discord に確かめるまでの間。1つの画面を開くだけで何度も確かめるので、毎回聞くと回数の制限にかかる
export const MEMBER_FRESH_MS = 30_000
// Discord に聞けないとき、前に確かめた結果を使い続ける長さ。短い障害で、見ていた画面が消えないようにする
export const MEMBER_GRACE_MS = 5 * 60_000

// Discord の「そのサーバーのメンバーではない」「そんな人はいない」エラー
const NOT_MEMBER_CODES: readonly unknown[] = [10007, 10013]

const notMember = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  NOT_MEMBER_CODES.includes(error.code)

/**
 * いまのメンバーを Discord に確かめる道具
 * discord.js が覚えているメンバーは使わない。特権インテントが無いとロールの変更や退出が届かず、
 * 外された人が前の権限のまま見られてしまうため
 */
function memberLookup(now: () => number) {
  type Known = { member: GuildMember; confirmedAt: number }
  const asked = new Map<string, { askedAt: number; result: Promise<Known | undefined> }>()

  return async (guild: Guild, userId: string): Promise<GuildMember | undefined> => {
    const key = `${guild.id}:${userId}`
    const last = asked.get(key)
    if (last && now() - last.askedAt < MEMBER_FRESH_MS) return (await last.result)?.member

    // 来なくなった人の分がたまり続けないようにする
    for (const [other, entry] of asked) {
      if (now() - entry.askedAt >= MEMBER_GRACE_MS) asked.delete(other)
    }
    const fetchNow = async (): Promise<Known | undefined> => {
      try {
        // 1人だけを ID で取るのは特権インテント（Server Members）なしでもできる
        const member = await guild.members.fetch({ user: userId, force: true })
        return { member, confirmedAt: now() }
      } catch (error) {
        if (notMember(error)) return undefined
        const known = await last?.result
        if (known && now() - known.confirmedAt < MEMBER_GRACE_MS) return known
        // 確かめられなかっただけなので覚えない。次に開いたときに聞き直す
        asked.delete(key)
        return undefined
      }
    }
    // 結果を待たずに覚える。画面が同時に送ってくる要求で、何度も聞かないため
    const result = fetchNow()
    asked.set(key, { askedAt: now(), result })
    return (await result)?.member
  }
}

/** 登録していないサーバーは、参加していないのと同じに見せる。Web はここを通るので、これだけで全部止まる */
export function clientDirectory(
  client: Client,
  allowed?: AllowedGuilds,
  now: () => number = Date.now,
): DiscordDirectory {
  const currentMember = memberLookup(now)
  const guildOf = (guildId: string) =>
    isGuildAllowed(allowed, guildId) ? client.guilds.cache.get(guildId) : undefined
  return {
    guilds: () =>
      client.guilds.cache
        .filter((guild) => isGuildAllowed(allowed, guild.id))
        .map((guild) => ({
          id: guild.id,
          name: guild.name,
          iconUrl: guild.iconURL({ size: 64 }),
        })),

    channels(guildId) {
      const guild = guildOf(guildId)
      if (!guild) return []
      return visibleChannels(guild).flatMap((channel): ChannelSummary[] => {
        const kind: ChannelKind | undefined =
          channel.type === ChannelType.GuildCategory
            ? 'category'
            : TEXT_LIKE.has(channel.type)
              ? 'text'
              : undefined
        if (!kind || channel.isThread()) return []
        return [
          {
            id: channel.id,
            name: channel.name,
            kind,
            parentId: channel.parentId,
            position: 'rawPosition' in channel ? channel.rawPosition : 0,
          },
        ]
      })
    },

    roles(guildId) {
      const guild = guildOf(guildId)
      if (!guild) return []
      return [...guild.roles.cache.values()]
        .filter((role) => role.id !== guild.id && !role.managed)
        .sort((a, b) => b.position - a.position)
        .map((role) => ({ id: role.id, name: role.name }))
    },

    teamRoles(guildId) {
      const guild = guildOf(guildId)
      if (!guild) return []
      const top = guild.members.me?.roles.highest
      return [...guild.roles.cache.values()]
        .filter((role) => role.id !== guild.id && !role.managed)
        .sort((a, b) => b.position - a.position)
        .map((role) => ({
          id: role.id,
          name: role.name,
          blocked: POWERFUL.some((flag) => role.permissions.has(flag))
            ? 'powerful'
            : top && role.comparePositionTo(top) < 0
              ? null
              : 'above-bot',
        }))
    },

    teamChannels(guildId) {
      const guild = guildOf(guildId)
      if (!guild) return []
      const me = guild.members.me
      return visibleChannels(guild).flatMap((channel): TeamChannelOption[] => {
        const kind: ChannelPlace | undefined =
          channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement
            ? 'text'
            : channel.type === ChannelType.GuildVoice
              ? 'voice'
              : undefined
        if (!kind || channel.isThread()) return []
        const needed = [...LINK_ALLOW[kind], 'ManageRoles'] as const
        return [
          {
            id: channel.id,
            name: channel.name,
            kind,
            parentId: channel.parentId,
            position: 'rawPosition' in channel ? channel.rawPosition : 0,
            usable:
              me !== null &&
              channel.permissionsFor(me).has(needed.map((name) => PermissionFlagsBits[name])),
          },
        ]
      })
    },

    async member(guildId, userId) {
      const guild = guildOf(guildId)
      const member = guild && (await currentMember(guild, userId))
      if (!guild || !member) return undefined
      return {
        manageGuild: member.permissions.has(PermissionFlagsBits.ManageGuild),
        roleIds: [...member.roles.cache.keys()],
        canPost: (channelId) => {
          const channel = guild.channels.cache.get(channelId)
          if (!channel?.isTextBased()) return false
          const perms = channel.permissionsFor(member)
          return (
            perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]) === true
          )
        },
        canView: (channelId) => {
          const channel = guild.channels.cache.get(channelId)
          if (!channel?.isTextBased()) return false
          const perms = channel.permissionsFor(member)
          return (
            perms?.has([
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.ReadMessageHistory,
            ]) === true
          )
        },
        manageChannel: (channelId) => {
          const channel = guild.channels.cache.get(channelId)
          return channel?.permissionsFor(member)?.has(PermissionFlagsBits.ManageChannels) === true
        },
      }
    },
  }
}
