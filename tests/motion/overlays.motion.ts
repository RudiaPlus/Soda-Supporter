import type { Browser, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openBrowser, openDemo, PHONE, SLOW, settled } from './page.ts'

// 上に出るものの出入り。消える途中も中身が変わらず、終わったら外れ、フォーカスが行き先にあることを見る
// jsdom には動きが無く、消える途中が無いので、本物のブラウザで確かめる

let browser: Browser
beforeAll(async () => {
  browser = await openBrowser()
})
afterAll(() => browser?.close())

type Overlay = {
  title: string
  search: string
  phone?: boolean
  prepare?: (page: Page) => Promise<unknown>
  open: (page: Page) => Promise<unknown>
  /** 出てくるもの */
  shown: string
  close: (page: Page) => Promise<unknown>
  /** 閉じ終わったときにフォーカスがある所 */
  focus?: string
}

const openProject = async (page: Page, name: string, view: string) => {
  await page.locator('.pick-item', { hasText: name }).first().click()
  await page.getByRole('tab', { name: view }).click()
}
const pressEscape = (page: Page) => page.keyboard.press('Escape')
const deadlineMenu = '.deadlines [aria-haspopup]'

const OVERLAYS: Overlay[] = [
  {
    title: 'メニュー',
    search: '?tab=projects',
    prepare: (page) => openProject(page, 'サウンド', '締め切り'),
    open: (page) => page.locator(deadlineMenu).first().click(),
    shown: '.menu-list',
    close: pressEscape,
    focus: deadlineMenu,
  },
  {
    title: 'メニューから開いた入力欄（メニューが消えたあとも、欄にフォーカスが残る）',
    search: '?tab=projects',
    prepare: (page) => openProject(page, 'サウンド', '締め切り'),
    open: (page) => page.locator(deadlineMenu).first().click(),
    shown: '.menu-list',
    close: (page) => page.getByRole('menuitem', { name: '編集' }).click(),
    focus: '.deadline-panel input',
  },
  {
    title: 'チームのメニューから開いた入力欄',
    search: '?tab=projects',
    prepare: (page) => openProject(page, 'ゲームジャム2027', 'チーム'),
    open: (page) => page.locator('.team-card [aria-haspopup]').first().click(),
    shown: '.menu-list',
    close: (page) => page.getByRole('menuitem', { name: '編集' }).click(),
    focus: '.team-card .team-form input',
  },
  {
    title: 'サーバーの一覧',
    search: '?tab=home',
    open: (page) => page.locator('.switcher-button').click(),
    shown: '.switcher-list',
    close: pressEscape,
    focus: '.switcher-button',
  },
  {
    title: '押すと開く説明',
    search: '?tab=projects',
    prepare: (page) => openProject(page, 'サウンド', '締め切り'),
    open: (page) => page.locator('button.glass').first().click(),
    shown: '.info-popover',
    close: pressEscape,
  },
  {
    title: 'ボタンの説明',
    search: '?tab=home',
    open: async (page) => {
      // 1回だけ動かすと、マウスで乗せたと見なされない
      await page.mouse.move(500, 500)
      await page.locator('.side-account button').hover()
    },
    shown: '.tooltip',
    close: (page) => page.mouse.move(700, 5),
  },
  {
    title: '確認の画面',
    search: '?tab=projects',
    prepare: async (page) => {
      await openProject(page, 'サウンド', '締め切り')
      await page.locator(deadlineMenu).first().click()
      await settled(page)
    },
    open: (page) => page.locator('.menu-item.danger').click(),
    shown: '.dialog',
    close: pressEscape,
    focus: deadlineMenu,
  },
  {
    title: '割り当てのシート',
    search: '?tab=projects',
    phone: true,
    prepare: (page) => openProject(page, 'サウンド', 'タスク'),
    open: (page) => page.locator('.task-item .task-title, .task-item .task-main').first().click(),
    shown: '.sheet',
    close: (page) => page.locator('.sheet-option:not(:disabled)').first().click(),
  },
  {
    title: 'メニューのページのシート',
    search: '?tab=menu',
    phone: true,
    open: (page) => page.getByRole('button', { name: '毎日のまとめ' }).click(),
    shown: '.sheet',
    close: pressEscape,
    focus: '.side-item',
  },
  {
    title: 'お知らせ',
    search: '?tab=home',
    prepare: async (page) => {
      await page.locator('.home-task .task-done-button').first().click()
      await settled(page)
    },
    open: (page) => page.getByRole('button', { name: '追加せずに完了' }).click(),
    shown: '.toast',
    close: (page) => page.locator('.toast [slot="close"]').click(),
  },
]

const start = async (overlay: Overlay, options = {}) => {
  const opened = await openDemo(browser, overlay.search, {
    ...(overlay.phone ? { viewport: PHONE } : {}),
    ...options,
  })
  // 見つからないものを待ち続けず、どこで止まったかを早く出す
  opened.page.setDefaultTimeout(8000)
  await overlay.prepare?.(opened.page)
  return opened
}

describe.concurrent('上に出るものが、出て、引っ込む', () => {
  for (const overlay of OVERLAYS) {
    it(overlay.title, async ({ expect }) => {
      const { context, page } = await start(overlay)
      try {
        await page.addStyleTag({ content: SLOW })
        await overlay.open(page)
        const shown = page.locator(overlay.shown)
        await shown.waitFor()
        const running = () => shown.evaluate((el) => el.getAnimations().length)
        // 位置が決まるまでは透明のまま待っているので、始まるのを待つ
        await expect.poll(running, { message: '出る動き', interval: 20 }).toBeGreaterThan(0)
        await settled(page)
        const before = await shown.textContent()
        await overlay.close(page)
        await page.waitForSelector(`${overlay.shown}[data-exiting]`)
        const layer = '.sheet-layer[data-exiting], .dialog-layer[data-exiting]'
        expect(
          (await running()) + (await page.locator(layer).count()),
          '消える動き',
        ).toBeGreaterThan(0)
        expect(await shown.textContent()).toBe(before)
        await shown.waitFor({ state: 'detached' })
        await settled(page)
        if (overlay.focus) {
          const focused = await page.evaluate(
            (selector) => document.activeElement?.matches(selector),
            overlay.focus,
          )
          expect(focused, 'フォーカスの行き先').toBe(true)
        }
      } finally {
        await context.close()
      }
    })
  }

  it('下まで見てから名前のメニューで欄を開いても、見出しの下に隠れず、閉じるとメニューへ戻る', async ({
    expect,
  }) => {
    const { context, page } = await openDemo(browser, '?tab=projects', {
      viewport: { width: 1300, height: 600 },
    })
    page.setDefaultTimeout(8000)
    try {
      await openProject(page, 'サウンド', '締め切り')
      await page.locator('.key-points').waitFor()
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(20)
      await page.locator('.title-menu').click()
      await page.getByRole('menuitem', { name: '名前を編集' }).click()
      await settled(page)
      const field = page.locator('.detail .panel input')
      expect(await field.evaluate((el) => el === document.activeElement)).toBe(true)
      const bottomOf = (el: Element) => el.getBoundingClientRect().bottom
      const head = await page.locator('.view-head').evaluate(bottomOf)
      const panel = await page
        .locator('.detail .panel')
        .evaluate((el) => el.getBoundingClientRect().top)
      expect(panel).toBeGreaterThanOrEqual(head)
      await page.locator('.detail .panel-head button').click()
      await settled(page)
      expect(
        await page.locator('button.title-menu').evaluate((el) => el === document.activeElement),
      ).toBe(true)
    } finally {
      await context.close()
    }
  })

  it('動きを減らす設定では、すぐ出てすぐ消える', async () => {
    const [menu] = OVERLAYS as [Overlay]
    const { context, page } = await start(menu, { reducedMotion: 'reduce' })
    try {
      await menu.open(page)
      await page.locator(menu.shown).waitFor()
      expect(await page.locator(menu.shown).evaluate((el) => getComputedStyle(el).opacity)).toBe(
        '1',
      )
      await menu.close(page)
      await page.waitForTimeout(50)
      expect(await page.locator(menu.shown).count()).toBe(0)
    } finally {
      await context.close()
    }
  })
})
