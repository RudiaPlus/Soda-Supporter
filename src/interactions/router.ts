import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  Interaction,
  MessageComponentInteraction,
  MessageContextMenuCommandInteraction,
  ModalSubmitInteraction,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
  RESTPostAPIContextMenuApplicationCommandsJSONBody,
  RepliableInteraction,
} from 'discord.js'
import { type FeatureKey, featureLabel } from '../config/features.ts'
import { type AllowedGuilds, isGuildAllowed } from '../core/guild-access.ts'
import type { Database } from '../db/client.ts'
import { getGuildPreferences } from '../db/preferences.ts'
import { isFeatureEnabled } from '../db/settings.ts'
import { type T, translatorFor } from '../i18n/index.ts'
import { resolveLocale } from '../i18n/locale.ts'
import type { AppLocale } from '../i18n/locales/index.ts'
import type { PomodoroEvents } from '../services/pomodoro-events.ts'
import { buildErrorNotice } from '../ui/errors.ts'
import type { SodaMessage } from '../ui/message.ts'
import { buildTextNotice } from '../ui/notice.ts'
import { causeOf, newErrorId } from '../utils/errors.ts'
import { channelScopeOf } from './scope.ts'

/**
 * 各機能が使う共通の道具
 * 時計を関数で渡すのは、テストで「いま」を固定できるようにするため
 */
export type AppContext = {
  db: Database
  now: () => Date
  timeZone: string
  // 本人だけに見える返事の言葉（サーバーで言語を決めていなければ、押した人の言語）
  locale: AppLocale
  t: T
  // チャンネルのみんなに見えるメッセージの言葉（サーバーの言語）
  publicLocale: AppLocale
  tPublic: T
  // Web の外向きの URL。設定されていなければカレンダーの購読などは案内だけにする
  webBaseUrl?: string
  // 使い方のガイドを公開している場所（SODA_GUIDE_URL）。無ければリンクを出さない
  guideUrl?: string
  // Bot に登録した青いトマトの絵文字（<:soda_tomato:id>）。ログインのあとに分かるので、あとから入れる
  tomatoEmoji?: string
  // ポモドーロを Discord で操作したことを、開いている Web の画面に知らせる
  pomodoroEvents?: PomodoroEvents
}

export type CommandModule = {
  data: RESTPostAPIChatInputApplicationCommandsJSONBody
  // 機能スイッチでオフにできる機能。省略したものは常に使える
  feature?: FeatureKey
  execute: (interaction: ChatInputCommandInteraction, ctx: AppContext) => Promise<void>
  autocomplete?: (interaction: AutocompleteInteraction, ctx: AppContext) => Promise<void>
}

/** メッセージの右クリックメニュー（アプリ → ○○） */
export type MessageMenuModule = {
  data: RESTPostAPIContextMenuApplicationCommandsJSONBody
  feature?: FeatureKey
  execute: (interaction: MessageContextMenuCommandInteraction, ctx: AppContext) => Promise<void>
}

export type ComponentModule = {
  // customId の先頭「機能:動作」。3つ目以降は引数として execute に渡す
  key: string
  execute: (
    interaction: MessageComponentInteraction,
    args: readonly string[],
    ctx: AppContext,
  ) => Promise<void>
}

export type ModalModule = {
  key: string
  execute: (
    interaction: ModalSubmitInteraction,
    args: readonly string[],
    ctx: AppContext,
  ) => Promise<void>
}

export type RouteResult = 'command' | 'component' | 'unknown' | 'disabled' | 'ignored' | 'failed'

export function parseCustomId(customId: string): { key: string; args: string[] } {
  const [feature = '', action = '', ...args] = customId.split(':')
  return { key: `${feature}:${action}`, args }
}

export type RouterOptions = {
  ctx: AppContext
  commands: readonly CommandModule[]
  menus?: readonly MessageMenuModule[]
  components: readonly ComponentModule[]
  modals?: readonly ModalModule[]
  /** 使えるサーバー。無ければ限らない */
  allowedGuilds?: AllowedGuilds
  // id は使う人に見せる番号。ログにも書き、番号からログの行を探せるようにする
  onError?: (error: unknown, id: string) => void
}

/**
 * インタラクションを担当のモジュールへ振り分ける
 * 振り分けと例外処理をここに集めておくと、各機能は「正常に動いたとき」だけ書けば済む
 */
export function createRouter({
  ctx: baseCtx,
  commands,
  menus = [],
  components,
  modals = [],
  allowedGuilds,
  onError,
}: RouterOptions) {
  const commandMap = new Map(commands.map((command) => [command.data.name, command]))
  const menuMap = new Map(menus.map((menu) => [menu.data.name, menu]))
  const componentMap = new Map(components.map((component) => [component.key, component]))
  const modalMap = new Map(modals.map((modal) => [modal.key, modal]))

  /**
   * 機能スイッチの確認。オフならそう伝えて止める
   * ボタンやモーダルは確認しない。オフにする前に出したお知らせの「完了にする」などが押せなくなると困るため
   */
  async function allowed(
    interaction: RepliableInteraction,
    feature: FeatureKey | undefined,
    ctx: AppContext,
  ) {
    if (!feature) return true
    const scope = channelScopeOf(interaction)
    if (!scope || (await isFeatureEnabled(ctx.db, scope, feature))) return true
    await replySafely(
      interaction,
      buildTextNotice(ctx.t('featureOff', { feature: featureLabel(ctx.t, feature) })),
    )
    return false
  }

  /**
   * 言葉と時間帯はインタラクションごとに決める。押した人とサーバーで言語が違うことがあるため
   * サーバーで決めた言語があればそれを優先する。チームで同じ言葉を見られるようにするため
   */
  async function contextFor(interaction: Interaction): Promise<AppContext> {
    const prefs = interaction.guildId
      ? await getGuildPreferences(baseCtx.db, interaction.guildId).catch(() => undefined)
      : undefined
    const locale = resolveLocale([prefs?.locale, interaction.locale])
    const publicLocale = resolveLocale([prefs?.locale, interaction.guildLocale])
    return {
      ...baseCtx,
      timeZone: prefs?.timeZone ?? baseCtx.timeZone,
      locale,
      t: translatorFor(locale),
      publicLocale,
      tPublic: translatorFor(publicLocale),
    }
  }

  return async function route(interaction: Interaction): Promise<RouteResult> {
    const ctx = await contextFor(interaction)
    try {
      // 登録していないサーバーでは、前に出したボタンも含めて全部止める。機能スイッチと違い、使わせないための制限なので
      if (!isGuildAllowed(allowedGuilds, interaction.guildId)) {
        if (interaction.isAutocomplete()) await interaction.respond([])
        else if (interaction.isRepliable()) {
          await replySafely(interaction, buildTextNotice(ctx.t('guildNotAllowed')))
        }
        return 'disabled'
      }

      if (interaction.isAutocomplete()) {
        // 候補が出せなくても利用者は入力を続けられるので、失敗は記録だけして空の候補を返す
        const command = commandMap.get(interaction.commandName)
        await command?.autocomplete?.(interaction, ctx)
        return command?.autocomplete ? 'command' : 'unknown'
      }

      if (interaction.isChatInputCommand()) {
        const command = commandMap.get(interaction.commandName)
        if (!command) return unknown(interaction, ctx.t)
        if (!(await allowed(interaction, command.feature, ctx))) return 'disabled'
        await command.execute(interaction, ctx)
        return 'command'
      }

      if (interaction.isMessageContextMenuCommand()) {
        const menu = menuMap.get(interaction.commandName)
        if (!menu) return unknown(interaction, ctx.t)
        if (!(await allowed(interaction, menu.feature, ctx))) return 'disabled'
        await menu.execute(interaction, ctx)
        return 'command'
      }

      if (interaction.isMessageComponent()) {
        const { key, args } = parseCustomId(interaction.customId)
        const component = componentMap.get(key)
        // 古いバージョンで送ったボタンが押された場合など。無反応だと不安になるので一言返す
        if (!component) return unknown(interaction, ctx.t)
        await component.execute(interaction, args, ctx)
        return 'component'
      }

      if (interaction.isModalSubmit()) {
        const { key, args } = parseCustomId(interaction.customId)
        const modal = modalMap.get(key)
        if (!modal) return unknown(interaction, ctx.t)
        await modal.execute(interaction, args, ctx)
        return 'component'
      }

      return 'ignored'
    } catch (error) {
      const id = newErrorId()
      onError?.(error, id)
      if (interaction.isAutocomplete()) {
        await interaction.respond([]).catch(() => {})
      } else if (interaction.isRepliable()) {
        await replySafely(interaction, buildErrorNotice(ctx.t, causeOf(error), id))
      }
      return 'failed'
    }
  }
}

async function unknown(interaction: RepliableInteraction, t: T): Promise<RouteResult> {
  await replySafely(interaction, buildTextNotice(t('unknownButton')))
  return 'unknown'
}

async function replySafely(interaction: RepliableInteraction, message: SodaMessage) {
  try {
    if (interaction.replied || interaction.deferred) await interaction.followUp(message)
    else await interaction.reply(message)
  } catch {
    // 応答期限切れなどで返せないときは諦める。原因は呼び出し元の onError で記録されている
  }
}
