import type { Browser, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, it } from 'vitest'
import { openBrowser, openDemo, PHONE, settled, WIDE } from './page.ts'

// 読み込みの前後で、先に出ているもの（名前・見出し）が動かないこと

let browser: Browser
beforeAll(async () => {
  browser = await openBrowser()
})
afterAll(() => browser?.close())

const topOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => Math.round(el.getBoundingClientRect().top))

/** これから先の読み込みを遅くする */
const delay = (page: Page, ms: number) =>
  page.route('**/api/guilds/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    await route.continue()
  })

describe.concurrent('読み込みの間も、残るものが動かない', () => {
  for (const [title, viewport] of [
    ['スマホ', PHONE],
    ['広い画面', WIDE],
  ] as const) {
    it(`${title}で中身を開くと、名前と見出しが先に出て、そのまま残る`, async ({ expect }) => {
      const { context, page } = await openDemo(browser, '?tab=projects', { viewport })
      try {
        await page.locator('.pick-item').first().waitFor()
        await delay(page, 1000)
        await page.locator('.pick-item', { hasText: 'サウンド' }).click()
        await page.locator('.project-head', { hasText: 'サウンド' }).waitFor()
        await page.locator('.loading-item').first().waitFor()
        await settled(page)
        const marks = ['.project-head h2 .title-menu', '.view-tab', '.view-panel']
        const before = await Promise.all(marks.map((mark) => topOf(page, mark)))
        await page.locator('.add-deadline').waitFor()
        await page.locator('.loading').waitFor({ state: 'detached' })
        expect(await Promise.all(marks.map((mark) => topOf(page, mark)))).toEqual(before)
        if (viewport === PHONE) {
          const focused = page.locator('.detail-back')
          expect(await focused.evaluate((el) => el === document.activeElement)).toBe(true)
        }
      } finally {
        await context.close()
      }
    })
  }

  it('下まで見てからタスクへ切り替えても、見出しは上に残る', async ({ expect }) => {
    const { context, page } = await openDemo(browser, '?tab=projects', { viewport: PHONE })
    try {
      await page.locator('.pick-item', { hasText: 'サウンド' }).click()
      await page.locator('.add-deadline').waitFor()
      await settled(page)
      await delay(page, 1000)
      const before = await topOf(page, '.view-tabs')
      await page.getByRole('tab', { name: 'タスク' }).click()
      await page.locator('.loading-item').first().waitFor()
      expect(await topOf(page, '.view-tabs')).toBe(before)
      await page.locator('.task-box').first().waitFor()
      expect(await topOf(page, '.view-tabs')).toBe(before)
    } finally {
      await context.close()
    }
  })

  it('すぐ読み終わるときは、枠を見せない', async ({ expect }) => {
    const { context, page } = await openDemo(browser, '?tab=projects', { viewport: WIDE })
    try {
      await page.locator('.pick-item').first().waitFor()
      await delay(page, 1000)
      await page.locator('.pick-item', { hasText: 'サウンド' }).click()
      const first = page.locator('.loading-item').first()
      await first.waitFor({ state: 'attached' })
      expect(await first.evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden')
      expect(await first.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(0)
    } finally {
      await context.close()
    }
  })
})
