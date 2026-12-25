import { beforeEach, describe, expect, it } from 'vitest'
import { formatPilotReport } from '../../scripts/pilot-report-format.ts'
import type { Database } from '../../src/db/client.ts'
import { saveDigest } from '../../src/db/digests.ts'
import { closeHelpRequest, createHelpRequest } from '../../src/db/help-requests.ts'
import { addKeyPoint } from '../../src/db/key-points.ts'
import { buildPilotReport } from '../../src/db/pilot-report.ts'
import { addDeadline, closeDeadline, createProject } from '../../src/db/projects.ts'
import { completeReminder, createReminder, markSent } from '../../src/db/reminders.ts'
import { createTask, joinProject, saveSubmission, updateTask } from '../../src/db/tasks.ts'
import { createSession } from '../../src/db/web-sessions.ts'
import { memoryDatabase } from '../helpers/db.ts'

const GUILD = '100000000000000001'
const OTHER_GUILD = '100000000000000009'
const CHANNEL = '200000000000000002'
const ME = '300000000000000003'
const YOU = '300000000000000004'
const FROM = new Date('2027-01-01T00:00:00Z')
const TO = new Date('2027-02-01T00:00:00Z')
const NOW = new Date('2027-02-03T00:00:00Z')
const day = (n: number) => new Date(FROM.getTime() + n * 24 * 60 * 60_000)

let db: Database
beforeEach(async () => {
  db = await memoryDatabase()
})

async function seed() {
  const project = await createProject(
    db,
    { guildId: GUILD, channelId: CHANNEL, name: 'ひみつのプロジェクト名', createdBy: ME },
    day(0),
  )
  if (!project) throw new Error('プロジェクトを作れませんでした')
  await joinProject(
    db,
    { projectId: project.id, userId: ME, displayName: 'わたしの名前', role: 'leader' },
    day(0),
  )
  await joinProject(
    db,
    { projectId: project.id, userId: YOU, displayName: 'あなた', role: 'member' },
    day(0),
  )

  // リマインダー: 届いて完了・届いただけ・まだ・下書き（数えない）・期間の外（数えない）
  const remind = (content: string, at: Date, kind: 'remind' | 'later-reply' = 'remind') =>
    createReminder(
      db,
      {
        kind,
        guildId: GUILD,
        channelId: CHANNEL,
        userId: ME,
        deliver: 'channel',
        content,
        dueAt: at,
      },
      at,
    )
  const doneOne = await remind('ひみつの内容', day(1))
  await markSent(db, doneOne.id, { channelId: CHANNEL, messageId: '1' }, day(1))
  await completeReminder(db, doneOne.id, ME, day(2))
  const sentOne = await remind('届いただけ', day(20))
  await markSent(db, sentOne.id, { channelId: CHANNEL, messageId: '2' }, day(20))
  await remind('あとで返す', day(25), 'later-reply')
  await createReminder(
    db,
    {
      kind: 'later-reply',
      guildId: GUILD,
      channelId: CHANNEL,
      userId: ME,
      deliver: 'dm',
      content: '下書き',
    },
    day(3),
  )
  await remind('期間の前', new Date('2026-12-20T00:00:00Z'))
  await createReminder(
    db,
    {
      kind: 'remind',
      guildId: OTHER_GUILD,
      channelId: CHANNEL,
      userId: ME,
      deliver: 'dm',
      content: 'よそ',
      dueAt: day(5),
    },
    day(5),
  )

  // 締め切り: 期限内に完了・期限後に完了・期限切れ・取り消し（数えない）
  const deadline = (title: string, due: Date) =>
    addDeadline(db, { projectId: project.id, title, dueAt: due, createdBy: ME }, day(0))
  const onTime = await deadline('間に合った', day(10))
  await closeDeadline(db, onTime.id, 'done', ME, day(9))
  const late = await deadline('遅れた', day(11))
  await closeDeadline(db, late.id, 'done', ME, day(12))
  await deadline('過ぎた', day(20))
  const cancelled = await deadline('やめた', day(21))
  await closeDeadline(db, cancelled.id, 'cancelled', ME, day(1))

  // タスクと提出・要点
  const task = await createTask(
    db,
    {
      projectId: project.id,
      guildId: GUILD,
      teamId: null,
      deadlineId: null,
      title: 'ひみつのタスク',
      assigneeId: ME,
      createdBy: ME,
    },
    day(2),
  )
  await updateTask(db, task.id, { status: 'done' }, ME, task.version, day(3))
  // ヘルプの依頼: 解決済み・未解決・期間の前（数えない）
  const help = (at: Date) =>
    createHelpRequest(
      db,
      {
        projectId: project.id,
        guildId: GUILD,
        teamId: null,
        taskId: null,
        content: 'ひみつの困りごと',
        createdBy: ME,
      },
      at,
    )
  await closeHelpRequest(db, (await help(day(2))).request.id, YOU, day(3))
  await help(day(20))
  await help(new Date('2026-12-20T00:00:00Z'))
  await createTask(
    db,
    {
      projectId: project.id,
      guildId: GUILD,
      teamId: null,
      deadlineId: null,
      title: '担当なし',
      assigneeId: null,
      createdBy: ME,
    },
    day(22),
  )
  await saveSubmission(
    db,
    {
      projectId: project.id,
      deadlineId: onTime.id,
      teamId: null,
      url: 'https://example.com/secret',
      by: ME,
    },
    day(9),
  )
  await addKeyPoint(
    db,
    {
      guildId: GUILD,
      channelId: CHANNEL,
      messageId: '9',
      messageUrl: 'https://discord.com/channels/1/2/9',
      authorId: YOU,
      addedBy: ME,
      note: 'ひみつのメモ',
    },
    day(4),
  )

  // Web とまとめ。メンバーでない人は数えない
  await createSession(
    db,
    { userId: ME, username: 'わたしの名前', avatarUrl: null, guildIds: [GUILD] },
    day(28),
  )
  await createSession(
    db,
    { userId: '999', username: 'よその人', avatarUrl: null, guildIds: [OTHER_GUILD] },
    day(28),
  )
  await saveDigest(
    db,
    YOU,
    { enabled: true, hour: 9, timeZone: 'Asia/Tokyo', locale: null },
    day(5),
  )
  await saveDigest(
    db,
    '999',
    { enabled: true, hour: 9, timeZone: 'Asia/Tokyo', locale: null },
    day(5),
  )
}

describe('利用状況の集計', () => {
  it('サーバーと期間で絞って件数を数える', async () => {
    await seed()
    const report = await buildPilotReport(db, { guildId: GUILD, from: FROM, to: TO }, NOW)
    expect(report).toMatchObject({
      members: 2,
      reminders: { created: 2, delivered: 2, done: 1 },
      laterReplies: { created: 1, delivered: 0, done: 0 },
      keyPoints: 1,
      deadlines: { due: 3, onTime: 1, late: 1, overdue: 1, open: 0 },
      tasks: { created: 2, done: 1, assigned: 1 },
      submissions: 1,
      helpRequests: { created: 2, resolved: 1 },
      polls: 0,
      webUsers: 1,
      digestEnabled: 1,
      pomodoroUsers: 0,
    })
    // 前半: リマインダー1・タスク1・要点1・提出1・ヘルプ1 / 後半: リマインダー2・タスク1・ヘルプ1
    expect(report.activity).toEqual({ firstHalf: 5, secondHalf: 4 })
  })

  it('Markdown の表に、内容や名前を出さない', async () => {
    await seed()
    const period = { guildId: GUILD, from: FROM, to: TO }
    const text = formatPilotReport(period, await buildPilotReport(db, period, NOW))
    expect(text).toContain('| 項目 | 件数 | 割合 |')
    expect(text).toContain('| └ 期限内に完了 | 1 | 33% |')
    for (const secret of ['ひみつ', 'わたしの名前', 'あなた', 'example.com', CHANNEL, ME]) {
      expect(text).not.toContain(secret)
    }
  })

  it('何も無いサーバーでも表を出す', async () => {
    const period = { guildId: GUILD, from: FROM, to: TO }
    const text = formatPilotReport(period, await buildPilotReport(db, period, NOW))
    expect(text).toContain('| メンバー（プロジェクトのメンバー・イベントの参加者） | 0 |')
  })
})
