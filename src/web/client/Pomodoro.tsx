import { Pause, Play, SkipForward, Square } from 'lucide-react'
import type { ReactNode } from 'react'
import { locale, useT } from './i18n.ts'
import { type PomodoroState, usePomodoro, useRemaining } from './PomodoroProvider.tsx'
import { formatClock } from './pomodoro-gauge.ts'
import { Tomato } from './Tomato.tsx'
import { FullScreen, Tooltip } from './ui/index.ts'

// ポモドーロタイマー。Discord の /ポモドーロ と同じタイマーで、どちらから操作しても同じものが動く
// ホームの項目・動いている間の小さなタイマー・集中の画面の3つの形で出す

function TimerTomato({ still = false }: { still?: boolean }) {
  const { data, status } = usePomodoro()
  const left = useRemaining()
  const phase = data?.phase ?? 'work'
  const total = data ? (phase === 'work' ? data.workMinutes : data.breakMinutes) * 60_000 : 1
  const stopped = status === 'stopped'
  return (
    <Tomato
      phase={phase}
      status={status}
      remainingMs={stopped ? total : left}
      totalMs={total}
      still={still}
    />
  )
}

const Clock = () => <span className="pomodoro-clock">{formatClock(useRemaining())}</span>

/** 始める・一時停止・再開のうち、いま押せる1つ */
function mainAction({ status, lengths, act }: PomodoroState) {
  if (status === 'stopped')
    return {
      Icon: Play,
      label: 'web:pomodoro.start' as const,
      run: () => act({ action: 'start', ...lengths, locale }),
    }
  if (status === 'paused')
    return { Icon: Play, label: 'pomodoro:resume' as const, run: () => act({ action: 'resume' }) }
  return { Icon: Pause, label: 'pomodoro:pause' as const, run: () => act({ action: 'pause' }) }
}

function MainButton({ iconOnly = false }: { iconOnly?: boolean }) {
  const t = useT()
  const state = usePomodoro()
  const { Icon, label, run } = mainAction(state)
  if (iconOnly) {
    return (
      <Tooltip text={t(label)}>
        <button
          type="button"
          className="icon-button quiet"
          aria-label={t(label)}
          disabled={state.busy}
          onClick={run}
        >
          <Icon size={18} aria-hidden="true" />
        </button>
      </Tooltip>
    )
  }
  return (
    <button type="button" className="button primary" disabled={state.busy} onClick={run}>
      <Icon size={16} aria-hidden="true" />
      {t(label)}
    </button>
  )
}

/** 押すと集中の画面が開く、小さなトマトと残り時間 */
function OpenFocus({ onOpen, children }: { onOpen: () => void; children: ReactNode }) {
  const t = useT()
  return (
    <Tooltip text={t('web:pomodoro.open')}>
      <button
        type="button"
        className="pomodoro-open"
        aria-label={t('web:pomodoro.open')}
        onClick={onOpen}
      >
        <TimerTomato still />
        <span className="pomodoro-open-text">
          <span className="pomodoro-phase">{children}</span>
          <Clock />
        </span>
      </button>
    </Tooltip>
  )
}

/** 「作業中」「休憩中」「一時停止中」「停止中」 */
function useShortStatus(): string {
  const t = useT()
  const { data, status } = usePomodoro()
  if (status === 'stopped') return t('web:pomodoro.stopped')
  if (status === 'paused') return t('web:pomodoro.pausedShort')
  return t('web:pomodoro.runningShort', { phase: t(`pomodoro:phase.${data?.phase ?? 'work'}`) })
}

/** ホームの項目 */
export function PomodoroCard({ onOpen }: { onOpen: () => void }) {
  const t = useT()
  const { loaded, failed } = usePomodoro()
  const status = useShortStatus()
  return (
    <section className="home-card" aria-labelledby="home-pomodoro">
      <h2 id="home-pomodoro" className="home-card-head">
        {t('web:pomodoro.title')}
      </h2>
      {loaded ? (
        <div className="pomodoro-card">
          <OpenFocus onOpen={onOpen}>{status}</OpenFocus>
          <MainButton />
        </div>
      ) : (
        <p className="note">{t(failed ? 'web:pomodoro.loadFailed' : 'web:loading')}</p>
      )}
      {loaded && failed && <p className="status error">{t('web:offline.short')}</p>}
    </section>
  )
}

/** 動いている間、どのページでも画面の端に出す小さなタイマー */
export function MiniTimer({ onOpen }: { onOpen: () => void }) {
  const t = useT()
  const status = useShortStatus()
  return (
    <section className="mini-timer" aria-label={t('web:pomodoro.title')}>
      <OpenFocus onOpen={onOpen}>{status}</OpenFocus>
      <MainButton iconOnly />
    </section>
  )
}

/** 集中の画面。大きなトマトと、長さ・音・次へ進む・停止 */
export function PomodoroFocus({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  return (
    <FullScreen open={open} label={t('web:pomodoro.title')} onClose={onClose}>
      <FocusBody />
    </FullScreen>
  )
}

function FocusBody() {
  const t = useT()
  const state = usePomodoro()
  const { data, status, loaded, failed, busy, lengths, setLengths, act } = state
  if (!loaded) {
    return (
      <div className="pomodoro">
        <p className={failed ? 'status error' : 'note'}>
          {t(failed ? 'web:pomodoro.loadFailed' : 'web:loading')}
        </p>
      </div>
    )
  }
  const phase = data?.phase ?? 'work'
  const minutes = (key: keyof typeof lengths, max: number) => (
    <label>
      {t(key === 'workMinutes' ? 'pomodoro:phase.work' : 'pomodoro:phase.break')}
      <input
        type="number"
        min={1}
        max={max}
        value={lengths[key]}
        onChange={(e) => setLengths({ ...lengths, [key]: Number(e.target.value) })}
      />
      {t('web:pomodoro.minutes')}
    </label>
  )
  return (
    <div className="pomodoro">
      <div className="pomodoro-face">
        <TimerTomato />
        <div className="pomodoro-readout" role="timer" aria-live="off">
          <span className="pomodoro-phase">
            {status === 'stopped'
              ? t('web:pomodoro.stopped')
              : t(status === 'paused' ? 'web:pomodoro.paused' : 'web:pomodoro.running', {
                  phase: t(`pomodoro:phase.${phase}`),
                  round: data?.round,
                })}
          </span>
          <Clock />
        </div>
      </div>

      {status === 'stopped' ? (
        <div className="pomodoro-setup">
          {minutes('workMinutes', 120)}
          {minutes('breakMinutes', 60)}
          <MainButton />
        </div>
      ) : (
        <div className="pomodoro-actions">
          <MainButton />
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => act({ action: 'skip' })}
          >
            <SkipForward size={16} aria-hidden="true" />
            {phase === 'work' ? t('pomodoro:skipToBreak') : t('pomodoro:skipToWork')}
          </button>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => act({ action: 'stop' })}
          >
            <Square size={16} aria-hidden="true" />
            {t('pomodoro:stop')}
          </button>
        </div>
      )}

      <label className="pomodoro-sound">
        <input
          type="checkbox"
          checked={state.sound}
          onChange={(e) => state.toggleSound(e.target.checked)}
        />
        {t('web:pomodoro.sound')}
      </label>
      {data?.dmFailed && <p className="status error">{t('dmFailed')}</p>}
      {failed && <p className="status error">{t('web:offline.short')}</p>}
    </div>
  )
}
