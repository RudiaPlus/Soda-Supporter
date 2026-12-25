import type { ChatInputCommandInteraction } from 'discord.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createEvent, createTeam, joinTeam, saveTeamDiscord } from '../../src/db/events.ts'
import { deleteUserData } from '../../src/db/guild-data.ts'
import { findHelpRequest, listOpenHelpRequests } from '../../src/db/help-requests.ts'
import { createProject } from '../../src/db/projects.ts'
import type { Project, Task } from '../../src/db/schema.ts'
import { createTask, listTasks } from '../../src/db/tasks.ts'
import {
  helpAskButton,
  helpAskModal,
  helpResolveButton,
  taskCommand,
} from '../../src/interactions/commands/tasks.ts'
import type { AppContext } from '../../src/interactions/router.ts'
import { refreshTeamBoard } from '../../src/services/team-board.ts'
import { customIds } from '../../src/ui/custom-ids.ts'
import { testContext } from '../helpers/context.ts'
import {
  asReal,
  type FakeFields,
  fakeInteraction,
  lastResponseText,
} from '../helpers/fake-interaction.ts'
import { fakeGateway, messageText } from '../helpers/gateway.ts'

const GUILD = '100000000000000001'
const TEAM_CHANNEL = '200000000000000009'
const LEADER = '300000000000000003'
const MEMBER = '400000000000000004'
const OTHER = '500000000000000005'

let ctx: AppContext
let project: Project
let teamId: number
let task: Task

beforeEach(async () => {
  ctx = (await testContext()).ctx
  const now = ctx.now()
  const row = await createProject(
    ctx.db,
    { guildId: GUILD, channelId: '200000000000000002', name: 'ジャム', createdBy: OTHER },
    now,
  )
  if (!row) throw new Error('プロジェクトを作れませんでした')
  project = row
  const event = await createEvent(
    ctx.db,
    {
      projectId: project.id,
      guildId: GUILD,
      joinMode: 'assign',
      maxTeamSize: null,
      organizerRoleId: null,
      createdBy: OTHER,
    },
    now,
  )
  const team = await createTeam(
    ctx.db,
    { projectId: project.id, name: 'ソーダ', capacity: null, recruiting: false, createdBy: OTHER },
    now,
  )
  if (!team) throw new Error('チームを作れませんでした')
  teamId = team.id
  await saveTeamDiscord(ctx.db, teamId, { textChannelId: TEAM_CHANNEL })
  for (const [userId, role] of [
    [LEADER, 'leader'],
    [MEMBER, 'member'],
  ] as const) {
    await joinTeam(ctx.db, { teamId, userId, role, addedBy: OTHER, by: 'assign', event }, now)
  }
  task = await createTask(
    ctx.db,
    {
      projectId: project.id,
      guildId: GUILD,
      teamId,
      deadlineId: null,
      title: '主人公の歩き',
      assigneeId: MEMBER,
      createdBy: LEADER,
    },
    now,
  )
})

async function command(subcommand: string, fields: FakeFields = {}) {
  const interaction = fakeInteraction('command', { subcommand, userId: MEMBER, ...fields })
  await taskCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
  return interaction
}

async function send(help: string, taskId: number | null, fields: FakeFields = {}) {
  const interaction = fakeInteraction('modal', { userId: MEMBER, fields: { help }, ...fields })
  await helpAskModal.execute(
    asReal(interaction),
    [String(project.id), String(teamId), String(taskId ?? 0)],
    ctx,
  )
  return interaction
}

async function resolve(id: number, fields: FakeFields = {}) {
  const interaction = fakeInteraction('component', { userId: LEADER, ...fields })
  await helpResolveButton.execute(asReal(interaction), [String(id)], ctx)
  return interaction
}

const open = () => listOpenHelpRequests(ctx.db, project.id, teamId)

describe('ヘルプを依頼（Discord）', () => {
  it('チームのボードにボタンが出て、押すと1欄だけの入力の画面が開く', async () => {
    const gateway = fakeGateway()
    await refreshTeamBoard(ctx.db, gateway, teamId, ctx.now())
    expect(messageText(gateway.send.mock.calls[0]?.[1])).toContain(
      customIds.helpAsk(project.id, teamId),
    )
    const interaction = fakeInteraction('component', { userId: MEMBER })
    await helpAskButton.execute(asReal(interaction), [String(project.id), String(teamId)], ctx)
    const modal = JSON.stringify(interaction.showModal.mock.calls[0]?.[0])
    expect(modal).toContain('どこで止まっているか')
    expect(modal).toContain(customIds.helpAskModal(project.id, teamId, null))
  })

  it('コマンドでタスクを選ぶと、入力の画面にタスクの名前が出る', async () => {
    const interaction = await command('help', { options: { task: String(task.id) } })
    const modal = JSON.stringify(interaction.showModal.mock.calls[0]?.[0])
    expect(modal).toContain('主人公の歩き')
    expect(modal).toContain(customIds.helpAskModal(project.id, teamId, task.id))
    // タスクを選ばなくても、自分のチームが1つなら依頼できる
    expect((await command('help')).showModal).toHaveBeenCalledTimes(1)
  })

  it('送るとチームのチャンネルに投稿し、だれにも通知しない。@everyone や http のリンクは効かない', async () => {
    const interaction = await send('@everyone 助けて\nhttp://bad.example', task.id)
    expect(lastResponseText(interaction)).toContain('ヘルプを依頼しました')
    expect(interaction.client.channels.fetch).toHaveBeenCalledWith(TEAM_CHANNEL)
    const message = interaction.sent[0] as Parameters<typeof messageText>[0]
    expect(message?.allowedMentions).toEqual({ parse: [], users: [] })
    const text = messageText(message)
    for (const part of [`<@${MEMBER}>`, '主人公の歩き', '助けて', '解決済みにする']) {
      expect(text).toContain(part)
    }
    expect(text).not.toContain('http://bad')
    const [request] = await open()
    expect(request).toMatchObject({ taskId: task.id, messageId: 'sent-1' })
  })

  it('同じタスクの未解決の依頼は増やさず、もうある依頼へのリンクを返す', async () => {
    await send('1回目', task.id)
    const [request] = await open()
    const again = await command('help', { options: { task: String(task.id) } })
    expect(again.showModal).not.toHaveBeenCalled()
    expect(lastResponseText(again)).toContain('すでにヘルプを依頼しています')
    expect(lastResponseText(again)).toContain(
      `https://discord.com/channels/${GUILD}/${request?.channelId}/${request?.messageId}`,
    )
    // 書いているあいだに、ほかの人が先に依頼したとき
    expect(lastResponseText(await send('2回目', task.id))).toContain('すでにヘルプを依頼しています')
    expect(await open()).toHaveLength(1)
    // タスクの無い依頼は、別の困りごとかもしれないので止めない
    await send('環境が動かない', null)
    await send('音が出ない', null)
    expect(await open()).toHaveLength(3)
  })

  it('チームの人でなければ、運営でも依頼できない。空白だけでも送れない', async () => {
    const outside = await send('入れて', null, { userId: OTHER })
    expect(lastResponseText(outside)).toContain('メンバーだけです')
    const organizer = await send('入れて', null, { userId: OTHER, canManageMessages: true })
    expect(lastResponseText(organizer)).toContain('メンバーだけです')
    expect(lastResponseText(await send('  \n ', null))).toContain('入力してください')
    expect(await open()).toHaveLength(0)
  })

  it('投稿できなくても依頼は残り、起きたことを返す', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const interaction = fakeInteraction('modal', { userId: MEMBER, fields: { help: '助けて' } })
    interaction.channel.send.mockRejectedValue(new Error('だめ'))
    await helpAskModal.execute(asReal(interaction), [String(project.id), String(teamId), '0'], ctx)
    expect(lastResponseText(interaction)).toContain('依頼は保存しました')
    expect(await open()).toHaveLength(1)
    // チームのチャンネルが無いとき、ほかのチームにも見えるチャンネルには出さない
    await saveTeamDiscord(ctx.db, teamId, { textChannelId: null })
    const none = await send('もう1つ', null)
    expect(lastResponseText(none)).toContain('投稿するチャンネルが無い')
    expect(none.sent).toEqual([])
    log.mockRestore()
  })

  it('解決済みにすると、押したメッセージからボタンが消える。もう一度押しても、はじめの人の名前のまま', async () => {
    await send('助けて', task.id)
    const id = (await open())[0]?.id ?? 0
    expect(lastResponseText(await resolve(id, { userId: OTHER }))).toContain('運営だけです')
    const text = lastResponseText(await resolve(id))
    expect(text).toContain('解決済み')
    expect(text).toContain('助けて')
    expect(text).not.toContain(customIds.helpResolve(id))
    // 運営も解決済みにできる
    const later = lastResponseText(await resolve(id, { userId: OTHER, canManageMessages: true }))
    expect(later).toContain(`<@${LEADER}> さんが解決済みにしました`)
    expect(await findHelpRequest(ctx.db, id)).toMatchObject({ resolvedBy: LEADER })
  })

  it('タスクを完了・取り消しにすると依頼も解決済みになり、投稿を描き直す', async () => {
    await send('助けて', task.id)
    const done = await command('done', { options: { task: String(task.id) } })
    expect(done.channel.messages.edit).toHaveBeenCalledTimes(1)
    expect(await open()).toHaveLength(0)
    expect(lastResponseText(await send('もう一度', task.id))).toContain('すでに完了か取り消し')

    const other = await createTask(
      ctx.db,
      { ...task, title: '別', status: undefined, id: undefined } as never,
      ctx.now(),
    )
    await send('こちらも', other.id)
    expect(await open()).toHaveLength(1)
    const cancel = await command('cancel', {
      userId: LEADER,
      options: { task: String(other.id) },
    })
    expect(lastResponseText(cancel)).toContain('取り消しました')
    expect(await open()).toHaveLength(0)
    expect((await listTasks(ctx.db, project.id, teamId)).map((row) => row.status)).toEqual([
      'done',
      'cancelled',
    ])
  })

  it('依頼した人がデータを消したあとの投稿は、押すとボタンの無い文に置き換わる', async () => {
    await send('助けて', null)
    const id = (await open())[0]?.id ?? 0
    await deleteUserData(ctx.db, MEMBER)
    const text = lastResponseText(await resolve(id))
    expect(text).toContain('この依頼は削除されています')
    expect(text).not.toContain('助けて')
  })
})
