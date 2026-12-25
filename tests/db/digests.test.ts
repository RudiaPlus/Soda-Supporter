import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import { claimDueDigests, getDigest, markDigestDelivery, saveDigest } from '../../src/db/digests.ts'
import { memoryDatabase } from '../helpers/db.ts'

// 2026-11-30 12:00 JST
const now = new Date('2026-11-30T03:00:00Z')
const settings = { enabled: true, hour: 15, timeZone: 'Asia/Tokyo', locale: 'ja' }

let db: Database
beforeEach(async () => {
  db = await memoryDatabase()
})

describe('saveDigest', () => {
  it('オンなら次に送る時刻を決め、オフなら消す', async () => {
    const on = await saveDigest(db, 'u1', settings, now)
    expect(on.nextAt?.toISOString()).toBe('2026-11-30T06:00:00.000Z')

    const off = await saveDigest(db, 'u1', { ...settings, enabled: false }, now)
    expect(off.nextAt).toBeNull()
    expect((await getDigest(db, 'u1'))?.enabled).toBe(false)
  })

  it('時刻を変えたら次に送る時刻も変わる', async () => {
    await saveDigest(db, 'u1', settings, now)
    const saved = await saveDigest(db, 'u1', { ...settings, hour: 9 }, now)
    expect(saved.nextAt?.toISOString()).toBe('2026-12-01T00:00:00.000Z')
  })
})

describe('claimDueDigests', () => {
  it('時刻が来た人だけを受け取り、次の日へ進める', async () => {
    await saveDigest(db, 'u1', settings, now)
    await saveDigest(db, 'u2', { ...settings, hour: 18 }, now)
    await saveDigest(db, 'u3', { ...settings, enabled: false }, now)

    const at = new Date('2026-11-30T06:00:30Z')
    const claimed = await claimDueDigests(db, at)
    expect(claimed.map((row) => row.userId)).toEqual(['u1'])
    expect(claimed[0]?.scheduledAt.toISOString()).toBe('2026-11-30T06:00:00.000Z')
    expect((await getDigest(db, 'u1'))?.nextAt?.toISOString()).toBe('2026-12-01T06:00:00.000Z')
  })

  it('見回りが重なっても、同じ人を二度受け取らない', async () => {
    await saveDigest(db, 'u1', settings, now)
    const at = new Date('2026-11-30T06:00:30Z')
    const [first, second] = await Promise.all([claimDueDigests(db, at), claimDueDigests(db, at)])
    expect([...(first ?? []), ...(second ?? [])]).toHaveLength(1)
    expect(await claimDueDigests(db, at)).toEqual([])
  })
})

describe('markDigestDelivery', () => {
  it('送れなかったことを覚え、送れたら消す', async () => {
    await saveDigest(db, 'u1', settings, now)
    await markDigestDelivery(db, 'u1', false)
    expect((await getDigest(db, 'u1'))?.dmFailed).toBe(true)
    await markDigestDelivery(db, 'u1', true)
    expect((await getDigest(db, 'u1'))?.dmFailed).toBe(false)
  })
})
