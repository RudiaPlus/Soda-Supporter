import { and, count, desc, eq } from 'drizzle-orm'
import type { Database } from './client.ts'
import { type KeyPoint, keyPointBoards, keyPoints } from './schema.ts'

export type NewKeyPoint = {
  guildId: string | null
  channelId: string
  messageId: string
  messageUrl: string
  authorId: string
  addedBy: string
  note: string
}

/**
 * 要点を追加する。同じ発言が既にあればメモだけ新しくする
 * 2人が同じ発言を追加しても1件にまとまるので、ボードが重複で埋まらない
 */
export async function addKeyPoint(db: Database, input: NewKeyPoint, now: Date): Promise<KeyPoint> {
  const [row] = await db
    .insert(keyPoints)
    .values({ ...input, createdAt: now })
    .onConflictDoUpdate({
      target: [keyPoints.channelId, keyPoints.messageId],
      set: { note: input.note, addedBy: input.addedBy },
    })
    .returning()
  if (!row) throw new Error('要点を保存できませんでした')
  return row
}

/** 新しい順 */
export async function listKeyPoints(db: Database, channelId: string, limit = 10) {
  return db
    .select()
    .from(keyPoints)
    .where(eq(keyPoints.channelId, channelId))
    .orderBy(desc(keyPoints.createdAt), desc(keyPoints.id))
    .limit(limit)
}

export async function countKeyPoints(db: Database, channelId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(keyPoints)
    .where(eq(keyPoints.channelId, channelId))
  return row?.value ?? 0
}

export async function findKeyPoint(db: Database, id: number) {
  return db.query.keyPoints.findFirst({ where: eq(keyPoints.id, id) })
}

export async function removeKeyPoint(db: Database, id: number, channelId: string) {
  const [row] = await db
    .delete(keyPoints)
    .where(and(eq(keyPoints.id, id), eq(keyPoints.channelId, channelId)))
    .returning()
  return row
}

export async function findBoard(db: Database, channelId: string) {
  return db.query.keyPointBoards.findFirst({ where: eq(keyPointBoards.channelId, channelId) })
}

export async function saveBoard(db: Database, channelId: string, messageId: string, now: Date) {
  await db
    .insert(keyPointBoards)
    .values({ channelId, messageId, updatedAt: now })
    .onConflictDoUpdate({ target: keyPointBoards.channelId, set: { messageId, updatedAt: now } })
}

export async function forgetBoard(db: Database, channelId: string) {
  await db.delete(keyPointBoards).where(eq(keyPointBoards.channelId, channelId))
}
