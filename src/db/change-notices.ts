import { inArray } from 'drizzle-orm'
import { noticeDue } from '../core/change-notices.ts'
import { type AllowedGuilds, isGuildAllowed } from '../core/guild-access.ts'
import type { Database } from './client.ts'
import { writeTransaction } from './exclusive.ts'
import { type ChangeNotice, changeNotices } from './schema.ts'

// まだ送っていない変更の読み書き（docs/features/change-notices.md）

export type NewChange = Pick<
  ChangeNotice,
  'projectId' | 'guildId' | 'teamId' | 'subject' | 'subjectId' | 'before' | 'changedBy'
>

/** 変更を覚える。同じものがもうあれば、最初の状態を残して、変えた人と日時だけを新しくする */
export async function recordChange(db: Database, input: NewChange, now: Date) {
  await db
    .insert(changeNotices)
    .values({ ...input, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [changeNotices.subject, changeNotices.subjectId],
      set: { changedBy: input.changedBy, updatedAt: now },
    })
}

/**
 * 送る時間が来た変更を、送り先（プロジェクトかチーム）ごとにまとめて受け取る。受け取った行は消す
 * 送る前に消すのは、見回りが重なっても二度送らないため。送れなければ returnChanges で戻す
 */
export async function claimDueChanges(
  db: Database,
  now: Date,
  allowed?: AllowedGuilds,
): Promise<ChangeNotice[][]> {
  const all = await db.select().from(changeNotices).orderBy(changeNotices.id)
  const rows = all.filter((row) => isGuildAllowed(allowed, row.guildId))
  const groups = new Map<string, ChangeNotice[]>()
  for (const row of rows) {
    const key = `${row.projectId}:${row.teamId ?? ''}`
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  const claimed: ChangeNotice[][] = []
  for (const group of groups.values()) {
    if (!noticeDue(group, now)) continue
    const taken = await db
      .delete(changeNotices)
      .where(
        inArray(
          changeNotices.id,
          group.map((row) => row.id),
        ),
      )
      .returning()
    if (taken.length > 0) claimed.push(taken.sort((a, b) => a.id - b.id))
  }
  return claimed
}

export const NOTICE_MAX_ATTEMPTS = 3

/**
 * 送れなかった変更を戻す。上限を超えたら捨てる
 * 送っている間に同じものがまた変わっていたら、最初の状態だけを古いほうに直す
 */
export async function returnChanges(db: Database, rows: readonly ChangeNotice[], now: Date) {
  const again = rows.filter((row) => row.attempts + 1 < NOTICE_MAX_ATTEMPTS)
  await writeTransaction(db, async (tx) => {
    for (const { id: _, ...row } of again) {
      const attempts = row.attempts + 1
      await tx
        .insert(changeNotices)
        .values({ ...row, attempts, createdAt: now, updatedAt: now })
        .onConflictDoUpdate({
          target: [changeNotices.subject, changeNotices.subjectId],
          set: { before: row.before, attempts },
        })
    }
  })
  return again.length > 0 ? ('retry' as const) : ('failed' as const)
}
