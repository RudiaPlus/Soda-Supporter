import { digestSections, isTooLate } from '../core/digest.ts'
import { isOrganizer, type Viewer } from '../core/events.ts'
import { summarizeMember } from '../core/member-summary.ts'
import type { Database } from '../db/client.ts'
import { type ClaimedDigest, claimDueDigests, markDigestDelivery } from '../db/digests.ts'
import { loadMemberSummaryInput } from '../db/member-summary.ts'
import { translatorFor } from '../i18n/index.ts'
import type { DmGateway } from '../services/pomodoro.ts'
import { buildDigestMessage } from '../ui/digest.ts'

// 毎日のまとめを送る見回り（docs/features/digest.md）。リマインダーと同じ15秒ごとの tick で呼ぶ

export type DigestDeps = {
  db: Database
  dm: Pick<DmGateway, 'send'>
  // Bot がいまいるサーバー。外されたサーバーの分は載せない
  guilds: () => readonly { id: string; name: string }[]
  // その人の権限。イベントの運営のタスクを、いまも運営の人にだけ載せるため。サーバーにいなければ undefined
  member?: (guildId: string, userId: string) => Promise<Viewer | undefined>
  // Web を立てていれば、まとめから開けるようにする
  webUrl?: string
}

export type DigestRunResult = { sent: number; skipped: number; failed: number }

export async function runDueDigests(
  deps: DigestDeps,
  now: Date,
  onError: (error: unknown, row: ClaimedDigest) => void = () => {},
): Promise<DigestRunResult> {
  const result: DigestRunResult = { sent: 0, skipped: 0, failed: 0 }
  const guilds = deps.guilds()
  const names = new Map(guilds.map((guild) => [guild.id, guild.name]))
  for (const row of await claimDueDigests(deps.db, now)) {
    // 受け取った時点で次の日へ進んでいるので、送らないときは何もしなくてよい
    if (isTooLate(row.scheduledAt, now)) {
      result.skipped += 1
      continue
    }
    try {
      const input = await loadMemberSummaryInput(
        deps.db,
        row.userId,
        [...names.keys()],
        async (event) => {
          const viewer = await deps.member?.(event.guildId, row.userId)
          return viewer !== undefined && isOrganizer(viewer, event)
        },
      )
      const sections = digestSections(summarizeMember(input, now))
      // 伝えることが無い日は送らない。毎日同じ「何もありません」が届くと、読まれなくなるため
      if (sections.length === 0) {
        result.skipped += 1
        continue
      }
      const message = buildDigestMessage(translatorFor(row.locale), {
        sections,
        guildName: (id) => names.get(id) ?? '',
        now,
        timeZone: row.timeZone,
        ...(deps.webUrl ? { webUrl: deps.webUrl } : {}),
      })
      await deps.dm.send(row.userId, message)
      if (row.dmFailed) await markDigestDelivery(deps.db, row.userId, true)
      result.sent += 1
    } catch (error) {
      // DM を閉じている人など。次の日にまた試し、Web とパネルで直し方を出す
      await markDigestDelivery(deps.db, row.userId, false)
      result.failed += 1
      onError(error, row)
    }
  }
  return result
}
