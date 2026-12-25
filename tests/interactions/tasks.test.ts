import type { AutocompleteInteraction, ChatInputCommandInteraction } from 'discord.js'
import { beforeEach, describe, expect, it } from 'vitest'
import { createEvent } from '../../src/db/events.ts'
import { addDeadline, closeDeadline, createProject } from '../../src/db/projects.ts'
import { changeNotices, type Project } from '../../src/db/schema.ts'
import { joinProject, listProjectMembers, listSubmissions, listTasks } from '../../src/db/tasks.ts'
import {
  projectJoinButton,
  taskCommand,
  taskSubmitButton,
  taskSubmitModal,
} from '../../src/interactions/commands/tasks.ts'
import type { AppContext } from '../../src/interactions/router.ts'
import { customIds } from '../../src/ui/custom-ids.ts'
import { testContext } from '../helpers/context.ts'
import {
  asReal,
  type FakeFields,
  fakeInteraction,
  lastResponseText,
} from '../helpers/fake-interaction.ts'

const GUILD = '100000000000000001'
const LEADER = '300000000000000003'
const MEMBER = '400000000000000004'
const OTHER = '500000000000000005'

let ctx: AppContext
let project: Project

beforeEach(async () => {
  ctx = (await testContext()).ctx
  const row = await createProject(
    ctx.db,
    { guildId: GUILD, channelId: '200000000000000002', name: 'ゲーム', createdBy: LEADER },
    ctx.now(),
  )
  if (!row) throw new Error('プロジェクトを作れませんでした')
  project = row
  await joinProject(
    ctx.db,
    { projectId: project.id, userId: LEADER, displayName: 'リーダー', role: 'leader' },
    ctx.now(),
  )
  await joinProject(
    ctx.db,
    { projectId: project.id, userId: MEMBER, displayName: 'メンバー', role: 'member' },
    ctx.now(),
  )
})

async function run(subcommand: string, fields: FakeFields = {}) {
  const interaction = fakeInteraction('command', { commandName: 'task', subcommand, ...fields })
  await taskCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
  return lastResponseText(interaction)
}

describe('/タスク', () => {
  it('入っているのが1つなら場所を選ばずに作れ、担当も決められる', async () => {
    const text = await run('add', {
      userId: LEADER,
      options: { title: '絵を描く', assignee: MEMBER },
    })
    expect(text).toContain('担当にしました')
    const [task] = await listTasks(ctx.db, project.id, null)
    expect(task).toMatchObject({ title: '絵を描く', assigneeId: MEMBER, createdBy: LEADER })
  })

  it('メンバーでなければ作れず、メンバーは人に割り当てられない', async () => {
    expect(await run('add', { userId: OTHER, options: { title: 'x' } })).toContain(
      'タスクを作れる場所がありません',
    )
    await run('add', { userId: MEMBER, options: { title: 'x' } })
    const [task] = await listTasks(ctx.db, project.id, null)
    expect(
      await run('assign', { userId: MEMBER, options: { task: String(task?.id), user: LEADER } }),
    ).toContain('担当を決められるのは、リーダーと運営だけ')
  })

  it('締め切りの最後のタスクを終えると、締め切りの完了を勧める', async () => {
    const deadline = await addDeadline(
      ctx.db,
      {
        projectId: project.id,
        title: '体験版',
        dueAt: new Date(ctx.now().getTime() + 86_400_000),
        createdBy: LEADER,
      },
      ctx.now(),
    )
    await run('add', { userId: MEMBER, options: { title: 'a', deadline: String(deadline.id) } })
    await run('add', { userId: MEMBER, options: { title: 'b', deadline: String(deadline.id) } })
    const [a, b] = await listTasks(ctx.db, project.id, null)
    expect(await run('done', { userId: MEMBER, options: { task: String(a?.id) } })).not.toContain(
      'すべて完了しました',
    )
    const last = await run('done', { userId: MEMBER, options: { task: String(b?.id) } })
    expect(last).toContain('すべて完了しました')
    expect(last).toContain(`dl:done:${deadline.id}:task`)
  })

  it('提出は https だけ。出し直すと出し直しと言う', async () => {
    const deadline = await addDeadline(
      ctx.db,
      {
        projectId: project.id,
        title: '体験版',
        dueAt: new Date(ctx.now().getTime() + 86_400_000),
        createdBy: LEADER,
      },
      ctx.now(),
    )
    const submit = (url: string) =>
      run('submit', { userId: MEMBER, options: { deadline: String(deadline.id), url } })
    expect(await submit('http://example.com')).toContain('https から始まる')
    expect(await submit('https://drive.google.com/a')).toContain('提出しました')
  })

  it('タスクの候補は、見られる場所の未完了のタスクだけ', async () => {
    await run('add', { userId: MEMBER, options: { title: '絵を描く' } })
    const complete = async (userId: string) => {
      const interaction = fakeInteraction('autocomplete', {
        commandName: 'task',
        userId,
        focusedName: 'task',
        focused: '',
      })
      await taskCommand.autocomplete?.(asReal<AutocompleteInteraction>(interaction), ctx)
      return interaction.respond.mock.calls[0]?.[0] as { name: string }[]
    }
    expect((await complete(MEMBER)).map((choice) => choice.name)).toEqual(['絵を描く（ゲーム）'])
    expect(await complete(OTHER)).toEqual([])
  })
})

describe('イベントの運営のタスク', () => {
  const ROLE = '600000000000000001'
  beforeEach(async () => {
    await createEvent(
      ctx.db,
      {
        projectId: project.id,
        guildId: GUILD,
        joinMode: 'assign',
        maxTeamSize: null,
        organizerRoleId: ROLE,
        createdBy: LEADER,
      },
      ctx.now(),
    )
  })

  it('場所の候補に出るのは運営だけ', async () => {
    const complete = async (roleIds: string[]) => {
      const interaction = fakeInteraction('autocomplete', { focusedName: 'where', roleIds })
      await taskCommand.autocomplete?.(asReal<AutocompleteInteraction>(interaction), ctx)
      return interaction.respond.mock.calls[0]?.[0]
    }
    expect(await complete([])).toEqual([])
    expect(await complete([ROLE])).toEqual([{ name: '運営（ゲーム）', value: `p${project.id}` }])
  })

  it('担当にできるのは運営だけ。終えても締め切りへの提出は勧めない', async () => {
    const deadline = await addDeadline(
      ctx.db,
      { projectId: project.id, title: '体験版', dueAt: ctx.now(), createdBy: LEADER },
      ctx.now(),
    )
    const add = (memberRoles: Record<string, string[]>) =>
      run('add', {
        roleIds: [ROLE],
        memberRoles,
        options: { title: '会場', assignee: OTHER, deadline: String(deadline.id) },
      })
    expect(await add({ [OTHER]: [] })).toContain('運営ではありません')
    expect(await add({ [OTHER]: [ROLE] })).toContain('担当にしました')
    // 選んだ運営は、Web でも担当に選べるよう一覧に入る
    expect((await listProjectMembers(ctx.db, project.id)).map((m) => m.userId)).toContain(OTHER)
    const [task] = await listTasks(ctx.db, project.id, null)
    const done = await run('done', { roleIds: [ROLE], options: { task: String(task?.id) } })
    expect(done).toContain('完了にしました')
    expect(done).not.toContain('提出する')
  })
})

describe('ボードの「プロジェクトに参加」', () => {
  it('押すとメンバーに入り、2回目はもう入っていると言う', async () => {
    const press = async () => {
      const interaction = fakeInteraction('component', { userId: OTHER })
      await projectJoinButton.execute(asReal(interaction), [String(project.id)], ctx)
      return lastResponseText(interaction)
    }
    expect(await press()).toContain('に参加しました')
    expect(await press()).toContain('すでに「ゲーム」に参加しています')
    expect((await listProjectMembers(ctx.db, project.id)).map((m) => m.userId)).toContain(OTHER)
  })
})

describe('ボードの「提出する」', () => {
  const deadlineOf = () =>
    addDeadline(
      ctx.db,
      {
        projectId: project.id,
        title: '体験版',
        dueAt: new Date(ctx.now().getTime() + 86_400_000),
        createdBy: LEADER,
      },
      ctx.now(),
    )

  it('メンバーでない人には、メンバーに入るよう案内する', async () => {
    const deadline = await deadlineOf()
    const interaction = fakeInteraction('component', { userId: OTHER })
    await taskSubmitButton.execute(asReal(interaction), [String(deadline.id), '0'], ctx)
    expect(interaction.showModal).not.toHaveBeenCalled()
    expect(lastResponseText(interaction)).toContain('プロジェクトに参加')
  })

  it('取り消した締め切りには出せず、取り消されていると伝える', async () => {
    const deadline = await deadlineOf()
    await closeDeadline(ctx.db, deadline.id, 'cancelled', LEADER, ctx.now())
    const interaction = fakeInteraction('component', { userId: MEMBER })
    await taskSubmitButton.execute(asReal(interaction), [String(deadline.id), '0'], ctx)
    expect(lastResponseText(interaction)).toContain('取り消されています')
  })

  it('提出したことの無い人の画面にだけ、ガイドを添える。場所を設定していなければ出さない', async () => {
    const deadline = await deadlineOf()
    const args = [String(deadline.id), '0']
    const open = async () => {
      const interaction = fakeInteraction('component', { userId: MEMBER })
      await taskSubmitButton.execute(asReal(interaction), args, ctx)
      return JSON.stringify(interaction.showModal.mock.calls[0]?.[0])
    }
    expect(await open()).not.toContain('使い方ガイド')
    ctx.guideUrl = 'https://example.com/guides'
    expect(await open()).toContain('https://example.com/guides/submit-and-review.md')
    const url = 'https://drive.google.com/a'
    await taskSubmitModal.execute(
      asReal(fakeInteraction('modal', { userId: MEMBER, fields: { url } })),
      args,
      ctx,
    )
    expect(await open()).not.toContain('使い方ガイド')
  })

  it('メンバーはリンクの欄だけの画面で出せ、出し直すときは前のリンクが入っている', async () => {
    const deadline = await deadlineOf()
    const args = [String(deadline.id), '0']
    const open = async () => {
      const interaction = fakeInteraction('component', { userId: MEMBER })
      await taskSubmitButton.execute(asReal(interaction), args, ctx)
      return JSON.stringify(interaction.showModal.mock.calls[0]?.[0])
    }
    const send = async (url: string) => {
      const interaction = fakeInteraction('modal', { userId: MEMBER, fields: { url } })
      await taskSubmitModal.execute(asReal(interaction), args, ctx)
      return lastResponseText(interaction)
    }
    expect(await open()).toContain('体験版')
    // Discord の入力欄は送ると閉じるので、開き直すボタンを付ける
    const refused = await send('http://example.com')
    expect(refused).toContain('https から始まる')
    expect(refused).toContain('入力し直す')
    expect(refused).toContain(customIds.taskSubmit(deadline.id, null))
    expect(await send('https://drive.google.com/a')).toContain('提出しました')
    expect(await open()).toContain('https://drive.google.com/a')
    expect(await send('https://drive.google.com/b')).toContain('出し直しました')
    expect((await listSubmissions(ctx.db, project.id)).map((row) => row.url)).toEqual([
      'https://drive.google.com/b',
    ])
  })
})

describe('変更のお知らせ', () => {
  it('担当を決めた・取り消した・提出したときに覚える。担当を付けずに作っただけでは覚えない', async () => {
    const subjects = async () =>
      (await ctx.db.select().from(changeNotices)).map((row) => row.subject)
    await run('add', { userId: LEADER, options: { title: '絵を描く' } })
    expect(await subjects()).toEqual([])
    const [task] = await listTasks(ctx.db, project.id, null)
    const options = { task: String(task?.id) }
    await run('assign', { userId: LEADER, options: { ...options, user: MEMBER } })
    expect(await subjects()).toEqual(['task'])
    await ctx.db.delete(changeNotices)
    await run('cancel', { userId: LEADER, options })
    expect(await subjects()).toEqual(['task'])

    await ctx.db.delete(changeNotices)
    const deadline = await addDeadline(
      ctx.db,
      {
        projectId: project.id,
        title: '体験版',
        dueAt: new Date(ctx.now().getTime() + 86_400_000),
        createdBy: LEADER,
      },
      ctx.now(),
    )
    await run('submit', {
      userId: MEMBER,
      options: { deadline: String(deadline.id), url: 'https://drive.google.com/a' },
    })
    expect(await subjects()).toEqual(['submission'])
  })
})
