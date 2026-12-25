import {
  type DeadlineSnapshot,
  deadlineChanges,
  type ProjectSnapshot,
  projectChanges,
  type TaskSnapshot,
  taskChange,
} from '../core/change-notices.ts'
import type { AllowedGuilds } from '../core/guild-access.ts'
import { claimDueChanges, recordChange, returnChanges } from '../db/change-notices.ts'
import type { Database } from '../db/client.ts'
import { getEvent, listTeams } from '../db/events.ts'
import { findDeadline, findProject } from '../db/projects.ts'
import type { ChangeNotice, Deadline, Project, Submission, Task } from '../db/schema.ts'
import { type ChannelScope, isFeatureEnabled } from '../db/settings.ts'
import { findTask, listProjectMembers, listSubmissions, saveSubmission } from '../db/tasks.ts'
import {
  buildBoardMoved,
  buildChangeNotice,
  buildProjectDeleted,
  type ChangeSummary,
} from '../ui/change-notices.ts'
import { taskWebUrl } from '../ui/tasks.ts'
import { causeOf } from '../utils/errors.ts'
import type { ChannelGateway } from './gateway.ts'
import { guildTranslator } from './locale.ts'
import { webBaseUrl } from './web-link.ts'

// 変更のお知らせ（docs/features/change-notices.md）。Web と Discord の両方から note… で覚え、見回りが runChangeNotices で送る

/** チャンネルの位置。カテゴリーの設定でオフにできるように、入っているカテゴリーも要る */
export type ScopeOf = (guildId: string, channelId: string) => ChannelScope

type By = { by: string; now: Date }

export function noteProject(db: Database, before: Project, { by, now }: By) {
  const { name, status, channelId } = before
  return recordChange(
    db,
    {
      projectId: before.id,
      guildId: before.guildId,
      teamId: null,
      subject: 'project',
      subjectId: before.id,
      before: { name, status, channelId },
      changedBy: by,
    },
    now,
  )
}

/** before は変える前の締め切り。追加したときは null */
export function noteDeadline(
  db: Database,
  project: Project,
  id: number,
  before: Deadline | null,
  { by, now }: By,
) {
  return recordChange(
    db,
    {
      projectId: project.id,
      guildId: project.guildId,
      teamId: null,
      subject: 'deadline',
      subjectId: id,
      before: before && deadlineSnapshot(before),
      changedBy: by,
    },
    now,
  )
}

/** 担当の人に関わる変更（担当・取り消し）のときだけ呼ぶ。before は変える前のタスク。作ったときは null */
export function noteTask(db: Database, task: Task, before: Task | null, { by, now }: By) {
  return recordChange(
    db,
    {
      projectId: task.projectId,
      guildId: task.guildId,
      teamId: task.teamId,
      subject: 'task',
      subjectId: task.id,
      before: before && { assigneeId: before.assigneeId, status: before.status },
      changedBy: by,
    },
    now,
  )
}

/** 提出を保存して、確認するリーダーに知らせる。again は出し直しか */
export async function submitWork(
  db: Database,
  input: { project: Project; deadlineId: number; teamId: number | null; url: string; by: string },
  now: Date,
): Promise<{ row: Submission; again: boolean }> {
  const { project, deadlineId, teamId, url, by } = input
  // 日時を比べると、同じ時刻に出し直したときに見分けられないので、先に確かめる
  const again = (await listSubmissions(db, project.id)).some(
    (row) => row.deadlineId === deadlineId && row.teamId === teamId,
  )
  const row = await saveSubmission(db, { projectId: project.id, deadlineId, teamId, url, by }, now)
  await recordChange(
    db,
    {
      projectId: project.id,
      guildId: project.guildId,
      teamId,
      subject: 'submission',
      subjectId: row.id,
      before: again ? { submitted: true } : null,
      changedBy: by,
    },
    now,
  )
  return { row, again }
}

const deadlineSnapshot = (deadline: Deadline): DeadlineSnapshot => ({
  title: deadline.title,
  description: deadline.description,
  dueAt: deadline.dueAt.getTime(),
  status: deadline.status,
})

/**
 * プロジェクトを消したあとに呼ぶ。覚えた変更も一緒に消えるので、これだけは待たずに送る
 * 送れなくても削除は済んでいるので、エラーにしない
 */
export async function announceDeleted(
  db: Database,
  channels: ChannelGateway,
  scopeOf: ScopeOf,
  project: Project,
  by: string,
) {
  if (!(await enabled(db, scopeOf, project.guildId, project.channelId))) return
  const t = await guildTranslator(db, project.guildId)
  await channels
    .send(project.channelId, buildProjectDeleted(t, project.name, by))
    .catch((error) => console.error('[soda] 削除を知らせられませんでした', error))
}

const enabled = (db: Database, scopeOf: ScopeOf, guildId: string, channelId: string) =>
  isFeatureEnabled(db, scopeOf(guildId, channelId), 'change-notices')

/** 送る時間が来た変更を、送り先ごとに1通にまとめて送る。送った数を返す */
export async function runChangeNotices(
  db: Database,
  now: Date,
  gateway: ChannelGateway,
  scopeOf: ScopeOf,
  onError?: (error: unknown) => void,
  allowed?: AllowedGuilds,
): Promise<number> {
  let sent = 0
  for (const rows of await claimDueChanges(db, now, allowed)) {
    try {
      if (await deliver(db, gateway, scopeOf, rows)) sent += 1
    } catch (error) {
      onError?.(error)
      const { kind } = causeOf(error)
      // 権限が無い・チャンネルが無いときは、送り直しても届かない
      if (kind !== 'permission' && kind !== 'gone') await returnChanges(db, rows, now)
    }
  }
  return sent
}

async function deliver(
  db: Database,
  gateway: ChannelGateway,
  scopeOf: ScopeOf,
  rows: readonly ChangeNotice[],
): Promise<boolean> {
  const [first] = rows
  const project = first && (await findProject(db, first.projectId))
  if (!first || !project) return false
  const event = await getEvent(db, project.id)
  const team =
    first.teamId === null
      ? undefined
      : (await listTeams(db, project.id)).find((candidate) => candidate.id === first.teamId)
  // チームのチャンネルがまだ無いときに、プロジェクトのチャンネルへは出さない。ほかのチームにも見えてしまうため
  const channelId = first.teamId === null ? project.channelId : team?.textChannelId
  if (!channelId) return false
  const t = await guildTranslator(db, project.guildId)
  const base = webBaseUrl()

  const deadlines: ChangeSummary['deadlines'][number][] = []
  const tasks: ChangeSummary['tasks'][number][] = []
  const submissions: ChangeSummary['submissions'][number][] = []
  const changedBy = new Set<string>()
  let moved: { from: string } | undefined
  let ofProject: ChangeSummary['projectChanges'] = []
  // 運営のタスクは運営にしか見せないので、みんなが見るチャンネルには出さない
  const hidden = event !== undefined && first.teamId === null
  const all = await listSubmissions(db, project.id)

  for (const row of rows) {
    const before = row.before
    let count = 0
    if (row.subject === 'project') {
      const was = before as ProjectSnapshot
      ofProject = projectChanges(was, project)
      count = ofProject.length
      if (was.channelId !== project.channelId) moved = { from: was.channelId }
    } else if (row.subject === 'deadline') {
      const deadline = await findDeadline(db, row.subjectId)
      if (!deadline) continue
      const changes = deadlineChanges(before as DeadlineSnapshot | null, deadlineSnapshot(deadline))
      count = changes.length
      for (const change of changes) {
        deadlines.push({ title: deadline.title, dueAt: deadline.dueAt, change })
      }
    } else if (row.subject === 'task' && !hidden) {
      const task = await findTask(db, row.subjectId)
      const change = task && taskChange(before as TaskSnapshot | null, task, row.changedBy)
      if (!change) continue
      count = 1
      tasks.push({ title: task.title, change, by: row.changedBy })
    } else if (row.subject === 'submission' && !hidden) {
      const submission = all.find((candidate) => candidate.id === row.subjectId)
      const deadline = submission && (await findDeadline(db, submission.deadlineId))
      // 待っている間に確認まで済んでいたら、もう頼むことが無い
      if (!submission || !deadline || submission.reviewStatus !== 'pending') continue
      count = 1
      submissions.push({
        deadline: deadline.title,
        submittedBy: submission.submittedBy,
        again: before !== null,
      })
    }
    if (count > 0 && row.subject !== 'submission') changedBy.add(row.changedBy)
  }

  const message = buildChangeNotice(t, {
    name: team ? t('tasks:whereTeam', { team: team.name, project: project.name }) : project.name,
    project,
    projectChanges: ofProject,
    deadlines,
    tasks,
    submissions,
    leaders: submissions.length > 0 ? await leadersOf(db, project, team) : [],
    changedBy: [...changedBy],
    webUrl:
      base &&
      taskWebUrl(base, { guildId: project.guildId, projectId: project.id, teamId: first.teamId }),
  })
  let sent = false
  if (message && (await enabled(db, scopeOf, project.guildId, channelId))) {
    await gateway.send(channelId, message)
    sent = true
  }
  // 前のチャンネルを見ている人には、ボードが消えただけに見えるので、行き先を残す
  // チャンネルが消されていることもあるので、送れなくても気にしない。上が失敗したときに二度出さないよう、最後に送る
  if (moved && (await enabled(db, scopeOf, project.guildId, moved.from))) {
    await gateway.send(moved.from, buildBoardMoved(t, project)).catch(() => {})
    sent = true
  }
  return sent
}

async function leadersOf(
  db: Database,
  project: Project,
  team: { members: readonly { userId: string; role: string }[] } | undefined,
) {
  const members = team?.members ?? (await listProjectMembers(db, project.id))
  // ふつうのプロジェクトでは、作った人もリーダー（task-scope.ts と同じ）
  return members
    .filter((member) => member.role === 'leader' || (!team && member.userId === project.createdBy))
    .map((member) => member.userId)
}
