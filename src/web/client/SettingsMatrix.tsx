import {
  Bell,
  CalendarCheck,
  Flag,
  Folder,
  Hash,
  Hourglass,
  ListChecks,
  Lock,
  type LucideIcon,
  Megaphone,
  Pin,
  Reply,
  Server,
  Timer,
} from 'lucide-react'
import { useState } from 'react'
import { type FeatureKey, featureDetail, featureLabel } from '../../config/features.ts'
import type { T } from '../../i18n/index.ts'
import type { FeatureMeta, OverrideMap, SettingsResponse } from '../api-types.ts'
import { ApiFailure, api } from './api.ts'
import { withoutEmoji } from './format.ts'
import { useT } from './i18n.ts'
import { failureText } from './manage.tsx'
import { differsFromDefault, type Scope, toggledOverride, withOverride } from './switches.ts'
import { InfoPopover, Switch } from './ui/index.ts'
import { useWidth } from './use-width.ts'

// 機能のオン・オフの表。行が範囲（サーバー全体・カテゴリ・チャンネル）、列が機能
// - 各セルはスイッチ。1回押せば切り替わる。オンは右に寄った濃い色、オフは左に寄った灰色で、色が分からなくても位置で読める
// - 既定値（カテゴリ・サーバー全体・ソーダの初期値のうち、その範囲が受け継ぐ値）と違うセルにだけ印（◆）を付け、濃く描く。既定値のままのセルは薄く（点線の枠で）描く
// - 押して既定値と同じ値に戻ると、上書きは消えて既定値のままの状態に戻る（「既定値に戻す」を選ぶ手間をなくすため）

const ICONS: Record<FeatureKey, LucideIcon> = {
  remind: Bell,
  'later-reply': Reply,
  'key-points': Pin,
  deadlines: Hourglass,
  polls: CalendarCheck,
  pomodoro: Timer,
  events: Flag,
  tasks: ListChecks,
  'change-notices': Megaphone,
}

// 何も設定されていないときの値。サーバー側の FEATURE_DEFAULT と同じ
const DEFAULT_ON = true

// 受け継ぐ値と、それがどこで決まったか
type Inherited = { enabled: boolean; from: string }

type Row = {
  level: Scope
  id: string
  name: string
  canEdit: boolean
  overrides: OverrideMap
  inherited: (feature: FeatureKey) => Inherited
}

const onOff = (t: T, on: boolean) => (on ? t('settings:on') : t('settings:off'))

// Discord と同じ機能名から絵文字を外して使う（Web ではアイコンを付けるため）
const nameOf = (t: T, key: FeatureKey) => withoutEmoji(featureLabel(t, key))

function rowsOf(t: T, data: SettingsResponse): (Row | { group: string })[] {
  const guild = data.guild.overrides
  const fromGuild = (feature: FeatureKey): Inherited => {
    const value = guild[feature]
    return value === undefined
      ? { enabled: DEFAULT_ON, from: t('web:settings.inheritedDefault') }
      : { enabled: value, from: t('web:settings.inheritedGuild') }
  }
  const channelRow = (
    channel: SettingsResponse['channels'][number],
    category?: { name: string; overrides: OverrideMap },
  ): Row => ({
    level: 'channel',
    id: channel.id,
    name: channel.name,
    canEdit: channel.canEdit,
    overrides: channel.overrides,
    inherited: (feature) => {
      const value = category?.overrides[feature]
      return value === undefined || !category
        ? fromGuild(feature)
        : { enabled: value, from: t('web:settings.inheritedCategory', { name: category.name }) }
    },
  })

  return [
    {
      level: 'guild',
      id: '',
      name: t('web:settings.guildRow'),
      canEdit: data.guild.canEdit,
      overrides: guild,
      inherited: () => ({ enabled: DEFAULT_ON, from: t('web:settings.inheritedDefault') }),
    },
    ...data.categories.flatMap((category) => [
      {
        level: 'category' as const,
        id: category.id,
        name: category.name,
        canEdit: category.canEdit,
        overrides: category.overrides,
        inherited: fromGuild,
      },
      ...category.channels.map((channel) => channelRow(channel, category)),
    ]),
    ...(data.channels.length > 0
      ? [
          { group: t('web:settings.uncategorized') },
          ...data.channels.map((channel) => channelRow(channel)),
        ]
      : []),
  ]
}

function ScopeIcon({ level }: { level: Scope }) {
  const Icon = level === 'guild' ? Server : level === 'category' ? Folder : Hash
  return <Icon size={15} aria-hidden="true" />
}

function FeatureSwitch({
  row,
  feature,
  onToggle,
}: {
  row: Row
  feature: FeatureMeta
  onToggle: () => void
}) {
  const t = useT()
  const own = row.overrides[feature.key]
  const inherited = row.inherited(feature.key)
  const on = own ?? inherited.enabled
  const changed = differsFromDefault(own, inherited.enabled)
  // マウスを乗せたときと読み上げで、どこで決まった値かを伝える
  const source = changed
    ? t('web:settings.changedHere', {
        level: t(`web:settings.level.${row.level}`),
        from: inherited.from,
        state: onOff(t, inherited.enabled),
      })
    : own === undefined
      ? t('web:settings.follows', { from: inherited.from })
      : t('web:settings.same', { from: inherited.from })
  // 表では、どこで決まった値かを吹き出しで出す。表は広い画面だけなので、マウスとキーボードで読めれば足りる
  return (
    <span className="switch-cell">
      <Switch
        on={on}
        disabled={!row.canEdit}
        label={t('web:settings.switchLabel', {
          row: row.name,
          feature: nameOf(t, feature.key),
          source,
        })}
        hint={row.canEdit ? source : t('web:settings.lockedTitle', { source })}
        onToggle={onToggle}
        // 既定値のままのものは薄く（枠だけで）描き、変えたところだけを濃くする。全部が同じ濃さだと変えたところが埋もれるため
        className={changed ? undefined : 'follows'}
      />
      {changed && <span className="differs-mark" aria-hidden="true" />}
    </span>
  )
}

// 表にするのに要る幅。これより狭いと機能の列が詰まるので、場所を1つ選んで縦に並べる形にする
const TABLE_MIN_WIDTH = 760

/** サーバーの設定のページの中の一節。読み込みはタイムゾーンと同じ応答を使う（ServerSettings） */
export function SettingsMatrix({
  guildId,
  data,
  setData,
}: {
  guildId: string
  data: SettingsResponse
  setData: (data: SettingsResponse) => void
}) {
  const t = useT()
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null)
  const { ref, width } = useWidth<HTMLElement>()

  const toggle = async (row: Row, feature: FeatureMeta) => {
    const inherited = row.inherited(feature.key)
    const enabled = toggledOverride(row.overrides[feature.key], inherited.enabled)
    const scopeId = row.level === 'guild' ? guildId : row.id
    const before = data
    const nowOn = enabled ?? inherited.enabled
    // 押したらすぐ切り替わって見えるよう、保存を待たずに表示を変える
    setData(withOverride(data, row.level, scopeId, feature.key, enabled))
    setStatus({
      text: t(nowOn ? 'web:settings.toggled' : 'web:settings.toggledOff', {
        row: row.name,
        feature: nameOf(t, feature.key),
        state: onOff(t, nowOn),
      }),
    })
    try {
      setData(
        await api.updateFeature(guildId, {
          scope: row.level,
          scopeId,
          feature: feature.key,
          enabled,
        }),
      )
    } catch (error) {
      setData(before)
      setStatus({
        text:
          error instanceof ApiFailure && error.status === 403
            ? t('web:settings.forbidden')
            : failureText(t, error),
        error: true,
      })
    }
  }

  const rows = rowsOf(t, data)
  // 幅を測る前（0）は表にしない。狭い画面で一瞬だけ表が出てちらつくため
  const wide = width >= TABLE_MIN_WIDTH

  return (
    <section className="stack" ref={ref} aria-labelledby="features-heading">
      <h2 id="features-heading">{t('web:settings.features')}</h2>
      {/* 表を読む前に見方が分かるよう、凡例は表の上に置く。スイッチの見本は押せるものと見間違えるので、印だけにする */}
      <p className="legend">
        <span className="differs-mark" aria-hidden="true" />
        {t('web:settings.legendDiffers')}
      </p>
      {wide ? (
        <Matrix data={data} rows={rows} onToggle={(row, f) => void toggle(row, f)} />
      ) : (
        <ScopeList data={data} rows={rows} onToggle={(row, f) => void toggle(row, f)} />
      )}
      <p className={`status${status?.error ? ' error' : ''}`} role="status" aria-live="polite">
        {status?.text}
      </p>
    </section>
  )
}

type Toggle = (row: Row, feature: FeatureMeta) => void

/**
 * 広い画面の表。行が範囲、列が機能
 * ページ全体をスクロールさせ、機能の見出しは画面の上に貼り付ける
 * 前は表の枠の中だけがスクロールし、ページのスクロールと二重になって分かりにくかった
 */
function Matrix({
  data,
  rows,
  onToggle,
}: {
  data: SettingsResponse
  rows: (Row | { group: string })[]
  onToggle: Toggle
}) {
  const t = useT()
  return (
    <table className="matrix">
      <thead>
        <tr>
          <th scope="col">
            <span className="visually-hidden">{t('web:settings.scopeHeader')}</span>
          </th>
          {data.features.map((feature) => {
            const Icon = ICONS[feature.key]
            return (
              <th scope="col" key={feature.key}>
                {/* 押すと機能の説明が開く。title では、マウスを乗せないと読めなかった */}
                <InfoPopover
                  className="feature-head"
                  label={nameOf(t, feature.key)}
                  trigger={
                    <>
                      <Icon size={15} aria-hidden="true" />
                      {nameOf(t, feature.key)}
                    </>
                  }
                >
                  {featureDetail(t, feature.key)}
                </InfoPopover>
              </th>
            )
          })}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) =>
          'group' in row ? (
            <tr key={row.group} className="group-label">
              <th colSpan={data.features.length + 1} scope="rowgroup">
                <span>{row.group}</span>
              </th>
            </tr>
          ) : (
            <tr key={`${row.level}:${row.id}`} className={`level-${row.level}`}>
              <th scope="row">
                <span className="scope-name">
                  <ScopeIcon level={row.level} />
                  {row.name}
                  {!row.canEdit && (
                    <Lock size={13} className="row-lock" aria-label={t('web:settings.locked')}>
                      <title>{t('web:settings.locked')}</title>
                    </Lock>
                  )}
                </span>
              </th>
              {data.features.map((feature) => (
                <td key={feature.key}>
                  <FeatureSwitch
                    row={row}
                    feature={feature}
                    onToggle={() => onToggle(row, feature)}
                  />
                </td>
              ))}
            </tr>
          ),
        )}
      </tbody>
    </table>
  )
}

/**
 * 狭い画面。チャンネルを1つ選び、その機能を縦に並べる
 * 表のままだと、機能の名前が1〜2文字ずつ折り返し、チャンネルの名前も切れて読めなかった
 * チャンネルの選択は端末の選択欄にする。チャンネルが多くても、端末が探しやすい形で出すため
 */
function ScopeList({
  data,
  rows,
  onToggle,
}: {
  data: SettingsResponse
  rows: (Row | { group: string })[]
  onToggle: Toggle
}) {
  const t = useT()
  const scopes = rows.filter((row): row is Row => !('group' in row))
  const [key, setKey] = useState('guild:')
  const row = scopes.find((r) => `${r.level}:${r.id}` === key) ?? scopes[0]
  if (!row) return null
  const keyOf = (r: Row) => `${r.level}:${r.id}`
  const option = (r: Row) => (
    <option key={keyOf(r)} value={keyOf(r)}>
      {r.level === 'channel'
        ? `# ${r.name}`
        : r.level === 'category'
          ? t('web:settings.categoryOption', { name: r.name })
          : r.name}
    </option>
  )
  const inCategory = (categoryId: string, r: Row) => {
    const category = data.categories.find((c) => c.id === categoryId)
    return (
      (r.level === 'category' && r.id === categoryId) ||
      (r.level === 'channel' && (category?.channels.some((c) => c.id === r.id) ?? false))
    )
  }
  return (
    <>
      <label className="field scope-picker">
        <span className="field-label">{t('web:settings.scopePicker')}</span>
        <select className="input" value={keyOf(row)} onChange={(e) => setKey(e.target.value)}>
          {scopes.filter((r) => r.level === 'guild').map(option)}
          {data.categories.map((category) => (
            <optgroup key={category.id} label={category.name}>
              {scopes.filter((r) => inCategory(category.id, r)).map(option)}
            </optgroup>
          ))}
          {data.channels.length > 0 && (
            <optgroup label={t('web:settings.uncategorized')}>
              {scopes
                .filter((r) => r.level === 'channel' && data.channels.some((c) => c.id === r.id))
                .map(option)}
            </optgroup>
          )}
        </select>
      </label>
      {!row.canEdit && (
        <p className="note row-locked">
          <Lock size={13} aria-hidden="true" />
          {t('web:settings.locked')}
        </p>
      )}
      <ul className="feature-list">
        {data.features.map((feature) => {
          const Icon = ICONS[feature.key]
          return (
            <li key={feature.key} className="feature-row">
              <Icon size={18} aria-hidden="true" className="feature-icon" />
              {/* 説明は表の見出しと同じく、名前を押すと開く */}
              <span className="feature-text">
                <InfoPopover
                  className="feature-head"
                  label={nameOf(t, feature.key)}
                  trigger={nameOf(t, feature.key)}
                >
                  {featureDetail(t, feature.key)}
                </InfoPopover>
              </span>
              <FeatureSwitch row={row} feature={feature} onToggle={() => onToggle(row, feature)} />
            </li>
          )
        })}
      </ul>
    </>
  )
}
