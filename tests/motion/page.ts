import {
  type Browser,
  type BrowserContext,
  chromium,
  type Page,
  type Request,
} from 'playwright-core'
import { demoUrl } from './demo.ts'

// 操作の前後で、操作していない要素がどう動いたかを毎フレーム測る（jumps.motion.ts）
// 動きは静止画1枚では確かめられないが、1フレームで大きく動いたこと（跳び）は数字で分かる

/** 1フレームでこれより大きく動いたら跳び */
const JUMP_PX = 24

/**
 * 動きの時間だけを10倍に伸ばす。元の速さだと、長い欄がなめらかに開くだけで1フレームに 100px ほど動き、跳びと見分けられない
 * 時間は styles.css のトークンにまとめてあるので、ここだけで全部の動きが遅くなり、瞬間の切り替わりはそのまま残る
 * 中身の動き（content）は元が短いので、1フレームで動く量がほかとそろう長さまで伸ばす
 */
export const SLOW =
  ':root { --motion-fast: 1200ms; --motion-content: 2000ms; --motion-base: 2000ms; --motion-slow: 3200ms; }'

export const WIDE = { width: 1440, height: 900 }
export const PHONE = { width: 390, height: 844 }

/** 入っているブラウザを使う。本体をダウンロードしないので、どれも無ければ入れるものを知らせる */
export async function openBrowser(): Promise<Browser> {
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel })
    } catch {
      // 次のブラウザを試す
    }
  }
  throw new Error('Google Chrome か Microsoft Edge を入れてください')
}

/** ページごとの、返事を待っている通信。つなぎっぱなしのもの（ポモドーロの知らせ）は入れない */
const waiting = new WeakMap<Page, Set<Request>>()

function watchRequests(page: Page) {
  const requests = new Set<Request>()
  waiting.set(page, requests)
  page.on('request', (request) => {
    if (request.resourceType() !== 'eventsource') requests.add(request)
  })
  page.on('requestfinished', (request) => requests.delete(request))
  page.on('requestfailed', (request) => requests.delete(request))
}

/**
 * 操作のあとの通信が終わるまで待つ
 * waitForLoadState('networkidle') は、ページを開いたときに1度待つだけで、そのあとの操作では待たずに返る
 * 混んでいるときに、読み込みの途中の画面を見てしまうため、自分で数える
 */
export async function answered(page: Page) {
  const requests = waiting.get(page)
  const until = Date.now() + 15_000
  for (let quiet = 0; quiet < 3; quiet = requests?.size ? 0 : quiet + 1) {
    if (Date.now() > until) throw new Error('通信が15秒たっても終わりません')
    await page.waitForTimeout(20)
  }
}

/** デモにログインして、場所（? から後ろ）を開く */
export async function openDemo(
  browser: Browser,
  search: string,
  options: Parameters<Browser['newContext']>[0] = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: WIDE, locale: 'ja-JP', ...options })
  const page = await context.newPage()
  watchRequests(page)
  await page.goto(`${demoUrl()}/auth/login`)
  await page.goto(`${demoUrl()}/${search}`)
  // 読み込みで動く分を数えないよう、字の読み込みまで待つ
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  return { context, page }
}

/** 動き終わるまで待つ */
export const settled = async (page: Page) => {
  // 押したことが画面に出てから見る
  await page.waitForTimeout(50)
  await page.waitForFunction(
    () =>
      // 泡やタイマーの輪は動き続けるので数えない（どちらも SVG）
      !document
        .getAnimations()
        .some(
          ({ playState, effect }) =>
            playState === 'running' &&
            effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY &&
            (effect as KeyframeEffect).target instanceof HTMLElement,
        ),
  )
  // 畳み終わった行を外すのは、動きが終わった次の描画
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
}

type Jump = { text: string; px: number; frame: number }

/**
 * run のあいだと、そのあと画面が止まるまで、selector に当たる要素の位置を毎フレーム測る
 * 前からあって残っている要素だけを見る。出てきたもの・消えたものは、動いたとは数えない
 */
export async function measure(
  page: Page,
  selector: string,
  run: () => Promise<unknown>,
): Promise<{ moved: number; jumps: Jump[] }> {
  // 読み込みの途中から測ると、見る要素がまだ無いことがある
  await page.locator(selector).first().waitFor()
  await settled(page)
  await page.evaluate((selector) => {
    const watched = [...document.querySelectorAll<HTMLElement>(selector)]
    const tops = watched.map((el) => el.getBoundingClientRect().top)
    const first = [...tops]
    const state = {
      jumps: [] as Jump[],
      still: 0,
      frame: 0,
      stopped: false,
      moved: () =>
        Math.max(
          0,
          ...watched.map((el, i) =>
            el.isConnected ? Math.abs(el.getBoundingClientRect().top - (first[i] ?? 0)) : 0,
          ),
        ),
    }
    let last = performance.now()
    const tick = (now: number) => {
      // コマ落ちしたら、その間に進んだ分は動いてよい
      const frames = Math.max(1, (now - last) / (1000 / 60))
      last = now
      state.frame += 1
      state.still += 1
      for (const [i, el] of watched.entries()) {
        // 消えた・隠れた要素は、大きさが無くなる
        if (!el.isConnected || el.getClientRects().length === 0) continue
        const top = el.getBoundingClientRect().top
        const px = Math.abs(top - (tops[i] ?? top)) / frames
        tops[i] = top
        if (px > 0) state.still = 0
        state.jumps.push({ text: el.textContent?.slice(0, 20) ?? '', px, frame: state.frame })
      }
      if (!state.stopped) requestAnimationFrame(tick)
    }
    Object.assign(window, { __motion: state })
    requestAnimationFrame(tick)
  }, selector)
  await run()
  // 返事を待ってから動くものもあるので、通信が終わり、しばらく動かなくなるまで待つ
  await answered(page)
  await settled(page)
  await page.waitForFunction(
    () => (window as unknown as { __motion: { still: number } }).__motion.still > 20,
  )
  return page.evaluate((limit) => {
    const { __motion: state } = window as unknown as {
      __motion: { jumps: Jump[]; stopped: boolean; moved: () => number }
    }
    state.stopped = true
    return { moved: state.moved(), jumps: state.jumps.filter((jump) => jump.px >= limit) }
  }, JUMP_PX)
}
