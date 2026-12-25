import { and, asc, eq, gte, inArray, isNull, lt, lte, or } from 'drizzle-orm'
import type { AllowedGuilds } from '../core/guild-access.ts'
import type { Database } from './client.ts'
import {
  type DeliveryTarget,
  type Reminder,
  type ReminderKind,
  type ReminderStatus,
  reminders,
} from './schema.ts'

// リマインダーの読み書き。状態の移り変わりは docs/features/reminders.md

export type NewReminder = {
  kind: ReminderKind
  guildId: string | null
  channelId: string
  userId: string
  deliver: DeliveryTarget
  content: string
  sourceUrl?: string
  // 省略すると下書き（時刻を選ぶ前）として作る
  dueAt?: Date
  // お知らせを作る言語。省略すると既定の言語
  locale?: string
}

// 失敗したときの再送回数。Discord が一時的に落ちていても届くよう、少しだけ粘る
export const MAX_ATTEMPTS = 3
const RETRY_DELAY_MS = 60_000

// まだ知らせる前で、取り消しや時刻の変更ができる状態
const PENDING: ReminderStatus[] = ['draft', 'scheduled']

export async function createReminder(db: Database, input: NewReminder, now: Date) {
  const [row] = await db
    .insert(reminders)
    .values({
      ...input,
      sourceUrl: input.sourceUrl ?? null,
      dueAt: input.dueAt ?? null,
      status: input.dueAt ? 'scheduled' : 'draft',
      createdAt: now,
      updatedAt: now,
    })
    .returning()
  if (!row) throw new Error('リマインダーを保存できませんでした')
  return row
}

export async function findReminder(db: Database, id: number): Promise<Reminder | undefined> {
  return db.query.reminders.findFirst({ where: eq(reminders.id, id) })
}

/**
 * 時刻を決めて予約する。下書きの確定、スヌーズ（もう一度知らせる）の両方で使う
 * 本人のものだけ変えられるよう userId も条件に入れる
 */
export async function scheduleReminder(
  db: Database,
  id: number,
  userId: string,
  dueAt: Date,
  now: Date,
): Promise<Reminder | undefined> {
  const [row] = await db
    .update(reminders)
    .set({ status: 'scheduled', dueAt, attempts: 0, updatedAt: now })
    .where(
      and(
        eq(reminders.id, id),
        eq(reminders.userId, userId),
        inArray(reminders.status, ['draft', 'scheduled', 'sent']),
      ),
    )
    .returning()
  return row
}

/**
 * 時刻が来たものを「送信中」にして受け取る
 * 1件ずつ状態を条件付きで切り替えるので、スケジューラーが重なって動いても同じものを二度送らない
 */
export async function claimDueReminders(
  db: Database,
  now: Date,
  limit = 20,
  allowed?: AllowedGuilds,
): Promise<Reminder[]> {
  const due = await db
    .select({ id: reminders.id })
    .from(reminders)
    .where(
      and(
        eq(reminders.status, 'scheduled'),
        lte(reminders.dueAt, now),
        // 取り出してから捨てると、送らない行だけで limit が埋まり、ほかのサーバーに届かなくなる
        allowed && or(isNull(reminders.guildId), inArray(reminders.guildId, [...allowed])),
      ),
    )
    .orderBy(asc(reminders.dueAt))
    .limit(limit)

  const claimed: Reminder[] = []
  for (const { id } of due) {
    const [row] = await db
      .update(reminders)
      .set({ status: 'sending', updatedAt: now })
      .where(and(eq(reminders.id, id), eq(reminders.status, 'scheduled')))
      .returning()
    if (row) claimed.push(row)
  }
  return claimed
}

export async function markSent(
  db: Database,
  id: number,
  delivered: { channelId: string; messageId: string },
  now: Date,
) {
  await db
    .update(reminders)
    .set({
      status: 'sent',
      deliveredChannelId: delivered.channelId,
      deliveredMessageId: delivered.messageId,
      updatedAt: now,
    })
    .where(eq(reminders.id, id))
}

/** 送れなかったとき。上限までは少し後に再送し、超えたら失敗として止める */
export async function markFailed(db: Database, reminder: Reminder, now: Date) {
  const attempts = reminder.attempts + 1
  const giveUp = attempts >= MAX_ATTEMPTS
  await db
    .update(reminders)
    .set({
      attempts,
      status: giveUp ? 'failed' : 'scheduled',
      dueAt: giveUp ? reminder.dueAt : new Date(now.getTime() + RETRY_DELAY_MS),
      updatedAt: now,
    })
    .where(eq(reminders.id, reminder.id))
  return giveUp ? 'failed' : 'retry'
}

export async function completeReminder(db: Database, id: number, userId: string, now: Date) {
  const [row] = await db
    .update(reminders)
    .set({ status: 'done', updatedAt: now })
    .where(
      and(
        eq(reminders.id, id),
        eq(reminders.userId, userId),
        inArray(reminders.status, ['scheduled', 'sent']),
      ),
    )
    .returning()
  return row
}

export async function cancelReminder(db: Database, id: number, userId: string, now: Date) {
  const [row] = await db
    .update(reminders)
    .set({ status: 'cancelled', updatedAt: now })
    .where(
      and(eq(reminders.id, id), eq(reminders.userId, userId), inArray(reminders.status, PENDING)),
    )
    .returning()
  return row
}

/** 本人のこれから知らせる予定のもの。近い順 */
export async function listUpcoming(db: Database, userId: string, limit = 10) {
  return db
    .select()
    .from(reminders)
    .where(and(eq(reminders.userId, userId), eq(reminders.status, 'scheduled')))
    .orderBy(asc(reminders.dueAt))
    .limit(limit)
}

// 届いたあと、完了にしないまま Web のホームに出しておく日数。締め切りのカード（前後7日）とそろえる
export const DELIVERED_SHOWN_DAYS = 7
const HOME_LIMIT = 30

/**
 * Web のホームに出す本人のリマインダー
 * 届いたのにまだ完了にしていないもの（古い順）→ これから届くもの（近い順）
 * 届いたものも出すのは、「あとで返信」は届いてからが本番で、返事をし忘れたものに気づけるようにするため
 */
export async function listForHome(db: Database, userId: string, now: Date): Promise<Reminder[]> {
  const since = new Date(now.getTime() - DELIVERED_SHOWN_DAYS * 24 * 60 * 60_000)
  const delivered = await db
    .select()
    .from(reminders)
    .where(
      and(eq(reminders.userId, userId), eq(reminders.status, 'sent'), gte(reminders.dueAt, since)),
    )
    .orderBy(asc(reminders.dueAt))
    .limit(HOME_LIMIT)
  const upcoming = await listUpcoming(db, userId, HOME_LIMIT - delivered.length)
  return [...delivered, ...upcoming]
}

/**
 * 起動時の後片付け
 * - 送信中のまま止まったもの（送信中に再起動した等）は予約に戻して送り直す
 * - 1日以上たった下書き（時刻を選ばずに閉じたもの）は消す
 */
export async function recoverReminders(db: Database, now: Date) {
  await db
    .update(reminders)
    .set({ status: 'scheduled', updatedAt: now })
    .where(eq(reminders.status, 'sending'))
  await db
    .delete(reminders)
    .where(
      and(
        eq(reminders.status, 'draft'),
        lt(reminders.createdAt, new Date(now.getTime() - 24 * 60 * 60_000)),
      ),
    )
}
