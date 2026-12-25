import { describe, expect, it } from 'vitest'
import {
  createLoginLimit,
  LOGIN_LIMIT_PER_CLIENT,
  LOGIN_LIMIT_TOTAL,
  LOGIN_WINDOW_MS,
} from '../../src/web/login-limit.ts'

const now = new Date('2026-11-30T03:00:00Z')

describe('ログインの試しすぎ', () => {
  it('同じ接続元から失敗が続くと止め、ほかの人は止めない。1分たつと戻る', () => {
    const limit = createLoginLimit()
    for (let i = 0; i < LOGIN_LIMIT_PER_CLIENT; i++) expect(limit.begin('a', now)).toBeDefined()
    expect(limit.begin('a', now)).toBeUndefined()
    expect(limit.begin('b', now)).toBeDefined()
    expect(limit.begin('a', new Date(now.getTime() + LOGIN_WINDOW_MS))).toBeDefined()
  })

  it('成功した分は数えない。会場の同じ Wi-Fi から大勢がログインしても止めない', () => {
    const limit = createLoginLimit()
    for (let i = 0; i < LOGIN_LIMIT_TOTAL * 2; i++) {
      const succeeded = limit.begin('会場', now)
      expect(succeeded).toBeDefined()
      succeeded?.()
    }
  })

  it('接続元を変えながら試されても、全体の数で止める', () => {
    const limit = createLoginLimit()
    for (let i = 0; i < LOGIN_LIMIT_TOTAL; i++) limit.begin(`c${i}`, now)
    expect(limit.begin('新しい人', now)).toBeUndefined()
  })

  it('次の1分になってから成功しても、新しい分の数を減らさない', () => {
    const limit = createLoginLimit()
    const succeeded = limit.begin('a', now)
    const next = new Date(now.getTime() + LOGIN_WINDOW_MS)
    for (let i = 0; i < LOGIN_LIMIT_PER_CLIENT; i++) limit.begin('a', next)
    succeeded?.()
    expect(limit.begin('a', next)).toBeUndefined()
  })
})
