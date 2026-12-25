import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import { markGuildLeft, setGuildPreferences } from '../../src/db/preferences.ts'
import { createProject } from '../../src/db/projects.ts'
import { declineGuild, type JoinedGuild } from '../../src/services/guild-access.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'

let db: Database
beforeEach(async () => {
  db = await memoryDatabase()
})

function joined(send = vi.fn(async (_message: string) => ({}))) {
  const leave = vi.fn(async () => ({}))
  const guild = { id: 'g', preferredLocale: 'ja', leave, systemChannel: { send } }
  return { guild: guild as unknown as JoinedGuild, leave, send }
}

describe('登録していないサーバーに招待されたとき', () => {
  it('理由を伝えてから抜ける', async () => {
    const { guild, leave, send } = joined()
    expect(await declineGuild(db, guild)).toBe('left')
    expect(send.mock.calls[0]?.[0]).toContain('登録したサーバーだけ')
    expect(leave).toHaveBeenCalledOnce()
  })

  it('伝えられなくても、伝える場所が無くても抜ける', async () => {
    const failing = joined(vi.fn(async () => Promise.reject(new Error('Missing Permissions'))))
    expect(await declineGuild(db, failing.guild)).toBe('left')
    expect(failing.leave).toHaveBeenCalledOnce()

    const silent = joined()
    expect(await declineGuild(db, { ...silent.guild, systemChannel: null })).toBe('left')
    expect(silent.leave).toHaveBeenCalledOnce()
  })

  it('データが残っているサーバーからは抜けず、何も送らない', async () => {
    await createProject(db, { guildId: 'g', channelId: 'c', name: 'p', createdBy: 'u' }, TEST_NOW)
    const { guild, leave, send } = joined()
    expect(await declineGuild(db, guild)).toBe('kept')
    expect(leave).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('変えた設定だけがあるサーバーからも抜けない', async () => {
    await setGuildPreferences(db, 'g', { timeZone: 'Asia/Tokyo' }, 'u', TEST_NOW)
    expect(await declineGuild(db, joined().guild)).toBe('kept')
  })

  it('前に抜けた記録だけなら、もう一度抜ける', async () => {
    await markGuildLeft(db, 'g', TEST_NOW)
    expect(await declineGuild(db, joined().guild)).toBe('left')
  })
})
