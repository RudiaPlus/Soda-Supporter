import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import { createReminder, findReminder } from '../../src/db/reminders.ts'
import type { Reminder } from '../../src/db/schema.ts'
import { createDiscordDeliver, type DeliveryClient } from '../../src/scheduler/deliver.ts'
import { runDueReminders, startScheduler } from '../../src/scheduler/reminders.ts'
import { memoryDatabase } from '../helpers/db.ts'

const now = new Date('2026-11-30T03:00:00Z')

let db: Database
beforeEach(async () => {
  db = await memoryDatabase()
})

async function due(deliver: 'channel' | 'dm' = 'channel') {
  return createReminder(
    db,
    {
      kind: 'remind',
      guildId: 'g',
      channelId: 'channel-1',
      userId: 'user-1',
      deliver,
      content: 'お知らせ',
      dueAt: new Date(now.getTime() - 1000),
    },
    new Date(now.getTime() - 60_000),
  )
}

describe('runDueReminders', () => {
  it('時間が来たものを送り、送信先を記録する', async () => {
    const reminder = await due()
    const deliver = vi.fn(async () => ({ channelId: 'channel-1', messageId: 'message-1' }))

    expect(await runDueReminders(db, now, deliver)).toEqual({ sent: 1, retried: 0, failed: 0 })
    expect(await findReminder(db, reminder.id)).toMatchObject({
      status: 'sent',
      deliveredMessageId: 'message-1',
    })
  })

  it('送れなかったら記録して、あとで再送できるようにする', async () => {
    const reminder = await due()
    const onError = vi.fn()
    const deliver = vi.fn(async () => {
      throw new Error('Discord が応答しない')
    })

    expect(await runDueReminders(db, now, deliver, onError)).toEqual({
      sent: 0,
      retried: 1,
      failed: 0,
    })
    expect(onError).toHaveBeenCalledOnce()
    expect((await findReminder(db, reminder.id))?.status).toBe('scheduled')
  })
})

describe('登録していないサーバーのリマインダー', () => {
  it('送らずに残し、登録すれば届く。ほかのサーバーと DM の分は止めない', async () => {
    const make = (guildId: string | null, seconds: number) =>
      createReminder(
        db,
        {
          kind: 'remind',
          guildId,
          channelId: 'c',
          userId: 'u',
          deliver: 'dm',
          content: 'x',
          dueAt: new Date(now.getTime() - seconds * 1000),
        },
        new Date(now.getTime() - 60_000),
      )
    // 1回に取り出す数（20件）より多く、先に時間が来たものを溜める
    for (let i = 0; i < 21; i++) await make('other', 30)
    const mine = await make('g', 1)
    const direct = await make(null, 1)
    const deliver = vi.fn(async (_reminder: Reminder) => ({ channelId: 'c', messageId: 'm' }))

    await runDueReminders(db, now, deliver, undefined, ['g'])
    expect(deliver.mock.calls.map(([row]) => row.id).sort()).toEqual([mine.id, direct.id].sort())
    expect((await runDueReminders(db, now, deliver, undefined, ['g', 'other'])).sent).toBe(20)
  })
})

describe('createDiscordDeliver', () => {
  function fakeClient({ channelFails = false, dmFails = false } = {}) {
    const channelSend = vi.fn(async () => {
      if (channelFails) throw new Error('権限がない')
      return { id: 'channel-message', channelId: 'channel-1' }
    })
    const dmSend = vi.fn(async () => {
      if (dmFails) throw new Error('DM を受け付けていない')
      return { id: 'dm-message', channelId: 'dm-channel' }
    })
    const client = {
      channels: { fetch: async () => ({ isSendable: () => true, send: channelSend }) },
      users: { fetch: async () => ({ send: dmSend }) },
    } as unknown as DeliveryClient
    return { client, channelSend, dmSend }
  }

  it('指定どおりの送り先に送る', async () => {
    const { client, channelSend, dmSend } = fakeClient()
    const deliver = createDiscordDeliver(client)
    expect(await deliver((await due('channel')) as Reminder)).toEqual({
      channelId: 'channel-1',
      messageId: 'channel-message',
    })
    expect(channelSend).toHaveBeenCalledOnce()
    expect(dmSend).not.toHaveBeenCalled()
  })

  it('チャンネルに送れなければ DM で知らせる', async () => {
    const { client } = fakeClient({ channelFails: true })
    expect((await createDiscordDeliver(client)(await due('channel'))).messageId).toBe('dm-message')
  })

  it('DM を閉じている人にはチャンネルで知らせる', async () => {
    const { client } = fakeClient({ dmFails: true })
    expect((await createDiscordDeliver(client)(await due('dm'))).messageId).toBe('channel-message')
  })

  it('どちらもだめなら最初の送り先のエラーを伝える', async () => {
    const { client } = fakeClient({ channelFails: true, dmFails: true })
    await expect(createDiscordDeliver(client)(await due('channel'))).rejects.toThrow('権限がない')
  })
})

describe('startScheduler', () => {
  beforeEach(() => {
    // 全部のタイマーを偽物にすると、テスト自体のタイムアウト判定や DB の処理まで止まってしまう
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('起動直後と一定間隔で呼び、前回が終わるまで重ねない', async () => {
    let finish: () => void = () => {}
    const tick = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
    const stop = startScheduler({ tick, intervalMs: 1000 })

    expect(tick).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(3000)
    // 1回目がまだ終わっていないので、次は呼ばれない
    expect(tick).toHaveBeenCalledTimes(1)

    finish()
    await vi.advanceTimersByTimeAsync(1000)
    expect(tick).toHaveBeenCalledTimes(2)
    stop()
  })
})
