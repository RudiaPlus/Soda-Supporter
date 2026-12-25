// ポモドーロタイマーの計算。Discord と Web が同じ残り時間・回数を出すよう、区切りの計算はすべてここで行う
// Discord にも DB にも依存しない

const MINUTE = 60_000

export const POMODORO_DEFAULTS = { workMinutes: 25, breakMinutes: 5 } as const
export const WORK_MINUTES_RANGE = { min: 1, max: 120 } as const
export const BREAK_MINUTES_RANGE = { min: 1, max: 60 } as const

export const pomodoroPhases = ['work', 'break'] as const
export type PomodoroPhase = (typeof pomodoroPhases)[number]

export const pomodoroStatuses = ['running', 'paused', 'stopped'] as const
export type PomodoroStatus = (typeof pomodoroStatuses)[number]

export type PomodoroLengths = { workMinutes: number; breakMinutes: number }

export type PomodoroState = PomodoroLengths & {
  phase: PomodoroPhase
  // 何回目の作業か。休憩はその前の作業と同じ回に数える
  round: number
  status: PomodoroStatus
  // 動いているときだけ持つ。止めている間は時刻ではなく残りの長さを持つ
  phaseEndsAt: Date | null
  pausedRemainingMs: number | null
}

export const pomodoroActions = ['start', 'pause', 'resume', 'skip', 'stop'] as const
export type PomodoroAction = (typeof pomodoroActions)[number]

export function phaseLengthMs(lengths: PomodoroLengths, phase: PomodoroPhase): number {
  return (phase === 'work' ? lengths.workMinutes : lengths.breakMinutes) * MINUTE
}

/** 範囲の外や小数は、範囲の中の整数に直す。入力の欄とコマンドの両方から来るため */
export function clampLengths(lengths: Partial<PomodoroLengths>): PomodoroLengths {
  const clamp = (
    value: number | undefined,
    fallback: number,
    range: { min: number; max: number },
  ) =>
    value === undefined || !Number.isFinite(value)
      ? fallback
      : Math.min(range.max, Math.max(range.min, Math.round(value)))
  return {
    workMinutes: clamp(lengths.workMinutes, POMODORO_DEFAULTS.workMinutes, WORK_MINUTES_RANGE),
    breakMinutes: clamp(lengths.breakMinutes, POMODORO_DEFAULTS.breakMinutes, BREAK_MINUTES_RANGE),
  }
}

export function startTimer(lengths: PomodoroLengths, now: Date): PomodoroState {
  const clamped = clampLengths(lengths)
  return {
    ...clamped,
    phase: 'work',
    round: 1,
    status: 'running',
    phaseEndsAt: new Date(now.getTime() + phaseLengthMs(clamped, 'work')),
    pausedRemainingMs: null,
  }
}

export function remainingMs(state: PomodoroState, now: Date): number {
  if (state.status === 'paused') return state.pausedRemainingMs ?? 0
  if (state.status === 'stopped' || !state.phaseEndsAt) return 0
  return Math.max(0, state.phaseEndsAt.getTime() - now.getTime())
}

export function pauseTimer(state: PomodoroState, now: Date): PomodoroState {
  if (state.status !== 'running') return state
  return {
    ...state,
    status: 'paused',
    phaseEndsAt: null,
    pausedRemainingMs: remainingMs(state, now),
  }
}

export function resumeTimer(state: PomodoroState, now: Date): PomodoroState {
  if (state.status !== 'paused') return state
  return {
    ...state,
    status: 'running',
    phaseEndsAt: new Date(now.getTime() + (state.pausedRemainingMs ?? 0)),
    pausedRemainingMs: null,
  }
}

function nextPhase(state: PomodoroState): Pick<PomodoroState, 'phase' | 'round'> {
  return state.phase === 'work'
    ? { phase: 'break', round: state.round }
    : { phase: 'work', round: state.round + 1 }
}

/** 次の区切りへ飛ばす。止めている間に押したら、次の区切りの頭で止めたままにする */
export function skipTimer(state: PomodoroState, now: Date): PomodoroState {
  if (state.status === 'stopped') return state
  const next = { ...state, ...nextPhase(state) }
  const length = phaseLengthMs(state, next.phase)
  return state.status === 'paused'
    ? { ...next, pausedRemainingMs: length }
    : { ...next, phaseEndsAt: new Date(now.getTime() + length) }
}

export function stopTimer(state: PomodoroState): PomodoroState {
  return { ...state, status: 'stopped', phaseEndsAt: null, pausedRemainingMs: null }
}

/**
 * 区切りの時刻を過ぎていたら、今いる区切りまで進める
 * 次の区切りは「前の区切りの終わり + 長さ」にする。通知が数秒遅れても、時刻がずれていかないようにするため
 * Bot が止まっていて何回分も過ぎていたら、通知は1回にして今の区切りへ一度に進める
 */
export function advanceTimer(state: PomodoroState, now: Date): PomodoroState {
  if (state.status !== 'running' || !state.phaseEndsAt) return state
  let end = state.phaseEndsAt.getTime()
  if (end > now.getTime()) return state

  // 1周（作業 + 休憩）まるごと過ぎた分は、回数だけ足して飛ばす
  const cycle = phaseLengthMs(state, 'work') + phaseLengthMs(state, 'break')
  const cycles = Math.floor((now.getTime() - end) / cycle)
  let current: PomodoroState = { ...state, round: state.round + cycles }
  end += cycles * cycle

  while (end <= now.getTime()) {
    current = { ...current, ...nextPhase(current) }
    end += phaseLengthMs(current, current.phase)
  }
  return { ...current, phaseEndsAt: new Date(end) }
}

export function applyAction(
  state: PomodoroState | null,
  action: PomodoroAction,
  now: Date,
  lengths?: Partial<PomodoroLengths>,
): PomodoroState | null {
  // 長さを指定しなければ前回の長さで始める
  if (action === 'start') {
    return startTimer(
      clampLengths({
        workMinutes: lengths?.workMinutes ?? state?.workMinutes,
        breakMinutes: lengths?.breakMinutes ?? state?.breakMinutes,
      }),
      now,
    )
  }
  if (!state) return null
  // 区切りを過ぎたままの状態に操作しないよう、先に今の区切りへ進める
  const current = advanceTimer(state, now)
  switch (action) {
    case 'pause':
      return pauseTimer(current, now)
    case 'resume':
      return resumeTimer(current, now)
    case 'skip':
      return skipTimer(current, now)
    case 'stop':
      return stopTimer(current)
  }
}
