// 予定合わせの集計。Discord にも DB にも依存しない

export type AnswerKind = 'yes' | 'maybe'
export type Answer = { candidateId: number; userId: string; kind: AnswerKind }

export type Tally = {
  candidateId: number
  yes: string[]
  maybe: string[]
}

/** 候補ごとに ○ と △ の人を集める。候補の並びは入力された順のまま */
export function tally(candidateIds: readonly number[], answers: readonly Answer[]): Tally[] {
  return candidateIds.map((candidateId) => {
    const mine = answers.filter((answer) => answer.candidateId === candidateId)
    return {
      candidateId,
      yes: mine.filter((answer) => answer.kind === 'yes').map((answer) => answer.userId),
      maybe: mine.filter((answer) => answer.kind === 'maybe').map((answer) => answer.userId),
    }
  })
}

/**
 * いちばん集まっている候補。○ の多さで比べ、同じなら △ の多さで比べる
 * まだ誰も ○ を付けていなければ空（△ だけで「決まり」に見せないため）
 * 同点は全部返す。どれにするかは人が決めることなので、ソーダは勝手に選ばない
 */
export function leaders(tallies: readonly Tally[]): number[] {
  const best = Math.max(0, ...tallies.map((t) => t.yes.length))
  if (best === 0) return []
  const top = tallies.filter((t) => t.yes.length === best)
  const bestMaybe = Math.max(...top.map((t) => t.maybe.length))
  return top.filter((t) => t.maybe.length === bestMaybe).map((t) => t.candidateId)
}

/** 回答した人の数（重複なし） */
export function respondents(answers: readonly Answer[]): number {
  return new Set(answers.map((answer) => answer.userId)).size
}

export const CANDIDATES_MIN = 2
export const CANDIDATES_MAX = 10
export const CANDIDATE_LABEL_MAX = 80

export type CandidateLines =
  | { ok: true; labels: string[] }
  | { ok: false; reason: 'too-few' | 'too-many' | 'too-long' }

/** 1行に1つの候補を読み取る。空行と重複は除く */
export function splitCandidates(text: string): CandidateLines {
  const labels = [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*[-・*]\s*/, '').trim())
        .filter(Boolean),
    ),
  ]
  if (labels.length < CANDIDATES_MIN) return { ok: false, reason: 'too-few' }
  if (labels.length > CANDIDATES_MAX) return { ok: false, reason: 'too-many' }
  if (labels.some((label) => label.length > CANDIDATE_LABEL_MAX)) {
    return { ok: false, reason: 'too-long' }
  }
  return { ok: true, labels }
}
