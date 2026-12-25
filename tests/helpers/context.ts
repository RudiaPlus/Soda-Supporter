import { tJa } from '../../src/i18n/index.ts'
import type { AppContext } from '../../src/interactions/router.ts'
import { memoryDatabase } from './db.ts'

// 2026-11-30（月）12:00 JST
export const TEST_NOW = new Date('2026-11-30T03:00:00Z')

/** テスト用の共通の道具。時計は止めておき、必要なら set で進める */
export async function testContext() {
  let current = TEST_NOW
  const ctx: AppContext = {
    db: await memoryDatabase(),
    now: () => current,
    timeZone: 'Asia/Tokyo',
    locale: 'ja',
    t: tJa,
    publicLocale: 'ja',
    tPublic: tJa,
  }
  return {
    ctx,
    setNow(date: Date) {
      current = date
    },
  }
}
