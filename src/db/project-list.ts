import { and, eq } from 'drizzle-orm'
import type { Database } from './client.ts'
import { type ProjectViewer, visibleTo } from './project-access.ts'
import { listGuildProjects } from './projects.ts'
import {
  deadlines,
  eventParticipants,
  events,
  projectFavorites,
  projectMembers,
  projects,
  submissions,
  teamMembers,
} from './schema.ts'

// 「プロジェクト」のタブの一覧の材料。1件ずつ読むと件数だけ問い合わせが増えるので、サーバーの分をまとめて読む

// 一覧は全部を画面に渡して、画面の中で絞る。これを超えるサーバーが出たら、サーバー側で絞る形に変える
const LIST_MAX = 500

export async function loadProjectList(db: Database, guildId: string, viewer: ProjectViewer) {
  const { userId } = viewer
  const inGuild = eq(projects.guildId, guildId)
  const [rows, eventRows, open, pending, memberships, participations, teams, favorites] =
    await Promise.all([
      listGuildProjects(db, guildId, LIST_MAX, visibleTo(db, viewer)),
      db.select().from(events).where(eq(events.guildId, guildId)),
      db
        .select({ projectId: deadlines.projectId, dueAt: deadlines.dueAt })
        .from(deadlines)
        .innerJoin(projects, eq(projects.id, deadlines.projectId))
        .where(and(inGuild, eq(deadlines.status, 'open'))),
      // 確認待ちの提出。ホームの「確認待ちの提出」と同じく、未完了の締め切りの分だけ
      db
        .select({ projectId: submissions.projectId, teamId: submissions.teamId })
        .from(submissions)
        .innerJoin(projects, eq(projects.id, submissions.projectId))
        .innerJoin(deadlines, eq(deadlines.id, submissions.deadlineId))
        .where(and(inGuild, eq(deadlines.status, 'open'), eq(submissions.reviewStatus, 'pending'))),
      db
        .select({ projectId: projectMembers.projectId, role: projectMembers.role })
        .from(projectMembers)
        .innerJoin(projects, eq(projects.id, projectMembers.projectId))
        .where(and(inGuild, eq(projectMembers.userId, userId))),
      db
        .select({ projectId: eventParticipants.projectId })
        .from(eventParticipants)
        .innerJoin(projects, eq(projects.id, eventParticipants.projectId))
        .where(and(inGuild, eq(eventParticipants.userId, userId))),
      db
        .select({
          projectId: teamMembers.projectId,
          teamId: teamMembers.teamId,
          role: teamMembers.role,
        })
        .from(teamMembers)
        .innerJoin(projects, eq(projects.id, teamMembers.projectId))
        .where(and(inGuild, eq(teamMembers.userId, userId), eq(teamMembers.status, 'active'))),
      db
        .select({ projectId: projectFavorites.projectId })
        .from(projectFavorites)
        .innerJoin(projects, eq(projects.id, projectFavorites.projectId))
        .where(and(inGuild, eq(projectFavorites.userId, userId))),
    ])
  return {
    projects: rows,
    events: eventRows,
    open,
    pending,
    memberships,
    participations,
    teams,
    favorites,
  }
}

/** お気に入りに入れる・外す。もう入っている（外れている）ときは何もしない */
export async function setFavorite(
  db: Database,
  key: { userId: string; projectId: number },
  on: boolean,
  now: Date,
): Promise<void> {
  if (on) {
    await db
      .insert(projectFavorites)
      .values({ ...key, createdAt: now })
      .onConflictDoNothing()
    return
  }
  await db
    .delete(projectFavorites)
    .where(
      and(eq(projectFavorites.userId, key.userId), eq(projectFavorites.projectId, key.projectId)),
    )
}

export type ProjectListRows = Awaited<ReturnType<typeof loadProjectList>>
