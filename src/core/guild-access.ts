// 登録したサーバーだけで動かすための判定（docs/deploy.md の「使えるサーバーを限定する」）

/** 使えるサーバーの ID。undefined なら限らない */
export type AllowedGuilds = readonly string[] | undefined

/** そのサーバーで動いてよいか。サーバーの外（DM）は限らない。自分のデータを消す操作などを、いつでもできるように */
export function isGuildAllowed(allowed: AllowedGuilds, guildId: string | null): boolean {
  return allowed === undefined || guildId === null || allowed.includes(guildId)
}
