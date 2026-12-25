import type { Browser, Page } from 'playwright-core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { openBrowser, openDemo, PHONE } from './page.ts'

// 動き続ける絵が、画面の外で止まるか（src/web/client/pause-offscreen.ts）

let browser: Browser
beforeAll(async () => {
  browser = await openBrowser()
})
afterAll(() => browser?.close())

/** グラスの中で、くり返し動くものの状態 */
const states = (page: Page) =>
  page.evaluate(() => [
    ...new Set(
      [...document.querySelectorAll('.home-next .glass svg *')]
        .map((el) => getComputedStyle(el))
        .filter((style) => style.animationIterationCount === 'infinite')
        .map((style) => style.animationPlayState),
    ),
  ])

it('グラスは画面の外に出ると止まり、戻ると続きから動く', async () => {
  const { context, page } = await openDemo(browser, '?tab=home', { viewport: PHONE })
  try {
    await expect.poll(() => states(page)).toEqual(['running'])
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect.poll(() => states(page)).toEqual(['paused'])
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect.poll(() => states(page)).toEqual(['running'])
  } finally {
    await context.close()
  }
})
