import type { Browser } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ACTIONS, type Action, viewportOf } from './actions.ts'
import { measure, openBrowser, openDemo, SLOW } from './page.ts'

let browser: Browser
beforeAll(async () => {
  browser = await openBrowser()
})
afterAll(() => browser?.close())

// まだ跳ぶもの。直したらここから外す（外し忘れると、このテストが落ちて気づける）
const TODO: Partial<Record<keyof typeof ACTIONS, string>> = {}

// 動きを遅くして待つ時間がほとんどなので、別々のページで同時に進める
describe.concurrent('操作していないものが跳ばない', () => {
  for (const [name, action] of Object.entries<Action>(ACTIONS)) {
    const test = name in TODO ? it.fails : it
    test(action.title, async () => {
      const { context, page } = await openDemo(browser, action.search, viewportOf(action))
      try {
        await action.prepare?.(page)
        await page.addStyleTag({ content: SLOW })
        const { moved, jumps } = await measure(page, action.watch, () => action.run(page))
        if (action.moves) expect(moved).toBeGreaterThan(1)
        else expect(moved).toBeLessThan(1)
        expect(jumps).toEqual([])
      } finally {
        await context.close()
      }
    })
  }
})
