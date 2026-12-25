import { and, eq, exists, inArray, isNotNull, notExists, or, type SQL, sql } from 'drizzle-orm'
import type { Database } from './client.ts'
import { eventParticipants, events, projectMembers, projects, teamMembers } from './schema.ts'

// プロジェクトを見られる人の決まり（docs/features/projects.md の「公開範囲」）
// Web とコマンドで判定がずれないよう、条件はここだけに書く。一覧でもそのまま絞れるように SQL にしている

export type ProjectViewer = { userId: string; manageGuild: boolean; roleIds: readonly string[] }

/**
 * projects を読む問い合わせに足す条件。サーバーの管理者には条件を付けない
 * channelId はコマンドを実行したチャンネル。そこにボードがあれば、締め切りはもう見えているので対象に入れる
 */
export function visibleTo(
  db: Database,
  viewer: ProjectViewer,
  channelId?: string,
): SQL | undefined {
  if (viewer.manageGuild) return undefined
  const one = { one: sql`1` }
  const event = db.select(one).from(events).where(eq(events.projectId, projects.id))
  return or(
    eq(projects.visibility, 'public'),
    eq(projects.createdBy, viewer.userId),
    channelId ? eq(projects.channelId, channelId) : undefined,
    and(
      exists(
        db
          .select(one)
          .from(projectMembers)
          .where(
            and(
              eq(projectMembers.projectId, projects.id),
              eq(projectMembers.userId, viewer.userId),
            ),
          ),
      ),
      // イベントのメンバーの行は「運営のタスクを担当する人」。運営ロールを外されたあとも残るので、見られる理由にしない
      notExists(event),
    ),
    exists(
      db
        .select(one)
        .from(eventParticipants)
        .where(
          and(
            eq(eventParticipants.projectId, projects.id),
            eq(eventParticipants.userId, viewer.userId),
          ),
        ),
    ),
    exists(
      db
        .select(one)
        .from(teamMembers)
        .where(
          and(
            eq(teamMembers.projectId, projects.id),
            eq(teamMembers.userId, viewer.userId),
            eq(teamMembers.status, 'active'),
          ),
        ),
    ),
    viewer.roleIds.length === 0
      ? undefined
      : exists(
          db
            .select(one)
            .from(events)
            .where(
              and(
                eq(events.projectId, projects.id),
                isNotNull(events.organizerRoleId),
                inArray(events.organizerRoleId, [...viewer.roleIds]),
              ),
            ),
        ),
  )
}

export async function canSeeProject(
  db: Database,
  projectId: number,
  viewer: ProjectViewer,
  channelId?: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), visibleTo(db, viewer, channelId)))
  return row !== undefined
}
