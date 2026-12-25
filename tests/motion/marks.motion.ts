import type { Browser, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, it } from 'vitest'
import { openBrowser, openDemo, PHONE, SLOW, settled, WIDE } from './page.ts'

// メニュー・タブ・絞り込みの、選んだ印の動き。印だけが滑り、中身はすぐ替わることを見る

let browser: Browser
beforeAll(async () => {
  browser = await openBrowser()
})
afterAll(() => browser?.close())

const TABLET = { width: 700, height: 800 }
const EVENT = '?tab=projects&p=1'

type Bar = {
  title: string
  search: string
  viewport: { width: number; height: number }
  /** 項目を並べている入れ物と、その中の項目 */
  root: string
  item: string
  /** 順に押す項目の名前 */
  names: [string, string, string]
  /** 替わる中身 */
  content: string
  /** 項目の大きさがどれも同じ */
  even?: boolean
  /** 先に下まで見ておく */
  scrolled?: boolean
}

const BARS: Bar[] = [
  {
    title: '左のメニュー',
    search: '?tab=home',
    viewport: WIDE,
    root: '.side',
    item: '.side-item',
    names: ['プロジェクト', 'サーバーの設定', 'ホーム'],
    even: true,
    content: '[role="tabpanel"]',
  },
  {
    title: 'スマホの下のタブ',
    search: '?tab=home',
    viewport: PHONE,
    root: '.tabs',
    item: '.tab',
    // 真ん中のホームで終わると、通り過ぎる途中に押すことになり、動く距離が無くなる
    names: ['メニュー', 'ホーム', 'プロジェクト'],
    even: true,
    content: '[role="tabpanel"]',
    scrolled: true,
  },
  {
    title: 'タブレットの上のタブ',
    search: '?tab=home',
    viewport: TABLET,
    root: '.tabs',
    item: '.tab',
    names: ['メニュー', 'ホーム', 'プロジェクト'],
    content: '[role="tabpanel"]',
  },
  ...[WIDE, PHONE].flatMap((viewport): Bar[] => [
    {
      title: `一覧の絞り込み（${viewport.width}px）`,
      search: viewport === WIDE ? EVENT : '?tab=projects',
      viewport,
      root: '.scopes',
      item: '.scope',
      names: ['終了', '実行中', '終了'],
      content: '.pick-list',
      scrolled: true,
    },
    {
      title: `締め切り・タスク・チーム（${viewport.width}px）`,
      search: EVENT,
      viewport,
      root: '.view-tabs',
      item: '.view-tab',
      names: ['タスク', 'チーム', '締め切り'],
      content: '.view-panel',
      scrolled: true,
    },
  ]),
]

type Frame = { left: number; top: number; right: number; bottom: number }

/** 見えている印の場所（入れ物から見て）と、選んだ項目からのずれ。印はいつも1つのはず */
const markOf = (page: Page, { root, item }: Bar) =>
  page.evaluate(
    ([root, item]) => {
      const box = document.querySelector(root as string)?.getBoundingClientRect()
      const marks = [...document.querySelectorAll<HTMLElement>(`${root} .mark`)].filter(
        (el) => el.getClientRects().length > 0,
      )
      const mark = marks[0]
      const chosen = mark?.closest(item as string)
      if (!box || !mark || !chosen) return null
      const at = mark.getBoundingClientRect()
      const to = chosen.getBoundingClientRect()
      return {
        count: marks.length,
        name: chosen.textContent ?? '',
        left: at.left - box.left,
        top: at.top - box.top,
        off: Math.max(Math.abs(at.left - to.left), Math.abs(at.right - to.right)),
        outside: Math.max(to.top - 3 - at.top, at.bottom - to.bottom - 3, 0),
      }
    },
    [root, item],
  )

/** 押して、そのあとの数コマの印の場所と、中身に付いている動きを取る */
const press = (page: Page, bar: Bar, name: string) =>
  page.evaluate(
    async ({ bar, name }) => {
      const root = document.querySelector(bar.root)
      const target = [...document.querySelectorAll<HTMLElement>(`${bar.root} ${bar.item}`)].find(
        (el) => el.textContent?.includes(name),
      )
      if (!root || !target) throw new Error(`${name} がありません`)
      const place = () => {
        const box = root.getBoundingClientRect()
        const marks = [...root.querySelectorAll<HTMLElement>('.mark')].filter(
          (el) => el.getClientRects().length > 0,
        )
        if (marks.length !== 1) throw new Error(`印が ${marks.length} 個あります`)
        const at = (marks[0] as HTMLElement).getBoundingClientRect()
        return {
          left: at.left - box.left,
          top: at.top - box.top,
          right: at.right - box.left,
          bottom: at.bottom - box.top,
        }
      }
      const before = place()
      target.click()
      // コマ落ちしたら、その間に進んだ分は動いてよい（page.ts の measure と同じ）
      const frames: (Frame & { skipped: number })[] = []
      const start = performance.now()
      let last = start
      const moving = new Set<string>()
      const properties = new Set<string>()
      // コマの数だけで区切ると、混んでいるときに動き始める前に見終わってしまう
      while (frames.length < 12 || last - start < 200) {
        const now = await new Promise<number>(requestAnimationFrame)
        frames.push({ ...place(), skipped: Math.max(1, (now - last) / (1000 / 60)) })
        last = now
        for (const { effect } of document.getAnimations()) {
          const { target, pseudoElement } = effect as KeyframeEffect
          if (pseudoElement?.startsWith('::view-transition')) moving.add(pseudoElement)
          if (target?.classList.contains('mark')) {
            for (const frame of (effect as KeyframeEffect).getKeyframes()) {
              for (const name of Object.keys(frame)) properties.add(name)
            }
          }
          // 泡やタイマーの輪（SVG）は中身そのもの。読み込みの枠は、出すまでの待ち時間
          if (
            target instanceof HTMLElement &&
            target.closest(bar.content) &&
            !target.closest('.loading')
          ) {
            moving.add(target.className)
          }
        }
      }
      return { before, frames, moving: [...moving], resized: properties.has('width') }
    },
    { bar, name },
  )

const distance = (a: Frame, b: Frame) =>
  Math.max(
    Math.abs(a.left - b.left),
    Math.abs(a.top - b.top),
    Math.abs(a.right - b.right),
    Math.abs(a.bottom - b.bottom),
  )

describe.concurrent('選んだ印', () => {
  for (const bar of BARS) {
    it(`${bar.title}: 印だけが前の項目から滑り、中身はすぐ替わる`, async ({ expect }) => {
      const { context, page } = await openDemo(browser, bar.search, { viewport: bar.viewport })
      try {
        await page.locator(`${bar.root} .mark`).first().waitFor({ state: 'attached' })
        await page.addStyleTag({ content: SLOW })
        if (bar.scrolled) await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
        await settled(page)

        // 滑っている途中で次を押しても、見えている位置から続く
        for (const name of bar.names) {
          const { before, frames, moving, resized } = await press(page, bar, name)
          expect(moving, name).toEqual([])
          // 大きさまで動かすと、移った先の重い画面を描いているあいだ止まって見える
          if (bar.even) expect(resized, name).toBe(false)
          let last = before
          for (const frame of frames) {
            // 遅くしているので、1コマで進むのは少しだけ。大きければ、瞬間で移ったか別の所から来ている
            expect(distance(frame, last) / frame.skipped, name).toBeLessThan(90)
            last = frame
          }
          expect(distance(last, before), name).toBeGreaterThan(1)
        }
        await settled(page)
        const end = await markOf(page, bar)
        expect(end?.count).toBe(1)
        expect(end?.name).toContain(bar.names[2])
        expect(end?.off).toBeLessThan(0.6)
        expect(end?.outside).toBe(0)
      } finally {
        await context.close()
      }
    })
  }

  it('止まったあとに幅を変えても、印は選んだ項目に付いてくる', async ({ expect }) => {
    const { context, page } = await openDemo(browser, EVENT, { viewport: PHONE })
    try {
      const bar = BARS.find(({ root }) => root === '.view-tabs') as Bar
      await page.locator('.view-tab', { hasText: 'チーム' }).click()
      // 滑っている途中で幅が変わる
      for (const width of [320, 700, 1300, 375]) {
        await page.setViewportSize({ width, height: 800 })
        await settled(page)
        const at = await markOf(page, bar)
        expect(at?.name).toBe('チーム')
        expect(at?.off, `${width}px`).toBeLessThan(0.6)
      }
    } finally {
      await context.close()
    }
  })

  it('矢印でもブラウザの戻るでも滑り、動きを減らす設定では動かさない', async ({ expect }) => {
    const running = (page: Page) =>
      page.evaluate(() =>
        document
          .getAnimations()
          .map(({ effect }) => (effect as KeyframeEffect).target as Element | null)
          .filter((el) => el?.classList.contains('mark'))
          .map((el) => el?.parentElement?.className.split(' ')[0])
          // 場所と大きさは別の動きなので、同じ印から2つ出る
          .filter((name, i, all) => all.indexOf(name) === i),
      )
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      const { context, page } = await openDemo(browser, '?tab=home', {
        viewport: WIDE,
        reducedMotion,
      })
      try {
        if (reducedMotion === 'no-preference') await page.addStyleTag({ content: SLOW })
        const only = (name: string) => (reducedMotion === 'reduce' ? [] : [name])
        await page.locator('.side-item', { hasText: 'プロジェクト' }).click()
        expect(await running(page)).toEqual(only('side-item'))
        await page.locator('.view-tab').first().waitFor()
        await settled(page)
        await page.locator('.view-tab').first().press('ArrowRight')
        expect(await running(page)).toEqual(only('view-tab'))
        await settled(page)
        await page.locator('.scope[data-selected] input').press('ArrowRight')
        expect(await running(page)).toEqual(only('scope'))
        await settled(page)
        await page.goBack()
        await page.locator('.side-item[aria-current]', { hasText: 'ホーム' }).waitFor()
        expect(await running(page)).toEqual(only('side-item'))
      } finally {
        await context.close()
      }
    }
  })
})
