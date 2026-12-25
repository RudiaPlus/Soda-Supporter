import { and, asc, eq, lte } from 'drizzle-orm'
import { nextDigestAt } from '../core/digest.ts'
import type { Database } from './client.ts'
import { type MemberDigest, memberDigests } from './schema.ts'

// 毎日のまとめの設定と、送る時刻が来た人の受け取り（docs/features/digest.md）

export async function getDigest(db: Database, userId: string): Promise<MemberDigest | undefined> {
  return db.query.memberDigests.findFirst({ where: eq(memberDigests.userId, userId) })
}

export type DigestSettings = {
  enabled: boolean
  hour: number
  timeZone: string
  locale: string | null
}

/**
 * 設定を保存し、次に送る時刻を決め直す
 * 本人だけが変える設定なので、version は持たずに後から書いたほうを残す
 */
export async function saveDigest(
  db: Database,
  userId: string,
  settings: DigestSettings,
  now: Date,
): Promise<MemberDigest> {
  const values = {
    ...settings,
    nextAt: settings.enabled ? nextDigestAt(settings.hour, settings.timeZone, now) : null,
    updatedAt: now,
  }
  const [row] = await db
    .insert(memberDigests)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: memberDigests.userId, set: values })
    .returning()
  if (!row) throw new Error(`毎日のまとめの設定を保存できませんでした: ${userId}`)
  return row
}

export type ClaimedDigest = MemberDigest & { scheduledAt: Date }

/**
 * 送る時刻が来た人を受け取る。受け取るときに次の日へ進める
 * 前の時刻を条件にした UPDATE なので、見回りが重なっても同じ人に二度送らない
 * 送れなかったときも再送はしない（毎日届くものなので、次の日に送れば足りる）
 */
export async function claimDueDigests(
  db: Database,
  now: Date,
  limit = 50,
): Promise<ClaimedDigest[]> {
  const due = await db
    .select()
    .from(memberDigests)
    .where(and(eq(memberDigests.enabled, true), lte(memberDigests.nextAt, now)))
    .orderBy(asc(memberDigests.nextAt))
    .limit(limit)
  const claimed: ClaimedDigest[] = []
  for (const row of due) {
    if (!row.nextAt) continue
    const [updated] = await db
      .update(memberDigests)
      .set({ nextAt: nextDigestAt(row.hour, row.timeZone, now) })
      .where(and(eq(memberDigests.userId, row.userId), eq(memberDigests.nextAt, row.nextAt)))
      .returning()
    if (updated) claimed.push({ ...updated, scheduledAt: row.nextAt })
  }
  return claimed
}

export async function markDigestDelivery(db: Database, userId: string, delivered: boolean) {
  await db
    .update(memberDigests)
    .set({ dmFailed: !delivered })
    .where(eq(memberDigests.userId, userId))
}
