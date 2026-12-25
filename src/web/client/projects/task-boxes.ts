import { urgencyOf } from '../../../core/deadlines.ts'
import type { ApiTask, ApiTaskBoard, ApiTaskDeadline } from '../../api-types.ts'

// タスクの画面の分け方。締め切りを1つの箱にし、未完了のタスクをその中に入れる

export type TaskBoxItem = {
  deadline: ApiTaskDeadline
  tasks: ApiTask[]
  /** 最初から中身を見せるか。押して変えたものは画面のほうで覚える */
  open: boolean
}

export type TaskBoxes = {
  /** 未完了の締め切り。完了にした締め切りも、未完了のタスクが残っていればここに入れる */
  boxes: TaskBoxItem[]
  /** 締め切りを決めていないタスク */
  loose: ApiTask[]
  /** 提出のある、完了した締め切り。出したものを見返せるように残す */
  finished: TaskBoxItem[]
}

/**
 * タスクが無い締め切りは畳んで、手を動かすものを上から順に見つけやすくする
 * ただし、することが残っているもの（未提出のまま過ぎた・修正依頼・自分の確認待ち・全部終えて勧めがある）と
 * 次の締め切りは開いておく。提出する場所やタスクを足す場所が見つからなくならないようにするため
 */
export function arrangeTasks(board: ApiTaskBoard, now: Date): TaskBoxes {
  const open = board.tasks.filter((task) => task.status === 'open')
  // 運営のタスクには、締め切りへの提出が無い
  const submits = !(board.isEvent && board.teamId === null)
  const next = board.deadlines.find(
    (deadline) =>
      deadline.status === 'open' && urgencyOf(new Date(deadline.dueAt), now) !== 'overdue',
  )
  const needsHand = (deadline: ApiTaskDeadline) => {
    if (deadline.status !== 'open' || !submits) return false
    const { submission } = deadline
    if (submission === null) {
      return deadline.allDone || urgencyOf(new Date(deadline.dueAt), now) === 'overdue'
    }
    const { status } = submission.review
    return status === 'changes' || (status === 'pending' && board.me.canReview)
  }
  const items = board.deadlines.map((deadline): TaskBoxItem => {
    const tasks = open.filter((task) => task.deadlineId === deadline.id)
    return {
      deadline,
      tasks,
      open: tasks.length > 0 || deadline.id === next?.id || needsHand(deadline),
    }
  })
  const known = new Set(board.deadlines.map((deadline) => deadline.id))
  const current = (item: TaskBoxItem) => item.deadline.status === 'open' || item.tasks.length > 0
  return {
    boxes: items.filter(current),
    // 取り消した締め切りに付いていたタスクも、ここに出す
    loose: open.filter((task) => task.deadlineId === null || !known.has(task.deadlineId)),
    finished: items.filter((item) => !current(item) && item.deadline.submission !== null),
  }
}
