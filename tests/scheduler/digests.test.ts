import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DIGEST_LATE_MS } from '../../src/core/digest.ts'
import type { Database } from '../../src/db/client.ts'
import { getDigest, saveDigest } from '../../src/db/digests.ts'
import { createEvent } from '../../src/db/events.ts'
import { addDeadline, createProject } from '../../src/db/projects.ts'
import { createTask, joinProject } from '../../src/db/tasks.ts'
import { runDueDigests } from '../../src/scheduler/digests.ts'
import { memoryDatabase } from '../helpers/db.ts'
import { fakeDm, messageText } from '../helpers/gateway.ts'

// 2026-11-30 12:00 JST に 15時で設定し、15時の見回りで送る
const setAt = new Date('2026-11-30T03:00:00Z')
const due = new Date('2026-11-30T06:00:10Z')
const settings = { enabled: true, hour: 15, timeZone: 'Asia/Tokyo', locale: 'ja' }

let db: Database
let projectId: number
beforeEach(async () => {
  db = await memoryDatabase()
  const project = await createProject(
    db,
    { guildId: 'g1', channelId: 'c1', name: 'ゲームジャム', createdBy: 'lead' },
    setAt,
  )
  if (!project) throw new Error('作れませんでした')
  projectId = project.id
  await joinProject(db, { projectId, userId: 'u1', displayName: 'はると', role: 'member' }, setAt)
})

async function addTask(title: string, guildId = 'g1', id = projectId) {
  await createTask(
    db,
    {
      projectId: id,
      guildId,
      teamId: null,
      deadlineId: null,
      title,
      assigneeId: 'u1',
      createdBy: 'lead',
    },
    setAt,
  )
}

function deps(dm = fakeDm(), guilds = [{ id: 'g1', name: 'ソーダ部' }]) {
  return { db, dm, guilds: () => guilds, webUrl: 'http://localhost:5173' }
}

describe('runDueDigests', () => {
  it('運営のタスクは、いまも運営の人にだけ送る', async () => {
    await addTask('会場を押さえる')
    await createEvent(
      db,
      {
        projectId,
        guildId: 'g1',
        joinMode: 'assign',
        maxTeamSize: null,
        organizerRoleId: 'r1',
        createdBy: 'lead',
      },
      setAt,
    )
    await saveDigest(db, 'u1', settings, setAt)
    const left = { ...deps(), member: async () => ({ manageGuild: false, roleIds: [] }) }
    expect(await runDueDigests(left, due)).toMatchObject({ sent: 0, skipped: 1 })

    const organizer = { ...deps(), member: async () => ({ manageGuild: false, roleIds: ['r1'] }) }
    expect(await runDueDigests(organizer, new Date(due.getTime() + 86_400_000))).toMatchObject({
      sent: 1,
    })
    expect(messageText(organizer.dm.send.mock.calls[0]?.[1])).toContain('ゲームジャム › 運営')
  })

  it('時刻が来たら、自分のタスクと締め切りを1通の DM で送る', async () => {
    await addTask('タイトルのロゴ')
    await addDeadline(
      db,
      {
        projectId,
        title: 'アルファ版',
        dueAt: new Date('2026-12-02T03:00:00Z'),
        createdBy: 'lead',
      },
      setAt,
    )
    await saveDigest(db, 'u1', settings, setAt)
    const d = deps()

    expect(await runDueDigests(d, due)).toEqual({ sent: 1, skipped: 0, failed: 0 })
    const [userId, message] = d.dm.send.mock.calls[0] ?? []
    expect(userId).toBe('u1')
    const text = messageText(message)
    expect(text).toContain('ソーダ部')
    expect(text).toContain('タイトルのロゴ')
    expect(text).toContain('アルファ版')
    expect(text).toContain('http://localhost:5173')
    // 同じ見回りをもう一度回しても、二度は送らない
    expect(await runDueDigests(d, due)).toEqual({ sent: 0, skipped: 0, failed: 0 })
  })

  it('伝えることが無い日は送らず、次の日の時刻へ進める', async () => {
    await saveDigest(db, 'u1', settings, setAt)
    const d = deps()
    expect(await runDueDigests(d, due)).toEqual({ sent: 0, skipped: 1, failed: 0 })
    expect(d.dm.send).not.toHaveBeenCalled()
    expect((await getDigest(db, 'u1'))?.nextAt?.toISOString()).toBe('2026-12-01T06:00:00.000Z')
  })

  it('2時間を超えて遅れたら送らない（Bot が止まっていた日）', async () => {
    await addTask('タイトルのロゴ')
    await saveDigest(db, 'u1', settings, setAt)
    const d = deps()
    const late = new Date(new Date('2026-11-30T06:00:00Z').getTime() + DIGEST_LATE_MS + 1)
    expect(await runDueDigests(d, late)).toEqual({ sent: 0, skipped: 1, failed: 0 })
    expect(d.dm.send).not.toHaveBeenCalled()
  })

  it('DM を送れなければ覚えておき、次に送れたら消す', async () => {
    await addTask('タイトルのロゴ')
    await saveDigest(db, 'u1', settings, setAt)
    const dm = fakeDm()
    dm.state.fail = true
    const onError = vi.fn()

    expect(await runDueDigests(deps(dm), due, onError)).toEqual({ sent: 0, skipped: 0, failed: 1 })
    expect(onError).toHaveBeenCalledOnce()
    expect((await getDigest(db, 'u1'))?.dmFailed).toBe(true)

    dm.state.fail = false
    expect(await runDueDigests(deps(dm), new Date('2026-12-01T06:00:10Z'))).toEqual({
      sent: 1,
      skipped: 0,
      failed: 0,
    })
    expect((await getDigest(db, 'u1'))?.dmFailed).toBe(false)
  })

  it('Bot がいなくなったサーバーの分は載せない', async () => {
    const other = await createProject(
      db,
      { guildId: 'g2', channelId: 'c2', name: '外されたサーバー', createdBy: 'lead' },
      setAt,
    )
    if (!other) throw new Error('作れませんでした')
    await joinProject(
      db,
      { projectId: other.id, userId: 'u1', displayName: 'はると', role: 'member' },
      setAt,
    )
    await addTask('残っているタスク')
    await addTask('外されたサーバーのタスク', 'g2', other.id)
    await saveDigest(db, 'u1', settings, setAt)
    const d = deps()

    await runDueDigests(d, due)
    const text = messageText(d.dm.send.mock.calls[0]?.[1])
    expect(text).toContain('残っているタスク')
    expect(text).not.toContain('外されたサーバーのタスク')
  })
})
