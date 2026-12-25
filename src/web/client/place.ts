import { useCallback, useEffect, useRef, useState } from 'react'
import type { ApiTaskPlaces } from '../api-types.ts'
import { movePage } from './page-move.ts'

// 画面のどこを開いているか（docs/features/web-dashboard.md の「場所と URL」）
// URL を元にする。読み込み直し・ブラウザの戻る・Discord からのリンクで、同じ場所が開くように
// ルーターのライブラリは使わない。場所はこの6つの値だけで、決まりはここの読み書きで足りるため

export const TAB_KEYS = ['home', 'projects', 'menu', 'server'] as const
export type Tab = (typeof TAB_KEYS)[number]

// プロジェクトの中身の見出し。teams はイベントだけ
export const VIEWS = ['deadlines', 'tasks', 'teams'] as const
export type View = (typeof VIEWS)[number]

/** イベントのタスクのどこを見るか。チームの ID、運営の「全チーム」、運営のタスク */
export type TeamChoice = number | 'all' | 'organizers'

export type Place = {
  guild: string | null
  tab: Tab
  // 一覧で選んだもの。tab が projects のときだけ
  project: number | null
  view: View
  // 決めていなければ null。自分のチームなど、その人の最初の場所を開く
  team: TeamChoice | null
  // ポモドーロの集中の画面を重ねているか。if-running は前のポモドーロのタブから来たときで、動いていれば開く（App.tsx）
  focus: boolean | 'if-running'
}

const HOME: Place = {
  guild: null,
  tab: 'home',
  project: null,
  view: 'deadlines',
  team: null,
  focus: false,
}

// project は、前に Discord に出したリンクの書き方。ボードに残っているので読めるままにする
const KEYS = ['guild', 'tab', 'p', 'project', 'view', 'team', 'focus'] as const

const idOf = (value: string | null) => {
  const n = Number(value)
  return value !== null && Number.isSafeInteger(n) && n > 0 ? n : null
}

// ポモドーロが1つのタブだったときの名前
const OLD_POMODORO = 'pomodoro'

/** 前のタブの名前も、いまのタブに読み替える */
export function tabOf(saved: string | null): Tab | null {
  if (saved === 'tasks' || saved === 'events') return 'projects'
  if (saved === 'settings') return 'server'
  if (saved === OLD_POMODORO) return 'home'
  return TAB_KEYS.find((tab) => tab === saved) ?? null
}

/** URL の ? から場所を読む。場所が書かれていなければ null */
export function parsePlace(search: string): Place | null {
  const params = new URLSearchParams(search)
  const guild = params.get('guild')
  const saved = params.get('tab')
  const focus =
    params.get('focus') === 'pomodoro' || (saved === OLD_POMODORO && ('if-running' as const))
  const project = idOf(params.get('p') ?? params.get('project'))
  if (project !== null) {
    const team = params.get('team')
    const view =
      VIEWS.find((key) => key === params.get('view')) ?? (saved === 'tasks' ? 'tasks' : 'deadlines')
    return {
      guild,
      tab: 'projects',
      project,
      view,
      team: team === 'all' || team === 'organizers' ? team : idOf(team),
      focus,
    }
  }
  // DM のリンクは ?focus=pomodoro だけなので、タブが無ければホームに重ねる
  const tab = tabOf(saved) ?? (focus ? 'home' : null)
  return tab ? { ...HOME, guild, tab, focus } : null
}

/** 場所を URL の ? にする。ほかの人に渡しても開けるよう、サーバーも書く */
export function placeSearch(place: Place): string {
  const params = new URLSearchParams()
  if (place.guild) params.set('guild', place.guild)
  if (place.tab === 'projects' && place.project !== null) {
    params.set('p', String(place.project))
    if (place.view !== 'deadlines') params.set('view', place.view)
    if (place.view === 'tasks' && place.team !== null) params.set('team', String(place.team))
  } else {
    params.set('tab', place.tab)
  }
  if (place.focus === true) params.set('focus', 'pomodoro')
  return `?${params}`
}

/**
 * イベントのタスクで実際に開く場所。決めていないときや見られなくなったときは、自分のチームを先に開く
 * チームに入っていない運営は、まず全体が分かる「全チーム」
 */
export function resolveTeam(places: ApiTaskPlaces, wanted: TeamChoice | null): TeamChoice | null {
  const sees = (choice: TeamChoice | null) =>
    typeof choice === 'number'
      ? places.teams.some((team) => team.id === choice)
      : choice !== null && places.canOverview
  return [wanted, places.own, 'all' as const].find(sees) ?? null
}

const PLACE_KEY = 'soda:place'
const GUILD_KEY = 'soda:guild'
// 最後に開いたプロジェクト。サーバーごとに覚える
const PROJECT_KEY = 'soda:project:'
// 場所を URL に持つ前に、タブの名前だけを覚えていたキー
const OLD_TAB_KEY = 'soda:tab'

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

// 最後の場所も覚えておく。ログインすると URL の ? が消えるのと、次に開いたときに続きから見られるように
function remember(place: Place) {
  try {
    localStorage.setItem(PLACE_KEY, placeSearch(place))
    if (!place.guild) return
    localStorage.setItem(GUILD_KEY, place.guild)
    if (place.project !== null) {
      localStorage.setItem(PROJECT_KEY + place.guild, String(place.project))
    }
  } catch {
    // 覚えられない環境（プライベートウィンドウなど）でも、URL だけで動く
  }
}

/** 「プロジェクト」のタブで、はじめに開くもの */
export const lastProject = (guild: string | null) =>
  guild ? idOf(read(PROJECT_KEY + guild)) : null

/** 削除されたものを、次から開かないようにする */
export function forgetProject(guild: string, project: number) {
  if (lastProject(guild) !== project) return
  try {
    localStorage.removeItem(PROJECT_KEY + guild)
  } catch {
    // 読めたのに消せなくても、開いたときに無ければ一覧を出す
  }
}

function firstPlace(): Place {
  const place =
    parsePlace(location.search) ??
    parsePlace(read(PLACE_KEY) ?? '') ??
    parsePlace(`?tab=${read(OLD_TAB_KEY) ?? ''}`) ??
    HOME
  return { ...place, guild: place.guild ?? read(GUILD_KEY) }
}

/**
 * いまの場所と、移る操作
 * go は履歴を1つ足す。見出しやチームの切り替えは replace にして、戻るの1回で一覧まで帰れるようにする
 */
export function usePlace() {
  const [place, setPlace] = useState(firstPlace)
  // いま出している場所。popstate のときは、もう URL が変わっているので読めない
  const shown = useRef(place)
  const show = useCallback((next: Place, tabPressed: boolean, resumed = false) => {
    const before = shown.current
    shown.current = next
    const entering = before.project === null && next.project !== null && !resumed
    const leaving = before.project !== null && next.project === null
    // 下のタブで別の所へ移るのは、深く入るのとも戻るのとも違うので動かさない
    if (entering || (leaving && !(tabPressed && next.tab !== before.tab))) {
      movePage(entering ? 'in' : 'out', () => setPlace(next))
    } else setPlace(next)
  }, [])

  useEffect(() => {
    // 覚えていた場所から開いたときも、URL を今の場所にそろえる。login=failed などの場所でないものは残す
    const rest = new URLSearchParams(location.search)
    for (const key of KEYS) rest.delete(key)
    const first = firstPlace()
    remember(first)
    const extra = rest.toString()
    history.replaceState(history.state, '', `${placeSearch(first)}${extra ? `&${extra}` : ''}`)
    const onPop = (event: PopStateEvent) => {
      const next = firstPlace()
      remember(next)
      // スワイプで戻るときは、ブラウザが自分で動きを付けていることがある。二重に動かさない
      if (event.hasUAVisualTransition) {
        shown.current = next
        setPlace(next)
      } else show(next, false)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [show])

  const go = useCallback(
    (
      change: Partial<Place>,
      // resumed は、選んだのではなく、タブを押して最後に開いたものを出したとき
      { replace = false, resumed = false }: { replace?: boolean; resumed?: boolean } = {},
    ) => {
      // 続けて呼ばれても古い値を使わないよう、今の URL から読む
      const now = firstPlace()
      const next = { ...now, ...change }
      const search = placeSearch(next)
      remember(next)
      show(next, true, resumed)
      if (search === placeSearch(now)) return
      if (replace) history.replaceState(history.state, '', search)
      else
        history.pushState(
          { fromList: isList(now), opened: next.focus === true, resumed },
          '',
          search,
        )
    },
    [show],
  )

  /**
   * タブを開く。「プロジェクト」は最後に開いたものから始め、もう一度押すと一覧を出す
   * 続きを見に来ることがいちばん多く、狭い画面では毎回一覧から選び直すことになるため
   */
  const openTab = useCallback(
    (tab: Tab) => {
      const now = firstPlace()
      const project = tab === 'projects' && now.tab !== tab ? lastProject(now.guild) : null
      go({ tab, project, view: 'deadlines', team: null }, { resumed: project !== null })
    },
    [go],
  )

  /** 開いたものが見つからなかったとき。選んで開いたのでなければ、断らずに一覧を出す */
  const onMissing = useCallback(
    (project: number) => {
      const { guild } = firstPlace()
      if (guild) forgetProject(guild, project)
      const state = history.state as { resumed?: boolean } | null
      if (!state?.resumed) return
      history.replaceState({ ...state, resumed: false }, '')
      go({ project: null, team: null }, { replace: true })
    },
    [go],
  )

  /** 中身から一覧へ戻る。一覧から開いたならブラウザの戻ると同じにし、履歴に一覧を重ねない */
  const toList = useCallback(() => {
    if ((history.state as { fromList?: boolean } | null)?.fromList) history.back()
    else go({ project: null, team: null }, { replace: true })
  }, [go])

  /** 集中の画面を閉じる。ここで開いたならブラウザの戻ると同じにする */
  const closeFocus = useCallback(() => {
    if ((history.state as { opened?: boolean } | null)?.opened) history.back()
    else go({ focus: false }, { replace: true })
  }, [go])

  return { place, go, openTab, onMissing, toList, closeFocus }
}

const isList = (place: Place) => place.tab === 'projects' && place.project === null
