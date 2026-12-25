import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  MessageComponentInteraction,
  ModalSubmitInteraction,
} from 'discord.js'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  closeDeadline,
  createProject,
  findProject,
  listActiveProjects,
  listDeadlines,
  reopenDeadline,
} from '../../src/db/projects.ts'
import { changeNotices } from '../../src/db/schema.ts'
import {
  deadlineAddModal,
  deadlineCancelSelect,
  deadlineCommand,
  deadlineDoneButton,
  projectCommand,
} from '../../src/interactions/commands/projects.ts'
import type { AppContext } from '../../src/interactions/router.ts'
import { testContext } from '../helpers/context.ts'
import { asReal, fakeInteraction, lastResponseText } from '../helpers/fake-interaction.ts'

const GUILD = '100000000000000001'
const CHANNEL = '200000000000000002'
const OWNER = '300000000000000003'
const MEMBER = '400000000000000004'

let ctx: AppContext
beforeEach(async () => {
  ctx = (await testContext()).ctx
})

async function runProject(
  subcommand: string,
  options: Record<string, string> = {},
  userId = OWNER,
) {
  const interaction = fakeInteraction('command', {
    commandName: 'project',
    subcommand,
    options,
    userId,
  })
  await projectCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
  return interaction
}

async function runDeadline(
  subcommand: string,
  options: Record<string, string>,
  channelId = CHANNEL,
) {
  const interaction = fakeInteraction('command', {
    commandName: 'deadline',
    subcommand,
    options,
    channelId,
  })
  await deadlineCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
  return interaction
}

async function theProject() {
  const [project] = await listActiveProjects(ctx.db, GUILD)
  if (!project) throw new Error('プロジェクトがありません')
  return project
}

describe('/プロジェクト 作成', () => {
  it('このチャンネルにボードを出して、そのメッセージを覚える', async () => {
    const interaction = await runProject('create', { name: 'ハッカソン2027' })
    expect(lastResponseText(interaction)).toContain('締め切りはボードの')
    const project = await theProject()
    expect(project).toMatchObject({
      name: 'ハッカソン2027',
      channelId: CHANNEL,
      boardMessageId: 'reply-1',
    })
    expect(JSON.stringify(interaction.reply.mock.calls[0]?.[0])).toContain('ハッカソン2027')
  })

  it('同じ名前は断る', async () => {
    await runProject('create', { name: 'ハッカソン2027' })
    const again = await runProject('create', { name: 'ハッカソン2027' })
    expect(lastResponseText(again)).toContain('すでにあります')
  })
})

describe('公開範囲', () => {
  const list = (userId: string, channelId: string) => {
    const interaction = fakeInteraction('command', {
      commandName: 'deadline',
      subcommand: 'list',
      options: { project: 'ハッカソン2027' },
      userId,
      channelId,
    })
    return deadlineCommand
      .execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
      .then(() => lastResponseText(interaction))
  }

  it('メンバーのみのものは、ほかのチャンネルからは見つからず、公開にすると見つかる', async () => {
    await runProject('create', { name: 'ハッカソン2027' })
    expect(await list(MEMBER, '999')).toContain('見つかりませんでした')
    expect(await list(MEMBER, CHANNEL)).not.toContain('見つかりませんでした')
    expect(await list(OWNER, '999')).not.toContain('見つかりませんでした')

    const set = await runProject('visibility', { who: 'public' })
    expect(lastResponseText(set)).toContain('サーバーの全員が見られる')
    expect(await list(MEMBER, '999')).not.toContain('見つかりませんでした')
  })

  it('変えられるのは作った人とサーバーの管理者だけ', async () => {
    await runProject('create', { name: 'ハッカソン2027' })
    const denied = await runProject('visibility', { who: 'public' }, MEMBER)
    expect(lastResponseText(denied)).toContain('作った人とサーバーの管理者だけ')
    expect((await theProject()).visibility).toBe('members')
  })
})

describe('/締め切り 追加', () => {
  beforeEach(async () => {
    await runProject('create', { name: 'ハッカソン2027' })
  })

  it('このチャンネルのプロジェクトに追加し、日付だけなら 23:59 にする', async () => {
    const interaction = await runDeadline('add', { what: 'アルファ版', when: '12/20' })
    const { open } = await listDeadlines(ctx.db, (await theProject()).id)
    expect(open[0]).toMatchObject({ title: 'アルファ版' })
    expect(open[0]?.dueAt.toISOString()).toBe('2026-12-20T14:59:00.000Z')
    expect(lastResponseText(interaction)).toContain('締め切りを追加しました')
    // ボードも描き直す
    expect(interaction.channel.messages.edit).toHaveBeenCalled()
  })

  it('提出物の説明を付けられる。改行は残り、だれにもメンションしない', async () => {
    const project = await theProject()
    const modal = fakeInteraction('modal', {
      fields: { title: 'アルファ版', when: '12/20', about: '実行ファイル\n@everyone 操作の説明' },
    })
    await deadlineAddModal.execute(asReal<ModalSubmitInteraction>(modal), [String(project.id)], ctx)
    const { open } = await listDeadlines(ctx.db, project.id)
    expect(open[0]?.description).toBe('実行ファイル\n@everyone 操作の説明')
    const [, board] = modal.channel.messages.edit.mock.lastCall as unknown as [
      string,
      { allowedMentions: unknown },
    ]
    expect(JSON.stringify(board)).toContain('実行ファイル @everyone')
    expect(board.allowedMentions).toEqual({ parse: [], users: [] })

    await runDeadline('add', { what: 'ベータ版', when: '12/25', about: '動画1分' })
    expect((await listDeadlines(ctx.db, project.id)).open[1]?.description).toBe('動画1分')
  })

  it('別のチャンネルでも、プロジェクトが1つだけならそれに追加する', async () => {
    await runDeadline('add', { what: 'α', when: '12/20' }, '999')
    expect((await listDeadlines(ctx.db, (await theProject()).id)).open).toHaveLength(1)
  })

  it('プロジェクトが複数あって決められなければ、選ぶよう案内する', async () => {
    await createProject(
      ctx.db,
      { guildId: GUILD, channelId: '888', name: '別', createdBy: OWNER },
      ctx.now(),
    )
    const interaction = await runDeadline('add', { what: 'α', when: '12/20' }, '999')
    expect(lastResponseText(interaction)).toContain('複数あります')
  })

  it('読めない日時は例を添えて断る', async () => {
    const interaction = await runDeadline('add', { what: 'α', when: 'そのうち' })
    expect(lastResponseText(interaction)).toContain('読み取れませんでした')
  })

  it('ボードのモーダルからも追加できる', async () => {
    const project = await theProject()
    const modal = fakeInteraction('modal', {
      fields: { title: 'ベータ版', when: '来週の金曜日', about: '' },
    })
    await deadlineAddModal.execute(asReal<ModalSubmitInteraction>(modal), [String(project.id)], ctx)
    const { open } = await listDeadlines(ctx.db, project.id)
    expect(open[0]?.dueAt.toISOString()).toBe('2026-12-11T14:59:00.000Z')
    expect(open[0]?.description).toBeNull()
  })
})

describe('オートコンプリート', () => {
  it('「いつ」は締め切り向けの候補を出す', async () => {
    const interaction = fakeInteraction('autocomplete', { focusedName: 'when', focused: '' })
    await deadlineCommand.autocomplete?.(asReal<AutocompleteInteraction>(interaction), ctx)
    const choices = interaction.respond.mock.calls[0]?.[0] as { name: string }[]
    expect(choices.map((choice) => choice.name)).toContain('来週の金曜日 → 12月11日(金) 23:59')
  })

  it('「プロジェクト」は名前の一部で探し、値は ID にする', async () => {
    await runProject('create', { name: 'ハッカソン2027' })
    const interaction = fakeInteraction('autocomplete', { focusedName: 'project', focused: 'ソン' })
    await deadlineCommand.autocomplete?.(asReal<AutocompleteInteraction>(interaction), ctx)
    expect(interaction.respond.mock.calls[0]?.[0]).toEqual([
      { name: 'ハッカソン2027', value: String((await theProject()).id) },
    ])
  })
})

describe('完了・取り消し', () => {
  let deadlineId: number
  beforeEach(async () => {
    await runProject('create', { name: 'ハッカソン2027' })
    await runDeadline('add', { what: 'アルファ版', when: '12/20' })
    deadlineId = (await listDeadlines(ctx.db, (await theProject()).id)).open[0]?.id ?? 0
  })

  it('お知らせの「完了にする」は誰でも押せて、お知らせを完了の表示に変える', async () => {
    const button = fakeInteraction('component', { userId: MEMBER })
    await deadlineDoneButton.execute(
      asReal<MessageComponentInteraction>(button),
      [String(deadlineId), 'alert'],
      ctx,
    )
    expect(lastResponseText(button)).toContain('完了：アルファ版')
    expect(lastResponseText(button)).toContain(`<@${MEMBER}>`)
    const { open, closed } = await listDeadlines(ctx.db, (await theProject()).id)
    expect(open).toEqual([])
    expect(closed[0]?.closedBy).toBe(MEMBER)
  })

  it('二度押しには「すでに完了」、取り消したものには「取り消されている」と返す', async () => {
    const args = [String(deadlineId), 'alert']
    await deadlineDoneButton.execute(
      asReal<MessageComponentInteraction>(fakeInteraction('component')),
      args,
      ctx,
    )
    const again = fakeInteraction('component')
    await deadlineDoneButton.execute(asReal<MessageComponentInteraction>(again), args, ctx)
    expect(lastResponseText(again)).toContain('すでに完了しています')

    await runDeadline('add', { what: 'ベータ版', when: '12/21' })
    const other = (await listDeadlines(ctx.db, (await theProject()).id)).open[0]?.id ?? 0
    await closeDeadline(ctx.db, other, 'cancelled', MEMBER, ctx.now())
    const late = fakeInteraction('component')
    await deadlineDoneButton.execute(
      asReal<MessageComponentInteraction>(late),
      [String(other), 'alert'],
      ctx,
    )
    expect(lastResponseText(late)).toContain('取り消されています')
  })

  it('取り消しは、追加した人でも作った人でも管理者でもなければ断る', async () => {
    const project = await theProject()
    const select = fakeInteraction('component', { userId: MEMBER, values: [String(deadlineId)] })
    await deadlineCancelSelect.execute(
      asReal<MessageComponentInteraction>(select),
      [String(project.id)],
      ctx,
    )
    expect(lastResponseText(select)).toContain('取り消せるのは')
    expect((await listDeadlines(ctx.db, project.id)).open).toHaveLength(1)
  })

  it('管理者なら取り消せて、管理画面を描き直す', async () => {
    const project = await theProject()
    const select = fakeInteraction('component', {
      userId: MEMBER,
      values: [String(deadlineId)],
      canManageMessages: true,
    })
    await deadlineCancelSelect.execute(
      asReal<MessageComponentInteraction>(select),
      [String(project.id)],
      ctx,
    )
    expect(select.update).toHaveBeenCalled()
    expect(lastResponseText(select)).toContain('未完了の締め切りはありません')
  })
})

describe('/プロジェクト 終了', () => {
  beforeEach(async () => {
    await runProject('create', { name: 'ハッカソン2027' })
  })

  it('作った人以外は断る', async () => {
    const interaction = await runProject('end', { project: 'ハッカソン2027' }, MEMBER)
    expect(lastResponseText(interaction)).toContain('作った人とサーバーの管理者だけ')
  })

  it('終了するとボードを終了の表示に変える', async () => {
    const project = await theProject()
    const interaction = await runProject('end', { project: String(project.id) })
    expect((await findProject(ctx.db, project.id))?.status).toBe('ended')
    expect(JSON.stringify(interaction.channel.messages.edit.mock.calls.at(-1))).toContain(
      '（終了）',
    )
  })
})

describe('/プロジェクト カレンダー', () => {
  beforeEach(async () => {
    await runProject('create', { name: 'ハッカソン2027' })
  })

  it('Web の URL が設定されていなければ、設定を頼むよう案内する', async () => {
    const interaction = await runProject('calendar')
    expect(lastResponseText(interaction)).toContain('SODA_WEB_BASE_URL')
  })

  it('購読 URL を本人にだけ見せ、2回目も同じ URL を返す', async () => {
    ctx.webBaseUrl = 'https://soda.example.com'
    const first = lastResponseText(await runProject('calendar'))
    const url = first.match(/https:\/\/soda\.example\.com\/ics\/[\w-]+\.ics/)?.[0]
    expect(url).toBeDefined()
    expect(lastResponseText(await runProject('calendar'))).toContain(url)
  })

  it('作り直すと別の URL になる。作った人以外は作り直せない', async () => {
    ctx.webBaseUrl = 'https://soda.example.com'
    const before = (await theProject()).icsToken
    await runProject('calendar')
    const denied = fakeInteraction('command', {
      commandName: 'project',
      subcommand: 'calendar',
      options: { renew: true },
      userId: MEMBER,
    })
    await projectCommand.execute(asReal<ChatInputCommandInteraction>(denied), ctx)
    expect(lastResponseText(denied)).toContain('作り直せるのは')

    const token = (await theProject()).icsToken
    const renew = fakeInteraction('command', {
      commandName: 'project',
      subcommand: 'calendar',
      options: { renew: true },
      userId: OWNER,
    })
    await projectCommand.execute(asReal<ChatInputCommandInteraction>(renew), ctx)
    expect(before).toBeNull()
    expect((await theProject()).icsToken).not.toBe(token)
    expect(lastResponseText(renew)).toContain('前の URL はもう使えません')
  })
})

describe('カレンダーの案内の中身', () => {
  beforeEach(async () => {
    await runProject('create', { name: 'ハッカソン2027' })
  })

  it('外から開ける URL なら、Google カレンダーへ直接追加できるボタンを付ける', async () => {
    ctx.webBaseUrl = 'https://soda.example.com'
    const text = lastResponseText(await runProject('calendar'))
    expect(text).toContain('https://calendar.google.com/calendar/r?cid=webcal')
    expect(text).not.toContain('PC でしか開けません')
  })

  it('手元だけの URL なら、Google のボタンは出さずに理由を伝える', async () => {
    ctx.webBaseUrl = 'http://localhost:3000'
    const text = lastResponseText(await runProject('calendar'))
    expect(text).not.toContain('calendar.google.com')
    expect(text).toContain('PC でしか開けません')
  })
})

describe('変更のお知らせ', () => {
  const pending = () => ctx.db.select().from(changeNotices)

  it('コマンドで変えたものも知らせる。お知らせの「完了にする」は、その場で分かるので重ねない', async () => {
    await runProject('create', { name: 'ハッカソン2027' })
    await ctx.db.delete(changeNotices)
    await runDeadline('add', { what: 'アルファ版', when: '12/20' })
    expect(await pending()).toMatchObject([{ subject: 'deadline', before: null }])

    await ctx.db.delete(changeNotices)
    const { open } = await listDeadlines(ctx.db, (await theProject()).id)
    const press = async (from: string) => {
      const button = fakeInteraction('component', { customId: 'x' })
      await deadlineDoneButton.execute(
        asReal<MessageComponentInteraction>(button),
        [String(open[0]?.id), from],
        ctx,
      )
    }
    await press('alert')
    expect(await pending()).toEqual([])
    await reopenDeadline(ctx.db, open[0]?.id ?? 0, ctx.now())
    await press('manage')
    expect(await pending()).toMatchObject([{ subject: 'deadline', before: { status: 'open' } }])
  })
})
