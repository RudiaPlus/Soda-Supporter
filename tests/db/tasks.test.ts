import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import { createEvent, createTeam, deleteTeam, joinTeam, leaveTeam } from '../../src/db/events.ts'
import { addDeadline, createProject, deleteProject } from '../../src/db/projects.ts'
import type { Project } from '../../src/db/schema.ts'
import {
  createTask,
  findTask,
  joinProject,
  leaveProject,
  listProjectMembers,
  listSubmissions,
  listTasks,
  type NewTask,
  saveSubmission,
  updateTask,
} from '../../src/db/tasks.ts'
import { memoryDatabase } from '../helpers/db.ts'

const now = new Date('2026-12-01T03:00:00Z')
const later = new Date('2026-12-02T03:00:00Z')

let db: Database
let project: Project

beforeEach(async () => {
  db = await memoryDatabase()
  const row = await createProject(
    db,
    { guildId: 'g', channelId: 'c', name: 'p', createdBy: 'o' },
    now,
  )
  if (!row) throw new Error('プロジェクトを作れませんでした')
  project = row
})

const newTask = (over: Partial<NewTask> = {}) =>
  createTask(
    db,
    {
      projectId: project.id,
      guildId: 'g',
      teamId: null,
      deadlineId: null,
      title: 't',
      assigneeId: null,
      createdBy: 'o',
      ...over,
    },
    now,
  )

const join = (userId: string, role: 'leader' | 'member', displayName = userId) =>
  joinProject(db, { projectId: project.id, userId, displayName, role }, now)

describe('タスク', () => {
  it('完了にすると閉じた人と日時が入り、戻すと消える', async () => {
    const task = await newTask()
    const done = await updateTask(db, task.id, { status: 'done' }, 'a', task.version, later)
    expect(done).toMatchObject({ status: 'done', closedBy: 'a', closedAt: later })
    const reopened = await updateTask(
      db,
      task.id,
      { status: 'open' },
      'a',
      done?.version ?? 0,
      later,
    )
    expect(reopened).toMatchObject({ status: 'open', closedBy: null, closedAt: null })
  })

  it('読んだあとに誰かが変えていたら変えない', async () => {
    const task = await newTask()
    await updateTask(db, task.id, { title: 'a' }, 'a', task.version, later)
    expect(await updateTask(db, task.id, { title: 'b' }, 'b', task.version, later)).toBeUndefined()
    expect((await findTask(db, task.id))?.title).toBe('a')
  })

  it('メンバーから外すと、担当していた未完了のタスクだけ未割り当てに戻る', async () => {
    await join('a', 'member')
    const open = await newTask({ assigneeId: 'a' })
    const done = await newTask({ assigneeId: 'a' })
    await updateTask(db, done.id, { status: 'done' }, 'a', done.version, now)
    await leaveProject(db, project.id, 'a', later)
    expect((await findTask(db, open.id))?.assigneeId).toBeNull()
    expect((await findTask(db, done.id))?.assigneeId).toBe('a')
    expect(await listProjectMembers(db, project.id)).toEqual([])
  })

  it('もう一度入っても役割は変えず、表示名だけ新しくする', async () => {
    await join('a', 'leader', 'A')
    expect(await join('a', 'member', 'A2')).toMatchObject({ role: 'leader', displayName: 'A2' })
  })
})

describe('提出', () => {
  it('出し直すと上書きし、最初に出した日時は残す', async () => {
    const deadline = await addDeadline(
      db,
      { projectId: project.id, title: 'd', dueAt: later, createdBy: 'o' },
      now,
    )
    const input = { projectId: project.id, deadlineId: deadline.id, teamId: null, by: 'a' }
    await saveSubmission(db, { ...input, url: 'https://a.com/' }, now)
    await saveSubmission(db, { ...input, url: 'https://b.com/' }, later)
    const rows = await listSubmissions(db, project.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ url: 'https://b.com/', submittedAt: now, updatedAt: later })
  })
})

describe('イベントのチーム', () => {
  it('チームを抜けると担当が外れ、チームを消すとタスクと提出も消える', async () => {
    const event = await createEvent(
      db,
      {
        projectId: project.id,
        guildId: 'g',
        joinMode: 'assign',
        maxTeamSize: null,
        organizerRoleId: null,
        createdBy: 'o',
      },
      now,
    )
    const team = await createTeam(
      db,
      { projectId: project.id, name: 'red', capacity: null, recruiting: false, createdBy: 'o' },
      now,
    )
    if (!team) throw new Error('チームを作れませんでした')
    await joinTeam(
      db,
      { teamId: team.id, userId: 'a', role: 'member', addedBy: 'o', by: 'assign', event },
      now,
    )
    const task = await newTask({ teamId: team.id, assigneeId: 'a' })
    await leaveTeam(db, project.id, 'a')
    expect((await findTask(db, task.id))?.assigneeId).toBeNull()

    const deadline = await addDeadline(
      db,
      { projectId: project.id, title: 'd', dueAt: later, createdBy: 'o' },
      now,
    )
    await saveSubmission(
      db,
      {
        projectId: project.id,
        deadlineId: deadline.id,
        teamId: team.id,
        url: 'https://a.com/',
        by: 'a',
      },
      now,
    )
    await deleteTeam(db, team.id)
    expect(await listTasks(db, project.id, 'all')).toEqual([])
    expect(await listSubmissions(db, project.id)).toEqual([])
  })

  it('プロジェクトを消すと、タスク・メンバー・提出も消える', async () => {
    await join('a', 'member')
    await newTask()
    await deleteProject(db, project.id)
    expect(await listTasks(db, project.id, 'all')).toEqual([])
    expect(await listProjectMembers(db, project.id)).toEqual([])
  })
})
