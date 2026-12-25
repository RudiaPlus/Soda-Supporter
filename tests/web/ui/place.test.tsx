// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  parsePlace,
  placeSearch,
  resolveTeam,
  tabOf,
  usePlace,
} from '../../../src/web/client/place.ts'

const G = '100000000000000001'

beforeEach(() => {
  localStorage.clear()
  history.replaceState(null, '', '/')
})

const open = (search = '/') => {
  history.replaceState(null, '', search)
  return renderHook(() => usePlace()).result
}

describe('URL と場所', () => {
  it('書いた URL を読むと同じ場所になる', () => {
    const base = {
      guild: G,
      tab: 'projects' as const,
      project: 2,
      view: 'tasks' as const,
      focus: false,
    }
    for (const team of [null, 3, 'all', 'organizers'] as const) {
      const place = { ...base, team }
      expect(parsePlace(placeSearch(place))).toEqual(place)
    }
    expect(placeSearch({ ...base, view: 'deadlines', team: null })).toBe(`?guild=${G}&p=2`)
  })

  it('前に Discord に出したリンクは、タスクの見出しで開く', () => {
    expect(parsePlace(`?guild=${G}&tab=tasks&project=2&team=3`)).toEqual({
      guild: G,
      tab: 'projects',
      project: 2,
      view: 'tasks',
      team: 3,
      focus: false,
    })
  })

  it('おかしな値は読まない', () => {
    expect(parsePlace('?p=abc')).toBeNull()
    expect(parsePlace('?tab=constructor')).toBeNull()
    expect(parsePlace('?p=2&view=x&team=-1')).toMatchObject({ view: 'deadlines', team: null })
  })

  it('前のタブの名前を読み替える', () => {
    expect(
      ['tasks', 'events', 'projects', 'settings', 'pomodoro', 'home', null].map(tabOf),
    ).toEqual(['projects', 'projects', 'projects', 'server', 'home', 'home', null])
  })
})

describe('場所を移る', () => {
  it('覚えていた前のタブから開き、URL をそろえる。ログインの失敗は残す', () => {
    localStorage.setItem('soda:tab', 'events')
    localStorage.setItem('soda:guild', G)
    expect(open('/?login=failed').current.place).toMatchObject({ tab: 'projects', guild: G })
    expect(location.search).toBe(`?guild=${G}&tab=projects&login=failed`)
  })

  it('ログインで URL が消えても、リンクの場所が開く', () => {
    open(`/?guild=${G}&p=2&view=tasks`)
    expect(open('/').current.place).toMatchObject({ project: 2, view: 'tasks' })
  })

  it('見出しを変えても、戻るの1回で一覧へ帰る', async () => {
    const hook = open(`/?guild=${G}&tab=projects`)
    act(() => hook.current.go({ project: 2 }))
    act(() => hook.current.go({ view: 'tasks' }, { replace: true }))
    expect(location.search).toBe(`?guild=${G}&p=2&view=tasks`)
    act(() => hook.current.toList())
    await waitFor(() => expect(hook.current.place.project).toBeNull())
    expect(location.search).toBe(`?guild=${G}&tab=projects`)
  })

  it('リンクから直接開いた中身からも、一覧へ戻れる', () => {
    const hook = open(`/?guild=${G}&p=2`)
    act(() => hook.current.toList())
    expect(hook.current.place).toMatchObject({ tab: 'projects', project: null })
  })
})

describe('「プロジェクト」のタブを押す', () => {
  it('最後に開いたプロジェクトを開き、もう一度押すと一覧を出す', () => {
    const hook = open(`/?guild=${G}&p=2&view=tasks`)
    act(() => hook.current.openTab('home'))
    expect(hook.current.place).toMatchObject({ tab: 'home', project: null })
    act(() => hook.current.openTab('projects'))
    expect(location.search).toBe(`?guild=${G}&p=2`)
    act(() => hook.current.openTab('projects'))
    expect(location.search).toBe(`?guild=${G}&tab=projects`)
    // 一覧を見ていても、押し直しただけでは開かない
    act(() => hook.current.openTab('projects'))
    expect(hook.current.place.project).toBeNull()
  })

  it('まだ開いていないサーバーでは、一覧を出す。ほかのサーバーのものは開かない', () => {
    open(`/?guild=${G}&p=2`)
    const hook = open('/?guild=100000000000000002&tab=home')
    act(() => hook.current.openTab('projects'))
    expect(hook.current.place).toMatchObject({ tab: 'projects', project: null })
  })

  it('戻るの1回で元のタブへ、中身の「戻る」で一覧へ移る', async () => {
    open(`/?guild=${G}&p=2`)
    const hook = open(`/?guild=${G}&tab=home`)
    act(() => hook.current.openTab('projects'))
    act(() => history.back())
    await waitFor(() => expect(hook.current.place.tab).toBe('home'))
    act(() => hook.current.openTab('projects'))
    act(() => hook.current.toList())
    expect(hook.current.place).toMatchObject({ tab: 'projects', project: null })
  })

  it('見つからなければ一覧を出し、次からは開かない。リンクから開いたときは、そのまま断る', () => {
    const linked = open(`/?guild=${G}&p=2`)
    act(() => linked.current.onMissing(2))
    expect(linked.current.place.project).toBe(2)

    open(`/?guild=${G}&p=3`)
    const hook = open(`/?guild=${G}&tab=home`)
    act(() => hook.current.openTab('projects'))
    expect(hook.current.place.project).toBe(3)
    act(() => hook.current.onMissing(3))
    expect(hook.current.place).toMatchObject({ tab: 'projects', project: null })
    act(() => hook.current.openTab('home'))
    act(() => hook.current.openTab('projects'))
    expect(hook.current.place.project).toBeNull()
  })
})

describe('イベントのタスクで開く場所', () => {
  const teams = [
    { id: 1, name: 'red' },
    { id: 2, name: 'blue' },
  ]
  it('選んだもの → 自分のチーム → 運営なら全チームの順に、見られるものを開く', () => {
    const organizer = { teams, own: null, canOverview: true }
    expect(resolveTeam(organizer, 'organizers')).toBe('organizers')
    expect(resolveTeam(organizer, 2)).toBe(2)
    expect(resolveTeam(organizer, 9)).toBe('all')
    expect(resolveTeam({ ...organizer, own: 1 }, null)).toBe(1)
  })

  it('参加者は、リンクに何が書いてあっても自分のチームだけ', () => {
    const member = { teams: teams.slice(0, 1), own: 1, canOverview: false }
    for (const wanted of [null, 2, 'all', 'organizers'] as const) {
      expect(resolveTeam(member, wanted)).toBe(1)
    }
  })
})

describe('ポモドーロの集中の画面', () => {
  it('DM のリンクは、前に見ていたサーバーのホームに重ねて開く', () => {
    localStorage.setItem('soda:guild', G)
    expect(open('/?focus=pomodoro').current.place).toMatchObject({
      guild: G,
      tab: 'home',
      focus: true,
    })
    // ログインで URL が消えても開く
    expect(open('/').current.place.focus).toBe(true)
  })

  it('前のポモドーロのタブは、ホームに読み替える', () => {
    expect(open(`/?guild=${G}&tab=pomodoro`).current.place).toMatchObject({
      tab: 'home',
      focus: 'if-running',
    })
    localStorage.clear()
    localStorage.setItem('soda:tab', 'pomodoro')
    expect(open('/').current.place).toMatchObject({ tab: 'home', focus: 'if-running' })
  })

  it('開いたところへ、閉じるとブラウザの戻るのどちらでも帰る', async () => {
    for (const leave of [
      (hook: ReturnType<typeof open>) => hook.current.closeFocus(),
      () => history.back(),
    ]) {
      const hook = open(`/?guild=${G}&p=2&view=tasks`)
      act(() => hook.current.go({ focus: true }))
      expect(location.search).toBe(`?guild=${G}&p=2&view=tasks&focus=pomodoro`)
      act(() => leave(hook))
      await waitFor(() => expect(hook.current.place.focus).toBe(false))
      expect(location.search).toBe(`?guild=${G}&p=2&view=tasks`)
    }
  })

  it('リンクから直接開いたときも閉じられる', () => {
    const hook = open(`/?guild=${G}&tab=home&focus=pomodoro`)
    act(() => hook.current.closeFocus())
    expect(location.search).toBe(`?guild=${G}&tab=home`)
  })
})
