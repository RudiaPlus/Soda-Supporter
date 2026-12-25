import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import { getPomodoro, savePomodoro } from '../../src/db/pomodoros.ts'
import { runDuePomodoros } from '../../src/scheduler/pomodoros.ts'
import { changePomodoro } from '../../src/services/pomodoro.ts'
import { createPomodoroEvents, type PomodoroChange } from '../../src/services/pomodoro-events.ts'
import { memoryDatabase } from '../helpers/db.ts'
import { fakeDm, messageText } from '../helpers/gateway.ts'

const USER = '300000000000000003'
const T0 = new Date('2026-11-30T03:00:00Z')
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000)

let db: Database
let dm: ReturnType<typeof fakeDm>
beforeEach(async () => {
  db = await memoryDatabase()
  dm = fakeDm()
})

describe('changePomodoro', () => {
  it('始めると1人1行で保存し、作業の DM をすぐ送る', async () => {
    const result = await changePomodoro({ db, dm }, USER, 'start', T0)
    expect(result.ok).toBe(true)
    expect(dm.send).toHaveBeenCalledTimes(1)
    expect(messageText(dm.send.mock.calls[0]?.[1])).toContain('作業の時間です')
    await changePomodoro({ db, dm }, USER, 'start', at(1))
    const row = await getPomodoro(db, USER)
    expect(row?.dmMessageId).toBe('dm-msg-2')
    // 始め直したら、前の DM は消す
    expect(dm.remove).toHaveBeenCalledWith({ channelId: 'dm-1', messageId: 'dm-msg-1' })
  })

  it('一時停止などは今の DM を書き換え、新しく送らない', async () => {
    await changePomodoro({ db, dm }, USER, 'start', T0)
    await changePomodoro({ db, dm }, USER, 'pause', at(3))
    expect(dm.send).toHaveBeenCalledTimes(1)
    expect(messageText(dm.edit.mock.calls[0]?.[1])).toContain('一時停止中')
  })

  it('ボタンで押したときは DM を触らず、そのメッセージを今の DM として覚える', async () => {
    await changePomodoro({ db, dm }, USER, 'start', T0)
    const here = { channelId: 'dm-1', messageId: 'dm-msg-1' }
    await changePomodoro({ db, dm }, USER, 'skip', at(1), { updatedInPlace: here })
    expect(dm.edit).not.toHaveBeenCalled()
    expect(dm.remove).not.toHaveBeenCalled()
  })

  it('止まっているタイマーには、始める以外の操作をしない', async () => {
    expect(await changePomodoro({ db, dm }, USER, 'pause', T0)).toEqual({
      ok: false,
      reason: 'none',
    })
    await changePomodoro({ db, dm }, USER, 'start', T0)
    await changePomodoro({ db, dm }, USER, 'stop', at(1))
    expect(await changePomodoro({ db, dm }, USER, 'skip', at(2))).toEqual({
      ok: false,
      reason: 'none',
    })
  })

  it('DM を送れなくてもタイマーは動き、送れなかったことを覚える', async () => {
    dm.state.fail = true
    const result = await changePomodoro({ db, dm }, USER, 'start', T0)
    expect(result.ok && result.row.status).toBe('running')
    expect((await getPomodoro(db, USER))?.dmFailed).toBe(true)
  })
})

describe('画面への知らせ', () => {
  it('操作したら action、時間で区切りが進んだら phase を本人にだけ知らせる', async () => {
    const events = createPomodoroEvents()
    const mine: PomodoroChange[] = []
    const others: PomodoroChange[] = []
    const stopMine = events.subscribe(USER, (change) => mine.push(change))
    events.subscribe('999', (change) => others.push(change))
    await changePomodoro({ db, dm, events }, USER, 'start', T0)
    await runDuePomodoros({ db, dm, events }, at(25))
    expect(mine).toEqual(['action', 'phase'])
    expect(others).toEqual([])
    // 画面を閉じたら（購読をやめたら）もう届かない
    stopMine()
    await changePomodoro({ db, dm, events }, USER, 'stop', at(26))
    expect(mine).toEqual(['action', 'phase'])
  })

  it('何も変わらなかった操作は知らせない', async () => {
    const events = createPomodoroEvents()
    const mine: PomodoroChange[] = []
    events.subscribe(USER, (change) => mine.push(change))
    await changePomodoro({ db, dm, events }, USER, 'pause', T0)
    expect(mine).toEqual([])
  })
})

describe('savePomodoro', () => {
  it('読んだあとにほかで書き換えられていたら書かない', async () => {
    await changePomodoro({ db, dm }, USER, 'start', T0)
    const row = await getPomodoro(db, USER)
    if (!row) throw new Error('保存されていません')
    await changePomodoro({ db, dm }, USER, 'pause', at(1))
    expect(
      await savePomodoro(db, USER, { ...row, status: 'stopped' }, row.version, at(2)),
    ).toBeUndefined()
  })
})

describe('runDuePomodoros', () => {
  it('区切りが来たら新しい DM を送り、前の DM を消す', async () => {
    await changePomodoro({ db, dm }, USER, 'start', T0)
    await runDuePomodoros({ db, dm }, at(24))
    expect(dm.send).toHaveBeenCalledTimes(1)
    await runDuePomodoros({ db, dm }, at(25))
    expect(dm.send).toHaveBeenCalledTimes(2)
    expect(messageText(dm.send.mock.calls[1]?.[1])).toContain('休憩の時間です')
    expect(dm.remove).toHaveBeenCalledWith({ channelId: 'dm-1', messageId: 'dm-msg-1' })
    // 同じ区切りで二度は送らない
    await runDuePomodoros({ db, dm }, at(25.1))
    expect(dm.send).toHaveBeenCalledTimes(2)
  })

  it('DM を送れなくても区切りは進む', async () => {
    await changePomodoro({ db, dm }, USER, 'start', T0)
    dm.state.fail = true
    await runDuePomodoros({ db, dm }, at(25))
    expect((await getPomodoro(db, USER))?.phase).toBe('break')
  })

  it('止めているタイマーは進めない', async () => {
    await changePomodoro({ db, dm }, USER, 'start', T0)
    await changePomodoro({ db, dm }, USER, 'pause', at(1))
    await runDuePomodoros({ db, dm }, at(60))
    expect(dm.send).toHaveBeenCalledTimes(1)
  })
})
