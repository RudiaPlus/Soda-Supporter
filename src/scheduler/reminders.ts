import type { AllowedGuilds } from '../core/guild-access.ts'
import type { Database } from '../db/client.ts'
import { claimDueReminders, markFailed, markSent } from '../db/reminders.ts'
import type { Reminder } from '../db/schema.ts'

// 時間が来たリマインダーを送る
// メモリ上のタイマーではなく DB を定期的に見るのは、再起動してもリマインダーが消えないようにするため

export type DeliveredRef = { channelId: string; messageId: string }
export type Deliver = (reminder: Reminder) => Promise<DeliveredRef>

export type RunResult = { sent: number; retried: number; failed: number }

export async function runDueReminders(
  db: Database,
  now: Date,
  deliver: Deliver,
  onError?: (error: unknown, reminder: Reminder) => void,
  allowed?: AllowedGuilds,
): Promise<RunResult> {
  const result: RunResult = { sent: 0, retried: 0, failed: 0 }
  for (const reminder of await claimDueReminders(db, now, undefined, allowed)) {
    try {
      const ref = await deliver(reminder)
      await markSent(db, reminder.id, ref, now)
      result.sent += 1
    } catch (error) {
      onError?.(error, reminder)
      const outcome = await markFailed(db, reminder, now)
      result[outcome === 'retry' ? 'retried' : 'failed'] += 1
    }
  }
  return result
}

// 15秒ごと。1分ごとだと「15:00」のつもりが最大1分遅れて見えるため、少し細かくしている
export const DEFAULT_INTERVAL_MS = 15_000

/**
 * tick を一定間隔で呼ぶ。前回の tick が終わっていなければ飛ばす（重なって同じ処理が走らないように）
 * 戻り値の関数を呼ぶと止まる
 */
export function startScheduler({
  tick,
  intervalMs = DEFAULT_INTERVAL_MS,
  onError,
}: {
  tick: () => Promise<unknown>
  intervalMs?: number
  onError?: (error: unknown) => void
}): () => void {
  let running = false
  const run = async () => {
    if (running) return
    running = true
    try {
      await tick()
    } catch (error) {
      onError?.(error)
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void run(), intervalMs)
  // 起動直後にも一度見る。止まっている間に時間が来たものをすぐ送るため
  void run()
  return () => clearInterval(timer)
}
