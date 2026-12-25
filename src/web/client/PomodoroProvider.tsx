import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import type { T } from '../../i18n/index.ts'
import type { ApiPomodoro, PomodoroUpdate } from '../api-types.ts'
import { api } from './api.ts'
import { useT } from './i18n.ts'
import { playSound, ringPhase, stopSound, unlockSound } from './phase-sound.ts'
import { phaseNotice } from './pomodoro-gauge.ts'

// ポモドーロの状態。ホーム・小さなタイマー・集中の画面が同じものを見る（docs/features/pomodoro.md）
// どのページにいても区切りの合図を出せるよう、画面の外枠で1つだけ持つ

// 音のスイッチ。教室や電車でいきなり鳴らないよう、はじめはオフ
const SOUND_KEY = 'soda:pomodoro-sound'
// ブラウザ通知のスイッチ。許可を聞くのはオンにしたときだけなので、はじめはオフ
const NOTIFY_KEY = 'soda:pomodoro-notify'
// Discord のボタンで操作したときも画面に届くよう、ときどき取り直す
const REFRESH_MS = 30_000
const DEFAULT_LENGTHS = { workMinutes: 25, breakMinutes: 5 }

let notifiable: boolean | undefined

/**
 * 画面から通知を出せるか。スマホのブラウザの多くは、Notification があっても作るとエラーになる
 * 作ってみるしか見分け方が無い。許可の前なら、作っても何も表示されない
 */
export function canNotify(): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false
  // 許可のあとに試すと本当に表示されるので、出すときの notifyPhase に任せる
  if (Notification.permission === 'granted') return notifiable ?? true
  if (notifiable === undefined) {
    try {
      new Notification('')
      notifiable = true
    } catch {
      notifiable = false
    }
  }
  return notifiable
}

type Snapshot = { data: ApiPomodoro; at: number }
type Lengths = { workMinutes: number; breakMinutes: number }

/** スイッチの状態をこのブラウザに覚えさせる。覚えられないとき（プライベートなど）は既定の値 */
function readSetting(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key)
    return value === null ? fallback : value === 'on'
  } catch {
    return fallback
  }
}

function writeSetting(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? 'on' : 'off')
  } catch {
    // 覚えられなくても、毎回切り替えれば済む
  }
}

/** 区切りが進んだ先の状態で合図をする。終わる時刻は今の残りから出すので、取り直した値と必ず合う */
function notifyPhase(t: T, data: ApiPomodoro, sound: boolean, notify: boolean) {
  if (sound) void ringPhase()
  if (notify && canNotify() && Notification.permission === 'granted') {
    const endsAt = new Date(Date.now() + data.remainingMs)
    const { title, body } = phaseNotice(t, data.phase, data, data.round, endsAt)
    // 同じ tag にして、前の区切りの通知を新しいものに置き換える
    try {
      new Notification(title, { body, tag: 'soda-pomodoro' })
    } catch {
      // 合図を出せなくても、画面の区切りは進める
      notifiable = false
    }
  }
}

// 区切りを見分ける印。止めて始め直すと同じ「1回目の作業」に戻るので、合図を出したかどうかは
// 印が変わったときだけで決め、操作のたびに今の印を覚え直す
const markOf = (data: ApiPomodoro | null) =>
  data && data.status === 'running' ? `${data.round}-${data.phase}` : null

function usePomodoroState() {
  const t = useT()
  // 合図は時間が来たときに呼ばれるので、そのときの言葉を参照で持つ
  const tRef = useRef(t)
  tRef.current = t
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  // 画面で変えた長さ。取り直した値で上書きすると、入力の途中で元に戻るため別に持つ
  const [draft, setDraft] = useState<Lengths | null>(null)
  const [sound, setSound] = useState(() => readSetting(SOUND_KEY, false))
  const [notify, setNotify] = useState(
    () => readSetting(NOTIFY_KEY, false) && canNotify() && Notification.permission === 'granted',
  )
  // 通知が断られていて出せないとき、ブラウザの設定で許可するよう案内する
  const [notifyBlocked, setNotifyBlocked] = useState(false)
  const signals = useRef({ sound: false, notify: false })
  signals.current = { sound, notify }
  // 最後に受け取った区切りの印
  const lastMark = useRef<string | null>(null)

  /**
   * 新しい状態を受け取る
   * signal: 時間が来て区切りが進んだかもしれないとき true。本人や Discord の操作で変わったときは false
   */
  const accept = useCallback((data: ApiPomodoro | null, signal: boolean) => {
    const mark = markOf(data)
    if (signal && data && mark && mark !== lastMark.current)
      notifyPhase(tRef.current, data, signals.current.sound, signals.current.notify)
    lastMark.current = mark
    setSnapshot(data ? { data, at: performance.now() } : null)
    setLoaded(true)
    setFailed(false)
  }, [])

  const refresh = useCallback(
    (signal = false) => {
      api
        .pomodoro()
        .then((body) => accept(body.pomodoro, signal))
        .catch(() => setFailed(true))
    },
    [accept],
  )

  useEffect(() => {
    refresh()
    const timer = setInterval(() => refresh(), REFRESH_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  useEffect(() => {
    if (!sound) return
    document.addEventListener('click', unlockSound, { once: true })
    return () => document.removeEventListener('click', unlockSound)
  }, [sound])

  const status = snapshot?.data.status ?? 'stopped'
  const active = status !== 'stopped'

  // Discord で止めた・始め直したなどを、すぐ画面に映す
  // つなぐのは動いている間だけ。ブラウザは1つのサーバーへのつながりを6本ほどに限るので、
  // いつもつなぐと、タブをいくつも開いたときにほかの読み込みが止まるため
  useEffect(() => {
    if (!active) return
    const source = new EventSource('/api/me/pomodoro/events')
    source.addEventListener('change', (event) => refresh(event.data === 'phase'))
    return () => source.close()
  }, [active, refresh])

  // 数え終わったら次の区切りを取り直す。合図は、取り直して区切りが本当に進んでいたときだけ出す
  // （Discord で止められていたのに、画面だけ数え終わって合図を出さないようにするため）
  useEffect(() => {
    if (snapshot?.data.status !== 'running') return
    const left = snapshot.data.remainingMs - (performance.now() - snapshot.at)
    const timer = setTimeout(() => refresh(true), Math.max(250, left))
    return () => clearTimeout(timer)
  }, [snapshot, refresh])

  // 許可は、押した操作の中でしか聞けない。オンにしたときだけ聞く
  const toggleNotify = async (on: boolean) => {
    let allowed = on
    if (on) {
      const permission =
        Notification.permission === 'default'
          ? await Notification.requestPermission()
          : Notification.permission
      allowed = permission === 'granted'
    }
    setNotifyBlocked(on && !allowed)
    setNotify(allowed)
    writeSetting(NOTIFY_KEY, allowed)
  }

  const toggleSound = (on: boolean) => {
    setSound(on)
    writeSetting(SOUND_KEY, on)
    // どんな音かをその場で聞けるように、オンにしたら1回鳴らす
    if (on) void playSound().catch(() => {})
    else stopSound()
  }

  const act = (update: PomodoroUpdate) => {
    setBusy(true)
    api
      .updatePomodoro(update)
      .then((body) => {
        accept(body.pomodoro, false)
        setDraft(null)
      })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false))
  }

  const data = snapshot?.data ?? null
  const lengths: Lengths =
    draft ??
    (data ? { workMinutes: data.workMinutes, breakMinutes: data.breakMinutes } : DEFAULT_LENGTHS)

  return {
    snapshot,
    data,
    status,
    active,
    loaded,
    failed,
    busy,
    lengths,
    setLengths: setDraft,
    act,
    sound,
    toggleSound,
    notify,
    notifyBlocked,
    toggleNotify,
  }
}

export type PomodoroState = ReturnType<typeof usePomodoroState>

const PomodoroContext = createContext<PomodoroState | null>(null)

export function PomodoroProvider({ children }: { children: ReactNode }) {
  return <PomodoroContext.Provider value={usePomodoroState()}>{children}</PomodoroContext.Provider>
}

export function usePomodoro(): PomodoroState {
  const state = useContext(PomodoroContext)
  if (!state) throw new Error('PomodoroProvider の中で使ってください')
  return state
}

/**
 * いまの残り時間。数え直すのは、時間を見せる部品の中だけにする
 * 外枠で数えると、どのページも1秒に何度も描き直されるため
 */
export function useRemaining(): number {
  const { snapshot, lengths } = usePomodoro()
  const [now, setNow] = useState(() => performance.now())
  const running = snapshot?.data.status === 'running'
  // 1秒より細かく数え直す。setInterval の遅れで秒が飛んで見えないようにするため
  useEffect(() => {
    if (!running) return
    const tick = () => setNow(performance.now())
    let timer: ReturnType<typeof setInterval> | undefined
    // 裏にあるタブでは描き直さない。残りは時刻から出しているので、戻ったときに正しい数字へ追いつく
    const follow = () => {
      clearInterval(timer)
      if (document.visibilityState === 'hidden') return
      tick()
      timer = setInterval(tick, 250)
    }
    follow()
    document.addEventListener('visibilitychange', follow)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', follow)
    }
  }, [running])
  if (!snapshot || snapshot.data.status === 'stopped') return lengths.workMinutes * 60_000
  if (!running) return snapshot.data.remainingMs
  // 受け取った直後は now のほうが古いので、残りが増えて見えないように止める
  return Math.max(0, snapshot.data.remainingMs - Math.max(0, now - snapshot.at))
}
