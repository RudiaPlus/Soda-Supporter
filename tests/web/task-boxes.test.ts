import { describe, expect, it } from 'vitest'
import type { ApiTask, ApiTaskBoard, ApiTaskDeadline } from '../../src/web/api-types.ts'
import { arrangeTasks } from '../../src/web/client/projects/task-boxes.ts'
import { TEST_NOW } from '../helpers/context.ts'

const days = (n: number) => new Date(TEST_NOW.getTime() + n * 86_400_000).toISOString()

const submission = (status: 'pending' | 'approved' | 'changes') =>
  ({ review: { status } }) as ApiTaskDeadline['submission']

const deadline = (
  id: number,
  due: number,
  rest: Partial<ApiTaskDeadline> = {},
): ApiTaskDeadline => ({
  id,
  title: `締め切り${id}`,
  description: null,
  dueAt: days(due),
  status: 'open',
  allDone: false,
  submission: null,
  ...rest,
})

const task = (id: number, deadlineId: number | null, status: ApiTask['status'] = 'open') =>
  ({ id, deadlineId, status }) as ApiTask

const board = (
  deadlines: ApiTaskDeadline[],
  tasks: ApiTask[] = [],
  { canReview = false, organizers = false } = {},
) =>
  ({
    deadlines,
    tasks,
    isEvent: true,
    teamId: organizers ? null : 1,
    me: { canReview },
  }) as unknown as ApiTaskBoard

/** 開いておく箱の ID */
const opened = (input: ApiTaskBoard) =>
  arrangeTasks(input, TEST_NOW)
    .boxes.filter((box) => box.open)
    .map((box) => box.deadline.id)

describe('タスクの箱の分け方', () => {
  it('未完了のタスクだけを、付いている締め切りの箱に入れる', () => {
    const { boxes, loose } = arrangeTasks(
      board(
        [deadline(1, 1), deadline(2, 5)],
        [task(1, 1), task(2, 1, 'done'), task(3, 2, 'cancelled'), task(4, null), task(5, 99)],
      ),
      TEST_NOW,
    )
    expect(boxes.map((box) => box.tasks.map((row) => row.id))).toEqual([[1], []])
    // 取り消した締め切り（99）に付いていたものも、消えずに残る
    expect(loose.map((row) => row.id)).toEqual([4, 5])
  })

  it('開いておくのは、タスクのあるものと次の締め切り。先の空のものは畳む', () => {
    expect(opened(board([deadline(1, 1), deadline(2, 5), deadline(3, 9)], [task(1, 3)]))).toEqual([
      1, 3,
    ])
  })

  it('タスクが無くても、することが残っていれば開いておく', () => {
    const past = [
      deadline(1, -4),
      deadline(2, -3, { submission: submission('changes') }),
      deadline(3, -2, { submission: submission('pending') }),
      deadline(4, -1, { submission: submission('approved') }),
      deadline(5, 1),
      deadline(6, 9, { allDone: true }),
    ]
    expect(opened(board(past))).toEqual([1, 2, 5, 6])
    // 確認待ちは、確認する人にだけ開いておく
    expect(opened(board(past, [], { canReview: true }))).toEqual([1, 2, 3, 5, 6])
    // 運営のタスクには提出が無い
    expect(opened(board(past, [], { organizers: true }))).toEqual([5])
  })

  it('完了した締め切りは、提出があれば下に分ける。未完了のタスクが残っていれば上に残す', () => {
    const { boxes, finished } = arrangeTasks(
      board(
        [
          deadline(1, -9, { status: 'done' }),
          deadline(2, -8, { status: 'done', submission: submission('approved') }),
          deadline(3, -7, { status: 'done' }),
        ],
        [task(1, 3)],
      ),
      TEST_NOW,
    )
    expect(boxes.map((box) => box.deadline.id)).toEqual([3])
    expect(finished.map((box) => [box.deadline.id, box.open])).toEqual([[2, false]])
  })
})
