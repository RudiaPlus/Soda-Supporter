import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import { addDeadline, createProject, findProject, saveProjectBoard } from '../../src/db/projects.ts'
import type { Project } from '../../src/db/schema.ts'
import { refreshBoards, runDueAlerts, throttle } from '../../src/scheduler/deadlines.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'
import { fakeGateway, messageText } from '../helpers/gateway.ts'

const days = (n: number) => new Date(TEST_NOW.getTime() + n * 24 * 60 * 60_000)

let db: Database
let project: Project
beforeEach(async () => {
  db = await memoryDatabase()
  const created = await createProject(
    db,
    { guildId: 'g', channelId: 'board-channel', name: 'ハッカソン', createdBy: 'u' },
    TEST_NOW,
  )
  if (!created) throw new Error('作れませんでした')
  await saveProjectBoard(
    db,
    created.id,
    { channelId: 'board-channel', messageId: 'board-1', signature: null },
    TEST_NOW,
  )
  project = (await findProject(db, created.id)) as Project
})

describe('runDueAlerts', () => {
  it('時間が来たお知らせをボードのチャンネルに送り、ボードも描き直す', async () => {
    await addDeadline(
      db,
      { projectId: project.id, title: 'アルファ版', dueAt: days(2), createdBy: 'u' },
      TEST_NOW,
    )
    const gateway = fakeGateway()

    expect(await runDueAlerts(db, days(1.01), gateway)).toEqual({ sent: 1, retried: 0, failed: 0 })
    const [channelId, message] = gateway.send.mock.calls[0] ?? []
    expect(channelId).toBe('board-channel')
    expect(messageText(message)).toContain('あと1日：アルファ版')
    // ボードへのリンク
    expect(messageText(message)).toContain('https://discord.com/channels/g/board-channel/board-1')
    expect(gateway.edit).toHaveBeenCalledWith('board-channel', 'board-1', expect.anything())
  })

  it('登録していないサーバーには送らず、ボードも描き直さない。登録すれば届く', async () => {
    await addDeadline(
      db,
      { projectId: project.id, title: 'α', dueAt: days(2), createdBy: 'u' },
      TEST_NOW,
    )
    const gateway = fakeGateway()
    const at = days(1.01)
    expect((await runDueAlerts(db, at, gateway, undefined, ['other'])).sent).toBe(0)
    expect(await refreshBoards(db, at, gateway, undefined, ['other'])).toBe(0)
    expect(gateway.send).not.toHaveBeenCalled()
    expect(gateway.edit).not.toHaveBeenCalled()

    expect((await runDueAlerts(db, at, gateway, undefined, ['g'])).sent).toBe(1)
  })

  it('送れなければ数えて、あとで送り直す', async () => {
    await addDeadline(
      db,
      { projectId: project.id, title: 'α', dueAt: days(2), createdBy: 'u' },
      TEST_NOW,
    )
    const gateway = fakeGateway()
    gateway.send.mockRejectedValueOnce(new Error('Missing Access'))
    const onError = vi.fn()

    expect(await runDueAlerts(db, days(1.01), gateway, onError)).toEqual({
      sent: 0,
      retried: 1,
      failed: 0,
    })
    expect(onError).toHaveBeenCalled()
    // 1分後に送り直す
    expect(await runDueAlerts(db, new Date(days(1.01).getTime() + 61_000), gateway)).toMatchObject({
      sent: 1,
    })
  })
})

describe('refreshBoards', () => {
  it('中身が変わったボードだけ編集する', async () => {
    await addDeadline(
      db,
      { projectId: project.id, title: 'α', dueAt: days(10), createdBy: 'u' },
      TEST_NOW,
    )
    const gateway = fakeGateway()

    expect(await refreshBoards(db, TEST_NOW, gateway)).toBe(1)
    // 泡の数が変わらない程度の時間なら編集しない
    expect(await refreshBoards(db, new Date(TEST_NOW.getTime() + 60_000), gateway)).toBe(0)
    // 泡が減ったら編集する
    expect(await refreshBoards(db, days(3), gateway)).toBe(1)
    expect(gateway.edit).toHaveBeenCalledTimes(2)
  })

  it('ボードが消されていたら忘れて、ほかのボードは続ける', async () => {
    const gateway = fakeGateway()
    gateway.edit.mockRejectedValueOnce(Object.assign(new Error('Unknown Message'), { code: 10008 }))
    await refreshBoards(db, TEST_NOW, gateway)
    expect((await findProject(db, project.id))?.boardMessageId).toBeNull()
  })
})

describe('throttle', () => {
  it('決めた間隔より短い呼び出しは飛ばす', async () => {
    const fn = vi.fn(async () => {})
    const run = throttle(10 * 60_000, fn)
    await run(TEST_NOW)
    await run(new Date(TEST_NOW.getTime() + 60_000))
    await run(new Date(TEST_NOW.getTime() + 10 * 60_000))
    expect(fn).toHaveBeenCalledTimes(2)
  })
})
