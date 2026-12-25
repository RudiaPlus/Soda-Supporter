import { randomBytes } from 'node:crypto'
import { and, eq, gt, lte } from 'drizzle-orm'
import type { Database } from './client.ts'
import { type WebSession, webSessions } from './schema.ts'

// Web ダッシュボードのログイン状態の読み書き

// 1週間。長すぎると、サーバーを抜けた人がしばらく画面を開けてしまう
export const SESSION_TTL_MS = 7 * 24 * 60 * 60_000

export type NewSession = Omit<WebSession, 'id' | 'expiresAt' | 'createdAt'>

export async function createSession(db: Database, input: NewSession, now: Date) {
  const [row] = await db
    .insert(webSessions)
    .values({
      ...input,
      id: randomBytes(32).toString('base64url'),
      expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
      createdAt: now,
    })
    .returning()
  if (!row) throw new Error('ログイン状態を保存できませんでした')
  return row
}

/** 期限内のものだけ返す */
export async function findSession(db: Database, id: string, now: Date) {
  return db.query.webSessions.findFirst({
    where: and(eq(webSessions.id, id), gt(webSessions.expiresAt, now)),
  })
}

export async function deleteSession(db: Database, id: string) {
  await db.delete(webSessions).where(eq(webSessions.id, id))
}

/** 期限切れのものを消す。見回りが呼ぶ */
export async function purgeSessions(db: Database, now: Date) {
  await db.delete(webSessions).where(lte(webSessions.expiresAt, now))
}
