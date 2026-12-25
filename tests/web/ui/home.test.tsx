// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ApiHomeDeadline,
  ApiHomePlace,
  ApiHomeTask,
  ApiTaskBoard,
  HomeResponse,
} from '../../../src/web/api-types.ts'
import { api } from '../../../src/web/client/api.ts'
import { Home } from '../../../src/web/client/Home.tsx'
import { PomodoroProvider } from '../../../src/web/client/PomodoroProvider.tsx'
import { draw } from './render.tsx'

const place: ApiHomePlace = {
  projectId: 2,
  projectName: 'ジャム',
  isEvent: true,
  teamId: 20,
  teamName: 'ソーダ',
  leader: false,
  organizer: false,
}
const alpha: ApiHomeDeadline = {
  id: 1,
  title: 'アルファ版',
  dueAt: new Date(Date.now() + 5 * 60 * 60_000).toISOString(),
  place,
  urgency: 'soon',
  bubbles: 5,
  percent: 50,
  submitted: true,
  review: 'pending',
}
const beta: ApiHomeDeadline = { ...alpha, id: 2, title: 'ベータ版', submitted: false, review: null }
const logo: ApiHomeTask = {
  id: 7,
  version: 0,
  title: 'ロゴ',
  place,
  deadline: { id: 1, title: 'アルファ版', dueAt: alpha.dueAt },
  overdue: false,
}

const full: HomeResponse = {
  tasks: [logo],
  deadlines: [alpha],
  nextDeadlineId: 1,
  places: [place],
  reviews: [],
}

const onOpen = vi.fn()
const show = () =>
  draw(
    <PomodoroProvider>
      <Home guildId="g" onOpen={onOpen} onOpenPomodoro={() => {}} />
    </PomodoroProvider>,
  )
const next = () => screen.findByRole('region', { name: '次の締め切り' })

beforeEach(() => {
  vi.restoreAllMocks()
  // jsdom には matchMedia が無い。指ではなくマウスの画面として動かす
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  onOpen.mockClear()
  vi.spyOn(api, 'pomodoro').mockResolvedValue({ pomodoro: null })
  vi.spyOn(api, 'reminders').mockResolvedValue({ reminders: [] })
})

describe('ホームの次の締め切り', () => {
  it('自分のタスクの数と提出の様子を添え、押すとタスクを開く', async () => {
    vi.spyOn(api, 'home').mockResolvedValue(full)
    const { user } = show()
    const card = within(await next())
    for (const text of ['ジャム › ソーダ', '自分のタスク 1件', '提出済み', '残り 50%'])
      expect(card.getByText(text)).toBeTruthy()
    await user.click(card.getByRole('button', { name: /アルファ版/ }))
    expect(onOpen).toHaveBeenCalledWith({ project: 2, view: 'tasks', team: 20 })
  })

  it('右の一覧には同じものを並べず、ほかに無ければ一覧ごと出さない', async () => {
    vi.spyOn(api, 'home').mockResolvedValue(full)
    const { unmount } = show()
    await next()
    expect(screen.queryByRole('heading', { name: /1週間以内/ })).toBeNull()
    unmount()

    vi.spyOn(api, 'home').mockResolvedValue({ ...full, deadlines: [alpha, beta] })
    show()
    const others = within(await screen.findByRole('region', { name: '1週間以内のほかの締め切り' }))
    expect(others.getAllByRole('button').map((row) => row.textContent)).toEqual([
      expect.stringContaining('ベータ版'),
    ])
  })

  it('することの残っている締め切りが無ければ出さず、一覧には全部を出す', async () => {
    vi.spyOn(api, 'home').mockResolvedValue({ ...full, tasks: [], nextDeadlineId: null })
    show()
    const list = within(await screen.findByRole('region', { name: '1週間以内の締め切り' }))
    expect(list.getByText('アルファ版')).toBeTruthy()
    expect(screen.queryByRole('region', { name: '次の締め切り' })).toBeNull()
  })

  it('最後のタスクを完了にしても、消えて下がずれることは無い', async () => {
    const home = vi.spyOn(api, 'home').mockResolvedValue(full)
    vi.spyOn(api, 'updateTask').mockResolvedValue({
      tasks: [{ id: 7, version: 1 }],
    } as unknown as ApiTaskBoard)
    const { user } = show()
    const card = within(await next())
    home.mockResolvedValue({ ...full, tasks: [], nextDeadlineId: null })
    await user.click(screen.getByRole('button', { name: '「ロゴ」を完了にする' }))
    await user.click(await screen.findByRole('button', { name: '追加せずに完了' }))
    await waitFor(() => expect(card.getByText('自分のタスク 0件')).toBeTruthy())
    expect(card.getByText('アルファ版')).toBeTruthy()
  })
})
