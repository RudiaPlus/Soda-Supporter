import { beforeEach, describe, expect, it, vi } from 'vitest'

// タブごとに読み込み直して、同じブラウザの別のタブに見立てる
let blocked = false
let played = 0
const store = new Map<string, string>()

async function openTab() {
  vi.resetModules()
  return import('../../../src/web/client/phase-sound.ts')
}

beforeEach(() => {
  blocked = false
  played = 0
  store.clear()
  // 時刻だけを止める。タイマーまで止めると、モジュールの読み込みが進まない
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-01T00:00:00Z') })
  let queue: Promise<unknown> = Promise.resolve()
  vi.stubGlobal('navigator', {
    locks: {
      request: (_name: string, work: () => Promise<void>) => {
        queue = queue.then(work)
        return queue
      },
    },
  })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  })
  vi.stubGlobal(
    'Audio',
    class {
      paused = true
      currentTime = 0
      async play() {
        if (blocked) throw new Error('NotAllowedError')
        played += 1
      }
      pause() {}
      load() {}
    },
  )
  return () => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

describe('区切りの音', () => {
  it('2つのタブが同じ区切りに気づいても、1回だけ鳴る', async () => {
    const [first, second] = [await openTab(), await openTab()]
    await Promise.all([first.ringPhase(), second.ringPhase()])
    vi.setSystemTime(Date.now() + 5_000)
    await second.ringPhase()
    expect(played).toBe(1)
  })

  it('いちばん短い1分の区切りでも、次の区切りで鳴る', async () => {
    const tab = await openTab()
    await tab.ringPhase()
    vi.setSystemTime(Date.now() + 60_000)
    await tab.ringPhase()
    expect(played).toBe(2)
  })

  it('ブラウザに止められたタブがあっても、ほかのタブで鳴る', async () => {
    const [first, second] = [await openTab(), await openTab()]
    blocked = true
    await first.ringPhase()
    blocked = false
    await second.ringPhase()
    expect(played).toBe(1)
  })
})
