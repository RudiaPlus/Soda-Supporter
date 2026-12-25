import { and, eq, ne } from 'drizzle-orm'
import type { Database } from './client.ts'
import { eventParticipants, events, submissions } from './schema.ts'

// 前にもしたことがあるか。初めての人にだけガイドを添えるために見る（core/guide.ts）
// サーバーは区切らない。使い方はどのサーバーでも同じため

/** このイベントのほかに、作成したイベントがあるか */
export async function hasCreatedOtherEvent(db: Database, userId: string, projectId: number) {
  const [row] = await db
    .select({ id: events.projectId })
    .from(events)
    .where(and(eq(events.createdBy, userId), ne(events.projectId, projectId)))
    .limit(1)
  return row !== undefined
}

/** このイベントのほかに、参加したイベントがあるか */
export async function hasJoinedOtherEvent(db: Database, userId: string, projectId: number) {
  const [row] = await db
    .select({ id: eventParticipants.id })
    .from(eventParticipants)
    .where(and(eq(eventParticipants.userId, userId), ne(eventParticipants.projectId, projectId)))
    .limit(1)
  return row !== undefined
}

/** 提出したことがあるか。ほかの人が出し直したものは、その人の提出になっている */
export async function hasSubmitted(db: Database, userId: string) {
  const [row] = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(eq(submissions.submittedBy, userId))
    .limit(1)
  return row !== undefined
}
