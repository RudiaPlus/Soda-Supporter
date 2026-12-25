// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiPomodoro } from '../../../src/web/api-types.ts'
import { api } from '../../../src/web/client/api.ts'
import { MiniTimer, PomodoroCard, PomodoroFocus } from '../../../src/web/client/Pomodoro.tsx'
import { PomodoroProvider, usePomodoro } from '../../../src/web/client/PomodoroProvider.tsx'
import { draw } from './render.tsx'

const running: ApiPomodoro = {
  status: 'running',
  phase: 'work',
  round: 1,
  remainingMs: 10 * 60_000,
  workMinutes: 25,
  breakMinutes: 5,
  dmFailed: false,
}

const opened = vi.fn()
const played = vi.fn()
// サーバーからの知らせを届ける
let changed = (_data: string) => {}

function Screen() {
  const [focus, setFocus] = useState(false)
  const { active } = usePomodoro()
  return (
    <>
      <PomodoroCard onOpen={() => setFocus(true)} />
      {active && <MiniTimer onOpen={() => setFocus(true)} />}
      <PomodoroFocus open={focus} onClose={() => setFocus(false)} />
    </>
  )
}

// Android の Chrome などと同じ、Notification はあるのに画面からは作れないブラウザ
const stubNotification = (permission: NotificationPermission) =>
  vi.stubGlobal(
    'Notification',
    class {
      static permission = permission
      constructor() {
        throw new TypeError('Illegal constructor')
      }
    },
  )

const show = () =>
  draw(
    <PomodoroProvider>
      <Screen />
    </PomodoroProvider>,
  )

beforeEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  opened.mockClear()
  vi.stubGlobal(
    'EventSource',
    class {
      constructor(url: string) {
        opened(url)
      }
      addEventListener(_type: string, listener: (event: { data: string }) => void) {
        changed = (data) => listener({ data })
      }
      close() {}
    },
  )
  localStorage.clear()
  played.mockClear()
  vi.stubGlobal(
    'Audio',
    class {
      paused = true
      currentTime = 0
      play = async () => played()
      pause() {}
      load() {}
    },
  )
})

describe('ポモドーロの3つの形', () => {
  it('止まっているあいだは小さなタイマーを出さず、知らせにもつながない', async () => {
    vi.spyOn(api, 'pomodoro').mockResolvedValue({ pomodoro: null })
    const start = vi.spyOn(api, 'updatePomodoro').mockResolvedValue({ pomodoro: running })
    const { user, container } = show()
    expect(await screen.findByText('25:00')).toBeTruthy()
    expect(container.querySelector('.mini-timer')).toBeNull()
    expect(opened).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: '開始' }))
    await waitFor(() => expect(container.querySelector('.mini-timer')).toBeTruthy())
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'start', workMinutes: 25, breakMinutes: 5 }),
    )
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it('小さなタイマーから一時停止でき、押すと集中の画面が開いて、Esc で押した所へ戻る', async () => {
    vi.spyOn(api, 'pomodoro').mockResolvedValue({ pomodoro: running })
    const update = vi
      .spyOn(api, 'updatePomodoro')
      .mockResolvedValue({ pomodoro: { ...running, status: 'paused' } })
    const { user, container } = show()
    await waitFor(() => expect(container.querySelector('.mini-timer')).toBeTruthy())
    const mini = () => container.querySelector<HTMLElement>('.mini-timer') as HTMLElement
    expect(mini().textContent).toContain('作業中')

    await user.click(mini().querySelector('.icon-button') as HTMLElement)
    expect(update).toHaveBeenCalledWith({ action: 'pause' })
    await waitFor(() => expect(mini().textContent).toContain('一時停止中'))

    await user.click(mini().querySelector('.pomodoro-open') as HTMLElement)
    expect(await screen.findByRole('dialog', { name: 'ポモドーロ' })).toBeTruthy()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(mini().querySelector('.pomodoro-open')))
  })

  it('裏にあるタブでは数字を描き直さず、戻ったときに追いつく', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    const read = vi.spyOn(api, 'pomodoro').mockResolvedValue({ pomodoro: running })
    const { container } = show()
    const clock = () => container.querySelector('.pomodoro-clock')?.textContent
    await waitFor(() => expect(clock()).toBe('10:00'))
    await new Promise((resolve) => setTimeout(resolve, 1300))
    expect(clock()).toBe('10:00')

    // 戻ったときの取り直しが遅くても、数字は先に進む
    read.mockReturnValue(new Promise(() => {}))
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => expect(clock()).toMatch(/^9:5\d$/))
  })

  it('音ははじめはオフで、オンにすると1回鳴り、区切りでも鳴る', async () => {
    const read = vi.spyOn(api, 'pomodoro').mockResolvedValue({ pomodoro: running })
    const { user, container } = show()
    await waitFor(() => expect(container.querySelector('.mini-timer')).toBeTruthy())
    await user.click(container.querySelector('.mini-timer .pomodoro-open') as HTMLElement)
    const sound = await screen.findByRole('checkbox', { name: /音を鳴らす/ })
    expect((sound as HTMLInputElement).checked).toBe(false)
    expect(played).not.toHaveBeenCalled()

    await user.click(sound)
    expect(played).toHaveBeenCalledTimes(1)

    read.mockResolvedValue({ pomodoro: { ...running, phase: 'break' } })
    changed('phase')
    await waitFor(() => expect(played).toHaveBeenCalledTimes(2))
  })

  it('通知を出せないブラウザでも、区切りで画面が進む', async () => {
    localStorage.setItem('soda:pomodoro-notify', 'on')
    stubNotification('granted')
    const read = vi.spyOn(api, 'pomodoro').mockResolvedValue({ pomodoro: running })
    const { container } = show()
    const mini = () => container.querySelector('.mini-timer')?.textContent
    await waitFor(() => expect(mini()).toContain('作業中'))
    // 画面に出たあとでつながる。待たずに知らせると、前のテストの受け取り口に届く
    await waitFor(() => expect(opened).toHaveBeenCalled())
    read.mockResolvedValue({ pomodoro: { ...running, phase: 'break' } })
    changed('phase')
    await waitFor(() => expect(mini()).toContain('休憩中'))
  })

  it('通知を出せないブラウザでは、通知のスイッチを出さない', async () => {
    stubNotification('default')
    vi.resetModules()
    const fresh = await import('../../../src/web/client/PomodoroProvider.tsx')
    expect(fresh.canNotify()).toBe(false)
  })
})
