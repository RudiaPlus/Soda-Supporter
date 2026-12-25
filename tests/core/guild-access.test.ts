import { describe, expect, it } from 'vitest'
import { isGuildAllowed } from '../../src/core/guild-access.ts'

describe('isGuildAllowed', () => {
  it('一覧が無ければどのサーバーでも、あれば載っているサーバーだけで動く', () => {
    expect(isGuildAllowed(undefined, 'a')).toBe(true)
    expect(isGuildAllowed(['a'], 'a')).toBe(true)
    expect(isGuildAllowed(['a'], 'b')).toBe(false)
  })

  it('サーバーの外（DM）は限らない', () => {
    expect(isGuildAllowed(['a'], null)).toBe(true)
  })
})
