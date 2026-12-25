import type { Database } from '../db/client.ts'
import { purgeGuildData } from '../db/guild-data.ts'
import { guildsLeftBefore } from '../db/preferences.ts'

// Bot が外されたサーバーのデータを、しばらく待ってから消す
// すぐに消さないのは、誤って外して招待し直したときに、リマインダーや締め切りが消えていると困るため

export const RETENTION_DAYS = 30
// 消す日が来たかを確かめる間隔。急ぐものではないので、見回りのたびには確かめない
export const RETENTION_CHECK_MS = 60 * 60_000

export async function purgeLeftGuilds(db: Database, now: Date): Promise<string[]> {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60_000)
  const guildIds = await guildsLeftBefore(db, cutoff)
  for (const guildId of guildIds) await purgeGuildData(db, guildId)
  return guildIds
}
