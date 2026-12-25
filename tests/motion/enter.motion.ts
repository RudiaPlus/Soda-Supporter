import type { Browser, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openBrowser, openDemo, PHONE, SLOW, settled, WIDE } from './page.ts'

// スマホで一覧から中身へ入る・戻る動き。位置を測っても、前の画面の写しは DOM に無いので、動きがあるかと行き先を見る

let browser: Browser
beforeAll(async () => {
  browser = await openBrowser()
})
afterAll(() => browser?.close())

/** 画面の写しに付いている動き */
const moving = (page: Page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => {
        const { pseudoElement } = animation.effect as KeyframeEffect
        return pseudoElement?.startsWith('::view-transition') && pseudoElement.endsWith('(root)')
      })
      .map((animation) => (animation as CSSAnimation).animationName),
  )

const done = async (page: Page) => {
  await page.waitForFunction(() => !document.documentElement.dataset.move)
  await settled(page)
}

const open = async (options: object) => {
  const opened = await openDemo(browser, '?tab=projects', options)
  opened.page.setDefaultTimeout(15_000)
  await opened.page.locator('.pick-item').first().waitFor()
  await opened.page.addStyleTag({ content: SLOW })
  return opened
}

describe.concurrent('一覧から中身へ入る', () => {
  it('スマホでは大きくなって入り、戻ると元の位置の同じ行にいる', async ({ expect }) => {
    const { context, page } = await open({ viewport: PHONE })
    try {
      const row = page.locator('.pick-item', { hasText: 'ドキュメント整備' })
      await row.scrollIntoViewIfNeeded()
      await page.evaluate(() => window.scrollTo(0, 200))
      await row.click()
      await expect.poll(() => moving(page)).toContain('deepen')
      await done(page)
      expect(await page.evaluate(() => window.scrollY)).toBe(0)

      await page.goBack()
      await expect.poll(() => moving(page)).toContain('recede')
      await done(page)
      expect(await page.evaluate(() => window.scrollY)).toBe(200)
      expect(await row.evaluate((el) => el === document.activeElement)).toBe(true)
    } finally {
      await context.close()
    }
  })

  it('新規作成も同じ動きで入り、やめると戻る', async ({ expect }) => {
    const { context, page } = await open({ viewport: PHONE })
    try {
      await page.locator('.projects-list .button.primary').click()
      await expect.poll(() => moving(page)).toContain('deepen')
      await done(page)
      await page
        .locator('.projects-content')
        .getByRole('button', { name: /やめる|閉じる/ })
        .first()
        .click()
      await expect.poll(() => moving(page)).toContain('recede')
      await done(page)
      expect(await page.locator('.projects-list').isVisible()).toBe(true)
    } finally {
      await context.close()
    }
  })

  for (const [title, options] of [
    ['広い画面', { viewport: WIDE }],
    ['動きを減らす設定', { viewport: PHONE, reducedMotion: 'reduce' }],
  ] as const) {
    it(`${title}では、動かさずに替える`, async () => {
      const { context, page } = await open(options)
      try {
        await page.locator('.pick-item', { hasText: 'サウンド' }).click()
        await page.locator('.title-menu', { hasText: 'サウンド' }).waitFor()
        expect(await page.evaluate(() => document.documentElement.dataset.move)).toBeUndefined()
        expect(await moving(page)).toEqual([])
      } finally {
        await context.close()
      }
    })
  }
})
