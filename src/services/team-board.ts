import { boardSubmissionOf } from '../core/tasks.ts'
import type { Database } from '../db/client.ts'
import { findTeam, getEvent, listTeams, saveTeamDiscord } from '../db/events.ts'
import { listDeadlines } from '../db/projects.ts'
import { listSubmissions, listTasks } from '../db/tasks.ts'
import { buildTeamBoard } from '../ui/events.ts'
import { helpButton } from '../ui/help-requests.ts'
import { openWebButton, taskWebUrl, teamBoardTaskTexts } from '../ui/tasks.ts'
import { type ChannelGateway, isGone } from './gateway.ts'
import { guildTranslator } from './locale.ts'
import { boardSignature } from './project-board.ts'
import { webBaseUrl } from './web-link.ts'

// チームのボード。チームのテキストチャンネルに1枚だけ置き、ピン留めして編集し続ける
// 中身が変わらないときは編集しない（プロジェクトのボードと同じ指紋の仕組み）

/** イベントのチームのボードをまとめて描き直す。締め切りが変わったとき用。中身が同じなら編集しない */
export async function refreshTeamBoards(
  db: Database,
  gateway: ChannelGateway,
  projectId: number,
  now: Date,
) {
  for (const team of await listTeams(db, projectId)) {
    // 1つが失敗しても、ほかのチームは描き直す
    if (team.boardMessageId) await refreshTeamBoard(db, gateway, team.id, now).catch(() => {})
  }
}

export async function refreshTeamBoard(
  db: Database,
  gateway: ChannelGateway,
  teamId: number,
  now: Date,
): Promise<'posted' | 'updated' | 'unchanged' | 'no-channel'> {
  const team = await getTeamWithMembers(db, teamId)
  if (!team?.textChannelId) return 'no-channel'
  const view = await getEvent(db, team.projectId)
  if (!view) return 'no-channel'
  const t = await guildTranslator(db, view.project.guildId)
  const { open } = await listDeadlines(db, view.project.id)
  const next = open.find((deadline) => deadline.dueAt.getTime() > now.getTime())
  const submission = boardSubmissionOf(
    open,
    (await listSubmissions(db, view.project.id)).filter((row) => row.teamId === team.id),
    now,
  )
  const tasks = teamBoardTaskTexts(t, {
    tasks: await listTasks(db, view.project.id, team.id),
    deadlines: open,
    submission,
  })
  // タスクと提出は Web で行うので、そのチームのタスクを開くボタンを置く
  // 前はここに「提出する」を置いていたが、提出も割り当ても Web の方が分かりやすかった
  const base = webBaseUrl()
  const actions = base
    ? [
        openWebButton(
          t,
          taskWebUrl(base, {
            guildId: view.project.guildId,
            projectId: view.project.id,
            teamId: team.id,
          }),
        ),
      ]
    : []
  // 詰まったときに、Web を開かずにその場で言い出せるように。終了したら依頼できないので出さない
  if (view.project.status === 'active') actions.push(helpButton(t, view.project.id, team.id))
  const message = buildTeamBoard(t, { team, project: view.project, next, tasks, actions })
  const signature = boardSignature(message)
  if (team.boardMessageId && signature === team.boardSignature) return 'unchanged'

  if (team.boardMessageId) {
    try {
      await gateway.edit(team.textChannelId, team.boardMessageId, message)
      await saveTeamDiscord(db, team.id, { boardSignature: signature })
      return 'updated'
    } catch (error) {
      // ボードが消されていたら、新しく出し直す
      if (!isGone(error)) throw error
    }
  }
  const posted = await gateway.send(team.textChannelId, message)
  await saveTeamDiscord(db, team.id, {
    boardMessageId: posted.messageId,
    boardSignature: signature,
  })
  // ピン留めできなくても（権限が無いなど）ボードは出ているので、そのまま進む
  await gateway.pin(posted.channelId, posted.messageId).catch(() => {})
  return 'posted'
}

async function getTeamWithMembers(db: Database, teamId: number) {
  const team = await findTeam(db, teamId)
  if (!team) return undefined
  return (await listTeams(db, team.projectId)).find((candidate) => candidate.id === teamId)
}
