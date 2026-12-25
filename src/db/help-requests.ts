import { and, asc, eq, isNull } from 'drizzle-orm'
import type { Database } from './client.ts'
import { writeTransaction } from './exclusive.ts'
import { type HelpRequest, helpRequests } from './schema.ts'

// ヘルプの依頼の読み書き（docs/features/tasks.md）

export type NewHelpRequest = {
  projectId: number
  guildId: string
  teamId: number | null
  taskId: number | null
  content: string
  createdBy: string
}

/**
 * 依頼を保存する。同じタスクの未解決の依頼があれば、増やさずにそれを返す
 * タスクの無い依頼は、別の困りごとかもしれないので、いくつあってもよい
 */
export async function createHelpRequest(
  db: Database,
  input: NewHelpRequest,
  now: Date,
): Promise<{ created: boolean; request: HelpRequest }> {
  return writeTransaction(db, async (tx) => {
    if (input.taskId !== null) {
      const [existing] = await tx
        .select()
        .from(helpRequests)
        .where(and(eq(helpRequests.taskId, input.taskId), eq(helpRequests.status, 'open')))
      if (existing) return { created: false, request: existing }
    }
    const [request] = await tx
      .insert(helpRequests)
      .values({ ...input, createdAt: now })
      .returning()
    if (!request) throw new Error(`ヘルプの依頼を保存できませんでした: ${input.projectId}`)
    return { created: true, request }
  })
}

export async function findHelpRequest(db: Database, id: number): Promise<HelpRequest | undefined> {
  return db.query.helpRequests.findFirst({ where: eq(helpRequests.id, id) })
}

/** 未解決の依頼を古い順に。team の指定は listTasks と同じ（'all' ならイベントの全チーム） */
export async function listOpenHelpRequests(
  db: Database,
  projectId: number,
  team: number | null | 'all',
): Promise<HelpRequest[]> {
  return db
    .select()
    .from(helpRequests)
    .where(
      and(
        eq(helpRequests.projectId, projectId),
        eq(helpRequests.status, 'open'),
        team === 'all'
          ? undefined
          : team === null
            ? isNull(helpRequests.teamId)
            : eq(helpRequests.teamId, team),
      ),
    )
    .orderBy(asc(helpRequests.createdAt), asc(helpRequests.id))
}

export async function findOpenHelpOfTask(
  db: Database,
  taskId: number,
): Promise<HelpRequest | undefined> {
  return db.query.helpRequests.findFirst({
    where: and(eq(helpRequests.taskId, taskId), eq(helpRequests.status, 'open')),
  })
}

/** 投稿したメッセージを覚える。いまの行を返す（投稿している間に解決済みになっていることがあるため） */
export async function saveHelpPost(
  db: Database,
  id: number,
  post: { channelId: string; messageId: string },
): Promise<HelpRequest | undefined> {
  const [row] = await db.update(helpRequests).set(post).where(eq(helpRequests.id, id)).returning()
  return row
}

/** 解決済みにする。もう解決済みなら undefined（はじめに押した人の名前を残すため） */
export async function closeHelpRequest(
  db: Database,
  id: number,
  by: string,
  now: Date,
): Promise<HelpRequest | undefined> {
  const [row] = await db
    .update(helpRequests)
    .set({ status: 'resolved', resolvedBy: by, resolvedAt: now })
    .where(and(eq(helpRequests.id, id), eq(helpRequests.status, 'open')))
    .returning()
  return row
}
