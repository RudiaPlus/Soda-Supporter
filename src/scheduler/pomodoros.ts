import { listDuePomodoros } from '../db/pomodoros.ts'
import type { Pomodoro } from '../db/schema.ts'
import { advancePomodoro, type PomodoroDeps } from '../services/pomodoro.ts'

/**
 * 区切りの時刻を過ぎたタイマーを進める。リマインダーと同じ見回り（15秒ごと）で呼ぶ
 * 1人の失敗でほかの人のタイマーが止まらないよう、1件ずつ受け止める
 */
export async function runDuePomodoros(
  deps: PomodoroDeps,
  now: Date,
  onError: (error: unknown, row: Pomodoro) => void = () => {},
): Promise<void> {
  for (const row of await listDuePomodoros(deps.db, now)) {
    try {
      await advancePomodoro(deps, row, now)
    } catch (error) {
      onError(error, row)
    }
  }
}
