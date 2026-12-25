import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  SectionBuilder,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
} from 'discord.js'
import {
  FEATURE_DEFAULT,
  FEATURE_KEYS,
  type FeatureKey,
  featureDetail,
  featureLabel,
} from '../config/features.ts'
import { sodaColors } from '../config/theme.ts'
import { TIME_ZONE_CHOICES } from '../config/time-zones.ts'
import {
  type Overrides,
  type Resolved,
  resolveFrom,
  resolveSwitch,
  type Scope,
} from '../core/settings.ts'
import { timeZoneLabel } from '../i18n/format.ts'
import type { T } from '../i18n/index.ts'
import { customIds } from './custom-ids.ts'
import { type PrivateMessage, privateMessage } from './message.ts'

// /soda 設定 のパネル。チャンネルごとに機能のオン・オフを切り替える
// 「どの範囲を設定しているか」を最初に選ばせ、同じ画面で切り替えられるようにする

export type SettingsPanelInput = {
  level: Scope
  overrides: Record<FeatureKey, Overrides>
  hasCategory: boolean
  // この範囲を変えられるか（権限）
  canEdit: boolean
  // サーバー全体を見ているときに出すタイムゾーン。サーバー全体にだけある設定なので、ほかの範囲では出さない
  timeZone?: { current: string; now: Date }
}

const onOff = (t: T, enabled: boolean) => (enabled ? t('settings:on') : t('settings:off'))

// どこで決まった値かの説明。既定値を受け継いでいることが分かると、思わぬオフに気づきやすい
const sourceLabel = (t: T, source: Resolved['source']) => t(`settings:source.${source}`)

function featureText(
  t: T,
  key: FeatureKey,
  overrides: Overrides,
  level: Scope,
): {
  text: string
  enabled: boolean
} {
  const shown = resolveFrom(overrides, level, FEATURE_DEFAULT)
  const here = resolveSwitch(overrides, FEATURE_DEFAULT)
  // サーバー全体などを見ているときに、このチャンネルだけ違う値になっていれば添える
  const differs =
    level !== 'channel' && here.enabled !== shown.enabled
      ? t('settings:differsHere', {
          state: onOff(t, here.enabled),
          source: sourceLabel(t, here.source),
        })
      : ''
  return {
    text: t('settings:featureLine', {
      label: featureLabel(t, key),
      state: onOff(t, shown.enabled),
      detail: featureDetail(t, key),
      source: sourceLabel(t, shown.source),
      differs,
    }),
    enabled: shown.enabled,
  }
}

export function buildSettingsPanel(
  t: T,
  { level, overrides, hasCategory, canEdit, timeZone }: SettingsPanelInput,
): PrivateMessage {
  const scopes: Scope[] = hasCategory ? ['channel', 'category', 'guild'] : ['channel', 'guild']
  const notes = [
    t('settings:noteOrder'),
    t('settings:noteButtonsStay'),
    ...(canEdit
      ? []
      : [
          level === 'guild'
            ? t('settings:noteGuildPermission')
            : t('settings:noteChannelPermission'),
        ]),
  ]
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents((text) =>
      text.setContent([t('settings:title'), ...notes.map((note) => `-# ${note}`)].join('\n')),
    )
    .addActionRowComponents(
      new ActionRowBuilder<StringSelectMenuBuilder>().setComponents(
        new StringSelectMenuBuilder().setCustomId(customIds.settingsScope).addOptions(
          scopes.map((scope) => ({
            label: t('settings:scopeOption', { scope: t(`settings:scope.${scope}`) }),
            value: scope,
            default: scope === level,
          })),
        ),
      ),
    )

  for (const key of FEATURE_KEYS) {
    const { text, enabled } = featureText(t, key, overrides[key], level)
    if (!canEdit) {
      container.addTextDisplayComponents(new TextDisplayBuilder().setContent(text))
      continue
    }
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents((display) => display.setContent(text))
        .setButtonAccessory((button) =>
          button
            .setCustomId(customIds.settingsToggle(level, key))
            .setStyle(enabled ? ButtonStyle.Secondary : ButtonStyle.Primary)
            .setLabel(enabled ? t('settings:turnOff') : t('settings:turnOn')),
        ),
    )
  }

  const hasOverride = FEATURE_KEYS.some((key) => overrides[key][level] !== undefined)
  if (canEdit && hasOverride) {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().setComponents(
        new ButtonBuilder()
          .setCustomId(customIds.settingsReset(level))
          .setStyle(ButtonStyle.Secondary)
          .setLabel(t('settings:reset')),
      ),
    )
  }

  if (level === 'guild' && timeZone) addTimeZone(t, container, timeZone, canEdit)

  return privateMessage(container)
}

/**
 * タイムゾーンの欄。選べる地域をセレクトメニューで並べ、いまの値を選んだ状態にしておく
 * 一覧に無い地域（環境変数で決めた既定など）がいまの値なら、それも並べて消えないようにする
 */
function addTimeZone(
  t: T,
  container: ContainerBuilder,
  { current, now }: { current: string; now: Date },
  canEdit: boolean,
) {
  container.addTextDisplayComponents((text) =>
    text.setContent(t('settings:timeZoneLine', { zone: timeZoneLabel(t, current, now) })),
  )
  if (!canEdit) return
  const zones: readonly string[] = TIME_ZONE_CHOICES.includes(current as never)
    ? TIME_ZONE_CHOICES
    : [current, ...TIME_ZONE_CHOICES]
  container.addActionRowComponents(
    new ActionRowBuilder<StringSelectMenuBuilder>().setComponents(
      new StringSelectMenuBuilder()
        .setCustomId(customIds.settingsTimeZone)
        .setPlaceholder(t('settings:timeZonePlaceholder'))
        .addOptions(
          zones.map((zone) => ({
            label: timeZoneLabel(t, zone, now),
            value: zone,
            default: zone === current,
          })),
        ),
    ),
  )
}
