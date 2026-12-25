import { urgencyOf } from '../core/deadlines.ts'
import { isOrganizer, type Viewer } from '../core/events.ts'
import type { ProjectListRows } from '../db/project-list.ts'
import type { ApiListedProject, ProjectListResponse } from './api-types.ts'

/** 一覧の API の形にする */
export function buildProjectList(
  rows: ProjectListRows,
  userId: string,
  viewer: Viewer,
  now: Date,
): ProjectListResponse {
  let canReview = false
  const projects = rows.projects.map((project): ApiListedProject => {
    const of = <R extends { projectId: number }>(list: readonly R[]) =>
      list.filter((row) => row.projectId === project.id)
    const event = rows.events.find((row) => row.projectId === project.id)
    const organizer = event !== undefined && isOrganizer(viewer, event)
    const [membership] = of(rows.memberships)
    const [team] = of(rows.teams)
    const active = project.status === 'active'

    // 提出を見る人。ふつうのプロジェクトとチームはリーダー、イベントの運営は全チームの分
    const leads = event
      ? team?.role === 'leader'
      : membership !== undefined && (membership.role === 'leader' || project.createdBy === userId)
    if (active && (leads || organizer)) canReview = true
    const toReview = of(rows.pending).filter((row) =>
      event
        ? row.teamId !== null && (organizer || (leads && row.teamId === team?.teamId))
        : leads && row.teamId === null,
    ).length

    const dues = of(rows.open)
      .map((row) => row.dueAt)
      .sort((a, b) => a.getTime() - b.getTime())
    // 過ぎたものだけが残っていたら、それを出す。何も出さないと、締め切りの無いものと同じに見えるため
    const nextAt = dues.find((dueAt) => dueAt.getTime() > now.getTime()) ?? dues.at(-1)
    return {
      id: project.id,
      name: project.name,
      isEvent: event !== undefined,
      status: project.status,
      createdAt: project.createdAt.toISOString(),
      next:
        active && nextAt ? { dueAt: nextAt.toISOString(), urgency: urgencyOf(nextAt, now) } : null,
      // 運営の一覧に名前が残っていても、もう運営でなければ入っていない
      joined: event
        ? of(rows.participations).length > 0 || (organizer && membership !== undefined)
        : membership !== undefined,
      favorite: of(rows.favorites).length > 0,
      toReview: active ? toReview : 0,
    }
  })
  return { projects, canReview }
}
