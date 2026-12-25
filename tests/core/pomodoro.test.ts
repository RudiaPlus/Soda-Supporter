import { describe, expect, it } from 'vitest'
import {
  advanceTimer,
  applyAction,
  clampLengths,
  pauseTimer,
  remainingMs,
  resumeTimer,
  skipTimer,
  startTimer,
  stopTimer,
} from '../../src/core/pomodoro.ts'

const MINUTE = 60_000
const T0 = new Date('2026-11-30T03:00:00Z')
const at = (minutes: number) => new Date(T0.getTime() + minutes * MINUTE)

describe('startTimer', () => {
  it('作業から1回目で始まる', () => {
    const state = startTimer({ workMinutes: 25, breakMinutes: 5 }, T0)
    expect(state).toMatchObject({ phase: 'work', round: 1, status: 'running' })
    expect(state.phaseEndsAt).toEqual(at(25))
  })

  it('長さは範囲の中の整数に直す', () => {
    expect(clampLengths({ workMinutes: 0, breakMinutes: 999 })).toEqual({
      workMinutes: 1,
      breakMinutes: 60,
    })
    expect(clampLengths({ workMinutes: 24.6 })).toEqual({ workMinutes: 25, breakMinutes: 5 })
  })
})

describe('advanceTimer', () => {
  const started = startTimer({ workMinutes: 25, breakMinutes: 5 }, T0)

  it('区切りの前なら何も変えない', () => {
    expect(advanceTimer(started, at(24))).toBe(started)
  })

  it('作業 → 休憩 → 次の回の作業、と進む', () => {
    const rest = advanceTimer(started, at(25))
    expect(rest).toMatchObject({ phase: 'break', round: 1 })
    expect(rest.phaseEndsAt).toEqual(at(30))
    const work = advanceTimer(rest, at(30))
    expect(work).toMatchObject({ phase: 'work', round: 2 })
    expect(work.phaseEndsAt).toEqual(at(55))
  })

  it('通知が遅れても、次の区切りは前の区切りの終わりから数える', () => {
    expect(advanceTimer(started, at(25.2)).phaseEndsAt).toEqual(at(30))
  })

  it('Bot が止まっていた間に何周も過ぎたら、今の区切りまで一度に進める', () => {
    // 3周（90分）と少し過ぎたあと: 4回目の作業の途中
    const late = advanceTimer(started, at(25 + 90 + 3))
    expect(late).toMatchObject({ phase: 'break', round: 4 })
    expect(late.phaseEndsAt).toEqual(at(120))
  })

  it('止めているときは進めない', () => {
    const paused = pauseTimer(started, at(10))
    expect(advanceTimer(paused, at(100))).toBe(paused)
  })
})

describe('一時停止と再開', () => {
  it('止めている間は残りが減らず、再開するとそこから数える', () => {
    const paused = pauseTimer(startTimer({ workMinutes: 25, breakMinutes: 5 }, T0), at(10))
    expect(remainingMs(paused, at(40))).toBe(15 * MINUTE)
    const resumed = resumeTimer(paused, at(40))
    expect(resumed.status).toBe('running')
    expect(resumed.phaseEndsAt).toEqual(at(55))
  })
})

describe('skipTimer', () => {
  it('次の区切りの頭から始める', () => {
    const skipped = skipTimer(startTimer({ workMinutes: 25, breakMinutes: 5 }, T0), at(3))
    expect(skipped).toMatchObject({ phase: 'break', round: 1 })
    expect(skipped.phaseEndsAt).toEqual(at(8))
  })

  it('止めている間なら、次の区切りの頭で止めたまま', () => {
    const paused = pauseTimer(startTimer({ workMinutes: 25, breakMinutes: 5 }, T0), at(3))
    const skipped = skipTimer(paused, at(4))
    expect(skipped).toMatchObject({ phase: 'break', status: 'paused' })
    expect(remainingMs(skipped, at(9))).toBe(5 * MINUTE)
  })
})

describe('applyAction', () => {
  it('長さを指定せずに始めると、前回の長さを使う', () => {
    const before = stopTimer(startTimer({ workMinutes: 50, breakMinutes: 10 }, T0))
    expect(applyAction(before, 'start', at(60))).toMatchObject({
      workMinutes: 50,
      breakMinutes: 10,
      status: 'running',
    })
  })

  it('初めてなら 25分・5分', () => {
    expect(applyAction(null, 'start', T0)).toMatchObject({ workMinutes: 25, breakMinutes: 5 })
  })

  it('区切りを過ぎたまま止めたら、今の区切りの残りで止まる', () => {
    const started = startTimer({ workMinutes: 25, breakMinutes: 5 }, T0)
    const paused = applyAction(started, 'pause', at(27))
    expect(paused).toMatchObject({
      phase: 'break',
      status: 'paused',
      pausedRemainingMs: 3 * MINUTE,
    })
  })

  it('タイマーが無いときは、始める以外の操作をしない', () => {
    expect(applyAction(null, 'pause', T0)).toBeNull()
  })

  it('止めると残りは0', () => {
    const stopped = applyAction(startTimer({ workMinutes: 25, breakMinutes: 5 }, T0), 'stop', at(1))
    expect(stopped && remainingMs(stopped, at(1))).toBe(0)
  })
})
