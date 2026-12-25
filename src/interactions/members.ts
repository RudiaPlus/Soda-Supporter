import { PermissionFlagsBits, PermissionsBitField } from 'discord.js'
import type { ProjectViewer } from '../db/project-access.ts'

// ボタンやコマンドを押した人の情報を読む。サーバーから届く形と discord.js の形の違いをここで吸収する

export type Clicker = {
  user: { id: string; username: string; globalName: string | null }
  member: unknown
  memberPermissions: { has: (flag: bigint) => boolean } | null
}

/** 押した人のロール。サーバーから届く形（ID の配列）と discord.js の形（キャッシュ）の両方に対応する */
export function roleIdsOf(member: unknown): string[] {
  const roles = (member as { roles?: unknown } | null)?.roles
  if (Array.isArray(roles)) return roles as string[]
  const cache = (roles as { cache?: Map<string, unknown> } | undefined)?.cache
  return cache ? [...cache.keys()] : []
}

/** プロジェクトを見られるかの判定に渡す形 */
export const projectViewerOf = (clicker: Clicker): ProjectViewer => ({
  userId: clicker.user.id,
  manageGuild: clicker.memberPermissions?.has(PermissionFlagsBits.ManageGuild) === true,
  roleIds: roleIdsOf(clicker.member),
})

/** コマンドの欄で選ばれた人がサーバーの管理者か。権限は、サーバーから届く形（数の文字列）と discord.js の形の両方がある */
export function managesGuild(member: unknown): boolean {
  const permissions = (member as { permissions?: unknown } | null)?.permissions
  if (typeof permissions === 'string') {
    return new PermissionsBitField(BigInt(permissions)).has(PermissionFlagsBits.ManageGuild)
  }
  return (
    permissions instanceof PermissionsBitField && permissions.has(PermissionFlagsBits.ManageGuild)
  )
}

/** 表示名の控え。サーバーでのニックネームを優先する */
export function displayNameOf(clicker: Clicker): string {
  const member = clicker.member as { nickname?: string | null; nick?: string | null } | null
  return member?.nickname ?? member?.nick ?? clicker.user.globalName ?? clicker.user.username
}
