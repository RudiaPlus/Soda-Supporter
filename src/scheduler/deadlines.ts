import type { AllowedGuilds } from '../core/guild-access.ts'
import type { Database } from '../db/client.ts'
import {
  claimDueAlerts,
  findProject,
  listProjectsWithBoard,
  markAlert,
  retryAlert,
} from '../db/projects.ts'
import type { ChannelGateway } from '../services/gateway.ts'
import { guildTranslator } from '../services/locale.ts'
import { refreshProjectBoard } from '../services/project-board.ts'
import { buildDeadlineAlert } from '../ui/projects.ts'

// 締め切りのお知らせと、カウントダウンボードの定期的な描き直し

export type AlertRunResult = { sent: number; retried: number; failed: number }

export async function runDueAlerts(
  db: Database,
  now: Date,
  gateway: ChannelGateway,
  onError?: (error: unknown) => void,
  allowed?: AllowedGuilds,
): Promise<AlertRunResult> {
  const result: AlertRunResult = { sent: 0, retried: 0, failed: 0 }
  for (const { alert, deadline, project } of await claimDueAlerts(db, now, undefined, allowed)) {
    try {
      const t = await guildTranslator(db, project.guildId)
      await gateway.send(project.channelId, buildDeadlineAlert(t, alert, deadline, project, now))
      await markAlert(db, alert.id, 'sent', now)
      result.sent += 1
    } catch (error) {
      onError?.(error)
      const outcome = await retryAlert(db, alert, now)
      result[outcome === 'retry' ? 'retried' : 'failed'] += 1
      continue
    }
    // 締め切りちょうどのお知らせのあとは、ボードの「締め切りを過ぎています」もすぐ出したい
    const latest = await findProject(db, project.id)
    if (latest) await refreshProjectBoard(db, gateway, latest, now).catch(onError)
  }
  return result
}

/**
 * すべてのボードを描き直す。泡メーターは時間とともに減るので、定期的に見直す必要がある
 * 1つのボードで失敗しても、ほかのボードは続けて描き直す
 */
export async function refreshBoards(
  db: Database,
  now: Date,
  gateway: ChannelGateway,
  onError?: (error: unknown) => void,
  allowed?: AllowedGuilds,
): Promise<number> {
  let updated = 0
  for (const project of await listProjectsWithBoard(db, allowed)) {
    try {
      if ((await refreshProjectBoard(db, gateway, project, now)) === 'updated') updated += 1
    } catch (error) {
      onError?.(error)
    }
  }
  return updated
}

// ボードの見直しは10分ごと。泡は1割ずつしか減らないので、これより細かくしても見た目は変わらない
export const BOARD_REFRESH_MS = 10 * 60_000

/** 前回から一定時間たっていれば fn を呼ぶ。15秒ごとの tick の中で、重い処理だけ間引くため */
export function throttle(intervalMs: number, fn: (now: Date) => Promise<unknown>) {
  let last = Number.NEGATIVE_INFINITY
  return async (now: Date) => {
    if (now.getTime() - last < intervalMs) return
    last = now.getTime()
    await fn(now)
  }
}
