import type { Page } from 'playwright-core'
import { answered, PHONE, settled } from './page.ts'

// 動きを確かめる操作。跳びの検出（jumps.motion.ts）と録画（record.ts）で同じものを使う

export type Action = {
  /** テストの名前。何が起きてほしいか */
  title: string
  /** 開く場所（? から後ろ） */
  search: string
  phone?: boolean
  /** 測る前にすませておく操作 */
  prepare?: (page: Page) => Promise<unknown>
  run: (page: Page) => Promise<unknown>
  /** 操作していないのに見えているもの */
  watch: string
  /** 終わったときに、元の場所から動いているはずか */
  moves: boolean
}

const HOME = '?tab=home'
const PROJECTS = '?tab=projects'

const completeFirst = async (page: Page) => {
  await page.locator('.home-task .task-done-button').first().click()
  // 開いている途中で押すと、Playwright が見える所までスクロールさせてしまう
  await settled(page)
  await page.getByRole('button', { name: '追加せずに完了' }).click()
}

const openProject = async (page: Page, name: string, view: string) => {
  await page.locator('.pick-item', { hasText: name }).first().click()
  await page.getByRole('tab', { name: view }).click()
}

const openSodaTasks = async (page: Page) => {
  await openProject(page, 'ゲームジャム2027', 'タスク')
  await page.locator('.place-button').click()
  await page.getByRole('button', { name: 'チームソーダ' }).click()
  await page.locator('.task-done').waitFor()
}

export const ACTIONS = {
  complete: {
    title: 'ホームでタスクを完了にすると、下の行がついてくる',
    search: HOME,
    run: completeFirst,
    watch:
      '.home-next, .home-card:has(#home-tasks) .task-list > li:not(:first-child), #home-reminders',
    moves: true,
  },
  panel: {
    title: '「完了」を押すと行の下に欄が開き、閉じると元に戻る',
    search: HOME,
    run: async (page) => {
      const button = page.locator('.home-task .task-done-button').first()
      await button.click()
      await settled(page)
      await button.click()
    },
    watch: '.home-card .task-list > li, #home-reminders',
    moves: false,
  },
  deadline: {
    title: '締め切りの編集を開くと、下の行がついてくる',
    search: PROJECTS,
    prepare: (page) => openProject(page, 'サウンド', '締め切り'),
    run: async (page) => {
      await page.locator('.deadlines [aria-haspopup]').first().click()
      await page.getByRole('menuitem', { name: '編集' }).click()
    },
    watch: '.deadlines > li, .add-deadline',
    moves: true,
  },
  submission: {
    title: '提出する欄とタスクを追加する欄を続けて開いても、ほかのものがついてくる',
    search: PROJECTS,
    prepare: (page) => openProject(page, 'サウンド', 'タスク'),
    run: async (page) => {
      await page.locator('.submission-head .button').first().click()
      await settled(page)
      await page.locator('.task-add').first().click()
    },
    watch: '.task-box, .task-loose h3, .task-people h3',
    moves: true,
  },
  team: {
    title: 'チームの編集を開くと、メンバーと下のチームがついてくる',
    search: PROJECTS,
    prepare: (page) => openProject(page, 'ゲームジャム2027', 'チーム'),
    run: async (page) => {
      await page.locator('.team-card [aria-haspopup]').first().click()
      await page.getByRole('menuitem', { name: '編集' }).click()
    },
    watch: '.team-head, .team-card .people',
    moves: true,
  },
  addTeam: {
    title: 'チームを追加する欄を開くと、下のチームがついてくる',
    search: PROJECTS,
    prepare: (page) => openProject(page, 'ゲームジャム2027', 'チーム'),
    run: (page) => page.locator('.team-add > .task-add').click(),
    watch: '.team-add > .task-add, .team-head, .team-card .people',
    moves: true,
  },
  rename: {
    title: '名前のメニューから欄を開いて閉じると、下のものがついてくる',
    search: PROJECTS,
    prepare: (page) => openProject(page, 'サウンド', '締め切り'),
    run: async (page) => {
      await page.locator('.title-menu').click()
      await page.getByRole('menuitem', { name: '名前を編集' }).click()
      await settled(page)
      await page.locator('.detail .panel-head button').first().click()
    },
    watch: '.view-panel, .add-deadline',
    moves: false,
  },
  points: {
    title: '要点を「すべて見る」と、前からある行は動かずに続きが開く',
    search: PROJECTS,
    prepare: async (page) => {
      await openProject(page, 'サウンド', '締め切り')
      await page.locator('.key-points .button').scrollIntoViewIfNeeded()
    },
    run: (page) => page.locator('.key-points .button').click(),
    watch: '.key-point-list > li',
    moves: false,
  },
  toast: {
    title: 'お知らせが消えても、一覧は動かない',
    search: HOME,
    prepare: async (page) => {
      await completeFirst(page)
      await page.locator('.toast').waitFor()
      await answered(page)
      await settled(page)
      // 混んでいると、畳んだ行が外れるのは動き終わりより遅れる。外れると境の線の分（1px）だけ詰まる
      await page
        .locator('.task-list [data-phase]:not([data-phase="open"])')
        .waitFor({ state: 'detached' })
    },
    run: (page) => page.locator('.toast [slot="close"]').click(),
    watch: '.home-card .task-list > li, #home-reminders',
    moves: false,
  },
  filter: {
    title: 'プロジェクトの一覧を参加中だけに絞ると、残る行が滑る',
    search: PROJECTS,
    run: (page) => page.locator('.pick-joined input').click(),
    watch: '.pick-item',
    moves: true,
  },
  sort: {
    title: 'プロジェクトの一覧を並べ替えると、行が新しい順番へ滑る',
    search: PROJECTS,
    run: (page) => page.locator('.pick-sort').selectOption('name'),
    watch: '.pick-item',
    moves: true,
  },
  favorite: {
    title: 'お気に入りにすると、その行がいちばん上のまとまりへ滑り、間の行がついてくる',
    search: PROJECTS,
    run: async (page) => {
      const row = page.locator('.pick-item', { hasText: 'サウンド' })
      await row.hover()
      await row.getByRole('button', { name: 'お気に入り' }).click()
    },
    watch: '.pick-item',
    moves: true,
  },
  search: {
    title: '一覧を続けて絞り込んでも、残る行が途中から滑り直す',
    search: PROJECTS,
    run: async (page) => {
      await page.locator('.pick-search input').pressSequentially('ゲーム', { delay: 300 })
    },
    watch: '.pick-item',
    moves: true,
  },
  fold: {
    title: '完了したタスクを開いて閉じると、下のものがついてくる',
    search: PROJECTS,
    prepare: async (page) => {
      await openSodaTasks(page)
      // 押すときのスクロールを、動いたと数えないように
      await page.locator('.task-done .fold-button').scrollIntoViewIfNeeded()
    },
    run: async (page) => {
      const button = page.locator('.task-done .fold-button')
      await button.click()
      await settled(page)
      await button.click()
    },
    watch: '.task-chart',
    moves: false,
  },
} satisfies Record<string, Action>

export const viewportOf = (action: Action) => (action.phone ? { viewport: PHONE } : {})
