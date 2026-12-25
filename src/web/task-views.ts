import { parseDescription } from '../core/description.ts'
import { canAskHelp, canResolveHelp } from '../core/help.ts'
import {
  allTasksDone,
  canAssignTask,
  canCompleteTask,
  canCreateTask,
  canEditTask,
  canReviewSubmission,
  canSubmit,
  parseSubmissionUrl,
  parseTaskTitle,
  remainingByDay,
} from '../core/tasks.ts'
import type { Deadline, HelpRequest, Submission, Task, Team, taskStatuses } from '../db/schema.ts'
import { isOrganizerScope, type TaskScope } from '../services/task-scope.ts'
import { helpPostUrl } from '../ui/help-requests.ts'
import type {
  ApiHelpRequest,
  ApiSubmission,
  ApiTask,
  ApiTaskBoard,
  ApiTaskDeadline,
  ApiTaskOverview,
  TaskCreate,
  TaskUpdate,
} from './api-types.ts'

// タスクの API が返す形を組み立てる。通信をしない純粋な関数にしてテストしやすくする

export function submissionView(
  row: Submission,
  deadline: Pick<Deadline, 'dueAt'>,
  nameOf: (userId: string) => string,
): ApiSubmission {
  return {
    url: row.url,
    submittedAt: row.submittedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    late: row.updatedAt.getTime() > deadline.dueAt.getTime(),
    by: nameOf(row.submittedBy),
    review: {
      status: row.reviewStatus,
      note: row.reviewNote,
      by: row.reviewedBy ? nameOf(row.reviewedBy) : null,
      at: row.reviewedAt?.toISOString() ?? null,
    },
  }
}

export function buildTaskBoard(input: {
  scope: TaskScope
  tasks: readonly Task[]
  deadlines: readonly Deadline[]
  submissions: readonly Submission[]
  // 未解決のもの
  help: readonly HelpRequest[]
  now: Date
  timeZone: string
  canCloseDeadlines: boolean
  // 提出のガイドの URL。提出したことの無い人にだけ渡す
  submitGuideUrl?: string | undefined
}): ApiTaskBoard {
  const { scope, tasks, now, timeZone } = input
  const { actor, project, team } = scope
  const active = project.status === 'active'
  const teamId = team?.id ?? null
  const deadlines = input.deadlines
    .filter((deadline) => deadline.status !== 'cancelled')
    .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())

  const apiTasks = tasks.map(
    (task): ApiTask => ({
      id: task.id,
      title: task.title,
      description: task.description,
      deadlineId: task.deadlineId,
      assigneeId: task.assigneeId,
      assigneeName: task.assigneeId === null ? null : scope.nameOf(task.assigneeId),
      status: task.status,
      closedAt: task.closedAt?.toISOString() ?? null,
      submissionUrl: task.submissionUrl,
      version: task.version,
      canComplete: active && canCompleteTask(actor, task),
      canEdit: active && canEditTask(actor, task),
    }),
  )

  const apiDeadlines = deadlines.map((deadline): ApiTaskDeadline => {
    const submission = input.submissions.find(
      (row) => row.deadlineId === deadline.id && row.teamId === teamId,
    )
    return {
      id: deadline.id,
      title: deadline.title,
      description: deadline.description,
      dueAt: deadline.dueAt.toISOString(),
      status: deadline.status === 'done' ? 'done' : 'open',
      allDone: allTasksDone(tasks.filter((task) => task.deadlineId === deadline.id)),
      submission: submission ? submissionView(submission, deadline, scope.nameOf) : null,
    }
  })

  const apiHelp = input.help.map(
    (request): ApiHelpRequest => ({
      id: request.id,
      taskId: request.taskId,
      content: request.content,
      by: scope.nameOf(request.createdBy),
      at: request.createdAt.toISOString(),
      url: helpPostUrl(request),
    }),
  )

  const plain = scope.event === undefined
  // 自分で入ったり抜けたりするのは、ふつうのプロジェクトと、イベントの運営。チームの人は運営が割り振る
  const joinable = plain || isOrganizerScope(scope)
  const listed = scope.members.some((member) => member.userId === actor.userId)
  return {
    projectId: project.id,
    projectName: project.name,
    status: project.status,
    isEvent: !plain,
    teamId,
    teamName: team?.name ?? null,
    tasks: apiTasks,
    members: scope.members,
    deadlines: apiDeadlines,
    help: apiHelp,
    submitGuideUrl: input.submitGuideUrl ?? null,
    remaining: remainingByDay(tasks, now, timeZone),
    me: {
      userId: actor.userId,
      member: actor.member,
      leader: actor.leader,
      organizer: actor.organizer,
      canCreate: active && canCreateTask(actor),
      canAssign: active && canAssignTask(actor),
      canSubmit: active && canSubmit(actor),
      canReview: active && canReviewSubmission(actor),
      canAskHelp: active && canAskHelp(actor),
      canResolveHelp: active && canResolveHelp(actor),
      canJoin: active && joinable && !listed,
      canLeave: active && joinable && listed,
      canManageMembers: active && joinable && (actor.leader || actor.organizer),
      canCloseDeadlines: active && plain && input.canCloseDeadlines,
    },
  }
}

/** 運営の「全チーム」。チームごとの残り数と、締め切り×チームの提出 */
export function buildTaskOverview(input: {
  teams: readonly Pick<Team, 'id' | 'name'>[]
  tasks: readonly Task[]
  deadlines: readonly Deadline[]
  submissions: readonly Submission[]
  // 未解決のもの
  help: readonly HelpRequest[]
  nameOf: (userId: string) => string
}): ApiTaskOverview {
  const deadlines = input.deadlines
    .filter((deadline) => deadline.status !== 'cancelled')
    .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
  return {
    deadlines: deadlines.map((deadline) => ({
      id: deadline.id,
      title: deadline.title,
      dueAt: deadline.dueAt.toISOString(),
    })),
    teams: input.teams.map((team) => {
      const mine = input.tasks.filter((task) => task.teamId === team.id)
      return {
        id: team.id,
        name: team.name,
        open: mine.filter((task) => task.status === 'open').length,
        done: mine.filter((task) => task.status === 'done').length,
        help: input.help.filter((request) => request.teamId === team.id).length,
        submissions: deadlines.map((deadline) => {
          const row = input.submissions.find(
            (candidate) => candidate.deadlineId === deadline.id && candidate.teamId === team.id,
          )
          return row ? submissionView(row, deadline, input.nameOf) : null
        }),
      }
    }),
  }
}

// --- 入力の読み取り ---

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isId = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 0

const isUserId = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{1,20}$/.test(value)

const STATUSES: readonly (typeof taskStatuses)[number][] = ['open', 'done', 'cancelled']

export function parseTaskCreate(value: unknown): TaskCreate | undefined {
  if (!isRecord(value)) return undefined
  const title = parseTaskTitle(value.title)
  if (!title) return undefined
  const deadlineId = value.deadlineId ?? null
  const assigneeId = value.assigneeId ?? null
  if (deadlineId !== null && !isId(deadlineId)) return undefined
  if (assigneeId !== null && !isUserId(assigneeId)) return undefined
  const description = parseDescription(value.description ?? null)
  if (description === undefined) return undefined
  return { title, description, deadlineId, assigneeId }
}

export function parseTaskUpdate(value: unknown): TaskUpdate | undefined {
  if (!isRecord(value) || !Number.isInteger(value.version)) return undefined
  const update: TaskUpdate = { version: Number(value.version) }
  if (value.title !== undefined) {
    const title = parseTaskTitle(value.title)
    if (!title) return undefined
    update.title = title
  }
  if (value.description !== undefined) {
    const description = parseDescription(value.description)
    if (description === undefined) return undefined
    update.description = description
  }
  if (value.deadlineId !== undefined) {
    if (value.deadlineId !== null && !isId(value.deadlineId)) return undefined
    update.deadlineId = value.deadlineId
  }
  if (value.assigneeId !== undefined) {
    if (value.assigneeId !== null && !isUserId(value.assigneeId)) return undefined
    update.assigneeId = value.assigneeId
  }
  if (value.status !== undefined) {
    if (!(STATUSES as readonly unknown[]).includes(value.status)) return undefined
    update.status = value.status as TaskUpdate['status']
  }
  if (value.submissionUrl !== undefined) {
    // 提出は完了と一緒にだけ受け付ける。完了にせずにリンクだけ変えると、出したのかが分からなくなるため
    const url = parseSubmissionUrl(value.submissionUrl)
    if (!url || update.status !== 'done') return undefined
    update.submissionUrl = url
  }
  return update
}
