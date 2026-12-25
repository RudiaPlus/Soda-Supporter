import { allTasksDone } from '../../../core/tasks.ts'
import type { ApiEvent, ApiTask, ApiTaskBoard } from '../../api-types.ts'

// 送っている途中の変更を、返事を待たずに画面へ反映する（use-pending.ts）
// 返事が来たらサーバーの内容に置き換わるので、ここでは見えるところだけを合わせる

export type BoardChange =
  | { taskId: number; patch: { assigneeId?: string | null; status?: ApiTask['status'] } }
  | { userId: string; leader: boolean }

export function applyBoardChanges(
  board: ApiTaskBoard,
  changes: readonly BoardChange[],
): ApiTaskBoard {
  return changes.reduce(applyBoardChange, board)
}

function applyBoardChange(board: ApiTaskBoard, change: BoardChange): ApiTaskBoard {
  if ('userId' in change) {
    return {
      ...board,
      members: board.members.map((member) =>
        member.userId === change.userId ? { ...member, leader: change.leader } : member,
      ),
    }
  }
  const { taskId, patch } = change
  const tasks = board.tasks.map((task): ApiTask => {
    if (task.id !== taskId) return task
    if (patch.assigneeId === undefined) return { ...task, ...patch }
    const assignee = board.members.find((member) => member.userId === patch.assigneeId)
    return { ...task, ...patch, assigneeName: assignee?.name ?? null }
  })
  const changed = tasks.find((task) => task.id === taskId)
  if (patch.status === undefined || !changed) return { ...board, tasks }
  // 最後の1件を終えたら、その場で勧めを出す。返事まで待つと、空になった箱が一度畳まれてまた開く
  const deadlines = board.deadlines.map((deadline) => {
    if (deadline.id !== changed.deadlineId) return deadline
    const own = tasks.filter((task) => task.deadlineId === deadline.id)
    return { ...deadline, allDone: allTasksDone(own) }
  })
  return { ...board, tasks, deadlines }
}

/** 参加者を入れるチーム（null は決まっていない人）と、リーダーかどうか */
export type TeamChange = { userId: string; teamId: number | null; leader?: boolean }

export function applyTeamChanges(event: ApiEvent, changes: readonly TeamChange[]): ApiEvent {
  return changes.reduce(applyTeamChange, event)
}

function applyTeamChange(event: ApiEvent, { userId, teamId, leader }: TeamChange): ApiEvent {
  const name = event.participants?.find((person) => person.userId === userId)?.name
  if (name === undefined) return event
  return {
    ...event,
    participants:
      event.participants?.map((person) =>
        person.userId === userId ? { ...person, teamId } : person,
      ) ?? null,
    teams: event.teams.map((team) => {
      if (team.id !== teamId) {
        return { ...team, members: team.members.filter((member) => member.userId !== userId) }
      }
      const members = team.members.some((member) => member.userId === userId)
        ? team.members.map((member) =>
            member.userId === userId ? { ...member, leader: leader ?? member.leader } : member,
          )
        : [...team.members, { userId, name, leader: leader ?? false }]
      return { ...team, members }
    }),
  }
}
