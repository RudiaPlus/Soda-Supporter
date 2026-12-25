import { isOrganizer } from '../core/events.ts'
import type { TaskActor } from '../core/tasks.ts'
import type { Database } from '../db/client.ts'
import { getEvent, listParticipants, listTeams } from '../db/events.ts'
import type { EventRow, Project, Team } from '../db/schema.ts'
import { listProjectMembers } from '../db/tasks.ts'

// タスクを扱う「範囲」と、見ている人の立場を決める。Web と Discord の両方から使う
// - イベント: チームごと。メンバーはチームのメンバー、リーダーはチームのリーダー、運営はイベントの運営
// - イベントの運営: チームの無いタスク。見られるのは運営だけ。project_members を、担当にできる運営の一覧に使う
// - ふつうのプロジェクト: プロジェクトごと。メンバーは project_members、運営はサーバーの管理者
//   作った人は、メンバーの行が無くてもリーダーとして扱う（メンバーの表を作る前からあるプロジェクトのため）

export type TaskMember = { userId: string; name: string; leader: boolean }

export type TaskScope = {
  project: Project
  event: EventRow | undefined
  team: Team | null
  members: TaskMember[]
  actor: TaskActor
  // 担当などに出す名前。もうメンバーでない人も、知っていれば名前で出す
  nameOf: (userId: string) => string
}

export type Permissions = { manageGuild: boolean; roleIds: readonly string[] }

export type ScopeResult =
  | { ok: true; scope: TaskScope }
  | { ok: false; reason: 'not-found' | 'forbidden' }

export async function loadTaskScope(
  db: Database,
  project: Project,
  teamId: number | null,
  userId: string,
  perms: Permissions,
): Promise<ScopeResult> {
  const event = (await getEvent(db, project.id))?.event
  if (event) {
    if (teamId === null) return organizerScope(db, project, event, userId, perms)
    const teams = await listTeams(db, project.id)
    const team = teams.find((candidate) => candidate.id === teamId)
    if (!team) return { ok: false, reason: 'not-found' }
    const participants = await listParticipants(db, project.id)
    const names = new Map(participants.map((p) => [p.userId, p.displayName]))
    const nameOf = (id: string) => names.get(id) ?? id
    const mine = team.members.find((member) => member.userId === userId)
    const actor: TaskActor = {
      userId,
      member: mine !== undefined,
      leader: mine?.role === 'leader',
      organizer: isOrganizer(perms, event),
    }
    // ほかのチームのタスクは、運営とそのチームの人にだけ見せる
    if (!actor.member && !actor.organizer) return { ok: false, reason: 'forbidden' }
    const { members: _, ...teamRow } = team
    return {
      ok: true,
      scope: {
        project,
        event,
        team: teamRow,
        members: team.members.map((m) => ({
          userId: m.userId,
          name: nameOf(m.userId),
          leader: m.role === 'leader',
        })),
        actor,
        nameOf,
      },
    }
  }

  if (teamId !== null) return { ok: false, reason: 'not-found' }
  const rows = await listProjectMembers(db, project.id)
  const names = new Map(rows.map((row) => [row.userId, row.displayName]))
  const mine = rows.find((row) => row.userId === userId)
  const creator = project.createdBy === userId
  return {
    ok: true,
    scope: {
      project,
      event: undefined,
      team: null,
      members: rows.map((row) => ({
        userId: row.userId,
        name: row.displayName,
        leader: row.role === 'leader' || row.userId === project.createdBy,
      })),
      // 作った人でも、メンバーに入るまではメンバーとして扱わない
      // 前は行が無くても作った人をメンバーにしていて、「プロジェクトに参加」が出ているのに提出やタスク作りができた
      actor: {
        userId,
        member: mine !== undefined,
        leader: mine !== undefined && (mine.role === 'leader' || creator),
        organizer: perms.manageGuild,
      },
      nameOf: (id) => names.get(id) ?? id,
    },
  }
}

/** イベントの、チームの無いタスク（運営のタスク）の範囲か */
export const isOrganizerScope = (scope: Pick<TaskScope, 'event' | 'team'>) =>
  scope.event !== undefined && scope.team === null

async function organizerScope(
  db: Database,
  project: Project,
  event: EventRow,
  userId: string,
  perms: Permissions,
): Promise<ScopeResult> {
  // 一覧に名前があっても、いま運営でなければ見せない。運営ロールは Discord の上で外されることがあるため
  if (!isOrganizer(perms, event)) return { ok: false, reason: 'forbidden' }
  const rows = await listProjectMembers(db, project.id)
  const participants = await listParticipants(db, project.id)
  const names = new Map([...participants, ...rows].map((row) => [row.userId, row.displayName]))
  return {
    ok: true,
    scope: {
      project,
      event,
      team: null,
      // 運営どうしに上下は無いので、リーダーは置かない
      members: rows.map((row) => ({ userId: row.userId, name: row.displayName, leader: false })),
      // メンバーにはしない。締め切りへの提出はチームがするもので、運営の分は無いため
      actor: { userId, member: false, leader: false, organizer: true },
      nameOf: (id) => names.get(id) ?? id,
    },
  }
}
