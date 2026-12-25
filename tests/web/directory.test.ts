import type { Client } from 'discord.js'
import {
  ChannelFlagsBitField,
  ChannelType,
  Collection,
  PermissionFlagsBits,
  PermissionsBitField,
} from 'discord.js'
import { describe, expect, it, vi } from 'vitest'
import { clientDirectory, MEMBER_FRESH_MS, MEMBER_GRACE_MS } from '../../src/web/directory.ts'

function client() {
  const fetch = vi.fn(async () => {
    throw new Error('呼ばれないはず')
  })
  const guild = (id: string) => ({
    id,
    name: id,
    iconURL: () => null,
    channels: { cache: new Collection() },
    roles: { cache: new Collection() },
    members: { fetch, cache: new Collection() },
  })
  const cache = new Collection([
    ['a', guild('a')],
    ['b', guild('b')],
  ])
  return { client: { guilds: { cache } } as unknown as Client, fetch }
}

describe('Web から見えるサーバー', () => {
  it('一覧が無ければ全部、あれば登録したものだけを出す', () => {
    const ids = (allowed?: string[]) =>
      clientDirectory(client().client, allowed)
        .guilds()
        .map((guild) => guild.id)
    expect(ids()).toEqual(['a', 'b'])
    expect(ids(['b'])).toEqual(['b'])
  })

  it('登録していないサーバーは、ID を直に指定しても中を見せない', async () => {
    const { client: real, fetch } = client()
    const directory = clientDirectory(real, ['b'])
    expect(await directory.member('a', 'u')).toBeUndefined()
    expect(directory.channels('a')).toEqual([])
    expect(directory.roles('a')).toEqual([])
    expect(directory.teamRoles('a')).toEqual([])
    expect(directory.teamChannels('a')).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('チームに使える既存のロールとチャンネル', () => {
  const role = (id: string, position: number, flags: bigint[] = [], managed = false) => ({
    id,
    name: id,
    position,
    managed,
    permissions: new PermissionsBitField(flags),
    comparePositionTo: (other: { position: number }) => position - other.position,
  })
  const channel = (id: string, type: ChannelType, flags: bigint[], channelFlags = 0) => ({
    id,
    name: id,
    type,
    parentId: null,
    rawPosition: 0,
    flags: new ChannelFlagsBitField(channelFlags),
    isThread: () => false,
    permissionsFor: () => new PermissionsBitField(flags),
  })
  const byId = <Item extends { id: string }>(items: Item[]) =>
    new Collection(items.map((item) => [item.id, item]))
  const { ViewChannel, SendMessages, ReadMessageHistory, ManageRoles, Connect, Speak } =
    PermissionFlagsBits
  const text = [ViewChannel, SendMessages, ReadMessageHistory, ManageRoles]
  const guild = {
    id: 'g',
    roles: {
      cache: byId([
        role('g', 0),
        role('above', 9),
        role('soda', 5, [], true),
        role('mod', 3, [PermissionFlagsBits.BanMembers]),
        role('team', 1),
      ]),
    },
    channels: {
      cache: byId([
        channel('open', ChannelType.GuildText, text),
        channel('private', ChannelType.GuildText, [ManageRoles]),
        channel('voice', ChannelType.GuildVoice, [ViewChannel, Connect, Speak, ManageRoles]),
        channel('forum', ChannelType.GuildForum, text),
        // Bot が見られないチャンネル（CHANNEL_OBFUSCATED）
        channel('___hidden___', ChannelType.GuildText, text, 1 << 17),
      ]),
    },
    members: { me: { roles: { highest: role('soda', 5) } } },
  }
  const directory = clientDirectory({ guilds: { cache: byId([guild]) } } as unknown as Client)

  it('付けられないロールと、サーバーを動かせるロールに印を付ける', () => {
    expect(directory.teamRoles('g').map(({ id, blocked }) => [id, blocked])).toEqual([
      ['above', 'above-bot'],
      ['mod', 'powerful'],
      ['team', null],
    ])
  })

  it('Bot が許可を渡せないチャンネルに印を付け、ボードを出せない種類は除く', () => {
    expect(directory.teamChannels('g').map(({ id, usable }) => [id, usable])).toEqual([
      ['open', true],
      ['private', false],
      ['voice', true],
    ])
  })
})

it('Bot が見られないチャンネルは、本当の名前が分からないので一覧に出さない', () => {
  const hidden = (id: string, flags: number) => ({
    id,
    name: flags ? '___hidden___' : id,
    type: ChannelType.GuildText,
    parentId: null,
    rawPosition: 0,
    flags: new ChannelFlagsBitField(flags),
    isThread: () => false,
  })
  const cache = new Collection([
    ['open', hidden('open', 0)],
    ['secret', hidden('secret', 1 << 17)],
  ])
  const guilds = { cache: new Collection([['g', { id: 'g', channels: { cache } }]]) }
  const directory = clientDirectory({ guilds } as unknown as Client)
  expect(directory.channels('g').map(({ id }) => id)).toEqual(['open'])
})

describe('いまの権限の確かめ', () => {
  const MANAGE = new PermissionsBitField(PermissionFlagsBits.ManageGuild)
  const NONE = new PermissionsBitField()

  function setup() {
    let at = 1_000_000
    const answer = vi.fn(
      async (_options: unknown): Promise<unknown> => ({
        permissions: MANAGE,
        roles: { cache: new Collection([['r', {}]]) },
      }),
    )
    const guild = { id: 'g', members: { fetch: answer } }
    const real = { guilds: { cache: new Collection([['g', guild]]) } } as unknown as Client
    const directory = clientDirectory(real, undefined, () => at)
    return {
      answer,
      member: () => directory.member('g', 'u'),
      pass: (ms: number) => {
        at += ms
      },
    }
  }
  const failWith = (code?: number) => async () => {
    throw Object.assign(new Error('Discord のエラー'), code ? { code } : {})
  }

  it('discord.js が覚えているものではなく、Discord に聞き直す。短い間は1回で済ませる', async () => {
    const { answer, member } = setup()
    await Promise.all([member(), member()])
    await member()
    expect(answer).toHaveBeenCalledTimes(1)
    expect(answer).toHaveBeenCalledWith({ user: 'u', force: true })
  })

  it('権限を外された人とサーバーから外された人は、少したつと見られなくなる', async () => {
    const { answer, member, pass } = setup()
    expect((await member())?.manageGuild).toBe(true)
    answer.mockResolvedValue({ permissions: NONE, roles: { cache: new Collection() } })
    pass(MEMBER_FRESH_MS)
    expect(await member()).toMatchObject({ manageGuild: false, roleIds: [] })
    answer.mockImplementation(failWith(10007))
    pass(MEMBER_FRESH_MS)
    expect(await member()).toBeUndefined()
  })

  it('Discord に聞けないだけなら、しばらくは前の結果を使い、長引けば見せない', async () => {
    const { answer, member, pass } = setup()
    await member()
    answer.mockImplementation(failWith())
    pass(MEMBER_FRESH_MS)
    expect((await member())?.manageGuild).toBe(true)
    pass(MEMBER_GRACE_MS)
    expect(await member()).toBeUndefined()
  })

  it('初めての人を確かめられなかったときは、次に開いたときにすぐ聞き直す', async () => {
    const { answer, member } = setup()
    answer.mockImplementationOnce(failWith())
    expect(await member()).toBeUndefined()
    expect((await member())?.manageGuild).toBe(true)
  })
})
