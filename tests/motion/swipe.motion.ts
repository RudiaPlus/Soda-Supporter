import type { Browser, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { answered, openBrowser, openDemo, PHONE } from './page.ts'

// 指で左右に払う切り替え。払った先の行が開かないことは、ブラウザが作る「押した」が要るので、ここで見る

let browser: Browser
beforeAll(async () => {
  browser = await openBrowser()
})
afterAll(() => browser?.close())

const open = (search: string) =>
  openDemo(browser, search, { viewport: PHONE, hasTouch: true, isMobile: true })

/** 本物の指と同じく、触れて・少しずつ動かして・離す */
async function swipe(page: Page, from: [number, number], to: [number, number]) {
  const cdp = await page.context().newCDPSession(page)
  // 混んでいると送るのが遅れ、長押しと見なされる。指の時刻は、送った時刻ではなくここで決める
  const start = Date.now() / 1000
  const send = (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    step: number,
    at?: [number, number],
  ) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: at ? [{ x: at[0], y: at[1] }] : [],
      timestamp: start + step * 0.015,
    })
  await send('touchStart', 0, from)
  for (let step = 1; step <= 8; step++) {
    const part = (i: 0 | 1) => from[i] + ((to[i] - from[i]) * step) / 8
    await send('touchMove', step, [part(0), part(1)])
    await page.waitForTimeout(12)
  }
  await send('touchEnd', 9)
  // 押した扱いになるなら、このあいだに届く
  await page.waitForTimeout(500)
  await answered(page)
}

const chosen = (page: Page, item: string) =>
  page.locator(`${item}[data-selected]`).first().textContent()

describe('指で左右に払う', () => {
  it('一覧の行の上で払うと「終了」へ移り、行は開かない。右へ払うと戻る', async () => {
    const { context, page } = await open('?tab=projects')
    const row = await page.locator('.pick-item').nth(4).boundingBox()
    const y = (row?.y ?? 0) + (row?.height ?? 0) / 2
    await swipe(page, [300, y], [90, y + 8])
    expect(await chosen(page, '.scope')).toContain('終了')
    expect(new URL(page.url()).searchParams.get('p')).toBeNull()
    await swipe(page, [90, 400], [300, 405])
    expect(await chosen(page, '.scope')).toContain('実行中')
    expect(new URL(page.url()).searchParams.get('p')).toBeNull()
    await context.close()
  })

  it('プロジェクトの中では、締め切り → タスク → チーム と移り、端で止まる', async () => {
    const { context, page } = await open('?tab=projects&p=1')
    const seen = [await chosen(page, '.view-tab')]
    for (let i = 0; i < 3; i++) {
      await swipe(page, [300, 500], [90, 505])
      seen.push(await chosen(page, '.view-tab'))
    }
    expect(seen).toEqual(['締め切り', 'タスク', 'チーム', 'チーム'])
    await swipe(page, [90, 500], [300, 505])
    expect(await chosen(page, '.view-tab')).toBe('タスク')
    await context.close()
  })

  it('縦に動かすとスクロールだけして、切り替わらない', async () => {
    const { context, page } = await open('?tab=projects&p=1')
    await swipe(page, [250, 600], [215, 250])
    expect(await chosen(page, '.view-tab')).toBe('締め切り')
    expect(await page.evaluate('scrollY')).toBeGreaterThan(100)
    await context.close()
  })
})
