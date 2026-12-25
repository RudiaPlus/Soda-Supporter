import { randomBytes } from 'node:crypto'
import { and, asc, desc, eq, inArray, isNotNull, lte, type SQL, sql } from 'drizzle-orm'
import { planAlerts } from '../core/deadlines.ts'
import type { AllowedGuilds } from '../core/guild-access.ts'
import type { Database } from './client.ts'
import { writeTransaction } from './exclusive.ts'
import {
  type Deadline,
  type DeadlineAlert,
  deadlineAlerts,
  deadlines,
  eventParticipants,
  events,
  type Project,
  type ProjectVisibility,
  projects,
  teamMembers,
  teams,
} from './schema.ts'
import { deleteProjectWork } from './tasks.ts'

// プロジェクトと締め切りの読み書き

export const PROJECT_NAME_MAX = 50
export const DEADLINE_TITLE_MAX = 100

export type NewProject = {
  guildId: string
  channelId: string
  name: string
  createdBy: string
}

/** 同じサーバーに同じ名前があれば undefined を返す */
export async function createProject(
  db: Database,
  input: NewProject,
  now: Date,
): Promise<Project | undefined> {
  const [row] = await db
    .insert(projects)
    .values({ ...input, status: 'active', createdAt: now, updatedAt: now })
    .onConflictDoNothing()
    .returning()
  return row
}

export async function findProject(db: Database, id: number) {
  return db.query.projects.findFirst({ where: eq(projects.id, id) })
}

export async function findProjectByName(db: Database, guildId: string, name: string) {
  return db.query.projects.findFirst({
    where: and(eq(projects.guildId, guildId), eq(projects.name, name)),
  })
}

/** 進行中のプロジェクト。新しく作った順。visible は見られる人の条件（project-access.ts） */
export async function listActiveProjects(
  db: Database,
  guildId: string,
  { query = '', visible }: { query?: string; visible?: SQL } = {},
  limit = 25,
) {
  return db
    .select()
    .from(projects)
    .where(
      and(
        eq(projects.guildId, guildId),
        eq(projects.status, 'active'),
        visible,
        // LIKE だと % や _ が特殊な意味になるので、部分一致は instr で探す。英字の大文字小文字は区別しない
        query ? sql`instr(lower(${projects.name}), lower(${query})) > 0` : undefined,
      ),
    )
    .orderBy(desc(projects.createdAt), desc(projects.id))
    .limit(limit)
}

/** ボードを出しているすべての進行中プロジェクト。スケジューラーが定期的に描き直すため */
export async function listProjectsWithBoard(db: Database, allowed?: AllowedGuilds) {
  return db.query.projects.findMany({
    where: and(
      eq(projects.status, 'active'),
      isNotNull(projects.boardMessageId),
      allowed && inArray(projects.guildId, [...allowed]),
    ),
  })
}

export async function saveProjectBoard(
  db: Database,
  projectId: number,
  board: { channelId: string; messageId: string | null; signature: string | null },
  now: Date,
) {
  await db
    .update(projects)
    .set({
      channelId: board.channelId,
      boardMessageId: board.messageId,
      boardSignature: board.signature,
      updatedAt: now,
    })
    .where(eq(projects.id, projectId))
}

export async function saveBoardSignature(db: Database, projectId: number, signature: string) {
  await db.update(projects).set({ boardSignature: signature }).where(eq(projects.id, projectId))
}

/** プロジェクトを終える。まだ送っていない締め切りのお知らせも止める。何も消さない */
export async function endProject(db: Database, projectId: number, now: Date) {
  const [row] = await db
    .update(projects)
    .set({ status: 'ended', updatedAt: now })
    .where(and(eq(projects.id, projectId), eq(projects.status, 'active')))
    .returning()
  if (!row) return undefined
  const all = await db
    .select({ id: deadlines.id })
    .from(deadlines)
    .where(eq(deadlines.projectId, projectId))
  await dropPendingAlerts(
    db,
    all.map((deadline) => deadline.id),
  )
  // イベントなら、チームのチャンネルを読むだけにする。見回りが権限を書き換える（docs/features/events.md）
  await db
    .update(teams)
    .set({ syncState: 'pending', syncAttempts: 0, updatedAt: now })
    .where(eq(teams.projectId, projectId))
  return row
}

/**
 * 終了したプロジェクトを再開する。終了で止めたものを元に戻す
 * - 未完了の締め切りのお知らせを、これから先の段階だけ予約し直す
 * - イベントなら、チームのチャンネルに書けるように戻す（見回りが権限を書き換える）
 */
export async function reopenProject(db: Database, projectId: number, now: Date) {
  const [row] = await db
    .update(projects)
    .set({ status: 'active', updatedAt: now })
    .where(and(eq(projects.id, projectId), eq(projects.status, 'ended')))
    .returning()
  if (!row) return undefined
  const open = await db
    .select()
    .from(deadlines)
    .where(and(eq(deadlines.projectId, projectId), eq(deadlines.status, 'open')))
  for (const deadline of open) await scheduleAlerts(db, deadline, now)
  await db
    .update(teams)
    .set({ syncState: 'pending', syncAttempts: 0, updatedAt: now })
    .where(eq(teams.projectId, projectId))
  return row
}

export type NewDeadline = {
  projectId: number
  title: string
  description?: string | null
  dueAt: Date
  createdBy: string
}

/** 締め切りを追加し、これから送るお知らせも一緒に予約する */
export async function addDeadline(db: Database, input: NewDeadline, now: Date): Promise<Deadline> {
  const [row] = await db
    .insert(deadlines)
    .values({ ...input, status: 'open', createdAt: now, updatedAt: now })
    .returning()
  if (!row) throw new Error('締め切りを保存できませんでした')
  await scheduleAlerts(db, row, now)
  return row
}

/** これから送るお知らせを予約する。過ぎた段階は送らない（再開したときに古いお知らせが一度に届かないように） */
async function scheduleAlerts(db: Database, deadline: Pick<Deadline, 'id' | 'dueAt'>, now: Date) {
  const plans = planAlerts(deadline.dueAt, now)
  if (plans.length === 0) return
  await db.insert(deadlineAlerts).values(
    plans.map((plan) => ({
      deadlineId: deadline.id,
      offsetMinutes: plan.offsetMinutes,
      dueAt: plan.at,
      status: 'scheduled' as const,
      updatedAt: now,
    })),
  )
}

export async function findDeadline(db: Database, id: number) {
  return db.query.deadlines.findFirst({ where: eq(deadlines.id, id) })
}

/** ボードに載せる締め切り。未完了のものは近い順、終わったものは新しい順 */
export async function listDeadlines(db: Database, projectId: number, closedLimit = 3) {
  const [open, closed] = await Promise.all([
    db
      .select()
      .from(deadlines)
      .where(and(eq(deadlines.projectId, projectId), eq(deadlines.status, 'open')))
      .orderBy(asc(deadlines.dueAt), asc(deadlines.id)),
    db
      .select()
      .from(deadlines)
      .where(and(eq(deadlines.projectId, projectId), eq(deadlines.status, 'done')))
      .orderBy(desc(deadlines.closedAt), desc(deadlines.id))
      .limit(closedLimit),
  ])
  return { open, closed }
}

/** 完了にする・取り消す。どちらも、まだ送っていないお知らせは止める */
export async function closeDeadline(
  db: Database,
  id: number,
  status: 'done' | 'cancelled',
  userId: string,
  now: Date,
): Promise<Deadline | undefined> {
  const [row] = await db
    .update(deadlines)
    .set({ status, closedBy: userId, closedAt: now, updatedAt: now })
    .where(and(eq(deadlines.id, id), eq(deadlines.status, 'open')))
    .returning()
  if (row) await dropPendingAlerts(db, [row.id])
  return row
}

/**
 * 完了にした締め切りを、未完了に戻す。押し間違いを直せるように
 * 止めたお知らせは、これから先の段階だけ予約し直す。取り消したもの（cancelled）は戻さない
 */
export async function reopenDeadline(
  db: Database,
  id: number,
  now: Date,
): Promise<Deadline | undefined> {
  const [row] = await db
    .update(deadlines)
    .set({ status: 'open', closedBy: null, closedAt: null, updatedAt: now })
    .where(and(eq(deadlines.id, id), eq(deadlines.status, 'done')))
    .returning()
  if (!row) return undefined
  const project = await findProject(db, row.projectId)
  if (project?.status === 'active') await scheduleAlerts(db, row, now)
  return row
}

async function dropPendingAlerts(db: Database, deadlineIds: number[]) {
  if (deadlineIds.length === 0) return
  await db
    .delete(deadlineAlerts)
    .where(
      and(inArray(deadlineAlerts.deadlineId, deadlineIds), eq(deadlineAlerts.status, 'scheduled')),
    )
}

export type ClaimedAlert = { alert: DeadlineAlert; deadline: Deadline; project: Project }

/**
 * 時間が来たお知らせを「送信中」にして受け取る。リマインダーと同じく条件付きで切り替えて二重送信を防ぐ
 * 1週間前と3日前のように、止まっている間に複数たまっていたら、いちばん新しい段階だけを送る
 */
export async function claimDueAlerts(
  db: Database,
  now: Date,
  limit = 20,
  allowed?: AllowedGuilds,
): Promise<ClaimedAlert[]> {
  const due = await db
    .select()
    .from(deadlineAlerts)
    .where(
      and(
        eq(deadlineAlerts.status, 'scheduled'),
        lte(deadlineAlerts.dueAt, now),
        allowed &&
          inArray(
            deadlineAlerts.deadlineId,
            db
              .select({ id: deadlines.id })
              .from(deadlines)
              .innerJoin(projects, eq(projects.id, deadlines.projectId))
              .where(inArray(projects.guildId, [...allowed])),
          ),
      ),
    )
    .orderBy(asc(deadlineAlerts.dueAt))
    .limit(limit)

  // 締め切りごとに最も締め切りに近い段階（offset が小さいもの）を残す
  const latest = new Map<number, DeadlineAlert>()
  for (const alert of due) {
    const current = latest.get(alert.deadlineId)
    if (!current || alert.offsetMinutes < current.offsetMinutes) latest.set(alert.deadlineId, alert)
  }
  const skipped = due.filter((alert) => latest.get(alert.deadlineId) !== alert)
  if (skipped.length > 0) {
    await db
      .update(deadlineAlerts)
      .set({ status: 'sent', updatedAt: now })
      .where(
        inArray(
          deadlineAlerts.id,
          skipped.map((alert) => alert.id),
        ),
      )
  }

  const claimed: ClaimedAlert[] = []
  for (const candidate of latest.values()) {
    const [alert] = await db
      .update(deadlineAlerts)
      .set({ status: 'sending', updatedAt: now })
      .where(and(eq(deadlineAlerts.id, candidate.id), eq(deadlineAlerts.status, 'scheduled')))
      .returning()
    if (!alert) continue
    const deadline = await findDeadline(db, alert.deadlineId)
    const project = deadline && (await findProject(db, deadline.projectId))
    if (!deadline || !project || deadline.status !== 'open' || project.status !== 'active') {
      // 送る直前に完了・終了になっていたら送らない
      await markAlert(db, alert.id, 'sent', now)
      continue
    }
    claimed.push({ alert, deadline, project })
  }
  return claimed
}

export async function markAlert(db: Database, id: number, status: 'sent' | 'failed', now: Date) {
  await db.update(deadlineAlerts).set({ status, updatedAt: now }).where(eq(deadlineAlerts.id, id))
}

export const ALERT_MAX_ATTEMPTS = 3
const ALERT_RETRY_MS = 60_000

/** 送れなかったお知らせ。上限までは少しあとに送り直す */
export async function retryAlert(db: Database, alert: DeadlineAlert, now: Date) {
  const attempts = alert.attempts + 1
  const giveUp = attempts >= ALERT_MAX_ATTEMPTS
  await db
    .update(deadlineAlerts)
    .set({
      attempts,
      status: giveUp ? 'failed' : 'scheduled',
      dueAt: giveUp ? alert.dueAt : new Date(now.getTime() + ALERT_RETRY_MS),
      updatedAt: now,
    })
    .where(eq(deadlineAlerts.id, alert.id))
  return giveUp ? 'failed' : 'retry'
}

/** 起動時の後片付け。送信中のまま止まったお知らせを予約に戻す */
export async function recoverAlerts(db: Database, now: Date) {
  await db
    .update(deadlineAlerts)
    .set({ status: 'scheduled', updatedAt: now })
    .where(eq(deadlineAlerts.status, 'sending'))
}

/** 推測されない長さのランダムな文字列。URL にそのまま入れられる形にする */
function newIcsToken(): string {
  return randomBytes(24).toString('base64url')
}

/**
 * カレンダー購読の秘密の文字列。まだ無ければ作る。renew なら作り直して古い URL を使えなくする
 * 最初の購読まで作らないのは、使わないプロジェクトに秘密を残さないため
 */
export async function ensureIcsToken(db: Database, projectId: number, renew = false) {
  const project = await findProject(db, projectId)
  if (!project) return undefined
  if (project.icsToken && !renew) return project.icsToken
  const token = newIcsToken()
  await db.update(projects).set({ icsToken: token }).where(eq(projects.id, projectId))
  return token
}

export async function findProjectByIcsToken(db: Database, token: string) {
  return db.query.projects.findFirst({ where: eq(projects.icsToken, token) })
}

/** カレンダーに載せる締め切り。取り消したもの以外すべて、締め切り順 */
export async function listCalendarDeadlines(db: Database, projectId: number) {
  return db
    .select()
    .from(deadlines)
    .where(and(eq(deadlines.projectId, projectId), inArray(deadlines.status, ['open', 'done'])))
    .orderBy(asc(deadlines.dueAt))
}

/** サーバーのプロジェクト。進行中を先に、それぞれ新しい順 */
export async function listGuildProjects(db: Database, guildId: string, limit = 20, visible?: SQL) {
  return db
    .select()
    .from(projects)
    .where(and(eq(projects.guildId, guildId), visible))
    .orderBy(asc(projects.status), desc(projects.createdAt), desc(projects.id))
    .limit(limit)
}

/** 取り消したものも含めたすべての締め切り */
export async function listAllDeadlines(db: Database, projectId: number) {
  return db.select().from(deadlines).where(eq(deadlines.projectId, projectId))
}

/** 名前を変える。同じサーバーに同じ名前があれば undefined */
export async function renameProject(
  db: Database,
  projectId: number,
  name: string,
  now: Date,
): Promise<Project | undefined> {
  const [row] = await db
    .update(projects)
    .set({ name, updatedAt: now })
    .where(eq(projects.id, projectId))
    .returning()
    .catch(() => [] as Project[])
  return row
}

export async function setProjectVisibility(
  db: Database,
  projectId: number,
  visibility: ProjectVisibility,
  now: Date,
): Promise<Project | undefined> {
  const [row] = await db
    .update(projects)
    .set({ visibility, updatedAt: now })
    .where(eq(projects.id, projectId))
    .returning()
  return row
}

/**
 * プロジェクトを消す。締め切り・お知らせ・イベント・参加者・チーム・タスク・提出の行も消す
 * SQLite の外部キーの cascade は有効にしていないので、表ごとに消す（guild-data.ts と同じ）
 * Discord に作ったチームのロールとチャンネルは、先に services/team-sync.ts の removeTeam で消しておく
 */
export async function deleteProject(db: Database, projectId: number) {
  await writeTransaction(db, async (tx) => {
    const ids = (
      await tx
        .select({ id: deadlines.id })
        .from(deadlines)
        .where(eq(deadlines.projectId, projectId))
    ).map((row) => row.id)
    if (ids.length > 0)
      await tx.delete(deadlineAlerts).where(inArray(deadlineAlerts.deadlineId, ids))
    // タスクと提出は締め切りとチームを指すので先に消す
    await deleteProjectWork(tx, [projectId])
    await tx.delete(deadlines).where(eq(deadlines.projectId, projectId))
    await tx.delete(teamMembers).where(eq(teamMembers.projectId, projectId))
    await tx.delete(teams).where(eq(teams.projectId, projectId))
    await tx.delete(eventParticipants).where(eq(eventParticipants.projectId, projectId))
    await tx.delete(events).where(eq(events.projectId, projectId))
    await tx.delete(projects).where(eq(projects.id, projectId))
  })
}

export type DeadlinePatch = { title?: string; description?: string | null; dueAt?: Date }

/**
 * 未完了の締め切りの名前や日時を変える。日時が変わったら、お知らせを予約し直す
 * 終わった締め切りは変えない（undefined を返す）
 */
export async function updateDeadline(
  db: Database,
  id: number,
  patch: DeadlinePatch,
  now: Date,
): Promise<Deadline | undefined> {
  const [row] = await db
    .update(deadlines)
    .set({ ...patch, updatedAt: now })
    .where(and(eq(deadlines.id, id), eq(deadlines.status, 'open')))
    .returning()
  if (!row || !patch.dueAt) return row
  await dropPendingAlerts(db, [row.id])
  const plans = planAlerts(row.dueAt, now)
  if (plans.length > 0) {
    await db.insert(deadlineAlerts).values(
      plans.map((plan) => ({
        deadlineId: row.id,
        offsetMinutes: plan.offsetMinutes,
        dueAt: plan.at,
        status: 'scheduled' as const,
        updatedAt: now,
      })),
    )
  }
  return row
}
