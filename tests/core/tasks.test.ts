import { describe, expect, it } from 'vitest'
import {
  allTasksDone,
  canAssignTask,
  canCompleteTask,
  canCreateTask,
  canEditTask,
  canSubmit,
  parseSubmissionUrl,
  parseTaskTitle,
  remainingByDay,
  type TaskActor,
} from '../../src/core/tasks.ts'

const actor = (over: Partial<TaskActor>): TaskActor => ({
  userId: 'me',
  member: false,
  leader: false,
  organizer: false,
  ...over,
})
const member = actor({ member: true })
const leader = actor({ member: true, leader: true })
const organizer = actor({ organizer: true })
const outsider = actor({})

describe('タスクの権限', () => {
  const mine = { createdBy: 'me', assigneeId: 'me', status: 'open' }
  const others = { createdBy: 'x', assigneeId: 'x', status: 'open' }
  const free = { createdBy: 'x', assigneeId: null, status: 'open' }

  it('作れるのはメンバーと運営', () => {
    expect([member, leader, organizer, outsider].map(canCreateTask)).toEqual([
      true,
      true,
      true,
      false,
    ])
  })
  it('割り当てられるのはリーダーと運営', () => {
    expect([member, leader, organizer, outsider].map(canAssignTask)).toEqual([
      false,
      true,
      true,
      false,
    ])
  })
  it('完了にできるのは担当・リーダー・運営。未割り当てならメンバーも', () => {
    expect(canCompleteTask(member, mine)).toBe(true)
    expect(canCompleteTask(member, others)).toBe(false)
    expect(canCompleteTask(member, free)).toBe(true)
    expect(canCompleteTask(outsider, free)).toBe(false)
    expect(canCompleteTask(leader, others)).toBe(true)
    expect(canCompleteTask(organizer, others)).toBe(true)
  })
  it('変えられるのは作った人・リーダー・運営', () => {
    expect(canEditTask(member, mine)).toBe(true)
    expect(canEditTask(member, others)).toBe(false)
    expect(canEditTask(leader, others)).toBe(true)
    expect(canEditTask(organizer, others)).toBe(true)
  })
  it('提出はメンバーだけ。運営は見るだけ', () => {
    expect([member, leader, organizer, outsider].map(canSubmit)).toEqual([true, true, false, false])
  })
})

describe('入力の読み取り', () => {
  it('提出のリンクは https だけ', () => {
    expect(parseSubmissionUrl(' https://drive.google.com/x ')).toBe('https://drive.google.com/x')
    expect(parseSubmissionUrl('http://example.com')).toBeUndefined()
    expect(parseSubmissionUrl('javascript:alert(1)')).toBeUndefined()
    expect(parseSubmissionUrl('')).toBeUndefined()
    expect(parseSubmissionUrl(`https://a.com/${'x'.repeat(500)}`)).toBeUndefined()
  })
  it('題名は空と100字超えを断る', () => {
    expect(parseTaskTitle('  絵を描く ')).toBe('絵を描く')
    expect(parseTaskTitle('   ')).toBeUndefined()
    expect(parseTaskTitle('あ'.repeat(101))).toBeUndefined()
  })
})

describe('残りの推移', () => {
  const at = (text: string) => new Date(text)
  const now = at('2026-12-03T12:00:00Z')
  const span = (created: string, closed: string | null, status: string) => ({
    createdAt: at(created),
    closedAt: closed ? at(closed) : null,
    status,
  })

  it('タスクが無ければ点も無い', () => {
    expect(remainingByDay([], now, 'UTC')).toEqual([])
  })
  it('日の終わりに残っていた数。同じ日に作って終えたものは数えない', () => {
    const points = remainingByDay(
      [
        span('2026-12-01T01:00:00Z', null, 'open'),
        span('2026-12-01T02:00:00Z', '2026-12-02T09:00:00Z', 'done'),
        span('2026-12-02T03:00:00Z', '2026-12-02T04:00:00Z', 'done'),
        span('2026-12-02T03:00:00Z', '2026-12-03T04:00:00Z', 'cancelled'),
      ],
      now,
      'UTC',
    )
    expect(points).toEqual([
      { day: '2026-12-01', remaining: 2 },
      { day: '2026-12-02', remaining: 2 },
      { day: '2026-12-03', remaining: 1 },
    ])
  })
  it('日はタイムゾーンの暦で区切る', () => {
    const points = remainingByDay([span('2026-12-02T16:00:00Z', null, 'open')], now, 'Asia/Tokyo')
    expect(points).toEqual([{ day: '2026-12-03', remaining: 1 }])
  })
})

describe('締め切りのタスクが全部終わったか', () => {
  it('取り消しは数えず、1つも無ければ終わっていない', () => {
    expect(allTasksDone([])).toBe(false)
    expect(allTasksDone([{ status: 'cancelled' }])).toBe(false)
    expect(allTasksDone([{ status: 'done' }, { status: 'cancelled' }])).toBe(true)
    expect(allTasksDone([{ status: 'done' }, { status: 'open' }])).toBe(false)
  })
})
