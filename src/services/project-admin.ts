import type { Database } from '../db/client.ts'
import { listTeams } from '../db/events.ts'
import { deleteProject, saveProjectBoard } from '../db/projects.ts'
import type { Project } from '../db/schema.ts'
import type { GuildGateway } from './discord-guild.ts'
import type { ChannelGateway } from './gateway.ts'
import { boardSignature, renderBoard } from './project-board.ts'
import { removeTeam } from './team-sync.ts'

// Web からのプロジェクトの操作のうち、Discord にも手を入れるもの
// コマンドからはインタラクションの返事としてボードを出すので、ここは通らない

/** ボードをチャンネルに出す（出し直す）。前のボードは消す */
export async function postBoard(
  db: Database,
  channels: ChannelGateway,
  project: Project,
  channelId: string,
  now: Date,
) {
  const message = await renderBoard(db, project, now)
  const posted = await channels.send(channelId, message)
  if (project.boardMessageId) {
    // 消せなくても（権限が無い・既に消えている）新しいボードは出ているので気にしない
    await channels.remove(project.channelId, project.boardMessageId).catch(() => {})
  }
  await saveProjectBoard(
    db,
    project.id,
    {
      channelId: posted.channelId,
      messageId: posted.messageId,
      signature: boardSignature(message),
    },
    now,
  )
}

export class CannotRemoveTeams extends Error {}

/**
 * プロジェクトを消す。イベントなら、Discord に作ったチームのロールとチャンネルも消す
 * Discord を操作する道具が無いのにチームがあるときは消さない。表から消すと、Discord に残ったものをあとから消せなくなるため
 */
export async function removeProject(
  db: Database,
  tools: { guild?: GuildGateway; channels?: ChannelGateway },
  project: Project,
) {
  const teams = await listTeams(db, project.id)
  if (teams.length > 0 && !tools.guild) throw new CannotRemoveTeams()
  for (const team of teams) if (tools.guild) await removeTeam(db, tools.guild, team, tools.channels)
  if (project.boardMessageId && tools.channels) {
    await tools.channels.remove(project.channelId, project.boardMessageId).catch(() => {})
  }
  await deleteProject(db, project.id)
}
