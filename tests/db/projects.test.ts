import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import {
  addDeadline,
  claimDueAlerts,
  closeDeadline,
  createProject,
  endProject,
  listActiveProjects,
  listDeadlines,
  recoverAlerts,
  reopenDeadline,
  reopenProject,
  retryAlert,
} from '../../src/db/projects.ts'
import { deadlineAlerts } from '../../src/db/schema.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'

const GUILD = '100000000000000001'
const CHANNEL = '200000000000000002'
const USER = '300000000000000003'
const days = (n: number) => new Date(TEST_NOW.getTime() + n * 24 * 60 * 60_000)

let db: Database
beforeEach(async () => {
  db = await memoryDatabase()
})

async function project(name = 'ハッカソン2027') {
  const row = await createProject(
    db,
    { guildId: GUILD, channelId: CHANNEL, name, createdBy: USER },
    TEST_NOW,
  )
  if (!row) throw new Error('作れませんでした')
  return row
}

describe('プロジェクト', () => {
  it('同じサーバーで同じ名前は作れない', async () => {
    await project()
    const again = await createProject(
      db,
      { guildId: GUILD, channelId: CHANNEL, name: 'ハッカソン2027', createdBy: USER },
      TEST_NOW,
    )
    expect(again).toBeUndefined()
  })

  it('名前の一部で探せる。% や _ はそのままの文字として扱う', async () => {
    await project('ハッカソン2027')
    await project('100%_jam')
    expect((await listActiveProjects(db, GUILD, { query: 'ソン' })).map((p) => p.name)).toEqual([
      'ハッカソン2027',
    ])
    expect((await listActiveProjects(db, GUILD, { query: '%_' })).map((p) => p.name)).toEqual([
      '100%_jam',
    ])
  })

  it('終了すると一覧から消え、まだ送っていないお知らせも消える', async () => {
    const p = await project()
    await addDeadline(
      db,
      { projectId: p.id, title: 'α', dueAt: days(10), createdBy: USER },
      TEST_NOW,
    )
    await endProject(db, p.id, TEST_NOW)
    expect(await listActiveProjects(db, GUILD)).toEqual([])
    expect(await db.select().from(deadlineAlerts)).toEqual([])
  })

  it('再開すると一覧に戻り、これから先のお知らせだけを予約し直す', async () => {
    const p = await project()
    await addDeadline(
      db,
      { projectId: p.id, title: 'α', dueAt: days(2), createdBy: USER },
      TEST_NOW,
    )
    await endProject(db, p.id, TEST_NOW)
    // 1日たってから再開すると、1日前の段階は過ぎているので予約しない
    expect(await reopenProject(db, p.id, days(1.5))).toMatchObject({ status: 'active' })
    expect((await listActiveProjects(db, GUILD)).map((row) => row.id)).toEqual([p.id])
    const alerts = await db.select().from(deadlineAlerts)
    expect(alerts.map((alert) => alert.offsetMinutes)).toEqual([180, 0])
    // 終わっていないものは再開しない
    expect(await reopenProject(db, p.id, days(1.5))).toBeUndefined()
  })
})

describe('締め切りとお知らせ', () => {
  it('完了を未完了に戻すと、お知らせを予約し直す。取り消したものは戻さない', async () => {
    const p = await project()
    const done = await addDeadline(
      db,
      { projectId: p.id, title: 'α', dueAt: days(2), createdBy: USER },
      TEST_NOW,
    )
    const cancelled = await addDeadline(
      db,
      { projectId: p.id, title: 'β', dueAt: days(2), createdBy: USER },
      TEST_NOW,
    )
    await closeDeadline(db, done.id, 'done', USER, TEST_NOW)
    await closeDeadline(db, cancelled.id, 'cancelled', USER, TEST_NOW)
    expect(await reopenDeadline(db, done.id, TEST_NOW)).toMatchObject({
      status: 'open',
      closedBy: null,
    })
    expect(await reopenDeadline(db, cancelled.id, TEST_NOW)).toBeUndefined()
    const alerts = await db.select().from(deadlineAlerts)
    expect(alerts.map((alert) => alert.deadlineId)).toEqual([done.id, done.id, done.id])
  })

  it('追加すると、まだ先の段階のお知らせを予約する', async () => {
    const p = await project()
    await addDeadline(
      db,
      { projectId: p.id, title: 'α', dueAt: days(2), createdBy: USER },
      TEST_NOW,
    )
    const alerts = await db.select().from(deadlineAlerts)
    expect(alerts.map((alert) => alert.offsetMinutes)).toEqual([1440, 180, 0])
  })

  it('未完了は近い順、完了は新しい順に返し、取り消したものは出さない', async () => {
    const p = await project()
    const later = await addDeadline(
      db,
      { projectId: p.id, title: 'β', dueAt: days(9), createdBy: USER },
      TEST_NOW,
    )
    await addDeadline(
      db,
      { projectId: p.id, title: 'α', dueAt: days(3), createdBy: USER },
      TEST_NOW,
    )
    const gone = await addDeadline(
      db,
      { projectId: p.id, title: 'γ', dueAt: days(5), createdBy: USER },
      TEST_NOW,
    )
    await closeDeadline(db, later.id, 'done', USER, TEST_NOW)
    await closeDeadline(db, gone.id, 'cancelled', USER, TEST_NOW)

    const { open, closed } = await listDeadlines(db, p.id)
    expect(open.map((d) => d.title)).toEqual(['α'])
    expect(closed.map((d) => d.title)).toEqual(['β'])
  })

  it('完了にしたら、まだ送っていないお知らせは消える', async () => {
    const p = await project()
    const d = await addDeadline(
      db,
      { projectId: p.id, title: 'α', dueAt: days(2), createdBy: USER },
      TEST_NOW,
    )
    expect(await closeDeadline(db, d.id, 'done', USER, TEST_NOW)).toMatchObject({ closedBy: USER })
    expect(await db.select().from(deadlineAlerts)).toEqual([])
    // 二度目は何もしない
    expect(await closeDeadline(db, d.id, 'done', USER, TEST_NOW)).toBeUndefined()
  })

  it('止まっている間にたまったお知らせは、いちばん締め切りに近い段階だけ送る', async () => {
    const p = await project()
    await addDeadline(
      db,
      { projectId: p.id, title: 'α', dueAt: days(10), createdBy: USER },
      TEST_NOW,
    )
    // 1週間前と3日前の両方を過ぎた時点
    const claimed = await claimDueAlerts(db, days(7.5))
    expect(claimed.map((c) => c.alert.offsetMinutes)).toEqual([4320])
    expect(claimed[0]?.project.name).toBe('ハッカソン2027')
    // 同じものはもう受け取らない
    expect(await claimDueAlerts(db, days(7.5))).toEqual([])
  })

  it('送れなかったら少しあとに送り直し、3回で諦める', async () => {
    const p = await project()
    await addDeadline(
      db,
      { projectId: p.id, title: 'α', dueAt: days(0.05), createdBy: USER },
      TEST_NOW,
    )
    let alert = (await claimDueAlerts(db, days(0.06)))[0]?.alert
    expect(alert).toBeDefined()
    if (!alert) return
    expect(await retryAlert(db, alert, days(0.06))).toBe('retry')
    alert = { ...alert, attempts: 2 }
    expect(await retryAlert(db, alert, days(0.06))).toBe('failed')
  })

  it('起動時に送信中のものを予約へ戻す', async () => {
    const p = await project()
    await addDeadline(
      db,
      { projectId: p.id, title: 'α', dueAt: days(0.05), createdBy: USER },
      TEST_NOW,
    )
    await claimDueAlerts(db, days(0.06))
    await recoverAlerts(db, days(0.06))
    expect(await claimDueAlerts(db, days(0.06))).toHaveLength(1)
  })
})
