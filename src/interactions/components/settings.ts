import { PermissionFlagsBits } from 'discord.js'
import { FEATURE_DEFAULT, isFeatureKey } from '../../config/features.ts'
import { resolveFrom, SCOPES, type Scope } from '../../core/settings.ts'
import { setGuildPreferences } from '../../db/preferences.ts'
import { loadOverrides, resetScope, setFeature } from '../../db/settings.ts'
import { customIdKeys } from '../../ui/custom-ids.ts'
import { asUpdate, type PrivateMessage } from '../../ui/message.ts'
import { buildTextNotice } from '../../ui/notice.ts'
import { buildSettingsPanel } from '../../ui/settings.ts'
import { isTimeZone } from '../../utils/time.ts'
import type { AppContext, ComponentModule } from '../router.ts'
import { channelScopeOf, type ScopedInteraction } from '../scope.ts'

// /soda 設定 のパネルの操作

type PanelInteraction = ScopedInteraction & {
  memberPermissions: { has: (flag: bigint) => boolean } | null
}

/** サーバー全体はサーバーの管理者、チャンネルとカテゴリはチャンネルの管理者が変えられる */
function canEdit(interaction: PanelInteraction, level: Scope): boolean {
  const flag =
    level === 'guild' ? PermissionFlagsBits.ManageGuild : PermissionFlagsBits.ManageChannels
  return interaction.memberPermissions?.has(flag) === true
}

const isScope = (value: string | undefined): value is Scope =>
  (SCOPES as readonly string[]).includes(value ?? '')

export async function renderSettingsPanel(
  interaction: PanelInteraction,
  ctx: AppContext,
  level: Scope = 'channel',
  timeZone: string = ctx.timeZone,
): Promise<PrivateMessage> {
  const scope = channelScopeOf(interaction)
  if (!scope) return buildTextNotice(ctx.t('settings:openInGuild'))
  // カテゴリに入っていないチャンネルでは、カテゴリの範囲を選べないようにする
  const shown = level === 'category' && !scope.categoryId ? 'channel' : level
  return buildSettingsPanel(ctx.t, {
    level: shown,
    overrides: await loadOverrides(ctx.db, scope),
    hasCategory: scope.categoryId !== null,
    canEdit: canEdit(interaction, shown),
    timeZone: { current: timeZone, now: ctx.now() },
  })
}

export const settingsScopeSelect: ComponentModule = {
  key: customIdKeys.settingsScope,
  async execute(interaction, _args, ctx) {
    if (!interaction.isStringSelectMenu()) return
    const [value] = interaction.values
    const level = isScope(value) ? value : 'channel'
    await interaction.update(asUpdate(await renderSettingsPanel(interaction, ctx, level)))
  },
}

export const settingsToggleButton: ComponentModule = {
  key: customIdKeys.settingsToggle,
  async execute(interaction, [level, feature], ctx) {
    const scope = channelScopeOf(interaction)
    if (!scope || !isScope(level) || !feature || !isFeatureKey(feature)) return
    // パネルを開いたあとで権限が外された場合に備えて、押されたときにも確かめる
    if (!canEdit(interaction, level)) {
      await interaction.reply(buildTextNotice(ctx.t('settings:noPermission')))
      return
    }
    const overrides = (await loadOverrides(ctx.db, scope))[feature]
    const current = resolveFrom(overrides, level, FEATURE_DEFAULT).enabled
    await setFeature(ctx.db, scope, level, feature, !current, interaction.user.id, ctx.now())
    await interaction.update(asUpdate(await renderSettingsPanel(interaction, ctx, level)))
  },
}

export const settingsResetButton: ComponentModule = {
  key: customIdKeys.settingsReset,
  async execute(interaction, [level], ctx) {
    const scope = channelScopeOf(interaction)
    if (!scope || !isScope(level)) return
    if (!canEdit(interaction, level)) {
      await interaction.reply(buildTextNotice(ctx.t('settings:noPermission')))
      return
    }
    await resetScope(ctx.db, scope, level)
    await interaction.update(asUpdate(await renderSettingsPanel(interaction, ctx, level)))
  },
}

/** タイムゾーンを変える。サーバー全体の設定なので、サーバーの管理者だけ */
export const settingsTimeZoneSelect: ComponentModule = {
  key: customIdKeys.settingsTimeZone,
  async execute(interaction, _args, ctx) {
    if (!interaction.isStringSelectMenu()) return
    const scope = channelScopeOf(interaction)
    const [zone] = interaction.values
    if (!scope || !zone || !isTimeZone(zone)) return
    if (!canEdit(interaction, 'guild')) {
      await interaction.reply(buildTextNotice(ctx.t('settings:noPermission')))
      return
    }
    await setGuildPreferences(
      ctx.db,
      scope.guildId,
      { timeZone: zone },
      interaction.user.id,
      ctx.now(),
    )
    await interaction.update(asUpdate(await renderSettingsPanel(interaction, ctx, 'guild', zone)))
  },
}
