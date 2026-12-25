import { DiscordAPIError } from 'discord.js'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import { createEvent, createTeam, joinTeam } from '../../src/db/events.ts'
import {
  addDeadline,
  closeDeadline,
  createProject,
  endProject,
  reopenDeadline,
  saveProjectBoard,
  updateDeadline,
} from '../../src/db/projects.ts'
import { changeNotices, type Project, type Task, teams } from '../../src/db/schema.ts'
import { writeOverride } from '../../src/db/settings.ts'
import { createTask, joinProject, reviewSubmission, updateTask } from '../../src/db/tasks.ts'
import {
  noteDeadline,
  noteProject,
  noteTask,
  runChangeNotices,
  type ScopeOf,
  submitWork,
} from '../../src/services/change-notices.ts'
import { setWebBaseUrl } from '../../src/services/web-link.ts'
import { isWithinLimits, measureMessage } from '../../src/ui/limits.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'
import { fakeGateway, messageText } from '../helpers/gateway.ts'

const GUILD = '100000000000000001'
const CHANNEL = '200000000000000002'
const TEAM_CHANNEL = '200000000000000009'
const CATEGORY = '200000000000000100'
const LEADER = '300000000000000001'
const MEMBER = '300000000000000002'

const minutes = (n: number) => new Date(TEST_NOW.getTime() + n * 60_000)
const days = (n: number) => minutes(n * 24 * 60)
const scopeOf: ScopeOf = (guildId, channelId) => ({ guildId, channelId, categoryId: CATEGORY })

let db: Database
let project: Project
let gateway: ReturnType<typeof fakeGateway>
beforeEach(async () => {
  db = await memoryDatabase()
  gateway = fakeGateway()
  const created = await createProject(
    db,
    { guildId: GUILD, channelId: CHANNEL, name: 'ゲーム', createdBy: LEADER },
    TEST_NOW,
  )
  if (!created) throw new Error('作れませんでした')
  project = created
})
afterEach(() => setWebBaseUrl(undefined))

const run = (now = minutes(3)) => runChangeNotices(db, now, gateway, scopeOf)
const by = (userId: string, now = TEST_NOW) => ({ by: userId, now })
const sentText = (n = 0) => messageText(gateway.send.mock.calls[n]?.[1])
const mentioned = (n = 0) => gateway.send.mock.calls[n]?.[1].allowedMentions.users

it('登録していないサーバーには送らず、登録すれば届く', async () => {
  await noteDeadline(db, project, (await newDeadline()).id, null, by(LEADER))
  const runFor = (allowed: string[]) =>
    runChangeNotices(db, minutes(3), gateway, scopeOf, undefined, allowed)
  expect(await runFor(['other'])).toBe(0)
  expect(gateway.send).not.toHaveBeenCalled()
  expect(await runFor([GUILD])).toBe(1)
})

async function newDeadline(title = 'アルファ版') {
  return addDeadline(
    db,
    { projectId: project.id, title, dueAt: days(5), createdBy: LEADER },
    TEST_NOW,
  )
}

async function newTask(teamId: number | null, assigneeId: string | null): Promise<Task> {
  return createTask(
    db,
    {
      projectId: project.id,
      guildId: GUILD,
      teamId,
      deadlineId: null,
      title: 'タイトル画面',
      assigneeId,
      createdBy: LEADER,
    },
    TEST_NOW,
  )
}

async function newTeam() {
  const event = await createEvent(
    db,
    {
      projectId: project.id,
      guildId: GUILD,
      joinMode: 'assign',
      maxTeamSize: null,
      organizerRoleId: null,
      createdBy: LEADER,
    },
    TEST_NOW,
  )
  const team = await createTeam(
    db,
    {
      projectId: project.id,
      name: 'チームソーダ',
      capacity: null,
      recruiting: false,
      createdBy: LEADER,
    },
    TEST_NOW,
  )
  if (!team) throw new Error('チームを作れませんでした')
  for (const [userId, role] of [
    [LEADER, 'leader'],
    [MEMBER, 'member'],
  ] as const) {
    await joinTeam(
      db,
      { teamId: team.id, userId, role, addedBy: LEADER, by: 'assign', event },
      TEST_NOW,
    )
  }
  return team
}

describe('締め切りとプロジェクト', () => {
  it('続けて変えたものを1通にまとめ、だれにもメンションしない', async () => {
    const first = await newDeadline()
    await noteDeadline(db, project, first.id, null, by(LEADER))
    const second = await newDeadline('ベータ版')
    await noteDeadline(db, project, second.id, null, by(MEMBER, minutes(1)))

    expect(await run(minutes(2))).toBe(0)
    expect(await run(minutes(3))).toBe(1)
    expect(gateway.send.mock.calls[0]?.[0]).toBe(CHANNEL)
    expect(sentText()).toContain('追加：**アルファ版**')
    expect(sentText()).toContain('追加：**ベータ版**')
    expect(sentText()).toContain(`<@${LEADER}> ・ <@${MEMBER}>`)
    expect(mentioned()).toEqual([])
    // 送ったものは消えていて、二度送らない
    expect(await run(minutes(30))).toBe(0)
  })

  it('何度変えても、最初の日時といまの日時だけを出す', async () => {
    const deadline = await newDeadline()
    for (const day of [6, 7, 8]) {
      const { ...before } = deadline
      await updateDeadline(db, deadline.id, { dueAt: days(day) }, TEST_NOW)
      await noteDeadline(db, project, deadline.id, before, by(LEADER))
    }
    await run()
    const stamp = (date: Date) => `<t:${date.getTime() / 1000}:f>`
    expect(sentText()).toContain(`${stamp(days(5))} → ${stamp(days(8))}`)
    expect(sentText()).not.toContain(stamp(days(6)))
  })

  it('押し間違えて戻したら送らない', async () => {
    const deadline = await newDeadline()
    await closeDeadline(db, deadline.id, 'done', LEADER, TEST_NOW)
    await noteDeadline(db, project, deadline.id, deadline, by(LEADER))
    await reopenDeadline(db, deadline.id, TEST_NOW)
    await noteDeadline(db, project, deadline.id, { ...deadline, status: 'done' }, by(LEADER))
    expect(await run()).toBe(0)
    expect(gateway.send).not.toHaveBeenCalled()
  })

  it('終了したことを知らせる', async () => {
    await endProject(db, project.id, TEST_NOW)
    await noteProject(db, project, by(LEADER))
    await run()
    expect(sentText()).toContain('終了しました')
  })

  it('ボードを移したら、前のチャンネルに行き先を出す。前のチャンネルが消えていても失敗にしない', async () => {
    const move = async (channelId: string) => {
      await saveProjectBoard(
        db,
        project.id,
        { channelId, messageId: 'b', signature: null },
        TEST_NOW,
      )
      await noteProject(db, project, by(LEADER))
    }
    await move(TEAM_CHANNEL)
    await run()
    expect(gateway.send).toHaveBeenCalledTimes(1)
    expect(gateway.send.mock.calls[0]?.[0]).toBe(CHANNEL)
    expect(sentText()).toContain(`<#${TEAM_CHANNEL}>`)

    await move(TEAM_CHANNEL)
    gateway.send.mockRejectedValueOnce(new Error('Unknown Channel'))
    await run()
    expect(await db.select().from(changeNotices)).toEqual([])
  })
})

describe('タスクと提出', () => {
  it('チームのチャンネルに出し、新しい担当にだけメンションする', async () => {
    setWebBaseUrl('https://soda.example.com')
    const team = await newTeam()
    await db.update(teams).set({ textChannelId: TEAM_CHANNEL }).where(eq(teams.id, team.id))
    const task = await newTask(team.id, LEADER)
    const updated = await updateTask(db, task.id, { assigneeId: MEMBER }, LEADER, 0, TEST_NOW)
    if (!updated) throw new Error('変えられませんでした')
    await noteTask(db, updated, task, by(LEADER))
    await run()
    expect(gateway.send.mock.calls[0]?.[0]).toBe(TEAM_CHANNEL)
    expect(sentText()).toContain('チームソーダ（ゲーム）')
    expect(sentText()).toContain(`<@${LEADER}> → <@${MEMBER}>`)
    expect(sentText()).toContain(`team=${team.id}`)
    expect(mentioned()).toEqual([MEMBER])
  })

  it('チームのチャンネルがまだ無ければ、プロジェクトのチャンネルには出さない', async () => {
    const team = await newTeam()
    await noteTask(db, await newTask(team.id, MEMBER), null, by(LEADER))
    expect(await run()).toBe(0)
    expect(gateway.send).not.toHaveBeenCalled()
  })

  it('運営のタスクは、みんなが見るチャンネルに出さない', async () => {
    await newTeam()
    await noteTask(db, await newTask(null, MEMBER), null, by(LEADER))
    expect(await run()).toBe(0)
    expect(gateway.send).not.toHaveBeenCalled()
  })

  const submit = (deadlineId: number, userId: string) =>
    submitWork(
      db,
      { project, deadlineId, teamId: null, url: 'https://example.com/', by: userId },
      TEST_NOW,
    )

  it('提出したら、確認するリーダーにメンションする。リンクそのものは出さない', async () => {
    await joinProject(
      db,
      { projectId: project.id, userId: LEADER, displayName: 'l', role: 'leader' },
      TEST_NOW,
    )
    const deadline = await newDeadline()
    expect((await submit(deadline.id, MEMBER)).again).toBe(false)
    await run()
    expect(sentText()).toContain('提出：**アルファ版**')
    expect(sentText()).not.toContain('https://example.com/')
    expect(mentioned()).toEqual([LEADER])

    // リーダーが自分で出したら、自分には頼まない
    expect((await submit(deadline.id, LEADER)).again).toBe(true)
    await run()
    expect(sentText(1)).toContain('提出し直し')
    expect(sentText(1)).not.toContain('確認をお願いします')
    expect(mentioned(1)).toEqual([])
  })

  it('待っている間に確認が済んだ提出は出さない', async () => {
    const deadline = await newDeadline()
    await submit(deadline.id, MEMBER)
    await reviewSubmission(
      db,
      { deadlineId: deadline.id, teamId: null, review: { status: 'approved' }, by: LEADER },
      TEST_NOW,
    )
    expect(await run()).toBe(0)
  })
})

describe('送れないとき・オフのとき', () => {
  it('カテゴリーでオフにしていれば送らず、あとでオンにしても古いものは届かない', async () => {
    const set = (enabled: boolean) =>
      writeOverride(
        db,
        {
          guildId: GUILD,
          scope: 'category',
          scopeId: CATEGORY,
          feature: 'change-notices',
          enabled,
          userId: LEADER,
        },
        TEST_NOW,
      )
    await set(false)
    await noteDeadline(db, project, (await newDeadline()).id, null, by(LEADER))
    expect(await run()).toBe(0)
    await set(true)
    expect(await run(minutes(30))).toBe(0)
    expect(gateway.send).not.toHaveBeenCalled()
  })

  it('一時的な失敗は送り直し、3回だめならやめる', async () => {
    await noteDeadline(db, project, (await newDeadline()).id, null, by(LEADER))
    gateway.send.mockRejectedValue(new Error('失敗'))
    const onError = vi.fn()
    for (const at of [3, 6, 9, 12]) {
      await runChangeNotices(db, minutes(at), gateway, scopeOf, onError)
    }
    expect(gateway.send).toHaveBeenCalledTimes(3)
    expect(onError).toHaveBeenCalledTimes(3)
    expect(await db.select().from(changeNotices)).toEqual([])
  })

  it('権限が無ければ送り直さない', async () => {
    await noteDeadline(db, project, (await newDeadline()).id, null, by(LEADER))
    gateway.send.mockRejectedValue(
      new DiscordAPIError(
        { code: 50013, message: 'Missing Permissions' },
        50013,
        403,
        'POST',
        `https://discord.com/api/v10/channels/${CHANNEL}/messages`,
        {},
      ),
    )
    await run()
    expect(await db.select().from(changeNotices)).toEqual([])
  })

  it('長い名前の締め切りをたくさん変えても、Discord の上限に収まる', async () => {
    for (let i = 0; i < 30; i += 1) {
      const deadline = await newDeadline('*'.repeat(100))
      await noteDeadline(db, project, deadline.id, null, by(LEADER))
      await noteTask(db, await newTask(null, MEMBER), null, by(LEADER))
    }
    expect(await run()).toBe(1)
    const message = gateway.send.mock.calls[0]?.[1]
    if (!message) throw new Error('送っていません')
    expect(isWithinLimits(measureMessage(message))).toBe(true)
    expect(messageText(message)).toContain('ほか')
  })
})
