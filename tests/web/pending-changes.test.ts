import { describe, expect, it } from 'vitest'
import type { ApiEvent, ApiTaskBoard } from '../../src/web/api-types.ts'
import {
  applyBoardChanges,
  applyTeamChanges,
} from '../../src/web/client/projects/pending-changes.ts'

const board = {
  members: [
    { userId: 'a', name: 'あおい', leader: true },
    { userId: 'h', name: 'はると', leader: false },
  ],
  tasks: [
    { id: 1, deadlineId: 7, assigneeId: null, assigneeName: null, status: 'open' },
    { id: 2, deadlineId: 7, assigneeId: 'a', assigneeName: 'あおい', status: 'done' },
    { id: 3, deadlineId: 8, assigneeId: 'a', assigneeName: 'あおい', status: 'open' },
  ],
  deadlines: [
    { id: 7, allDone: false },
    { id: 8, allDone: false },
  ],
} as unknown as ApiTaskBoard

describe('送っている途中の変更（タスク）', () => {
  it('担当は名前も一緒に変え、続けて変えたら後のほうにする', () => {
    const shown = applyBoardChanges(board, [
      { taskId: 1, patch: { assigneeId: 'a' } },
      { taskId: 1, patch: { assigneeId: 'h' } },
      { taskId: 3, patch: { assigneeId: null } },
    ])
    expect(shown.tasks.map((task) => task.assigneeName)).toEqual(['はると', 'あおい', null])
    // 元の内容は変えない。失敗したらここへ戻るため
    expect(board.tasks[0]?.assigneeId).toBeNull()
  })

  it('最後の1件を完了にしたら、その締め切りだけ「全部終わった」にする', () => {
    const shown = applyBoardChanges(board, [{ taskId: 1, patch: { status: 'done' } }])
    expect(shown.deadlines.map((deadline) => deadline.allDone)).toEqual([true, false])
  })

  it('リーダーの星も変わる', () => {
    const shown = applyBoardChanges(board, [{ userId: 'h', leader: true }])
    expect(shown.members.map((member) => member.leader)).toEqual([true, true])
  })
})

describe('送っている途中の変更（チーム分け）', () => {
  const event = {
    participants: [
      { userId: 'a', name: 'あおい', teamId: 1 },
      { userId: 'h', name: 'はると', teamId: null },
    ],
    teams: [
      { id: 1, members: [{ userId: 'a', name: 'あおい', leader: true }] },
      { id: 2, members: [] },
    ],
  } as unknown as ApiEvent
  const names = (shown: ApiEvent) =>
    shown.teams.map((team) => team.members.map((member) => [member.name, member.leader]))

  it('決まっていない人をチームに入れ、別のチームへ移し、外す', () => {
    const joined = applyTeamChanges(event, [{ userId: 'h', teamId: 1 }])
    expect(names(joined)).toEqual([
      [
        ['あおい', true],
        ['はると', false],
      ],
      [],
    ])
    expect(joined.participants?.[1]?.teamId).toBe(1)
    // 移ったら、前のチームのリーダーではなくなる
    expect(names(applyTeamChanges(event, [{ userId: 'a', teamId: 2 }]))).toEqual([
      [],
      [['あおい', false]],
    ])
    expect(names(applyTeamChanges(event, [{ userId: 'a', teamId: null }]))).toEqual([[], []])
  })

  it('リーダーを変えても、並びは変えない', () => {
    const shown = applyTeamChanges(event, [
      { userId: 'h', teamId: 1 },
      { userId: 'a', teamId: 1, leader: false },
    ])
    expect(names(shown)[0]).toEqual([
      ['あおい', false],
      ['はると', false],
    ])
  })
})
