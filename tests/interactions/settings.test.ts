import type {
  ChatInputCommandInteraction,
  Interaction,
  MessageComponentInteraction,
} from 'discord.js'
import { beforeEach, describe, expect, it } from 'vitest'
import { inherited, resolveFrom, resolveSwitch } from '../../src/core/settings.ts'
import { effectiveFeatures, loadOverrides, setFeature } from '../../src/db/settings.ts'
import { sodaCommand } from '../../src/interactions/commands/soda.ts'
import {
  settingsResetButton,
  settingsScopeSelect,
  settingsToggleButton,
} from '../../src/interactions/components/settings.ts'
import { commands, components, menus, modals } from '../../src/interactions/index.ts'
import { type AppContext, createRouter } from '../../src/interactions/router.ts'
import { channelScopeOf } from '../../src/interactions/scope.ts'
import { testContext } from '../helpers/context.ts'
import { asReal, fakeInteraction, lastResponseText } from '../helpers/fake-interaction.ts'

const GUILD = '100000000000000001'
const CHANNEL = '200000000000000002'
const CATEGORY = '250000000000000025'
const ADMIN = '300000000000000003'
const scope = { guildId: GUILD, channelId: CHANNEL, categoryId: CATEGORY }

let ctx: AppContext
beforeEach(async () => {
  ctx = (await testContext()).ctx
})

describe('上書きの決まり方', () => {
  it('チャンネル → カテゴリ → サーバー全体 → 既定 の順に見る', () => {
    expect(resolveSwitch({ guild: false, category: true }, true)).toEqual({
      enabled: true,
      source: 'category',
    })
    expect(resolveSwitch({}, true)).toEqual({ enabled: true, source: 'default' })
  })

  it('選んだ範囲から上だけ・既定値だけを見ることもできる', () => {
    const overrides = { channel: false, guild: true }
    expect(resolveFrom(overrides, 'category', true)).toEqual({ enabled: true, source: 'guild' })
    expect(inherited(overrides, 'channel', true)).toEqual({ enabled: true, source: 'guild' })
  })
})

describe('機能スイッチの保存', () => {
  it('既定値と同じ値に戻したら上書きを残さない', async () => {
    await setFeature(ctx.db, scope, 'guild', 'polls', false, ADMIN, ctx.now())
    await setFeature(ctx.db, scope, 'channel', 'polls', true, ADMIN, ctx.now())
    expect((await loadOverrides(ctx.db, scope)).polls).toEqual({ guild: false, channel: true })

    await setFeature(ctx.db, scope, 'channel', 'polls', false, ADMIN, ctx.now())
    expect((await loadOverrides(ctx.db, scope)).polls).toEqual({ guild: false })
  })

  it('別のカテゴリの設定は混ざらない', async () => {
    await setFeature(ctx.db, scope, 'category', 'remind', false, ADMIN, ctx.now())
    const elsewhere = { ...scope, channelId: '999', categoryId: '998' }
    expect((await effectiveFeatures(ctx.db, elsewhere)).remind.enabled).toBe(true)
    expect((await effectiveFeatures(ctx.db, scope)).remind.enabled).toBe(false)
  })
})

describe('チャンネルの位置', () => {
  it('スレッドでは親チャンネルとそのカテゴリを使う', () => {
    expect(
      channelScopeOf({
        guildId: GUILD,
        channelId: 'thread-1',
        channel: { isThread: () => true, parentId: CHANNEL, parent: { parentId: CATEGORY } },
      }),
    ).toEqual(scope)
  })
})

function panelText(fake: ReturnType<typeof fakeInteraction>) {
  return lastResponseText(fake)
}

describe('/soda 設定', () => {
  it('このチャンネルのパネルを本人にだけ出す', async () => {
    const interaction = fakeInteraction('command', {
      subcommand: 'settings',
      categoryId: CATEGORY,
      canManageMessages: true,
    })
    await sodaCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
    const text = panelText(interaction)
    expect(text).toContain('適用範囲：このチャンネル')
    expect(text).toContain('適用範囲：このカテゴリ')
    expect(text).toContain('set:toggle:channel:remind')
  })

  it('カテゴリに入っていなければ、カテゴリの範囲は選べない', async () => {
    const interaction = fakeInteraction('command', { subcommand: 'settings' })
    await sodaCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
    expect(panelText(interaction)).not.toContain('このカテゴリ')
  })

  it('権限が無ければ見るだけで、ボタンを出さない', async () => {
    const interaction = fakeInteraction('command', { subcommand: 'settings' })
    await sodaCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
    expect(panelText(interaction)).not.toContain('set:toggle')
    expect(panelText(interaction)).toContain('チャンネルの管理権限がある人')
  })

  it('ボタンでオフにするとパネルを描き直し、もう一度押すとオンに戻る', async () => {
    const toggle = async () => {
      const button = fakeInteraction('component', { categoryId: CATEGORY, canManageMessages: true })
      await settingsToggleButton.execute(
        asReal<MessageComponentInteraction>(button),
        ['channel', 'polls'],
        ctx,
      )
      return button
    }
    const first = await toggle()
    expect(panelText(first)).toContain('予定合わせ**　オフ')
    expect((await effectiveFeatures(ctx.db, scope)).polls.enabled).toBe(false)
    await toggle()
    expect((await loadOverrides(ctx.db, scope)).polls).toEqual({})
  })

  it('権限が無い人が押しても変えない', async () => {
    const button = fakeInteraction('component', { categoryId: CATEGORY })
    await settingsToggleButton.execute(
      asReal<MessageComponentInteraction>(button),
      ['guild', 'polls'],
      ctx,
    )
    expect(panelText(button)).toContain('権限がありません')
    expect((await effectiveFeatures(ctx.db, scope)).polls.enabled).toBe(true)
  })

  it('範囲を切り替えると、その範囲での状態と、このチャンネルとの違いを見せる', async () => {
    await setFeature(ctx.db, scope, 'channel', 'remind', false, ADMIN, ctx.now())
    const select = fakeInteraction('component', {
      categoryId: CATEGORY,
      canManageMessages: true,
      values: ['guild'],
    })
    await settingsScopeSelect.execute(asReal<MessageComponentInteraction>(select), [], ctx)
    expect(panelText(select)).toContain('このチャンネルではオフ（このチャンネルで設定）')
  })

  it('「既定値に戻す」でその範囲の上書きを全部消す', async () => {
    await setFeature(ctx.db, scope, 'channel', 'remind', false, ADMIN, ctx.now())
    await setFeature(ctx.db, scope, 'channel', 'polls', false, ADMIN, ctx.now())
    const button = fakeInteraction('component', { categoryId: CATEGORY, canManageMessages: true })
    await settingsResetButton.execute(asReal<MessageComponentInteraction>(button), ['channel'], ctx)
    expect((await effectiveFeatures(ctx.db, scope)).remind.enabled).toBe(true)
    expect((await effectiveFeatures(ctx.db, scope)).polls.enabled).toBe(true)
  })
})

describe('ルーターでの確認', () => {
  it('オフの機能のコマンドは実行せず、オフだと伝える', async () => {
    await setFeature(ctx.db, scope, 'category', 'polls', false, ADMIN, ctx.now())
    const route = createRouter({ ctx, commands, menus, components, modals })
    const interaction = fakeInteraction('command', { commandName: 'poll', categoryId: CATEGORY })
    expect(await route(asReal<Interaction>(interaction))).toBe('disabled')
    expect(interaction.showModal).not.toHaveBeenCalled()
    expect(lastResponseText(interaction)).toContain('「🗓️ 予定合わせ」がオフになっています')
  })

  it('設定のコマンド自体はオフにできない', async () => {
    const route = createRouter({ ctx, commands, menus, components, modals })
    const interaction = fakeInteraction('command', { commandName: 'soda', subcommand: 'settings' })
    expect(await route(asReal<Interaction>(interaction))).toBe('command')
  })
})
