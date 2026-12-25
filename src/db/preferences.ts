import { and, eq, isNotNull, lte } from 'drizzle-orm'
import type { Database } from './client.ts'
import { type GuildPreferences, guildPreferences } from './schema.ts'

// サーバーごとの設定（言語・タイムゾーン）と、Bot が外されたときの記録

export async function getGuildPreferences(
  db: Database,
  guildId: string,
): Promise<GuildPreferences | undefined> {
  return db.query.guildPreferences.findFirst({ where: eq(guildPreferences.guildId, guildId) })
}

export type PreferenceUpdate = { locale?: string | null; timeZone?: string | null }

/** 言語やタイムゾーンを変える。null を渡すと「決めていない」に戻す */
export async function setGuildPreferences(
  db: Database,
  guildId: string,
  update: PreferenceUpdate,
  userId: string,
  now: Date,
): Promise<GuildPreferences> {
  const values = { ...update, updatedBy: userId, updatedAt: now }
  const [row] = await db
    .insert(guildPreferences)
    .values({ guildId, ...values })
    .onConflictDoUpdate({ target: guildPreferences.guildId, set: values })
    .returning()
  if (!row) throw new Error(`サーバーの設定を保存できませんでした: ${guildId}`)
  return row
}

/** Bot が外された。すぐには消さず、しばらく待ってから消す（誤って外したときに戻せるように） */
export async function markGuildLeft(db: Database, guildId: string, now: Date) {
  await db
    .insert(guildPreferences)
    .values({ guildId, leftAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: guildPreferences.guildId, set: { leftAt: now, updatedAt: now } })
}

/** Bot が戻ってきた。消す予定を取りやめる */
export async function markGuildReturned(db: Database, guildId: string, now: Date) {
  await db
    .update(guildPreferences)
    .set({ leftAt: null, updatedAt: now })
    .where(and(eq(guildPreferences.guildId, guildId), isNotNull(guildPreferences.leftAt)))
}

/** 指定より前に外されて、戻ってきていないサーバー */
export async function guildsLeftBefore(db: Database, cutoff: Date): Promise<string[]> {
  const rows = await db
    .select({ guildId: guildPreferences.guildId })
    .from(guildPreferences)
    .where(and(isNotNull(guildPreferences.leftAt), lte(guildPreferences.leftAt, cutoff)))
  return rows.map((row) => row.guildId)
}
