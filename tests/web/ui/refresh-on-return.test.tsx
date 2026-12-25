// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const HOUR = 60 * 60_000
let visibility = 'visible'
let reachable = true
const reload = vi.fn()

/** 画面を離れて、ms たってから戻る */
async function comeBack(ms: number) {
  visibility = 'hidden'
  document.dispatchEvent(new Event('visibilitychange'))
  vi.setSystemTime(Date.now() + ms)
  visibility = 'visible'
  document.dispatchEvent(new Event('visibilitychange'))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

async function start(standalone: boolean) {
  vi.stubGlobal('matchMedia', () => ({ matches: standalone }))
  const { refreshOnReturn } = await import('../../../src/web/client/refresh-on-return.ts')
  refreshOnReturn(reload)
}

beforeEach(() => {
  reachable = true
  reload.mockClear()
  document.body.innerHTML = ''
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(
    () => visibility as DocumentVisibilityState,
  )
  vi.stubGlobal('fetch', async () => {
    if (!reachable) throw new TypeError('Failed to fetch')
    return new Response('ok')
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// document に付けた聞き手はテストのあとも残るので、ブラウザのタブを先に確かめる
describe('久しぶりに戻ったとき', () => {
  it('ブラウザのタブでは読み直さない', async () => {
    await start(false)
    await comeBack(HOUR)
    expect(reload).not.toHaveBeenCalled()
  })

  it('ホーム画面から開いたときは、1時間以上たっていれば読み直す', async () => {
    await start(true)
    await comeBack(HOUR - 1)
    expect(reload).not.toHaveBeenCalled()
    await comeBack(HOUR)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('つながらないときと、書きかけのときは読み直さない', async () => {
    reachable = false
    await comeBack(HOUR)
    reachable = true
    document.body.innerHTML = '<input>'
    document.querySelector('input')?.focus()
    await comeBack(HOUR)
    expect(reload).not.toHaveBeenCalled()
  })
})
