import { and, asc, eq, lte } from 'drizzle-orm'
import type { PomodoroState } from '../core/pomodoro.ts'
import type { Database } from './client.ts'
import { type Pomodoro, pomodoros } from './schema.ts'

// ポモドーロタイマーの読み書き。1人1行

export type DmRef = { channelId: string; messageId: string }

export function stateOf(row: Pomodoro): PomodoroState {
  return {
    workMinutes: row.workMinutes,
    breakMinutes: row.breakMinutes,
    phase: row.phase,
    round: row.round,
    status: row.status,
    phaseEndsAt: row.phaseEndsAt,
    pausedRemainingMs: row.pausedRemainingMs,
  }
}

export async function getPomodoro(db: Database, userId: string): Promise<Pomodoro | undefined> {
  return db.query.pomodoros.findFirst({ where: eq(pomodoros.userId, userId) })
}

/**
 * 状態を書き換える。読んだときの version のままなら書き、ほかで先に書き換えられていたら undefined を返す
 * 行がまだ無いとき（初めて使う人）は version に null を渡す
 */
export async function savePomodoro(
  db: Database,
  userId: string,
  state: PomodoroState,
  version: number | null,
  now: Date,
  // 始めたときだけ渡す。区切りの DM をこの言語で作る
  locale?: string,
): Promise<Pomodoro | undefined> {
  const extra = locale ? { locale } : {}
  if (version === null) {
    const [row] = await db
      .insert(pomodoros)
      .values({ userId, ...state, ...extra, version: 1, updatedAt: now })
      .onConflictDoNothing()
      .returning()
    return row
  }
  const [row] = await db
    .update(pomodoros)
    .set({ ...state, ...extra, version: version + 1, updatedAt: now })
    .where(and(eq(pomodoros.userId, userId), eq(pomodoros.version, version)))
    .returning()
  return row
}

/** 区切りの時刻を過ぎた、動いているタイマー */
export async function listDuePomodoros(db: Database, now: Date, limit = 50): Promise<Pomodoro[]> {
  return db
    .select()
    .from(pomodoros)
    .where(and(eq(pomodoros.status, 'running'), lte(pomodoros.phaseEndsAt, now)))
    .orderBy(asc(pomodoros.phaseEndsAt))
    .limit(limit)
}

/**
 * いま出している DM を記録する。送れなかったときは ref に null、failed に true を渡す
 * 状態とは別に書くので version は見ない。DM の場所は状態の書き換えと競合しないため
 */
export async function recordDm(
  db: Database,
  userId: string,
  ref: DmRef | null,
  failed: boolean,
): Promise<void> {
  await db
    .update(pomodoros)
    .set({
      dmChannelId: ref?.channelId ?? null,
      dmMessageId: ref?.messageId ?? null,
      dmFailed: failed,
    })
    .where(eq(pomodoros.userId, userId))
}
