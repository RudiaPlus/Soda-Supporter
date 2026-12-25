import type {
  ChatInputCommandInteraction,
  MessageComponentInteraction,
  ModalSubmitInteraction,
} from 'discord.js'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createTeam,
  getEvent,
  listGuildEvents,
  listParticipants,
  listTeams,
  membershipOf,
} from '../../src/db/events.ts'
import {
  eventChooseSelect,
  eventCommand,
  eventCreateTeamModal,
  eventJoinButton,
  eventPickButton,
  eventRecruitButton,
  teamCommand,
} from '../../src/interactions/commands/events.ts'
import type { AppContext } from '../../src/interactions/router.ts'
import { testContext } from '../helpers/context.ts'
import {
  asReal,
  type FakeFields,
  fakeInteraction,
  lastResponseText,
} from '../helpers/fake-interaction.ts'

const GUILD = '100000000000000001'
const ADMIN = '300000000000000003'
const PLAYER = '400000000000000004'
const OTHER = '500000000000000005'

let ctx: AppContext
beforeEach(async () => {
  ctx = (await testContext()).ctx
})

async function createEventHere(options: Record<string, string | number> = {}) {
  const interaction = fakeInteraction('command', {
    commandName: 'event',
    subcommand: 'create',
    options: { name: 'ゲームジャム', ...options },
    canManageMessages: true,
  })
  await eventCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
  const [view] = await listGuildEvents(ctx.db, GUILD)
  return { interaction, view }
}

async function team(projectId: number, name: string, recruiting = true) {
  const created = await createTeam(
    ctx.db,
    { projectId, name, capacity: null, recruiting, createdBy: ADMIN },
    ctx.now(),
  )
  if (!created) throw new Error('チームを作れませんでした')
  return created
}

async function click(module: typeof eventJoinButton, args: string[], fields: FakeFields = {}) {
  const interaction = fakeInteraction('component', { userId: PLAYER, ...fields })
  await module.execute(asReal<MessageComponentInteraction>(interaction), args, ctx)
  return interaction
}

describe('/イベント 作成', () => {
  it('サーバーの管理者でなければ作れない', async () => {
    const interaction = fakeInteraction('command', {
      commandName: 'event',
      subcommand: 'create',
      options: { name: 'ゲームジャム' },
    })
    await eventCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
    expect(lastResponseText(interaction)).toContain('「サーバー管理」の権限がある人だけ')
    expect(await listGuildEvents(ctx.db, GUILD)).toEqual([])
  })

  it('イベントを作り、このチャンネルに参加とチームのボードを出す', async () => {
    const { interaction, view } = await createEventHere({ 'team-size': 4, 'join-mode': 'self' })
    expect(view?.event).toMatchObject({ joinMode: 'self', maxTeamSize: 4, registrationOpen: true })
    expect(view?.project.boardMessageId).toBe('reply-1')
    const board = JSON.stringify(interaction.reply.mock.calls[0]?.[0])
    expect(board).toContain('参加する')
    expect(board).toContain('チームを作成')
  })
})

describe('初めての人に添えるガイド', () => {
  const GUIDES = 'https://example.com/guides'

  it('イベントを初めて作成した人にだけ「イベントを始める」を添える', async () => {
    ctx.guideUrl = GUIDES
    const first = await createEventHere()
    expect(lastResponseText(first.interaction)).toContain(
      `イベントを始める](${GUIDES}/start-a-jam.md)`,
    )
    const second = await createEventHere({ name: '次のジャム' })
    expect(lastResponseText(second.interaction)).toContain('イベントを作成しました')
    expect(lastResponseText(second.interaction)).not.toContain(GUIDES)
  })

  it('初めてのイベントに参加した人にだけ「チームに入ってタスクを進める」を添える', async () => {
    ctx.guideUrl = GUIDES
    const a = await createEventHere()
    const join = async (id: number | undefined) =>
      lastResponseText(await click(eventJoinButton, [String(id)]))
    expect(await join(a.view?.project.id)).toContain(`${GUIDES}/join-and-work.md`)
    await createEventHere({ name: '次のジャム' })
    const next = (await listGuildEvents(ctx.db, GUILD)).find(
      (view) => view.project.name === '次のジャム',
    )
    const joined = await join(next?.project.id)
    expect(joined).toContain('参加しました')
    expect(joined).not.toContain(GUIDES)
  })

  it('ガイドの場所を設定していなければ、どちらにも出さない', async () => {
    const { interaction, view } = await createEventHere()
    expect(lastResponseText(interaction)).not.toContain('使い方ガイド')
    const joined = await click(eventJoinButton, [String(view?.project.id)])
    expect(lastResponseText(joined)).not.toContain('使い方ガイド')
  })
})

describe('ボードのボタン', () => {
  it('「参加する」で参加者になる。2回押しても1人', async () => {
    const { view } = await createEventHere()
    const projectId = String(view?.project.id)
    await click(eventJoinButton, [projectId])
    const second = await click(eventJoinButton, [projectId])
    expect(lastResponseText(second)).toContain('参加しました')
    expect(await listParticipants(ctx.db, Number(projectId))).toHaveLength(1)
  })

  it('割り振りだけのイベントでは、チームを選べない', async () => {
    const { view } = await createEventHere({ 'join-mode': 'assign' })
    const interaction = await click(eventPickButton, [String(view?.project.id)])
    expect(lastResponseText(interaction)).toContain('運営が決めます')
  })

  it('チームを選ぶと入り、定員を超えると断る', async () => {
    const { view } = await createEventHere({ 'team-size': 1 })
    const projectId = view?.project.id ?? 0
    const red = await team(projectId, 'Red')
    const choose = (userId: string) =>
      click(eventChooseSelect, [String(projectId)], { userId, values: [String(red.id)] })

    expect(lastResponseText(await choose(PLAYER))).toContain('「Red」に入りました')
    expect(lastResponseText(await choose(OTHER))).toContain('定員に達しています')
    // 選んだ人は、入れなかった人も参加したことになる（運営があとで割り振れるように）
    expect((await listParticipants(ctx.db, projectId)).map((p) => p.userId)).toEqual([
      PLAYER,
      OTHER,
    ])
    expect(await membershipOf(ctx.db, projectId, OTHER)).toBeUndefined()
  })

  it('チームを作ると、作った人がリーダーになり募集中になる', async () => {
    const { view } = await createEventHere()
    const projectId = view?.project.id ?? 0
    const interaction = fakeInteraction('modal', {
      userId: PLAYER,
      fields: { title: 'チームソーダ' },
    })
    await eventCreateTeamModal.execute(
      asReal<ModalSubmitInteraction>(interaction),
      [String(projectId)],
      ctx,
    )
    expect(lastResponseText(interaction)).toContain('リーダーになりました')
    const [created] = await listTeams(ctx.db, projectId)
    expect(created).toMatchObject({ name: 'チームソーダ', recruiting: true, syncState: 'pending' })
    expect(created?.members.map((m) => [m.userId, m.role])).toEqual([[PLAYER, 'leader']])

    // 返事のボタンで募集を止め、もう一度押すと始まる
    const press = async (state: string, userId = PLAYER) => {
      const button = fakeInteraction('component', { userId })
      await eventRecruitButton.execute(
        asReal<MessageComponentInteraction>(button),
        [String(projectId), state],
        ctx,
      )
      return lastResponseText(button)
    }
    const recruiting = async () => (await listTeams(ctx.db, projectId))[0]?.recruiting
    expect(lastResponseText(interaction)).toContain(`event:recruit:${projectId}:off`)
    expect(await press('off')).toContain(`event:recruit:${projectId}:on`)
    expect(await recruiting()).toBe(false)
    expect(await press('on', OTHER)).toContain('リーダーだけ')
    expect(await recruiting()).toBe(false)
    await press('on')
    expect(await recruiting()).toBe(true)
  })
})

describe('イベントを作ったときの、足りない権限の知らせ', () => {
  const create = async (granted: (name: string) => boolean) => {
    const interaction = Object.assign(
      fakeInteraction('command', {
        subcommand: 'create',
        options: { name: 'ゲームジャム' },
        canManageMessages: true,
      }),
      { guild: { members: { me: { permissions: { has: granted } } } } },
    )
    await eventCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
    return JSON.stringify(interaction.followUp.mock.calls)
  }

  it('足りているときは出さない', async () => {
    expect(await create(() => true)).not.toContain('権限')
  })

  it('足りないときは、その名前だけを出す', async () => {
    const text = await create((name) => name !== 'ManageRoles')
    expect(text).toContain('「ロールの管理」の権限が無い')
    expect(text).not.toContain('チャンネルの管理')
  })
})

describe('/チーム', () => {
  async function runTeam(
    subcommand: string,
    options: FakeFields['options'],
    fields: FakeFields = {},
  ) {
    const interaction = fakeInteraction('command', {
      commandName: 'team',
      subcommand,
      options,
      ...fields,
    })
    await teamCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
    return interaction
  }

  it('運営でなければメンバーを入れられない。運営ロールがあれば入れられる', async () => {
    const { view } = await createEventHere({ 'organizer-role': 'org-role' })
    const projectId = view?.project.id ?? 0
    const red = await team(projectId, 'Red')

    const refused = await runTeam('add', { user: OTHER, team: String(red.id) }, { userId: PLAYER })
    expect(lastResponseText(refused)).toContain('運営だけ')

    const done = await runTeam(
      'add',
      { user: OTHER, team: String(red.id), leader: true },
      { userId: PLAYER, roleIds: ['org-role'] },
    )
    expect(lastResponseText(done)).toContain('「Red」に入れました')
    expect((await membershipOf(ctx.db, projectId, OTHER))?.role).toBe('leader')
    // 「参加する」を押していない人も、運営が入れたら参加者になる
    expect((await listParticipants(ctx.db, projectId)).map((p) => p.userId)).toEqual([OTHER])
  })

  it('募集を始めたり止めたりできるのはチームのリーダーだけ', async () => {
    const { view } = await createEventHere()
    const projectId = view?.project.id ?? 0
    const red = await team(projectId, 'Red', false)
    await runTeam(
      'add',
      { user: PLAYER, team: String(red.id), leader: true },
      { canManageMessages: true },
    )
    await runTeam('add', { user: OTHER, team: String(red.id) }, { canManageMessages: true })

    const refused = await runTeam('recruit', { open: true }, { userId: OTHER })
    expect(lastResponseText(refused)).toContain('リーダーだけ')
    const opened = await runTeam('recruit', { open: true }, { userId: PLAYER })
    expect(lastResponseText(opened)).toContain('募集を始めました')
    expect((await listTeams(ctx.db, projectId))[0]?.recruiting).toBe(true)
  })

  it('ボードはイベントのボードとして描き直される', async () => {
    const { view } = await createEventHere()
    await team(view?.project.id ?? 0, 'Red')
    const latest = await getEvent(ctx.db, view?.project.id ?? 0)
    expect(latest?.project.boardMessageId).toBe('reply-1')
  })
})
