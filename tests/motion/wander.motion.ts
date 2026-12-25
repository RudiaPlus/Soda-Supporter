import type { Browser, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, it } from 'vitest'
import { answered, openBrowser, openDemo, PHONE, settled, WIDE } from './page.ts'

// 動きは途中の見せ方だけで、行き着く画面を変えてはいけない
// でたらめに選んだ操作を、動きなしでは1つずつ待って、動きありでは動き終わるのを待たずに続けて行い、最後の画面を比べる
// 割り込み・行き来・開いたまま移る、の組み合わせは1つずつ書ききれないので、まとめて確かめる

let browser: Browser
beforeAll(async () => {
  browser = await openBrowser()
})
afterAll(() => browser?.close())

/** 押すもの。デモを使い回すので、データを変えるものは入れない */
const PRESSED = [
  '.scope',
  '.view-tab',
  '.pick-item',
  '.detail-back',
  '.projects-list .button.primary',
  '.panel-head button',
  '.pick-joined input',
  '.add-deadline > button',
  '.task-add',
  '.submission-head .button',
  '.fold-button',
  '.home-task .task-done-button',
  '.key-points .button',
]
/** どの画面にもあるもの。同じように選ぶと行き来ばかりになるので、少なめに選ぶ */
const MENUS = ['.side-list .side-item', '.side-settings .side-item:first-child', '.tabs .tab']
/** 押すたびに開閉するもの。開いている途中でもう一度押すことが多い */
const TOGGLES = [
  '.add-deadline > button',
  '.task-add',
  '.submission-head .button',
  '.fold-button',
  '.home-task .task-done-button',
]
const SEARCHES = ['ゲーム', 'ジャム', '']
const SORTS = ['name', 'due']

type Step =
  | { kind: 'press'; selector: string; index: number; again?: boolean }
  | { kind: 'edit' }
  | { kind: 'back' }
  | { kind: 'search'; text: string }
  | { kind: 'sort'; by: string }

/** 種が同じなら同じ並びになる乱数。落ちたときに、同じ操作をやり直せるように */
const randomOf = (seed: number) => {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32
    return state / 2 ** 32
  }
}

/** 見えていて押せる数。消えていく途中のものは数えない */
const countOf = (page: Page, selector: string) =>
  page.evaluate(
    (selector) =>
      [...document.querySelectorAll<HTMLElement>(selector)].filter(
        (el) =>
          el.getClientRects().length > 0 &&
          !el.closest('[inert], [data-exiting]') &&
          !(el as HTMLButtonElement).disabled,
      ).length,
    selector,
  )

const pressAt = async (page: Page, selector: string, index: number) => {
  const args = { selector, index }
  const ready = ({ selector, index }: typeof args) =>
    [...document.querySelectorAll<HTMLElement>(selector)].filter(
      (el) =>
        el.getClientRects().length > 0 &&
        !el.closest('[inert], [data-exiting]') &&
        !(el as HTMLButtonElement).disabled,
    )[index]
  // 座標ではなく要素を押す。動いている途中でも、同じものを押したことにするため
  const target = await page.waitForFunction(ready, args, { timeout: 8000 })
  await target.asElement()?.evaluate((el) => (el as HTMLElement).click())
}

const perform = async (page: Page, step: Step) => {
  if (step.kind === 'press') await pressAt(page, step.selector, step.index)
  else if (step.kind === 'search') await page.locator('.pick-search input').fill(step.text)
  else if (step.kind === 'sort') await page.locator('.pick-sort').selectOption(step.by)
  else if (step.kind === 'edit') {
    await pressAt(page, '.deadlines [aria-haspopup]', 0)
    await pressAt(page, '.menu-list [role="menuitem"]', 0)
  } else {
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          window.addEventListener('popstate', resolve, { once: true })
          history.back()
        }),
    )
  }
}

const rest = async (page: Page) => {
  await answered(page)
  await page.waitForFunction(() => !document.documentElement.dataset.move)
  await settled(page)
}

/** いまの画面でできる操作を1つ選ぶ */
const choose = async (page: Page, random: () => number, canGoBack: boolean): Promise<Step> => {
  const steps: Step[] = []
  const menus = random() < 0.25
  for (const selector of menus ? MENUS : PRESSED) {
    const count = Math.min(await countOf(page, selector), 6)
    if (count > 0) steps.push({ kind: 'press', selector, index: Math.floor(random() * count) })
  }
  if (!menus && (await countOf(page, '.pick-sort'))) {
    steps.push({ kind: 'search', text: SEARCHES[Math.floor(random() * 3)] ?? '' })
    steps.push({ kind: 'sort', by: SORTS[Math.floor(random() * 2)] ?? 'due' })
  }
  if (!menus && (await countOf(page, '.deadlines [aria-haspopup]'))) steps.push({ kind: 'edit' })
  // デモの前のページまで戻らないように
  if (canGoBack) steps.push({ kind: 'back' })
  // 押せるものが無ければ、メニューから別の所へ移る
  return steps[Math.floor(random() * steps.length)] ?? choose(page, () => 0, canGoBack)
}

/** 見えているもの全部の、文字と場所 */
const screenOf = (page: Page) =>
  page.evaluate(() => {
    window.scrollTo(0, 0)
    for (const el of document.querySelectorAll('.projects-list, .pick-list')) el.scrollTop = 0
    const seen: string[] = []
    // 時計で変わるもの、時間で消えるお知らせ、回り続ける印（角度が毎回違う）は比べない
    const skipped = '.mini-timer, .pomodoro-clock, .toast-region, .spin, svg *'
    for (const el of document.querySelectorAll<HTMLElement>('#root *')) {
      if (el.closest(skipped) || el.getClientRects().length === 0) continue
      const { left, top, width, height } = el.getBoundingClientRect()
      const own = [...el.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join('')
      const name = `${el.tagName} ${el.getAttribute('class') ?? ''} ${own}`
      const { opacity, transform } = getComputedStyle(el)
      seen.push(
        `${name} | ${[left, top, width, height].map(Math.round).join(' ')} | ${opacity} ${transform}`,
      )
    }
    return { place: location.search, seen }
  })

/** 消えかけ・開きかけのまま残ったもの。動きなしの側も同じように壊れると比べても分からないので、別に見る */
const leftoverOf = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-phase]:not([data-phase="open"]), [data-exiting]')].map(
      (el) => el.className,
    ),
  )

const STEPS = 22
const SEEDS = [1, 2, 3, 4]

describe.concurrent('続けて操作しても、動きなしと同じ画面に行き着く', () => {
  for (const [title, viewport] of [
    ['PC', WIDE],
    ['スマホ', PHONE],
  ] as const) {
    for (const seed of SEEDS) {
      it(`${title}（種 ${seed}）`, { timeout: 60_000 }, async ({ expect }) => {
        const random = randomOf(seed)
        // 深い画面からも始める。ホームからだけだと、奥まで行く前に終わることが多い
        const from = ['?tab=home', '?tab=projects&p=1', '?tab=projects&p=3'][seed % 3] ?? ''
        const still = await openDemo(browser, from, { viewport, reducedMotion: 'reduce' })
        const moving = await openDemo(browser, from, { viewport })
        const errors: string[] = []
        moving.page.on('pageerror', (error) => errors.push(String(error)))
        moving.page.on('console', (message) => {
          if (message.type() === 'error') errors.push(message.text())
        })
        try {
          const steps: Step[] = []
          for (let i = 0; i < STEPS; i += 1) {
            // 移ったときに足した履歴には印がある（place.ts）
            const moved = await still.page.evaluate(() => history.state !== null)
            const last = steps.at(-1)
            const again =
              last?.kind === 'press' &&
              TOGGLES.includes(last.selector) &&
              random() < 0.5 &&
              (await countOf(still.page, last.selector)) > last.index
            const step = again ? { ...last, again: true } : await choose(still.page, random, moved)
            steps.push(step)
            await perform(still.page, step)
            await rest(still.page)
          }
          const told = JSON.stringify(steps)
          for (const [i, step] of steps.entries()) {
            await perform(moving.page, step)
            // 動きの途中（最長 320ms）に当たるよう、ばらばらに待つ。開閉の押し直しは、開ききる前に
            const next = steps[i + 1]
            const quick = next?.kind === 'press' && next.again
            await moving.page.waitForTimeout(random() * (quick ? 60 : 220))
          }
          await rest(moving.page)
          expect(await screenOf(moving.page), told).toEqual(await screenOf(still.page))
          expect(await leftoverOf(moving.page), told).toEqual([])
          expect(errors, told).toEqual([])
        } finally {
          await still.context.close()
          await moving.context.close()
        }
      })
    }
  }
})
