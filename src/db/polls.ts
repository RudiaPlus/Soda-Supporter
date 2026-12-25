import { and, asc, eq, inArray, notInArray } from 'drizzle-orm'
import type { Database } from './client.ts'
import {
  type Poll,
  type PollAnswer,
  type PollAnswerKind,
  type PollCandidate,
  pollAnswers,
  pollCandidates,
  polls,
} from './schema.ts'

// 予定合わせの読み書き

export const POLL_TITLE_MAX = 80

export type NewPoll = {
  guildId: string | null
  channelId: string
  title: string
  createdBy: string
  candidates: { label: string; startsAt: Date | null }[]
}

export type PollView = { poll: Poll; candidates: PollCandidate[]; answers: PollAnswer[] }

export async function createPoll(db: Database, input: NewPoll, now: Date): Promise<PollView> {
  const { candidates, ...fields } = input
  const [poll] = await db
    .insert(polls)
    .values({ ...fields, status: 'open', createdAt: now })
    .returning()
  if (!poll) throw new Error('予定合わせを保存できませんでした')
  const rows = await db
    .insert(pollCandidates)
    .values(candidates.map((candidate, position) => ({ ...candidate, pollId: poll.id, position })))
    .returning()
  return { poll, candidates: rows, answers: [] }
}

export async function loadPoll(db: Database, pollId: number): Promise<PollView | undefined> {
  const poll = await db.query.polls.findFirst({ where: eq(polls.id, pollId) })
  if (!poll) return undefined
  const [candidates, answers] = await Promise.all([
    db
      .select()
      .from(pollCandidates)
      .where(eq(pollCandidates.pollId, pollId))
      .orderBy(asc(pollCandidates.position)),
    db
      .select()
      .from(pollAnswers)
      .where(eq(pollAnswers.pollId, pollId))
      .orderBy(asc(pollAnswers.answeredAt)),
  ])
  return { poll, candidates, answers }
}

export async function setPollMessage(db: Database, pollId: number, messageId: string) {
  await db.update(polls).set({ messageId }).where(eq(polls.id, pollId))
}

/**
 * ○ または △ の選び直し。その種類の答えを、選ばれた候補だけに置き換える
 * - ○ を選ぶと、同じ候補の △ は ○ に変わる（参加できるほうを優先）
 * - △ を選んでも、既に ○ の候補は ○ のまま
 */
export async function setAnswers(
  db: Database,
  pollId: number,
  userId: string,
  kind: PollAnswerKind,
  candidateIds: number[],
  now: Date,
) {
  // 別の予定合わせの候補 ID が混ざっても受け付けない
  const valid = (
    await db
      .select({ id: pollCandidates.id })
      .from(pollCandidates)
      .where(and(eq(pollCandidates.pollId, pollId), inArray(pollCandidates.id, candidateIds)))
  ).map((row) => row.id)

  await db
    .delete(pollAnswers)
    .where(
      and(
        eq(pollAnswers.pollId, pollId),
        eq(pollAnswers.userId, userId),
        eq(pollAnswers.kind, kind),
        valid.length > 0 ? notInArray(pollAnswers.candidateId, valid) : undefined,
      ),
    )
  if (valid.length === 0) return

  const rows = valid.map((candidateId) => ({ pollId, candidateId, userId, kind, answeredAt: now }))
  const insert = db.insert(pollAnswers).values(rows)
  await (kind === 'yes'
    ? insert.onConflictDoUpdate({
        target: [pollAnswers.candidateId, pollAnswers.userId],
        set: { kind: 'yes' },
      })
    : insert.onConflictDoNothing())
}

export async function clearAnswers(db: Database, pollId: number, userId: string) {
  await db
    .delete(pollAnswers)
    .where(and(eq(pollAnswers.pollId, pollId), eq(pollAnswers.userId, userId)))
}

export async function closePoll(db: Database, pollId: number, now: Date) {
  const [row] = await db
    .update(polls)
    .set({ status: 'closed', closedAt: now })
    .where(and(eq(polls.id, pollId), eq(polls.status, 'open')))
    .returning()
  return row
}
