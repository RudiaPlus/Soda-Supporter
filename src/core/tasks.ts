// タスクと納品の決まり。Discord にも DB にも触らない純粋関数だけを置く（docs/features/tasks.md）

export const TASK_TITLE_MAX = 100
export const SUBMISSION_URL_MAX = 500

/**
 * タスクを見る人の立場
 * - member: そのチーム（ふつうのプロジェクトではプロジェクト）のメンバー
 * - leader: メンバーのうちリーダー
 * - organizer: イベントの運営か、サーバーの管理者。ふつうのプロジェクトでは管理者
 */
export type TaskActor = {
  userId: string
  member: boolean
  leader: boolean
  organizer: boolean
}

type TaskLike = { createdBy: string; assigneeId: string | null; status: string }

const isLead = (actor: TaskActor) => actor.leader || actor.organizer

export const canCreateTask = (actor: TaskActor) => actor.member || actor.organizer

/** 割り当ては、チームの中の役割を決められる人だけ。勝手に人に仕事を振れないように */
export const canAssignTask = (actor: TaskActor) => isLead(actor)

/** 完了にできるのは、担当・リーダー・運営。担当がいないタスクはメンバーなら誰でも */
export function canCompleteTask(actor: TaskActor, task: TaskLike): boolean {
  if (isLead(actor)) return true
  if (task.assigneeId === null) return actor.member
  return task.assigneeId === actor.userId
}

export function canEditTask(actor: TaskActor, task: TaskLike): boolean {
  return isLead(actor) || (actor.member && task.createdBy === actor.userId)
}

/** 提出はチームが行う。運営は見るだけ（運営が出すとチームの成果物と混ざるため） */
export const canSubmit = (actor: TaskActor) => actor.member

/**
 * 提出を確認できるのは、そのチーム（ふつうのプロジェクトならそのプロジェクト）のリーダーだけ
 * 運営とメンバーは状態を見るだけ。確認する人を1つに決めておかないと、だれも見ない・何人も見るになるため
 */
export const canReviewSubmission = (actor: TaskActor) => actor.member && actor.leader

// 「直してほしい」のひとことの上限。ボードとお知らせに収まる長さ
export const REVIEW_NOTE_MAX = 200

export type ReviewInput = { status: 'approved' } | { status: 'changes'; note: string }

/** 確認の入力を読む。「直してほしい」にはひとことが要る（何を直すのか分からないと直せないため） */
export function parseReviewInput(value: unknown): ReviewInput | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { status, note } = value as Record<string, unknown>
  if (status === 'approved') return { status }
  if (status !== 'changes' || typeof note !== 'string') return undefined
  const trimmed = note.trim()
  if (trimmed.length === 0 || trimmed.length > REVIEW_NOTE_MAX) return undefined
  return { status, note: trimmed }
}

/**
 * ボードの「提出する」で出す先の締め切り
 * 過ぎたのにまだ出していないものを先にする（出し忘れに気づけるように）。無ければ次の締め切り
 */
export function submissionTarget<D extends { id: number; dueAt: Date }>(
  open: readonly D[],
  submitted: ReadonlySet<number>,
  now: Date,
): D | undefined {
  const sorted = [...open].sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
  return (
    sorted.find((d) => d.dueAt.getTime() <= now.getTime() && !submitted.has(d.id)) ??
    sorted.find((d) => d.dueAt.getTime() > now.getTime())
  )
}

export type BoardReview = 'pending' | 'approved' | 'changes'

/**
 * ボードの提出の欄に出す締め切りと、その確認の結果（出していなければ null）
 * 修正依頼は、出し直すまで出していないのと同じに扱う。過ぎた修正依頼を先に出して、出し直しを忘れないようにするため
 */
export function boardSubmissionOf<D extends { id: number; dueAt: Date }>(
  open: readonly D[],
  rows: readonly { deadlineId: number; reviewStatus: BoardReview }[],
  now: Date,
): { deadline: D; review: BoardReview | null } | undefined {
  const done = new Set(
    rows.filter((row) => row.reviewStatus !== 'changes').map((row) => row.deadlineId),
  )
  const deadline = submissionTarget(open, done, now)
  if (!deadline) return undefined
  const review = rows.find((row) => row.deadlineId === deadline.id)?.reviewStatus ?? null
  return { deadline, review }
}

/** 提出のリンク。https だけを受け付ける。javascript: などを画面に出さないため */
export function parseSubmissionUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (text.length === 0 || text.length > SUBMISSION_URL_MAX) return undefined
  try {
    const url = new URL(text)
    return url.protocol === 'https:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

export function parseTaskTitle(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const title = value.trim()
  return title.length > 0 && title.length <= TASK_TITLE_MAX ? title : undefined
}

// --- 残りの推移 ---

type Span = { createdAt: Date; closedAt: Date | null; status: string }

export type RemainingPoint = { day: string; remaining: number }

const DAY_MS = 24 * 60 * 60 * 1000

/** タイムゾーンでの日付（YYYY-MM-DD）。日ごとにまとめる区切りに使う */
export function dayKey(at: Date, timeZone: string): string {
  // sv-SE は YYYY-MM-DD で出る
  return at.toLocaleDateString('sv-SE', { timeZone })
}

/**
 * 日ごとの「その日の終わりに残っていた未完了の数」
 * 始まりは最初のタスクを作った日、終わりは今日。取り消したタスクは、取り消した日から数えない
 * 日は、そのタイムゾーンの暦で区切る
 */
export function remainingByDay(
  spans: readonly Span[],
  now: Date,
  timeZone: string,
  maxDays = 120,
): RemainingPoint[] {
  if (spans.length === 0) return []
  const first = Math.min(...spans.map((span) => span.createdAt.getTime()))
  // 長すぎるときは最近の日だけにする。点が多すぎると線が読めないため
  const start = Math.max(first, now.getTime() - (maxDays - 1) * DAY_MS)
  const days: string[] = []
  for (let at = start; ; at += DAY_MS) {
    const key = dayKey(new Date(at), timeZone)
    if (days.at(-1) !== key) days.push(key)
    if (key === dayKey(now, timeZone)) break
    if (at > now.getTime() + DAY_MS) break
  }
  return days.map((day) => ({
    day,
    remaining: spans.filter((span) => {
      if (dayKey(span.createdAt, timeZone) > day) return false
      if (span.status === 'open' || span.closedAt === null) return true
      return dayKey(span.closedAt, timeZone) > day
    }).length,
  }))
}

/**
 * 締め切りに付いたタスクが全部終わったか。1つも付いていなければ false
 * 取り消したものは数えない
 */
export function allTasksDone(tasks: readonly { status: string }[]): boolean {
  const live = tasks.filter((task) => task.status !== 'cancelled')
  return live.length > 0 && live.every((task) => task.status === 'done')
}
