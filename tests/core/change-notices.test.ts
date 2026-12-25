import { describe, expect, it } from 'vitest'
import {
  type DeadlineSnapshot,
  deadlineChanges,
  noticeDue,
  projectChanges,
  type TaskSnapshot,
  taskChange,
} from '../../src/core/change-notices.ts'

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 1) + minutes * 60_000)

describe('noticeDue', () => {
  const row = (first: number, last: number) => ({ createdAt: at(first), updatedAt: at(last) })

  it('操作が2分止まるまで待つ', () => {
    expect(noticeDue([row(0, 0), row(1, 1)], at(2.9))).toBe(false)
    expect(noticeDue([row(0, 0), row(1, 1)], at(3))).toBe(true)
    expect(noticeDue([], at(3))).toBe(false)
  })

  it('操作が続いていても、最初の変更から10分で送る', () => {
    expect(noticeDue([row(0, 9)], at(9.9))).toBe(false)
    expect(noticeDue([row(0, 9.5)], at(10))).toBe(true)
  })
})

describe('deadlineChanges', () => {
  const base: DeadlineSnapshot = { title: 'α', description: null, dueAt: 100, status: 'open' }

  it('追加したものを1つだけ知らせ、すぐ取り消した・完了にしたものは知らせない', () => {
    expect(deadlineChanges(null, base)).toEqual([{ kind: 'added' }])
    expect(deadlineChanges(null, { ...base, status: 'cancelled' })).toEqual([])
    expect(deadlineChanges(null, { ...base, status: 'done' })).toEqual([])
  })

  it('元に戻したものは知らせない', () => {
    expect(deadlineChanges(base, { ...base })).toEqual([])
    const done: DeadlineSnapshot = { ...base, status: 'done' }
    expect(deadlineChanges(done, { ...done })).toEqual([])
  })

  it('名前・日時・説明の変更を、前の値と一緒に返す', () => {
    expect(
      deadlineChanges(base, { ...base, title: 'β', dueAt: 200, description: '実行ファイル' }),
    ).toEqual([{ kind: 'renamed', from: 'α' }, { kind: 'moved', from: 100 }, { kind: 'described' }])
  })

  it('完了・取り消し・未完了に戻したことを返す', () => {
    // 日時を直してから取り消したら、取り消しだけでよい
    expect(deadlineChanges(base, { ...base, dueAt: 200, status: 'cancelled' })).toEqual([
      { kind: 'cancelled' },
    ])
    expect(deadlineChanges(base, { ...base, status: 'done' })).toEqual([{ kind: 'done' }])
    expect(deadlineChanges({ ...base, status: 'done' }, base)).toEqual([{ kind: 'reopened' }])
  })
})

describe('taskChange', () => {
  const task = (assigneeId: string | null, status: TaskSnapshot['status'] = 'open') => ({
    assigneeId,
    status,
  })

  it.each([
    ['ほかの人に割り当てた', task(null), task('b'), 'a', { kind: 'assigned', from: null, to: 'b' }],
    ['担当を付けて作った', null, task('b'), 'a', { kind: 'assigned', from: null, to: 'b' }],
    ['担当を替えた', task('b'), task('c'), 'a', { kind: 'assigned', from: 'b', to: 'c' }],
    ['人の担当を引き取った', task('b'), task('a'), 'a', { kind: 'assigned', from: 'b', to: 'a' }],
    ['担当を外した', task('b'), task(null), 'a', { kind: 'unassigned', from: 'b' }],
    ['取り消した', task('b'), task('b', 'cancelled'), 'a', { kind: 'cancelled', from: 'b' }],
    [
      '取り消しを戻した',
      task('b', 'cancelled'),
      task('b'),
      'a',
      { kind: 'assigned', from: null, to: 'b' },
    ],
  ] as const)('%s: 知らせる', (_name, before, after, by, expected) => {
    expect(taskChange(before, after, by)).toEqual(expected)
  })

  it.each([
    ['自分の担当にした', task(null), task('a'), 'a'],
    ['自分の担当を外した', task('a'), task(null), 'a'],
    ['自分の担当を取り消した', task('a'), task('a', 'cancelled'), 'a'],
    ['担当のいないタスクを取り消した', task(null), task(null, 'cancelled'), 'a'],
    ['替えてから元に戻した', task('b'), task('b'), 'a'],
    ['割り当てたあと、もう完了した', task(null), task('b', 'done'), 'a'],
    ['担当を付けずに作った', null, task(null), 'a'],
  ] as const)('%s: 知らせない', (_name, before, after, by) => {
    expect(taskChange(before, after, by)).toBeUndefined()
  })
})

describe('projectChanges', () => {
  const base = { name: 'ゲーム', status: 'active', channelId: '1' } as const
  it('名前の変更・終了・再開を返し、終了を取り消したら何も返さない', () => {
    expect(projectChanges(base, { ...base, name: 'RPG', status: 'ended' })).toEqual([
      { kind: 'renamed', from: 'ゲーム' },
      { kind: 'ended' },
    ])
    expect(projectChanges({ ...base, status: 'ended' }, base)).toEqual([{ kind: 'reopened' }])
    expect(projectChanges(base, { ...base, channelId: '2' })).toEqual([])
  })
})
