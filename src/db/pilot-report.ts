import { and, eq, gte, inArray, lt } from 'drizzle-orm'
import type { Database } from './client.ts'
import {
  deadlines,
  eventParticipants,
  helpRequests,
  keyPoints,
  memberDigests,
  polls,
  pomodoros,
  projectMembers,
  projects,
  reminders,
  submissions,
  tasks,
  webSessions,
} from './schema.ts'

// 利用状況の集計（scripts/pilot-report.ts）。新しく記録を足さず、いまある表から数える
// 件数だけを返し、内容（文字）や名前は返さない。結果をそのまま人に見せてよいようにするため

export type PilotPeriod = { guildId: string; from: Date; to: Date }

export type PilotReport = {
  members: number
  reminders: { created: number; delivered: number; done: number }
  laterReplies: { created: number; delivered: number; done: number }
  keyPoints: number
  deadlines: { due: number; onTime: number; late: number; overdue: number; open: number }
  tasks: { created: number; done: number; assigned: number }
  submissions: number
  helpRequests: { created: number; resolved: number }
  polls: number
  // 期間の前半と後半に作られたもの（リマインダー・要点・タスク・提出・ヘルプの依頼・予定合わせ）。後半まで使い続けたかを見る
  activity: { firstHalf: number; secondHalf: number }
  // 下の3つはサーバーに結び付かない記録なので、このサーバーのメンバー（プロジェクトのメンバーとイベントの参加者）で数える
  webUsers: number
  digestEnabled: number
  pomodoroUsers: number
}

export async function buildPilotReport(
  db: Database,
  { guildId, from, to }: PilotPeriod,
  now: Date,
): Promise<PilotReport> {
  const within = (at: Date | null | undefined) => !!at && at >= from && at < to
  const half = new Date((from.getTime() + to.getTime()) / 2)
  const created: Date[] = []

  const guildProjects = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.guildId, guildId))
  const projectIds = guildProjects.map((p) => p.id)

  const memberRows = projectIds.length
    ? [
        ...(await db
          .select({ userId: projectMembers.userId })
          .from(projectMembers)
          .where(inArray(projectMembers.projectId, projectIds))),
        ...(await db
          .select({ userId: eventParticipants.userId })
          .from(eventParticipants)
          .where(inArray(eventParticipants.projectId, projectIds))),
      ]
    : []
  const members = new Set(memberRows.map((row) => row.userId))

  const reminderRows = await db
    .select({
      kind: reminders.kind,
      status: reminders.status,
      delivered: reminders.deliveredMessageId,
      createdAt: reminders.createdAt,
    })
    .from(reminders)
    .where(
      and(
        eq(reminders.guildId, guildId),
        gte(reminders.createdAt, from),
        lt(reminders.createdAt, to),
      ),
    )
  const reminderCounts = (kind: 'remind' | 'later-reply') => {
    // 時刻を選ばずに閉じた下書きは、作ったうちに数えない
    const rows = reminderRows.filter((row) => row.kind === kind && row.status !== 'draft')
    return {
      created: rows.length,
      delivered: rows.filter((row) => row.delivered !== null).length,
      done: rows.filter((row) => row.status === 'done').length,
    }
  }
  for (const row of reminderRows) if (row.status !== 'draft') created.push(row.createdAt)

  const keyPointRows = await db
    .select({ createdAt: keyPoints.createdAt })
    .from(keyPoints)
    .where(
      and(
        eq(keyPoints.guildId, guildId),
        gte(keyPoints.createdAt, from),
        lt(keyPoints.createdAt, to),
      ),
    )
  created.push(...keyPointRows.map((row) => row.createdAt))

  const deadlineRows = (
    projectIds.length
      ? await db
          .select({
            status: deadlines.status,
            dueAt: deadlines.dueAt,
            closedAt: deadlines.closedAt,
          })
          .from(deadlines)
          .where(
            and(
              inArray(deadlines.projectId, projectIds),
              gte(deadlines.dueAt, from),
              lt(deadlines.dueAt, to),
            ),
          )
      : []
  ).filter((row) => row.status !== 'cancelled')
  const done = deadlineRows.filter((row) => row.status === 'done')
  const onTime = done.filter((row) => row.closedAt && row.closedAt <= row.dueAt).length

  const taskRows = await db
    .select({ status: tasks.status, assignee: tasks.assigneeId, createdAt: tasks.createdAt })
    .from(tasks)
    .where(and(eq(tasks.guildId, guildId), gte(tasks.createdAt, from), lt(tasks.createdAt, to)))
  const liveTasks = taskRows.filter((row) => row.status !== 'cancelled')
  created.push(...liveTasks.map((row) => row.createdAt))

  const submissionRows = projectIds.length
    ? await db
        .select({ submittedAt: submissions.submittedAt })
        .from(submissions)
        .where(
          and(
            inArray(submissions.projectId, projectIds),
            gte(submissions.submittedAt, from),
            lt(submissions.submittedAt, to),
          ),
        )
    : []
  created.push(...submissionRows.map((row) => row.submittedAt))

  const helpRows = await db
    .select({ status: helpRequests.status, createdAt: helpRequests.createdAt })
    .from(helpRequests)
    .where(
      and(
        eq(helpRequests.guildId, guildId),
        gte(helpRequests.createdAt, from),
        lt(helpRequests.createdAt, to),
      ),
    )
  created.push(...helpRows.map((row) => row.createdAt))

  const pollRows = await db
    .select({ createdAt: polls.createdAt })
    .from(polls)
    .where(and(eq(polls.guildId, guildId), gte(polls.createdAt, from), lt(polls.createdAt, to)))
  created.push(...pollRows.map((row) => row.createdAt))

  // ログインの記録は期限が切れると消えるので、残っているものだけを数える（scripts/pilot-report.ts で注意を出す）
  const sessionRows = await db
    .select({
      userId: webSessions.userId,
      guildIds: webSessions.guildIds,
      at: webSessions.createdAt,
    })
    .from(webSessions)
  const webUsers = new Set(
    sessionRows
      .filter((row) => within(row.at) && row.guildIds.includes(guildId))
      .map((row) => row.userId),
  )

  const digestRows = await db
    .select({ userId: memberDigests.userId })
    .from(memberDigests)
    .where(eq(memberDigests.enabled, true))
  const pomodoroRows = await db
    .select({ userId: pomodoros.userId, at: pomodoros.updatedAt })
    .from(pomodoros)

  return {
    members: members.size,
    reminders: reminderCounts('remind'),
    laterReplies: reminderCounts('later-reply'),
    keyPoints: keyPointRows.length,
    deadlines: {
      due: deadlineRows.length,
      onTime,
      late: done.length - onTime,
      overdue: deadlineRows.filter((row) => row.status === 'open' && row.dueAt < now).length,
      open: deadlineRows.filter((row) => row.status === 'open' && row.dueAt >= now).length,
    },
    tasks: {
      created: liveTasks.length,
      done: liveTasks.filter((row) => row.status === 'done').length,
      assigned: liveTasks.filter((row) => row.assignee !== null).length,
    },
    submissions: submissionRows.length,
    helpRequests: {
      created: helpRows.length,
      resolved: helpRows.filter((row) => row.status === 'resolved').length,
    },
    polls: pollRows.length,
    activity: {
      firstHalf: created.filter((at) => at < half).length,
      secondHalf: created.filter((at) => at >= half).length,
    },
    webUsers: webUsers.size,
    digestEnabled: digestRows.filter((row) => members.has(row.userId)).length,
    pomodoroUsers: pomodoroRows.filter((row) => members.has(row.userId) && within(row.at)).length,
  }
}
