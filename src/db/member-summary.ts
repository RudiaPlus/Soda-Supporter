import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import type { SummaryInput, SummaryPlace } from '../core/member-summary.ts'
import type { Database } from './client.ts'
import {
  deadlines,
  eventParticipants,
  events,
  projectMembers,
  projects,
  submissions,
  tasks,
  teamMembers,
  teams,
} from './schema.ts'

// メンバー本人のまとめ（core/member-summary.ts）の材料を集める
// Web のホームは1つのサーバー、毎日のまとめは全サーバーなので、サーバーは引数で絞る（undefined なら全部）

export async function loadMemberSummaryInput(
  db: Database,
  userId: string,
  guildIds?: readonly string[],
  // いまも運営か。運営のタスクは運営にしか見せないので、確かめられないときは出さない
  organizes: (event: {
    guildId: string
    organizerRoleId: string | null
  }) => Promise<boolean> = () => Promise.resolve(false),
): Promise<SummaryInput> {
  if (guildIds?.length === 0) return { places: [], tasks: [], deadlines: [], submissions: [] }
  // 終わったプロジェクトは出さない。もうすることが無いため
  const live = and(
    eq(projects.status, 'active'),
    guildIds ? inArray(projects.guildId, [...guildIds]) : undefined,
  )

  const listedRows = await db
    .select({ project: projects, role: projectMembers.role, event: events })
    .from(projectMembers)
    .innerJoin(projects, eq(projects.id, projectMembers.projectId))
    .leftJoin(events, eq(events.projectId, projects.id))
    .where(and(eq(projectMembers.userId, userId), live))
  const memberRows: typeof listedRows = []
  for (const row of listedRows) if (!row.event || (await organizes(row.event))) memberRows.push(row)
  const participantRows = await db
    .select({ project: projects })
    .from(eventParticipants)
    .innerJoin(projects, eq(projects.id, eventParticipants.projectId))
    .where(and(eq(eventParticipants.userId, userId), live))
  const teamRows = await db
    .select({ projectId: teamMembers.projectId, team: teams, role: teamMembers.role })
    .from(teamMembers)
    .innerJoin(teams, eq(teams.id, teamMembers.teamId))
    .where(and(eq(teamMembers.userId, userId), eq(teamMembers.status, 'active')))
  const teamOf = new Map(teamRows.map((row) => [row.projectId, row]))

  const places: SummaryPlace[] = [
    ...memberRows.map(({ project, role, event }) => ({
      guildId: project.guildId,
      projectId: project.id,
      projectName: project.name,
      isEvent: event !== null,
      teamId: null,
      teamName: null,
      leader: event === null && (role === 'leader' || project.createdBy === userId),
      organizer: event !== null,
    })),
    ...participantRows.map(({ project }) => {
      const team = teamOf.get(project.id)
      return {
        guildId: project.guildId,
        projectId: project.id,
        projectName: project.name,
        isEvent: true,
        teamId: team?.team.id ?? null,
        teamName: team?.team.name ?? null,
        leader: team?.role === 'leader',
        organizer: false,
      }
    }),
  ].sort((a, b) => a.projectId - b.projectId)
  const projectIds = places.map((place) => place.projectId)
  if (projectIds.length === 0) return { places, tasks: [], deadlines: [], submissions: [] }

  const taskRows = await db
    .select({
      id: tasks.id,
      version: tasks.version,
      title: tasks.title,
      projectId: tasks.projectId,
      teamId: tasks.teamId,
      deadlineId: tasks.deadlineId,
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.assigneeId, userId),
        eq(tasks.status, 'open'),
        inArray(tasks.projectId, projectIds),
      ),
    )
  const deadlineRows = await db
    .select({
      id: deadlines.id,
      projectId: deadlines.projectId,
      title: deadlines.title,
      dueAt: deadlines.dueAt,
      createdAt: deadlines.createdAt,
    })
    .from(deadlines)
    .where(and(inArray(deadlines.projectId, projectIds), eq(deadlines.status, 'open')))
  const teamIds = places.flatMap((place) => (place.teamId === null ? [] : [place.teamId]))
  const submissionRows =
    deadlineRows.length === 0
      ? []
      : await db
          .select({
            deadlineId: submissions.deadlineId,
            teamId: submissions.teamId,
            reviewStatus: submissions.reviewStatus,
            updatedAt: submissions.updatedAt,
          })
          .from(submissions)
          .where(
            and(
              inArray(
                submissions.deadlineId,
                deadlineRows.map((row) => row.id),
              ),
              teamIds.length === 0
                ? isNull(submissions.teamId)
                : or(isNull(submissions.teamId), inArray(submissions.teamId, teamIds)),
            ),
          )
  return { places, tasks: taskRows, deadlines: deadlineRows, submissions: submissionRows }
}
