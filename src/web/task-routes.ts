import type { Context, Hono } from 'hono'
import { isOrganizer } from '../core/events.ts'
import { guideForFirstTime } from '../core/guide.ts'
import { canAskHelp, canResolveHelp, parseHelpContent } from '../core/help.ts'
import {
  canAssignTask,
  canCompleteTask,
  canCreateTask,
  canEditTask,
  canReviewSubmission,
  canSubmit,
  parseReviewInput,
  parseSubmissionUrl,
} from '../core/tasks.ts'
import type { Database } from '../db/client.ts'
import { getEvent, listParticipants, listTeams } from '../db/events.ts'
import { hasSubmitted } from '../db/first-times.ts'
import { findHelpRequest, listOpenHelpRequests } from '../db/help-requests.ts'
import { canSeeProject } from '../db/project-access.ts'
import { findDeadline, findProject, listAllDeadlines } from '../db/projects.ts'
import type { Project } from '../db/schema.ts'
import {
  createTask,
  findTask,
  joinProject,
  leaveProject,
  listSubmissions,
  listTasks,
  reviewSubmission,
  setProjectMemberRole,
  updateTask,
} from '../db/tasks.ts'
import { tJa } from '../i18n/index.ts'
import { noteTask, submitWork } from '../services/change-notices.ts'
import type { ChannelGateway } from '../services/gateway.ts'
import { askForHelp, resolveHelp, resolveHelpOfTask } from '../services/help-requests.ts'
import { isOrganizerScope, loadTaskScope, type TaskScope } from '../services/task-scope.ts'
import { buildReviewNotice, taskWebUrl } from '../ui/tasks.ts'
import type { HelpAsked } from './api-types.ts'
import type { MemberPermissions } from './directory.ts'
import {
  buildTaskBoard,
  buildTaskOverview,
  parseTaskCreate,
  parseTaskUpdate,
} from './task-views.ts'

// プロジェクトの「タスク」の API（docs/features/tasks.md）。app.ts が大きくなりすぎないよう分けている
// ログインと Origin の確認は app.ts の /api/* の手前で済んでいる

type ErrorCode = 'not-found' | 'forbidden' | 'bad-request' | 'conflict'

// biome-ignore lint/suspicious/noExplicitAny: app.ts の AppEnv を持ち込まずに道だけ足すため
type AnyContext = Context<any>

export type TaskRouteDeps = {
  db: Database
  now: () => Date
  error: (c: AnyContext, status: 400 | 403 | 404 | 409, code: ErrorCode) => Response
  memberOf: (c: AnyContext, guildId: string) => Promise<MemberPermissions | undefined>
  // ほかの人の権限。運営のタスクを割り当てる相手が、いまも運営かを確かめる
  permissionsOf: (guildId: string, userId: string) => Promise<MemberPermissions | undefined>
  userOf: (c: AnyContext) => { userId: string; username: string }
  timeZoneOf: (guildId: string) => Promise<string>
  // 変えたあとに Discord のボードを描き直す。失敗してもエラーにしない
  refresh: (projectId: number) => Promise<unknown>
  // 提出を確認したお知らせを出す先。無いとき（プレビュー）は出さない
  channels?: ChannelGateway
  baseUrl: string
  guideUrl: string | undefined
}

// biome-ignore lint/suspicious/noExplicitAny: 上と同じ
export function registerTaskRoutes(app: Hono<any>, deps: TaskRouteDeps) {
  const { db, now, error } = deps

  /** プロジェクトと見ている人。ほかのサーバーのものと、公開範囲の外のものは見えない */
  async function projectOf(c: AnyContext) {
    const guildId = c.req.param('guildId') ?? ''
    const member = await deps.memberOf(c, guildId)
    const project = await findProject(db, Number(c.req.param('projectId')))
    if (!member || !project || project.guildId !== guildId) return undefined
    const viewer = { ...member, userId: deps.userOf(c).userId }
    if (!(await canSeeProject(db, project.id, viewer))) return undefined
    return { project, member }
  }

  const teamParam = (c: AnyContext) => {
    const raw = c.req.query('team')
    return raw ? Number(raw) : null
  }

  async function scopeOf(c: AnyContext) {
    const found = await projectOf(c)
    if (!found) return { refused: error(c, 404, 'not-found') }
    const result = await loadTaskScope(
      db,
      found.project,
      teamParam(c),
      deps.userOf(c).userId,
      found.member,
    )
    if (!result.ok)
      return { refused: error(c, result.reason === 'forbidden' ? 403 : 404, result.reason) }
    return { scope: result.scope, member: found.member }
  }

  async function boardOf(scope: TaskScope) {
    const { project, team } = scope
    const [tasks, deadlines, submissions, help] = await Promise.all([
      listTasks(db, project.id, team?.id ?? null),
      listAllDeadlines(db, project.id),
      listSubmissions(db, project.id),
      listOpenHelpRequests(db, project.id, team?.id ?? null),
    ])
    return buildTaskBoard({
      scope,
      tasks,
      deadlines,
      submissions,
      help,
      now: now(),
      timeZone: await deps.timeZoneOf(project.guildId),
      canCloseDeadlines: scope.actor.member || scope.actor.organizer,
      submitGuideUrl: guideForFirstTime(
        deps.guideUrl,
        'submitAndReview',
        await hasSubmitted(db, scope.actor.userId),
      ),
    })
  }

  /** 変えたあと。ボードを描き直し、最新の範囲を返す */
  async function afterChange(c: AnyContext, scope: TaskScope, member: MemberPermissions) {
    await deps.refresh(scope.project.id)
    const project = (await findProject(db, scope.project.id)) ?? scope.project
    const result = await loadTaskScope(
      db,
      project,
      scope.team?.id ?? null,
      scope.actor.userId,
      member,
    )
    if (!result.ok) return error(c, 404, 'not-found')
    return c.json(await boardOf(result.scope))
  }

  /** 進行中のプロジェクトだけ書き換えられる */
  async function writableScope(c: AnyContext) {
    const found = await scopeOf(c)
    if ('refused' in found) return found
    if (found.scope.project.status !== 'active') return { refused: error(c, 409, 'conflict') }
    return found
  }

  app.get('/api/guilds/:guildId/projects/:projectId/tasks', async (c) => {
    const found = await scopeOf(c)
    if ('refused' in found) return found.refused
    return c.json(await boardOf(found.scope))
  })

  // 運営の「全チーム」
  app.get('/api/guilds/:guildId/projects/:projectId/overview', async (c) => {
    const found = await projectOf(c)
    if (!found) return error(c, 404, 'not-found')
    const event = (await getEvent(db, found.project.id))?.event
    if (!event) return error(c, 404, 'not-found')
    if (!isOrganizer(found.member, event)) return error(c, 403, 'forbidden')
    const participants = await listParticipants(db, found.project.id)
    const names = new Map(participants.map((p) => [p.userId, p.displayName]))
    return c.json(
      buildTaskOverview({
        teams: await listTeams(db, found.project.id),
        tasks: await listTasks(db, found.project.id, 'all'),
        deadlines: await listAllDeadlines(db, found.project.id),
        submissions: await listSubmissions(db, found.project.id),
        help: await listOpenHelpRequests(db, found.project.id, 'all'),
        nameOf: (id) => names.get(id) ?? id,
      }),
    )
  })

  app.post('/api/guilds/:guildId/projects/:projectId/tasks', async (c) => {
    const found = await writableScope(c)
    if ('refused' in found) return found.refused
    const { scope, member } = found
    const input = parseTaskCreate(await c.req.json().catch(() => undefined))
    if (!input) return error(c, 400, 'bad-request')
    if (!canCreateTask(scope.actor)) return error(c, 403, 'forbidden')
    // 担当を決めて作れるのは、割り当てられる人だけ。メンバーでない人は選べない
    if (input.assigneeId !== null) {
      if (!canAssignTask(scope.actor) && input.assigneeId !== scope.actor.userId) {
        return error(c, 403, 'forbidden')
      }
      if (!(await assignable(scope, input.assigneeId))) return error(c, 400, 'bad-request')
    }
    if (input.deadlineId !== null && !(await openDeadlineOf(scope.project, input.deadlineId))) {
      return error(c, 400, 'bad-request')
    }
    const created = await createTask(
      db,
      {
        projectId: scope.project.id,
        guildId: scope.project.guildId,
        teamId: scope.team?.id ?? null,
        deadlineId: input.deadlineId,
        title: input.title,
        description: input.description ?? null,
        assigneeId: input.assigneeId,
        createdBy: scope.actor.userId,
      },
      now(),
    )
    if (created.assigneeId !== null) {
      await noteTask(db, created, null, { by: scope.actor.userId, now: now() })
    }
    return afterChange(c, scope, member)
  })

  app.patch('/api/guilds/:guildId/projects/:projectId/tasks/:taskId', async (c) => {
    const found = await writableScope(c)
    if ('refused' in found) return found.refused
    const { scope, member } = found
    const task = await findTask(db, Number(c.req.param('taskId')))
    if (task?.projectId !== scope.project.id || task.teamId !== (scope.team?.id ?? null)) {
      return error(c, 404, 'not-found')
    }
    const input = parseTaskUpdate(await c.req.json().catch(() => undefined))
    if (!input) return error(c, 400, 'bad-request')
    const { actor } = scope
    // 完了・戻すは完了にできる人、取り消し・題名・説明・締め切りは変えられる人、担当は割り当てられる人
    if (
      (input.status === 'done' || (input.status === 'open' && task.status === 'done')) &&
      !canCompleteTask(actor, task)
    ) {
      return error(c, 403, 'forbidden')
    }
    if (
      (input.status === 'cancelled' ||
        (input.status === 'open' && task.status === 'cancelled') ||
        input.title !== undefined ||
        input.description !== undefined ||
        input.deadlineId !== undefined) &&
      !canEditTask(actor, task)
    ) {
      return error(c, 403, 'forbidden')
    }
    if (input.assigneeId !== undefined) {
      if (!canAssignTask(actor)) return error(c, 403, 'forbidden')
      if (input.assigneeId !== null && !(await assignable(scope, input.assigneeId))) {
        return error(c, 400, 'bad-request')
      }
    }
    if (
      input.deadlineId !== undefined &&
      input.deadlineId !== null &&
      !(await openDeadlineOf(scope.project, input.deadlineId))
    ) {
      return error(c, 400, 'bad-request')
    }
    const { version, ...patch } = input
    const updated = await updateTask(db, task.id, patch, actor.userId, version, now())
    if (!updated) return error(c, 409, 'conflict')
    // 担当と取り消しだけ。取り消しを戻したときも、担当の人の仕事がまた増える
    if (
      input.assigneeId !== undefined ||
      updated.status === 'cancelled' ||
      task.status === 'cancelled'
    ) {
      await noteTask(db, updated, task, { by: actor.userId, now: now() })
    }
    if (updated.status !== 'open') {
      await resolveHelpOfTask(db, deps.channels, task.id, actor.userId, now())
    }
    return afterChange(c, scope, member)
  })

  // ヘルプを依頼する。同じタスクの依頼がもうあれば 409（画面は最新を読み直して、その依頼を出す）
  app.post('/api/guilds/:guildId/projects/:projectId/help', async (c) => {
    const found = await writableScope(c)
    if ('refused' in found) return found.refused
    const { scope } = found
    if (!canAskHelp(scope.actor)) return error(c, 403, 'forbidden')
    const body = (await c.req.json().catch(() => undefined)) as
      | { content?: unknown; taskId?: unknown }
      | undefined
    const content = parseHelpContent(body?.content)
    if (!content) return error(c, 400, 'bad-request')
    const taskId = body?.taskId ?? null
    const task = taskId === null ? null : await findTask(db, Number(taskId))
    if (
      task === undefined ||
      (task && (task.projectId !== scope.project.id || task.teamId !== (scope.team?.id ?? null)))
    ) {
      return error(c, 404, 'not-found')
    }
    if (task && task.status !== 'open') return error(c, 409, 'conflict')
    const result = await askForHelp(db, deps.channels, { scope, task, content }, now())
    if (!result.created) return error(c, 409, 'conflict')
    return c.json({
      board: await boardOf(scope),
      posting: result.posting,
    } satisfies HelpAsked)
  })

  // 解決済みにする。ほかの人が先に解決済みにしていても、したいことは済んでいるのでエラーにしない
  app.post('/api/guilds/:guildId/projects/:projectId/help/:helpId/resolve', async (c) => {
    const found = await writableScope(c)
    if ('refused' in found) return found.refused
    const { scope } = found
    const request = await findHelpRequest(db, Number(c.req.param('helpId')))
    if (request?.projectId !== scope.project.id || request.teamId !== (scope.team?.id ?? null)) {
      return error(c, 404, 'not-found')
    }
    if (!canResolveHelp(scope.actor)) return error(c, 403, 'forbidden')
    await resolveHelp(db, deps.channels, request.id, scope.actor.userId, now())
    return c.json(await boardOf(scope))
  })

  // ふつうのプロジェクトのメンバーに入る。作った人はリーダーで入る。イベントでは運営に入る
  app.post('/api/guilds/:guildId/projects/:projectId/members/me', async (c) => {
    const found = await writableScope(c)
    if ('refused' in found) return found.refused
    const { scope, member } = found
    if (scope.team) return error(c, 409, 'conflict')
    const user = deps.userOf(c)
    await joinProject(
      db,
      {
        projectId: scope.project.id,
        userId: user.userId,
        displayName: user.username,
        role: !scope.event && scope.project.createdBy === user.userId ? 'leader' : 'member',
      },
      now(),
    )
    return afterChange(c, scope, member)
  })

  // メンバーから外す（本人は抜ける）。リーダーと管理者はほかの人も外せる
  app.delete('/api/guilds/:guildId/projects/:projectId/members/:userId', async (c) => {
    const found = await writableScope(c)
    if ('refused' in found) return found.refused
    const { scope, member } = found
    if (scope.team) return error(c, 409, 'conflict')
    const target = c.req.param('userId')
    const self = target === scope.actor.userId
    if (!self && !scope.actor.leader && !scope.actor.organizer) return error(c, 403, 'forbidden')
    if (!(await leaveProject(db, scope.project.id, target, now()))) {
      return error(c, 404, 'not-found')
    }
    return afterChange(c, scope, member)
  })

  // リーダーにする・外す
  app.patch('/api/guilds/:guildId/projects/:projectId/members/:userId', async (c) => {
    const found = await writableScope(c)
    if ('refused' in found) return found.refused
    const { scope, member } = found
    if (scope.event) return error(c, 409, 'conflict')
    if (!scope.actor.leader && !scope.actor.organizer) return error(c, 403, 'forbidden')
    const body = (await c.req.json().catch(() => undefined)) as { leader?: unknown } | undefined
    if (typeof body?.leader !== 'boolean') return error(c, 400, 'bad-request')
    const target = c.req.param('userId')
    // 作った人はいつでもリーダー。外すと、メンバーの一覧と権限の見え方が食い違うため
    if (!body.leader && target === scope.project.createdBy) return error(c, 409, 'conflict')
    const row = await setProjectMemberRole(
      db,
      scope.project.id,
      target,
      body.leader ? 'leader' : 'member',
    )
    if (!row) return error(c, 404, 'not-found')
    return afterChange(c, scope, member)
  })

  // 提出する（出し直す）。締め切りを過ぎても出せる（遅れて出したことは画面に出す）
  app.put(
    '/api/guilds/:guildId/projects/:projectId/deadlines/:deadlineId/submission',
    async (c) => {
      const found = await writableScope(c)
      if ('refused' in found) return found.refused
      const { scope, member } = found
      if (!canSubmit(scope.actor)) return error(c, 403, 'forbidden')
      const deadline = await findDeadline(db, Number(c.req.param('deadlineId')))
      if (deadline?.projectId !== scope.project.id || deadline.status === 'cancelled') {
        return error(c, 404, 'not-found')
      }
      const body = (await c.req.json().catch(() => undefined)) as { url?: unknown } | undefined
      const url = parseSubmissionUrl(body?.url)
      if (!url) return error(c, 400, 'bad-request')
      await submitWork(
        db,
        {
          project: scope.project,
          deadlineId: deadline.id,
          teamId: scope.team?.id ?? null,
          url,
          by: scope.actor.userId,
        },
        now(),
      )
      return afterChange(c, scope, member)
    },
  )

  // 提出を確認する（リーダーだけ）。出し直されたら確認待ちに戻る（db/tasks.ts の saveSubmission）
  app.put(
    '/api/guilds/:guildId/projects/:projectId/deadlines/:deadlineId/submission/review',
    async (c) => {
      const found = await writableScope(c)
      if ('refused' in found) return found.refused
      const { scope, member } = found
      if (!canReviewSubmission(scope.actor)) return error(c, 403, 'forbidden')
      const deadline = await findDeadline(db, Number(c.req.param('deadlineId')))
      if (deadline?.projectId !== scope.project.id || deadline.status === 'cancelled') {
        return error(c, 404, 'not-found')
      }
      const review = parseReviewInput(await c.req.json().catch(() => undefined))
      if (!review) return error(c, 400, 'bad-request')
      const row = await reviewSubmission(
        db,
        { deadlineId: deadline.id, teamId: scope.team?.id ?? null, review, by: scope.actor.userId },
        now(),
      )
      if (!row) return error(c, 404, 'not-found')
      // 自分の提出を自分で確認したときは知らせない（本人はもう分かっているため）
      if (row.submittedBy !== scope.actor.userId) await notifyReview(scope, deadline, row, review)
      return afterChange(c, scope, member)
    },
  )

  /**
   * 確認の結果を、出した人が見ているところに出す
   * チームのチャンネル（イベント）か、プロジェクトのチャンネル。送れなくても確認そのものは済ませる
   */
  async function notifyReview(
    scope: TaskScope,
    deadline: { title: string },
    row: { submittedBy: string; url: string },
    review: Parameters<typeof buildReviewNotice>[1]['review'],
  ) {
    if (!deps.channels) return
    const channelId = scope.team?.textChannelId ?? scope.project.channelId
    const message = buildReviewNotice(tJa, {
      deadline,
      submittedBy: row.submittedBy,
      reviewer: scope.nameOf(scope.actor.userId),
      review,
      url: taskWebUrl(deps.baseUrl, {
        guildId: scope.project.guildId,
        projectId: scope.project.id,
        teamId: scope.team?.id ?? null,
      }),
    })
    await deps.channels.send(channelId, message).catch((cause) => {
      console.error('[soda] 提出の確認を知らせられませんでした', cause)
    })
  }

  /** 担当にできるか。一覧にいる人だけ。運営のタスクは、いまも運営であること（担当した人が見られないタスクを作らない） */
  async function assignable(scope: TaskScope, userId: string) {
    if (!scope.members.some((member) => member.userId === userId)) return false
    if (!scope.event || !isOrganizerScope(scope)) return true
    const perms = await deps.permissionsOf(scope.project.guildId, userId)
    return perms !== undefined && isOrganizer(perms, scope.event)
  }

  async function openDeadlineOf(project: Project, deadlineId: number) {
    const deadline = await findDeadline(db, deadlineId)
    return deadline?.projectId === project.id && deadline.status !== 'cancelled'
  }
}
