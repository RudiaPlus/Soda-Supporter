import type { Interaction } from 'discord.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setGuildPreferences } from '../../src/db/preferences.ts'
import { commands, components, menus, modals } from '../../src/interactions/index.ts'
import {
  type AppContext,
  type CommandModule,
  type ComponentModule,
  createRouter,
  type MessageMenuModule,
  type ModalModule,
  parseCustomId,
} from '../../src/interactions/router.ts'
import { testContext } from '../helpers/context.ts'
import { asReal, fakeInteraction, lastResponseText } from '../helpers/fake-interaction.ts'

const pingCommand: CommandModule = {
  data: { name: 'ping', description: 'ping' },
  execute: vi.fn(async () => {}),
  autocomplete: vi.fn(async () => {}),
}
const pinMenu: MessageMenuModule = {
  data: { name: 'Pin', type: 3 },
  execute: vi.fn(async () => {}),
}
const likeButton: ComponentModule = { key: 'test:like', execute: vi.fn(async () => {}) }
const noteModal: ModalModule = { key: 'test:note', execute: vi.fn(async () => {}) }

const broken = (): CommandModule => ({
  data: { name: 'broken', description: 'broken' },
  execute: async () => {
    throw new Error('boom')
  },
  autocomplete: async () => {
    throw new Error('boom')
  },
})

let ctx: AppContext
beforeEach(async () => {
  ctx = (await testContext()).ctx
})

describe('parseCustomId', () => {
  it('「機能:動作」をキーに、残りを引数にする', () => {
    expect(parseCustomId('remind:done:42:x')).toEqual({ key: 'remind:done', args: ['42', 'x'] })
    expect(parseCustomId('soda:help')).toEqual({ key: 'soda:help', args: [] })
  })
})

describe('createRouter', () => {
  const routeWith = () =>
    createRouter({
      ctx,
      commands: [pingCommand],
      menus: [pinMenu],
      components: [likeButton],
      modals: [noteModal],
    })

  it('コマンドとオートコンプリートを担当モジュールに渡す', async () => {
    const route = routeWith()
    const command = fakeInteraction('command', { commandName: 'ping' })
    expect(await route(asReal<Interaction>(command))).toBe('command')
    expect(pingCommand.execute).toHaveBeenCalledWith(
      command,
      expect.objectContaining({ db: ctx.db }),
    )

    const autocomplete = fakeInteraction('autocomplete', { commandName: 'ping' })
    expect(await route(asReal<Interaction>(autocomplete))).toBe('command')
    expect(pingCommand.autocomplete).toHaveBeenCalledWith(
      autocomplete,
      expect.objectContaining({ db: ctx.db }),
    )
  })

  it('サーバーで決めたタイムゾーンを、そのサーバーでの操作に使う', async () => {
    await setGuildPreferences(
      ctx.db,
      '100000000000000001',
      { timeZone: 'America/New_York' },
      'admin',
      ctx.now(),
    )
    const route = routeWith()
    const command = fakeInteraction('command', { commandName: 'ping' })
    await route(asReal<Interaction>(command))
    expect(pingCommand.execute).toHaveBeenLastCalledWith(
      command,
      expect.objectContaining({ timeZone: 'America/New_York', locale: 'ja' }),
    )

    // 別のサーバーでは既定のまま
    const elsewhere = fakeInteraction('command', {
      commandName: 'ping',
      guildId: '200000000000000002',
    })
    await route(asReal<Interaction>(elsewhere))
    expect(pingCommand.execute).toHaveBeenLastCalledWith(
      elsewhere,
      expect.objectContaining({ timeZone: 'Asia/Tokyo' }),
    )
  })

  it('右クリックメニューを担当モジュールに渡す', async () => {
    const interaction = fakeInteraction('message-menu', { commandName: 'Pin' })
    expect(await routeWith()(asReal<Interaction>(interaction))).toBe('command')
    expect(pinMenu.execute).toHaveBeenCalledWith(
      interaction,
      expect.objectContaining({ db: ctx.db }),
    )
  })

  it('ボタンとモーダルを引数付きで渡す', async () => {
    const route = routeWith()
    const button = fakeInteraction('component', { customId: 'test:like:7' })
    expect(await route(asReal<Interaction>(button))).toBe('component')
    expect(likeButton.execute).toHaveBeenCalledWith(
      button,
      ['7'],
      expect.objectContaining({ db: ctx.db }),
    )

    const modal = fakeInteraction('modal', { customId: 'test:note:a:b' })
    expect(await route(asReal<Interaction>(modal))).toBe('component')
    expect(noteModal.execute).toHaveBeenCalledWith(
      modal,
      ['a', 'b'],
      expect.objectContaining({ db: ctx.db }),
    )
  })

  it('知らないボタンにも一言返して、無反応にしない', async () => {
    const interaction = fakeInteraction('component', { customId: 'old:button' })
    expect(await routeWith()(asReal<Interaction>(interaction))).toBe('unknown')
    expect(interaction.reply).toHaveBeenCalledOnce()
  })

  it('登録していないサーバーでは、コマンド・ボタン・モーダル・候補を全部止めて理由を伝える', async () => {
    vi.clearAllMocks()
    const route = createRouter({
      ctx,
      commands: [pingCommand],
      menus: [pinMenu],
      components: [likeButton],
      modals: [noteModal],
      allowedGuilds: ['900000000000000009'],
    })
    for (const interaction of [
      fakeInteraction('command', { commandName: 'ping' }),
      fakeInteraction('message-menu', { commandName: 'Pin' }),
      fakeInteraction('component', { customId: 'test:like:7' }),
      fakeInteraction('modal', { customId: 'test:note:a' }),
    ]) {
      expect(await route(asReal<Interaction>(interaction))).toBe('disabled')
      expect(lastResponseText(interaction)).toContain('このサーバーは登録されていない')
    }
    const typing = fakeInteraction('autocomplete', { commandName: 'ping' })
    expect(await route(asReal<Interaction>(typing))).toBe('disabled')
    expect(typing.respond).toHaveBeenCalledWith([])
    for (const module of [pingCommand, pinMenu, likeButton, noteModal]) {
      expect(module.execute).not.toHaveBeenCalled()
    }

    // 登録したサーバーと DM では動く
    for (const guildId of ['900000000000000009', null]) {
      const command = fakeInteraction('command', { commandName: 'ping', guildId })
      expect(await route(asReal<Interaction>(command))).toBe('command')
    }
  })

  it('対象外のインタラクションは何もしない', async () => {
    expect(await routeWith()(asReal<Interaction>(fakeInteraction('other')))).toBe('ignored')
  })

  it('処理中のエラーを記録し、同じ番号をログと利用者への返事に出す', async () => {
    const onError = vi.fn()
    const route = createRouter({ ctx, commands: [broken()], components: [], onError })
    const interaction = fakeInteraction('command', { commandName: 'broken' })

    expect(await route(asReal<Interaction>(interaction))).toBe('failed')
    expect(onError).toHaveBeenCalledOnce()
    const id = onError.mock.calls[0]?.[1] as string
    expect(id).toMatch(/^E-[2-9A-Z]{4}$/)
    expect(lastResponseText(interaction)).toContain(`番号: ${id}`)
  })

  it('すでに返答済みなら followUp でお詫びする', async () => {
    const route = createRouter({ ctx, commands: [broken()], components: [] })
    const interaction = fakeInteraction('command', { commandName: 'broken', replied: true })

    await route(asReal<Interaction>(interaction))
    expect(interaction.followUp).toHaveBeenCalledOnce()
    expect(interaction.reply).not.toHaveBeenCalled()
  })

  it('オートコンプリートで失敗しても空の候補を返す', async () => {
    const route = createRouter({ ctx, commands: [broken()], components: [] })
    const interaction = fakeInteraction('autocomplete', { commandName: 'broken' })
    expect(await route(asReal<Interaction>(interaction))).toBe('failed')
    expect(interaction.respond).toHaveBeenCalledWith([])
  })
})

describe('登録済みの一覧', () => {
  it('コマンド名・メニュー名・customId のキーが重複していない', () => {
    const names = [...commands, ...menus].map((module) => module.data.name)
    const keys = [...components, ...modals].map((module) => module.key)
    expect(new Set(names).size).toBe(names.length)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('右クリックメニューは Discord の上限（5個）以内', () => {
    expect(menus.length).toBeLessThanOrEqual(5)
  })
})
