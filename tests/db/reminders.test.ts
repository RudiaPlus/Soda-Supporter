import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import {
  cancelReminder,
  claimDueReminders,
  completeReminder,
  createReminder,
  findReminder,
  listUpcoming,
  MAX_ATTEMPTS,
  markFailed,
  markSent,
  type NewReminder,
  recoverReminders,
  scheduleReminder,
} from '../../src/db/reminders.ts'
import { memoryDatabase } from '../helpers/db.ts'

const now = new Date('2026-11-30T03:00:00Z')
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000)

const base: NewReminder = {
  kind: 'remind',
  guildId: '100000000000000001',
  channelId: '200000000000000002',
  userId: '300000000000000003',
  deliver: 'channel',
  content: 'ミーティング',
}

let db: Database
beforeEach(async () => {
  db = await memoryDatabase()
})

describe('リマインダーの保存', () => {
  it('時刻ありなら予約、なしなら下書きになる', async () => {
    expect((await createReminder(db, { ...base, dueAt: later(30) }, now)).status).toBe('scheduled')
    expect((await createReminder(db, base, now)).status).toBe('draft')
  })

  it('下書きに時刻を決めると予約になる。他人は変えられない', async () => {
    const draft = await createReminder(db, base, now)
    expect(await scheduleReminder(db, draft.id, 'someone-else', later(10), now)).toBeUndefined()
    const scheduled = await scheduleReminder(db, draft.id, base.userId, later(10), now)
    expect(scheduled?.status).toBe('scheduled')
    expect(scheduled?.dueAt).toEqual(later(10))
  })
})

describe('claimDueReminders', () => {
  it('時刻が来たものだけを近い順に受け取り、二度は受け取らない', async () => {
    await createReminder(db, { ...base, content: 'b', dueAt: later(5) }, now)
    await createReminder(db, { ...base, content: 'a', dueAt: later(1) }, now)
    await createReminder(db, { ...base, content: 'future', dueAt: later(60) }, now)

    const first = await claimDueReminders(db, later(10))
    expect(first.map((reminder) => reminder.content)).toEqual(['a', 'b'])
    expect(first.every((reminder) => reminder.status === 'sending')).toBe(true)
    expect(await claimDueReminders(db, later(10))).toEqual([])
  })
})

describe('送信後', () => {
  it('送れたら送信先を記録し、完了にできる', async () => {
    const reminder = await createReminder(db, { ...base, dueAt: later(1) }, now)
    await claimDueReminders(db, later(1))
    await markSent(db, reminder.id, { channelId: 'c', messageId: 'm' }, later(1))
    expect((await findReminder(db, reminder.id))?.deliveredMessageId).toBe('m')

    expect(await completeReminder(db, reminder.id, 'someone-else', later(2))).toBeUndefined()
    expect((await completeReminder(db, reminder.id, base.userId, later(2)))?.status).toBe('done')
  })

  it('送れなかったら少し後に再送し、上限で諦める', async () => {
    const reminder = await createReminder(db, { ...base, dueAt: later(1) }, now)
    let current = reminder
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const result = await markFailed(db, current, later(attempt))
      expect(result).toBe(attempt < MAX_ATTEMPTS ? 'retry' : 'failed')
      current = (await findReminder(db, reminder.id)) ?? current
    }
    expect(current.status).toBe('failed')
  })

  it('送ったあとでも、もう一度知らせる（スヌーズ）にできる', async () => {
    const reminder = await createReminder(db, { ...base, dueAt: later(1) }, now)
    await claimDueReminders(db, later(1))
    await markSent(db, reminder.id, { channelId: 'c', messageId: 'm' }, later(1))
    expect(
      (await scheduleReminder(db, reminder.id, base.userId, later(11), later(1)))?.status,
    ).toBe('scheduled')
  })
})

describe('一覧と取り消し', () => {
  it('本人の予約だけを近い順に出し、取り消したものは消える', async () => {
    const a = await createReminder(db, { ...base, content: 'a', dueAt: later(20) }, now)
    await createReminder(db, { ...base, content: 'b', dueAt: later(10) }, now)
    await createReminder(db, { ...base, userId: 'other', dueAt: later(5) }, now)

    expect((await listUpcoming(db, base.userId)).map((reminder) => reminder.content)).toEqual([
      'b',
      'a',
    ])
    expect(await cancelReminder(db, a.id, 'other', now)).toBeUndefined()
    await cancelReminder(db, a.id, base.userId, now)
    expect((await listUpcoming(db, base.userId)).map((reminder) => reminder.content)).toEqual(['b'])
  })
})

describe('recoverReminders', () => {
  it('送信中で止まったものを予約に戻し、古い下書きを消す', async () => {
    const stuck = await createReminder(db, { ...base, dueAt: later(1) }, now)
    await claimDueReminders(db, later(1))
    const oldDraft = await createReminder(db, base, now)
    const freshDraft = await createReminder(db, base, later(60 * 24))

    await recoverReminders(db, later(60 * 24 + 1))
    expect((await findReminder(db, stuck.id))?.status).toBe('scheduled')
    expect(await findReminder(db, oldDraft.id)).toBeUndefined()
    expect(await findReminder(db, freshDraft.id)).toBeDefined()
  })
})
