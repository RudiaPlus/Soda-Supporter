import { and, asc, eq, inArray, isNotNull, isNull, notInArray, type SQL } from 'drizzle-orm'
import type { Database } from './client.ts'
import { writeTransaction } from './exclusive.ts'
import {
  changeNotices,
  eventParticipants,
  helpRequests,
  type ProjectMember,
  projectFavorites,
  projectMembers,
  type Submission,
  submissions,
  type Task,
  type TaskStatus,
  type TeamRole,
  tasks,
} from './schema.ts'

// タスク・ふつうのプロジェクトのメンバー・提出の読み書き（docs/features/tasks.md）

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0]

// --- ふつうのプロジェクトのメンバー ---

export async function listProjectMembers(db: Database, projectId: number) {
  return db
    .select()
    .from(projectMembers)
    .where(eq(projectMembers.projectId, projectId))
    .orderBy(asc(projectMembers.joinedAt), asc(projectMembers.id))
}

export async function findProjectMember(
  db: Database,
  projectId: number,
  userId: string,
): Promise<ProjectMember | undefined> {
  return db.query.projectMembers.findFirst({
    where: and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)),
  })
}

/** メンバーに入れる。もういれば表示名だけ新しくする（役割は変えない） */
export async function joinProject(
  db: Database,
  input: { projectId: number; userId: string; displayName: string; role: TeamRole },
  now: Date,
): Promise<ProjectMember> {
  const [row] = await db
    .insert(projectMembers)
    .values({ ...input, joinedAt: now })
    .onConflictDoUpdate({
      target: [projectMembers.projectId, projectMembers.userId],
      set: { displayName: input.displayName },
    })
    .returning()
  if (!row) throw new Error(`メンバーに入れられませんでした: ${input.projectId}`)
  return row
}

/** メンバーから外す。その人が担当していた未完了のタスクは、未割り当てに戻す */
export async function leaveProject(db: Database, projectId: number, userId: string, now: Date) {
  return writeTransaction(db, async (tx) => {
    const removed = await tx
      .delete(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
      .returning({ id: projectMembers.id })
    await unassignIn(tx, and(eq(tasks.projectId, projectId), isNull(tasks.teamId)), userId, now)
    return removed.length > 0
  })
}

export async function setProjectMemberRole(
  db: Database,
  projectId: number,
  userId: string,
  role: TeamRole,
) {
  const [row] = await db
    .update(projectMembers)
    .set({ role })
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
    .returning()
  return row
}

// --- タスク ---

export type NewTask = {
  projectId: number
  guildId: string
  teamId: number | null
  deadlineId: number | null
  title: string
  description?: string | null
  assigneeId: string | null
  createdBy: string
}

export async function createTask(db: Database, input: NewTask, now: Date): Promise<Task> {
  const [row] = await db
    .insert(tasks)
    .values({ ...input, status: 'open', createdAt: now, updatedAt: now })
    .returning()
  if (!row) throw new Error(`タスクを保存できませんでした: ${input.projectId}`)
  return row
}

export async function findTask(db: Database, id: number): Promise<Task | undefined> {
  return db.query.tasks.findFirst({ where: eq(tasks.id, id) })
}

/**
 * プロジェクトのタスク。team が数ならそのチーム、null ならチームの無いもの（ふつうのプロジェクトか、イベントの運営）、
 * 'all' ならイベントの全チーム
 */
export async function listTasks(
  db: Database,
  projectId: number,
  team: number | null | 'all',
): Promise<Task[]> {
  const where =
    team === 'all'
      ? eq(tasks.projectId, projectId)
      : and(
          eq(tasks.projectId, projectId),
          team === null ? isNull(tasks.teamId) : eq(tasks.teamId, team),
        )
  return db.select().from(tasks).where(where).orderBy(asc(tasks.createdAt), asc(tasks.id))
}

export type TaskPatch = {
  title?: string
  description?: string | null
  deadlineId?: number | null
  assigneeId?: string | null
  status?: TaskStatus
  submissionUrl?: string
}

/**
 * タスクを変える。読んだときから誰かが変えていたら（version が違えば）変えずに undefined を返す
 * Discord と Web で同時に変えても、片方の変更を黙って消さないため
 */
export async function updateTask(
  db: Database,
  id: number,
  patch: TaskPatch,
  by: string,
  version: number,
  now: Date,
): Promise<Task | undefined> {
  const closing =
    patch.status === undefined
      ? {}
      : patch.status === 'open'
        ? { closedBy: null, closedAt: null }
        : { closedBy: by, closedAt: now }
  const [row] = await db
    .update(tasks)
    .set({ ...patch, ...closing, version: version + 1, updatedAt: now })
    .where(and(eq(tasks.id, id), eq(tasks.version, version)))
    .returning()
  return row
}

async function unassignIn(tx: Tx | Database, scope: SQL | undefined, userId: string, now: Date) {
  await tx
    .update(tasks)
    .set({ assigneeId: null, updatedAt: now })
    .where(and(scope, eq(tasks.assigneeId, userId), eq(tasks.status, 'open')))
}

/** チームを抜けた人の、そのチームの未完了のタスクを未割り当てに戻す */
export async function unassignFromTeam(
  db: Database | Tx,
  teamIds: number[],
  userId: string,
  now: Date,
) {
  if (teamIds.length === 0) return
  await unassignIn(db, inArray(tasks.teamId, teamIds), userId, now)
}

/** そのチームのタスク・提出・ヘルプの依頼・送る前のお知らせを消す。チームを消すときに使う */
export async function deleteTeamWork(tx: Tx | Database, teamId: number) {
  // 依頼はタスクを指すので先に消す
  await tx.delete(helpRequests).where(eq(helpRequests.teamId, teamId))
  await tx.delete(changeNotices).where(eq(changeNotices.teamId, teamId))
  await tx.delete(tasks).where(eq(tasks.teamId, teamId))
  await tx.delete(submissions).where(eq(submissions.teamId, teamId))
}

/** プロジェクトのタスク・ヘルプの依頼・メンバー・提出・お気に入り・送る前のお知らせを消す。プロジェクトを消すときに使う */
export async function deleteProjectWork(tx: Tx | Database, projectIds: number[]) {
  if (projectIds.length === 0) return
  // 依頼はタスクを指すので先に消す
  await tx.delete(helpRequests).where(inArray(helpRequests.projectId, projectIds))
  await tx.delete(changeNotices).where(inArray(changeNotices.projectId, projectIds))
  await tx.delete(tasks).where(inArray(tasks.projectId, projectIds))
  await tx.delete(submissions).where(inArray(submissions.projectId, projectIds))
  await tx.delete(projectMembers).where(inArray(projectMembers.projectId, projectIds))
  await tx.delete(projectFavorites).where(inArray(projectFavorites.projectId, projectIds))
}

/** 本人のデータを消すときに、メンバーから外し、担当を外す。作ったタスクはチームの記録なので残す */
export async function forgetTaskUser(db: Database, userId: string, now: Date): Promise<number> {
  return writeTransaction(db, async (tx) => {
    const removed = await tx
      .delete(projectMembers)
      .where(eq(projectMembers.userId, userId))
      .returning({ id: projectMembers.id })
    await unassignIn(tx, undefined, userId, now)
    return removed.length
  })
}

// --- 提出 ---

export async function listSubmissions(db: Database, projectId: number): Promise<Submission[]> {
  return db.select().from(submissions).where(eq(submissions.projectId, projectId))
}

/** 提出する。もう出していれば上書きする（出し直し） */
export async function saveSubmission(
  db: Database,
  input: { projectId: number; deadlineId: number; teamId: number | null; url: string; by: string },
  now: Date,
): Promise<Submission> {
  return writeTransaction(db, async (tx) => {
    const where = and(
      eq(submissions.deadlineId, input.deadlineId),
      input.teamId === null ? isNull(submissions.teamId) : eq(submissions.teamId, input.teamId),
    )
    // 出し直したら、もう一度見てもらう
    const [updated] = await tx
      .update(submissions)
      .set({
        url: input.url,
        submittedBy: input.by,
        updatedAt: now,
        reviewStatus: 'pending',
        reviewedBy: null,
        reviewedAt: null,
        reviewNote: null,
      })
      .where(where)
      .returning()
    if (updated) return updated
    const [row] = await tx
      .insert(submissions)
      .values({
        projectId: input.projectId,
        deadlineId: input.deadlineId,
        teamId: input.teamId,
        url: input.url,
        submittedBy: input.by,
        submittedAt: now,
        updatedAt: now,
      })
      .returning()
    if (!row) throw new Error(`提出を保存できませんでした: ${input.deadlineId}`)
    return row
  })
}

/** 提出を確認する。まだ出していなければ undefined */
export async function reviewSubmission(
  db: Database,
  input: {
    deadlineId: number
    teamId: number | null
    review: { status: 'approved' } | { status: 'changes'; note: string }
    by: string
  },
  now: Date,
): Promise<Submission | undefined> {
  const [row] = await db
    .update(submissions)
    .set({
      reviewStatus: input.review.status,
      reviewNote: input.review.status === 'changes' ? input.review.note : null,
      reviewedBy: input.by,
      reviewedAt: now,
    })
    .where(
      and(
        eq(submissions.deadlineId, input.deadlineId),
        input.teamId === null ? isNull(submissions.teamId) : eq(submissions.teamId, input.teamId),
      ),
    )
    .returning()
  return row
}

/**
 * ふつうのプロジェクトをイベントにするとき、メンバーを参加者に移す
 * イベントでは参加者の一覧から運営がチームに割り振るので、それまでのメンバーを取りこぼさないため
 * タスクは運営のタスクとして残る。運営の人は担当できるよう一覧に残し、運営でない人の担当は外す
 */
export async function moveMembersToParticipants(
  db: Database,
  projectId: number,
  organizerIds: readonly string[],
  now: Date,
) {
  await writeTransaction(db, async (tx) => {
    const rows = await tx
      .select()
      .from(projectMembers)
      .where(eq(projectMembers.projectId, projectId))
    for (const row of rows) {
      await tx
        .insert(eventParticipants)
        .values({ projectId, userId: row.userId, displayName: row.displayName, joinedAt: now })
        .onConflictDoNothing()
    }
    await tx
      .delete(projectMembers)
      .where(
        and(
          eq(projectMembers.projectId, projectId),
          notInArray(projectMembers.userId, [...organizerIds]),
        ),
      )
    await tx
      .update(projectMembers)
      .set({ role: 'member' })
      .where(eq(projectMembers.projectId, projectId))
    await tx
      .update(tasks)
      .set({ assigneeId: null, updatedAt: now })
      .where(
        and(
          eq(tasks.projectId, projectId),
          isNull(tasks.teamId),
          eq(tasks.status, 'open'),
          isNotNull(tasks.assigneeId),
          notInArray(tasks.assigneeId, [...organizerIds]),
        ),
      )
  })
}
