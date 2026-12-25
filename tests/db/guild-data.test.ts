import { getTableColumns, getTableName, is, Table } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { recordChange } from '../../src/db/change-notices.ts'
import type { Database } from '../../src/db/client.ts'
import { saveDigest } from '../../src/db/digests.ts'
import { deleteUserData, GUILD_SCOPED_TABLES, purgeGuildData } from '../../src/db/guild-data.ts'
import { createHelpRequest } from '../../src/db/help-requests.ts'
import { addKeyPoint, saveBoard } from '../../src/db/key-points.ts'
import { createPoll, setAnswers } from '../../src/db/polls.ts'
import { savePomodoro } from '../../src/db/pomodoros.ts'
import { markGuildLeft, setGuildPreferences } from '../../src/db/preferences.ts'
import { setFavorite } from '../../src/db/project-list.ts'
import { addDeadline, createProject } from '../../src/db/projects.ts'
import { createReminder } from '../../src/db/reminders.ts'
import * as schema from '../../src/db/schema.ts'
import { writeOverride } from '../../src/db/settings.ts'
import { createTask, joinProject, saveSubmission } from '../../src/db/tasks.ts'
import { createSession } from '../../src/db/web-sessions.ts'
import { purgeLeftGuilds } from '../../src/scheduler/retention.ts'
import { memoryDatabase } from '../helpers/db.ts'

const now = new Date('2026-11-30T03:00:00Z')
const daysLater = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60_000)

let db: Database
beforeEach(async () => {
  db = await memoryDatabase()
})

/** サーバー1つ分のデータを、全部の表に1行ずつ入れる */
async function fill(guildId: string, channelId: string, userId: string) {
  await createReminder(
    db,
    {
      kind: 'remind',
      guildId,
      channelId,
      userId,
      deliver: 'channel',
      content: 'x',
      dueAt: daysLater(1),
    },
    now,
  )
  await addKeyPoint(
    db,
    {
      guildId,
      channelId,
      messageId: `${guildId}-m`,
      messageUrl: 'https://discord.com',
      authorId: userId,
      addedBy: userId,
      note: 'n',
    },
    now,
  )
  await saveBoard(db, channelId, `${guildId}-board`, now)
  const project = await createProject(db, { guildId, channelId, name: 'p', createdBy: userId }, now)
  if (!project) throw new Error('プロジェクトを作れませんでした')
  const deadline = await addDeadline(
    db,
    { projectId: project.id, title: 'd', dueAt: daysLater(10), createdBy: userId },
    now,
  )
  await joinProject(db, { projectId: project.id, userId, displayName: userId, role: 'leader' }, now)
  await setFavorite(db, { userId, projectId: project.id }, true, now)
  const task = await createTask(
    db,
    {
      projectId: project.id,
      guildId,
      teamId: null,
      deadlineId: deadline.id,
      title: 't',
      assigneeId: userId,
      createdBy: userId,
    },
    now,
  )
  await createHelpRequest(
    db,
    {
      projectId: project.id,
      guildId,
      teamId: null,
      taskId: task.id,
      content: 'h',
      createdBy: userId,
    },
    now,
  )
  await saveSubmission(
    db,
    {
      projectId: project.id,
      deadlineId: deadline.id,
      teamId: null,
      url: 'https://example.com/',
      by: userId,
    },
    now,
  )
  await recordChange(
    db,
    {
      projectId: project.id,
      guildId,
      teamId: null,
      subject: 'deadline',
      subjectId: deadline.id,
      before: null,
      changedBy: userId,
    },
    now,
  )
  const poll = await createPoll(
    db,
    {
      guildId,
      channelId,
      title: 't',
      createdBy: userId,
      candidates: [{ label: 'a', startsAt: null }],
    },
    now,
  )
  await setAnswers(db, poll.poll.id, userId, 'yes', [poll.candidates[0]?.id ?? 0], now)
  await writeOverride(
    db,
    { guildId, scope: 'guild', scopeId: guildId, feature: 'polls', enabled: false, userId },
    now,
  )
  await setGuildPreferences(db, guildId, { timeZone: 'UTC' }, userId, now)
}

async function countAll() {
  const counts: Record<string, number> = {}
  for (const table of Object.values(schema)) {
    if (!is(table, Table)) continue
    counts[getTableName(table)] = (await db.select().from(table)).length
  }
  return counts
}

describe('サーバーのデータを消す', () => {
  it('guild_id を持つ表は、すべて消す対象に載っている', () => {
    const withGuild = Object.values(schema)
      .filter((table) => is(table, Table))
      .filter((table) => 'guildId' in getTableColumns(table as Table))
      .map((table) => getTableName(table as Table))
      .sort()
    expect(withGuild).toEqual([...GUILD_SCOPED_TABLES].sort())
  })

  it('そのサーバーの行だけを、子の表も含めて消す', async () => {
    await fill('g1', 'c1', 'u1')
    await fill('g2', 'c2', 'u2')
    const before = await countAll()
    await purgeGuildData(db, 'g1')
    const after = await countAll()
    for (const [name, count] of Object.entries(before)) {
      // 行があった表はどれも、ちょうど半分（もう1つのサーバーの分）が残る
      if (count > 0) expect(after[name], name).toBe(count / 2)
    }
  })

  it('外されてから30日たったサーバーだけを消す', async () => {
    await fill('g1', 'c1', 'u1')
    await markGuildLeft(db, 'g1', now)
    expect(await purgeLeftGuilds(db, daysLater(29))).toEqual([])
    expect(await purgeLeftGuilds(db, daysLater(30))).toEqual(['g1'])
    expect((await countAll()).projects).toBe(0)
  })
})

describe('自分のデータを消す', () => {
  it('本人のリマインダー・答え・タイマー・ログインだけを消し、チームのものは残す', async () => {
    await fill('g1', 'c1', 'u1')
    await fill('g2', 'c2', 'u2')
    await savePomodoro(
      db,
      'u1',
      {
        workMinutes: 25,
        breakMinutes: 5,
        phase: 'work',
        round: 1,
        status: 'stopped',
        phaseEndsAt: null,
        pausedRemainingMs: null,
      },
      null,
      now,
    )
    await createSession(
      db,
      { userId: 'u1', username: 'u1', avatarUrl: null, guildIds: ['g1'] },
      now,
    )
    await saveDigest(
      db,
      'u1',
      { enabled: true, hour: 9, timeZone: 'Asia/Tokyo', locale: 'ja' },
      now,
    )

    expect(await deleteUserData(db, 'u1')).toEqual({
      reminders: 1,
      pollAnswers: 1,
      pomodoro: true,
      digest: true,
      sessions: 1,
      events: 0,
      projects: 1,
      favorites: 1,
      helpRequests: 1,
    })
    const after = await countAll()
    expect(after.reminders).toBe(1)
    expect(after.poll_answers).toBe(1)
    expect(after.pomodoros).toBe(0)
    expect(after.member_digests).toBe(0)
    expect(after.web_sessions).toBe(0)
    // 要点とプロジェクトはチームのものなので残る
    expect(after.key_points).toBe(2)
    expect(after.projects).toBe(2)
    // タスクと提出もチームの記録なので残る。担当だけ外れる
    expect(after.tasks).toBe(2)
    expect(after.submissions).toBe(2)
    // ヘルプの依頼は、本人が困っていることを書いたものなので消す
    expect(after.help_requests).toBe(1)
    expect(after.project_members).toBe(1)
    expect(after.change_notices).toBe(1)
    expect(after.project_favorites).toBe(1)
  })
})
