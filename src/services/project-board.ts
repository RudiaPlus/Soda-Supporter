import { createHash } from 'node:crypto'
import { boardSubmissionOf } from '../core/tasks.ts'
import type { Database } from '../db/client.ts'
import { getEvent, listParticipants, listTeams } from '../db/events.ts'
import { listDeadlines, saveBoardSignature, saveProjectBoard } from '../db/projects.ts'
import type { Project } from '../db/schema.ts'
import { listProjectMembers, listSubmissions, listTasks } from '../db/tasks.ts'
import { buildEventBoard } from '../ui/events.ts'
import type { PublicMessage } from '../ui/message.ts'
import { publicMessage } from '../ui/message.ts'
import { projectBoardContainer } from '../ui/projects.ts'
import { addProjectMembersRow } from '../ui/tasks.ts'
import { type ChannelGateway, isGone } from './gateway.ts'
import { guildTranslator } from './locale.ts'
import { refreshTeamBoards } from './team-board.ts'
import { webBaseUrl } from './web-link.ts'

// カウントダウンボードを最新の状態にする。締め切りの追加・完了と、スケジューラーの定期確認の両方から呼ぶ

export async function renderBoard(db: Database, project: Project, now: Date) {
  const t = await guildTranslator(db, project.guildId)
  const groups = await listDeadlines(db, project.id)
  // イベントのボードは、締め切りの下に参加とチームの欄が付く。同じチャンネルに2枚並べないため
  const view = await getEvent(db, project.id)
  if (view) {
    return buildEventBoard(t, {
      project,
      event: view.event,
      groups,
      teams: await listTeams(db, project.id),
      participants: (await listParticipants(db, project.id)).length,
      now,
    })
  }
  const container = projectBoardContainer(t, project, groups, now)
  // ふつうのプロジェクトは、ボードからメンバーに入れるようにする。タスクを割り当てる相手の一覧にするため
  if (project.status === 'active') {
    const tasks = await listTasks(db, project.id, null)
    addProjectMembersRow(t, container, {
      guildId: project.guildId,
      projectId: project.id,
      open: tasks.filter((task) => task.status === 'open').length,
      members: (await listProjectMembers(db, project.id)).length,
      submission: boardSubmissionOf(
        groups.open,
        (await listSubmissions(db, project.id)).filter((row) => row.teamId === null),
        now,
      ),
      webUrl: webBaseUrl(),
    })
  }
  return publicMessage([container])
}

/**
 * 描いた結果の指紋
 * 相対時刻（<t:…:R>）は Discord 側で進むので、文面が同じなら編集しなくてよい
 */
export function boardSignature(message: PublicMessage): string {
  const json = JSON.stringify(message.components.map((component) => component.toJSON()))
  return createHash('sha1').update(json).digest('hex')
}

export type RefreshResult = 'updated' | 'unchanged' | 'missing' | 'no-board'

/**
 * ボードを描き直す。中身が変わっていなければ何もしない
 * ボードが消されていたら覚えていた ID を忘れる（次に「ボード」コマンドで出し直せる）
 */
export async function refreshProjectBoard(
  db: Database,
  gateway: ChannelGateway,
  project: Project,
  now: Date,
): Promise<RefreshResult> {
  // イベントなら、チームのボードの締め切りも合わせる（Discord と Web のどちらで変えても、10分ごとの見直しでも）
  await refreshTeamBoards(db, gateway, project.id, now)
  if (!project.boardMessageId) return 'no-board'
  const message = await renderBoard(db, project, now)
  const signature = boardSignature(message)
  if (signature === project.boardSignature) return 'unchanged'
  try {
    await gateway.edit(project.channelId, project.boardMessageId, message)
  } catch (error) {
    if (!isGone(error)) throw error
    await saveProjectBoard(
      db,
      project.id,
      { channelId: project.channelId, messageId: null, signature: null },
      now,
    )
    return 'missing'
  }
  await saveBoardSignature(db, project.id, signature)
  return 'updated'
}
