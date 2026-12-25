// 変更のお知らせ（docs/features/change-notices.md）の、何を知らせるかの決まり。Discord にも DB にも依存しない
// 操作を1つずつ並べず、最初の状態といまの状態を比べる。押し間違えて戻したものや、途中の日時を知らせないため

type Status = 'open' | 'done' | 'cancelled'

export type ProjectSnapshot = { name: string; status: 'active' | 'ended'; channelId: string }
// 日時は JSON で保存するのでミリ秒で持つ
export type DeadlineSnapshot = {
  title: string
  description: string | null
  dueAt: number
  status: Status
}
export type TaskSnapshot = { assigneeId: string | null; status: Status }

const MINUTE = 60_000

// 続けて操作している間は待ち、まとめて1通にする。締め切りを5つ足したり、担当を次々に決めたりするため
export const NOTICE_QUIET_MS = 2 * MINUTE
// 操作が続いていても、これ以上は待たない。急ぎの変更が埋もれるため
export const NOTICE_MAX_WAIT_MS = 10 * MINUTE

/** まとめた変更を、もう送ってよいか */
export function noticeDue(rows: readonly { createdAt: Date; updatedAt: Date }[], now: Date) {
  if (rows.length === 0) return false
  const first = Math.min(...rows.map((row) => row.createdAt.getTime()))
  const last = Math.max(...rows.map((row) => row.updatedAt.getTime()))
  return now.getTime() - last >= NOTICE_QUIET_MS || now.getTime() - first >= NOTICE_MAX_WAIT_MS
}

export type ProjectChange = { kind: 'renamed'; from: string } | { kind: 'ended' | 'reopened' }

/** ボードのチャンネルが変わったことは、前のチャンネルに別に出すので、ここには入れない */
export function projectChanges(before: ProjectSnapshot, after: ProjectSnapshot): ProjectChange[] {
  const changes: ProjectChange[] = []
  if (before.name !== after.name) changes.push({ kind: 'renamed', from: before.name })
  if (before.status !== after.status) {
    changes.push({ kind: after.status === 'ended' ? 'ended' : 'reopened' })
  }
  return changes
}

export type DeadlineChange =
  | { kind: 'added' | 'done' | 'cancelled' | 'reopened' | 'described' }
  | { kind: 'renamed'; from: string }
  | { kind: 'moved'; from: number }

/** before が null なら、新しく追加したもの */
export function deadlineChanges(
  before: DeadlineSnapshot | null,
  after: DeadlineSnapshot,
): DeadlineChange[] {
  // 追加してすぐ取り消した・完了にしたものは、だれも見ていないので知らせない
  if (!before) return after.status === 'open' ? [{ kind: 'added' }] : []
  if (after.status !== 'open') return before.status === after.status ? [] : [{ kind: after.status }]
  const changes: DeadlineChange[] = []
  if (before.status !== 'open') changes.push({ kind: 'reopened' })
  if (before.title !== after.title) changes.push({ kind: 'renamed', from: before.title })
  if (before.dueAt !== after.dueAt) changes.push({ kind: 'moved', from: before.dueAt })
  if (before.description !== after.description) changes.push({ kind: 'described' })
  return changes
}

export type TaskChange =
  | { kind: 'assigned'; from: string | null; to: string }
  | { kind: 'unassigned' | 'cancelled'; from: string }

/**
 * タスクは、担当の人が知らないうちに自分の仕事が変わったときだけ知らせる
 * 作成・完了・名前の変更はボードと Web で分かり、全部出すとチャンネルが埋まるため
 */
export function taskChange(
  before: TaskSnapshot | null,
  after: TaskSnapshot,
  by: string,
): TaskChange | undefined {
  if (after.status === 'done') return undefined
  const from = before?.status === 'open' ? before.assigneeId : null
  if (after.status === 'cancelled') {
    return from !== null && from !== by ? { kind: 'cancelled', from } : undefined
  }
  const to = after.assigneeId
  if (from === to) return undefined
  // 自分で自分の担当にした・外した。前の担当がほかの人なら、その人のために知らせる
  if ((from === null || from === by) && (to === null || to === by)) return undefined
  if (to !== null) return { kind: 'assigned', from, to }
  return from === null ? undefined : { kind: 'unassigned', from }
}
