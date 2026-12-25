import { type Fizz, fizzOf, type Urgency, urgencyOf } from './deadlines.ts'

// メンバー本人から見た「いまやること」のまとめ（docs/features/home.md）
// Web のホームと毎日のまとめの DM の両方がこれを使う。2か所で数えると、いつか件数や並びがずれるため

/**
 * 自分が入っている場所。ふつうのプロジェクトか、イベント（チームが決まっていなければ teamId は null）
 * organizer はイベントの運営としての場所。参加者でもある運営は、同じイベントが2つ並ぶ
 */
export type SummaryPlace = {
  guildId: string
  projectId: number
  projectName: string
  isEvent: boolean
  teamId: number | null
  teamName: string | null
  leader: boolean
  organizer: boolean
}

export type SummaryInput = {
  places: readonly SummaryPlace[]
  // 自分が担当の未完了のタスク
  tasks: readonly {
    id: number
    version: number
    title: string
    projectId: number
    teamId: number | null
    deadlineId: number | null
  }[]
  // places のプロジェクトの、未完了の締め切り
  deadlines: readonly {
    id: number
    projectId: number
    title: string
    dueAt: Date
    createdAt: Date
  }[]
  // 自分のチーム（ふつうのプロジェクトでは null）が出した提出
  submissions: readonly {
    deadlineId: number
    teamId: number | null
    reviewStatus: ReviewStatus
    updatedAt: Date
  }[]
}

export type ReviewStatus = 'pending' | 'approved' | 'changes'

export type SummaryDeadlineRef = { id: number; title: string; dueAt: Date }

export type SummaryTask = {
  id: number
  version: number
  title: string
  place: SummaryPlace
  deadline: SummaryDeadlineRef | null
  overdue: boolean
}

export type SummaryDeadline = SummaryDeadlineRef & {
  place: SummaryPlace
  // ボードと同じ判定（24時間を切ったら soon）。soon と overdue はレモン色で見せる
  urgency: Urgency
  // 炭酸ゲージ。Discord のボードと同じ値を出す
  fizz: Fizz
  // イベントでチームがあるときだけ。ふつうのプロジェクトとチームの無い参加者は null
  submitted: boolean | null
  // 出したもののリーダーの確認。出していなければ null
  review: ReviewStatus | null
}

/** リーダーが確認していない提出 */
export type SummaryReview = { deadline: SummaryDeadlineRef; place: SummaryPlace; submittedAt: Date }

export type MemberSummary = {
  tasks: SummaryTask[]
  deadlines: SummaryDeadline[]
  places: SummaryPlace[]
  // リーダーをしている場所の、確認待ちの提出。出された順
  reviews: SummaryReview[]
}

/** そのタスクを置いている場所か。イベントでは、チームのタスクと運営のタスクを見分ける */
const holds = (place: SummaryPlace, task: { projectId: number; teamId: number | null }) =>
  place.projectId === task.projectId &&
  (place.organizer ? task.teamId === null : place.teamId === task.teamId) &&
  // チームの決まっていない参加者は、運営のタスクを見られない
  (!place.isEvent || place.organizer || place.teamId !== null)

const DAY_MS = 24 * 60 * 60_000

// 「1週間以内の締め切り」に入れる範囲。締め切りの1週間前のお知らせと同じ長さにそろえる
export const SUMMARY_WINDOW_DAYS = 7

export function summarizeMember(
  input: SummaryInput,
  now: Date,
  windowDays = SUMMARY_WINDOW_DAYS,
): MemberSummary {
  const at = now.getTime()
  // 締め切りは1つの場所で1回だけ出す。参加者でもある運営は、提出のある参加者のほうを先にする
  const placeOf = new Map(
    [...input.places]
      .sort((a, b) => Number(b.organizer) - Number(a.organizer))
      .map((place) => [place.projectId, place]),
  )
  const deadlineOf = new Map(input.deadlines.map((deadline) => [deadline.id, deadline]))
  const submissionOf = new Map(
    input.submissions.map((s) => [`${s.deadlineId}:${s.teamId ?? ''}`, s]),
  )

  const tasks = input.tasks.flatMap((task): SummaryTask[] => {
    const place = input.places.find((candidate) => holds(candidate, task))
    // 終わったプロジェクトや、抜けた場所のタスクは出さない（担当は外れているはずだが、念のため）
    if (!place) return []
    const found = task.deadlineId === null ? undefined : deadlineOf.get(task.deadlineId)
    const deadline = found ? { id: found.id, title: found.title, dueAt: found.dueAt } : null
    return [
      {
        id: task.id,
        version: task.version,
        title: task.title,
        place,
        deadline,
        overdue: deadline !== null && deadline.dueAt.getTime() <= at,
      },
    ]
  })
  // 締め切りの近い順。過ぎたものが先頭に来る。締め切りの無いものは最後に、作った順で
  tasks.sort(
    (a, b) =>
      (a.deadline?.dueAt.getTime() ?? Number.POSITIVE_INFINITY) -
        (b.deadline?.dueAt.getTime() ?? Number.POSITIVE_INFINITY) || a.id - b.id,
  )

  const deadlines = input.deadlines.flatMap((deadline): SummaryDeadline[] => {
    const place = placeOf.get(deadline.projectId)
    if (!place) return []
    const due = deadline.dueAt.getTime()
    // 過ぎたものも1週間は出す。完了にし忘れた・出し忘れたものに気づけるように
    if (due > at + windowDays * DAY_MS || due < at - windowDays * DAY_MS) return []
    const hasTeam = place.isEvent && place.teamId !== null
    const submission = hasTeam ? submissionOf.get(`${deadline.id}:${place.teamId}`) : undefined
    const isSubmitted = hasTeam ? submission !== undefined : null
    const review = submission?.reviewStatus ?? null
    const urgency = urgencyOf(deadline.dueAt, now)
    // 過ぎていて、もう出してあるものは、することが無いので出さない。修正依頼はまだすることがあるので出す
    if (urgency === 'overdue' && isSubmitted === true && review !== 'changes') return []
    return [
      {
        id: deadline.id,
        title: deadline.title,
        dueAt: deadline.dueAt,
        place,
        urgency,
        fizz: fizzOf(deadline.createdAt, deadline.dueAt, now),
        submitted: isSubmitted,
        review,
      },
    ]
  })
  deadlines.sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime() || a.id - b.id)

  // 確認待ちは締め切りの近さに関係なく出す。過ぎた締め切りの提出こそ早く見てほしいため
  const reviews = input.places.flatMap((place) => {
    if (!place.leader) return []
    const teamId = place.isEvent ? place.teamId : null
    if (place.isEvent && teamId === null) return []
    return input.deadlines.flatMap((deadline): SummaryReview[] => {
      if (deadline.projectId !== place.projectId) return []
      const submission = submissionOf.get(`${deadline.id}:${teamId ?? ''}`)
      if (submission?.reviewStatus !== 'pending') return []
      return [
        {
          deadline: { id: deadline.id, title: deadline.title, dueAt: deadline.dueAt },
          place,
          submittedAt: submission.updatedAt,
        },
      ]
    })
  })
  reviews.sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime())

  return { tasks, deadlines, places: [...input.places], reviews }
}

/**
 * ホームでいちばん大きく出す「次の締め切り」。近い順で、まだすることが残っている最初のもの
 * 過ぎたものは選ばない。もう間に合わないものより、これから間に合わせるものを先に見せるため
 * 提出済みで自分のタスクも無いものは飛ばす。することの無いものを目立たせると、その次の急ぎに気づけないため
 */
export function nextDeadlineOf(
  summary: Pick<MemberSummary, 'tasks' | 'deadlines'>,
): SummaryDeadline | undefined {
  return summary.deadlines.find(
    (deadline) =>
      deadline.urgency !== 'overdue' &&
      (deadline.submitted !== true ||
        deadline.review === 'changes' ||
        summary.tasks.some((task) => task.deadline?.id === deadline.id)),
  )
}

/** 本人に伝えることがあるか。毎日のまとめは、無い日は送らない */
export function hasNews(summary: MemberSummary): boolean {
  return summary.tasks.length > 0 || summary.deadlines.length > 0
}
