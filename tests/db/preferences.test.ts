import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import {
  getGuildPreferences,
  guildsLeftBefore,
  markGuildLeft,
  markGuildReturned,
  setGuildPreferences,
} from '../../src/db/preferences.ts'
import { memoryDatabase } from '../helpers/db.ts'

const now = new Date('2026-11-30T03:00:00Z')
const daysLater = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60_000)

let db: Database
beforeEach(async () => {
  db = await memoryDatabase()
})

describe('サーバーの設定', () => {
  it('決めていなければ何も返さない', async () => {
    expect(await getGuildPreferences(db, 'g')).toBeUndefined()
  })

  it('タイムゾーンと言語を別々に変えられ、片方を変えてももう片方は残る', async () => {
    await setGuildPreferences(db, 'g', { timeZone: 'America/New_York' }, 'admin', now)
    await setGuildPreferences(db, 'g', { locale: 'ja' }, 'admin', daysLater(1))
    expect(await getGuildPreferences(db, 'g')).toMatchObject({
      timeZone: 'America/New_York',
      locale: 'ja',
      updatedBy: 'admin',
    })
  })

  it('null で「決めていない」に戻す', async () => {
    await setGuildPreferences(db, 'g', { timeZone: 'UTC' }, 'admin', now)
    await setGuildPreferences(db, 'g', { timeZone: null }, 'admin', now)
    expect((await getGuildPreferences(db, 'g'))?.timeZone).toBeNull()
  })
})

describe('Bot が外されたサーバー', () => {
  it('外された日より前の日を指定しても出てこない', async () => {
    await markGuildLeft(db, 'g', now)
    expect(await guildsLeftBefore(db, daysLater(-1))).toEqual([])
    expect(await guildsLeftBefore(db, daysLater(30))).toEqual(['g'])
  })

  it('戻ってきたら消す予定から外れ、設定は残る', async () => {
    await setGuildPreferences(db, 'g', { timeZone: 'UTC' }, 'admin', now)
    await markGuildLeft(db, 'g', now)
    await markGuildReturned(db, 'g', daysLater(3))
    expect(await guildsLeftBefore(db, daysLater(30))).toEqual([])
    expect((await getGuildPreferences(db, 'g'))?.timeZone).toBe('UTC')
  })
})
