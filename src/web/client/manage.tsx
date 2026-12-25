import { X } from 'lucide-react'
import {
  type ComponentProps,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { TEAM_CAPACITY_MAX } from '../../core/events.ts'
import type { T } from '../../i18n/index.ts'
import type { ApiPlace, EventSettings, GuildOptionsResponse } from '../api-types.ts'
import { ApiFailure, api } from './api.ts'
import { useT } from './i18n.ts'
import { Tooltip } from './ui/index.ts'

// プロジェクトとイベントを作る・変える画面で共通の部品

/** 失敗の理由を言葉にする */
export function failureText(t: T, error: unknown): string {
  if (!(error instanceof ApiFailure)) return t('web:failure.page')
  switch (error.code) {
    case 'conflict':
      return t('web:manage.duplicate')
    case 'forbidden':
      return t('web:manage.forbidden')
    case 'unavailable':
      return t('web:manage.unavailable')
    case 'cannot-post':
      return t('web:manage.cannotPost')
    case 'network':
      return t('web:offline.short')
    case 'unauthorized':
    case 'login-disabled':
      return t('web:failure.signedOut')
    case 'not-found':
      return t('web:failure.gone')
    case 'internal':
      return t('web:failure.internal', { id: error.id ?? '-' })
    case 'bad-request':
      return t('web:failure.rejected')
  }
}

/**
 * 送り終わるまで、同じ操作をもう一度送らせない。busy のあいだはボタンも押せなくする
 * Discord のボードを描き直すので返事に1秒近くかかることがあり、もう一度押すと同じものが2つできていた
 * busy だけでは、描き直される前に続けて押した分を止められないので、ref でも見る
 */
export function useOnce() {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const once = async (run: () => Promise<unknown>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      await run()
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { busy, once }
}

// 作る画面の選択肢。サーバーごとに1回だけ取る（タブを切り替えるたびに取り直さない）
const optionsCache = new Map<string, Promise<GuildOptionsResponse>>()

export function useOptions(guildId: string): GuildOptionsResponse | null {
  const [options, setOptions] = useState<GuildOptionsResponse | null>(null)
  useEffect(() => {
    let promise = optionsCache.get(guildId)
    if (!promise) {
      promise = api.options(guildId)
      optionsCache.set(guildId, promise)
      // 失敗したら次に開いたときに取り直す
      promise.catch(() => optionsCache.delete(guildId))
    }
    let alive = true
    promise.then((value) => alive && setOptions(value)).catch(() => {})
    return () => {
      alive = false
    }
  }, [guildId])
  return options
}

// 「…」のメニューは ui/ の部品。今までどおり manage.tsx から読めるようにしておく
export { Menu, type MenuItem } from './ui/index.ts'

/** 開いた欄を閉じる「×」 */
export function CloseButton({ onClose }: { onClose: () => void }) {
  const t = useT()
  return (
    <Tooltip text={t('web:close')}>
      <button
        type="button"
        className="icon-button quiet"
        aria-label={t('web:close')}
        onClick={onClose}
      >
        <X size={18} aria-hidden="true" />
      </button>
    </Tooltip>
  )
}

/** 開いた欄の上の行。左に何の欄か、右上に「×」。どの欄でも閉じる場所が同じになるようにする */
export function PanelHead({
  title,
  heading: Heading = 'h3',
  onClose,
}: {
  title: string
  heading?: 'h2' | 'h3'
  onClose: () => void
}) {
  return (
    <div className="panel-head">
      <Heading>{title}</Heading>
      <CloseButton onClose={onClose} />
    </div>
  )
}

/** 続いて並ぶ同じカテゴリーのチャンネルをまとめる */
export function byCategory<Channel extends ApiPlace>(channels: readonly Channel[]) {
  const groups: { name: string | null; channels: Channel[] }[] = []
  for (const channel of channels) {
    const last = groups.at(-1)
    if (last && last.name === channel.categoryName) last.channels.push(channel)
    else groups.push({ name: channel.categoryName, channels: [channel] })
  }
  return groups
}

/** ボードを出すチャンネル。カテゴリーごとにまとめる（Discord の左の並びと同じ） */
export function ChannelSelect({
  channels,
  value,
  onChange,
  label,
}: {
  channels: readonly ApiPlace[]
  value: string
  onChange: (id: string) => void
  label: string
}) {
  const option = (channel: ApiPlace) => (
    <option key={channel.id} value={channel.id}>
      # {channel.name}
    </option>
  )
  return (
    <select
      className="input"
      aria-label={label}
      value={value}
      required
      onChange={(e) => onChange(e.target.value)}
    >
      {byCategory(channels).map((group) =>
        group.name === null ? (
          group.channels.map(option)
        ) : (
          <optgroup key={group.name} label={group.name}>
            {group.channels.map(option)}
          </optgroup>
        ),
      )}
    </select>
  )
}

/** 項目名と入力欄を縦に並べる */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: 入力欄は children で渡す（label の中に入るので結び付く）
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  )
}

export const defaultEventSettings: EventSettings = {
  joinMode: 'both',
  maxTeamSize: null,
  organizerRoleId: null,
}

/** イベントの設定（チームの決め方・定員・運営ロール）。作るときと変えるときで同じ形にする */
export function EventSettingsFields({
  value,
  onChange,
  options,
  canEditRole,
}: {
  value: EventSettings
  onChange: (next: EventSettings) => void
  options: GuildOptionsResponse
  canEditRole: boolean
}) {
  const t = useT()
  const name = useId()
  return (
    <>
      <fieldset className="field">
        <legend className="field-label">{t('web:manage.joinMode')}</legend>
        <div className="segmented">
          {(['assign', 'self', 'both'] as const).map((mode) => (
            <label key={mode} className={value.joinMode === mode ? 'segment on' : 'segment'}>
              <input
                type="radio"
                name={name}
                value={mode}
                checked={value.joinMode === mode}
                onChange={() => onChange({ ...value, joinMode: mode })}
              />
              {t(`web:manage.joinModes.${mode}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="field-row">
        <Field label={t('web:manage.teamSize')}>
          <select
            className="input"
            value={value.maxTeamSize ?? ''}
            onChange={(e) =>
              onChange({
                ...value,
                maxTeamSize: e.target.value === '' ? null : Number(e.target.value),
              })
            }
          >
            <option value="">{t('web:manage.teamSizeNone')}</option>
            {Array.from({ length: TEAM_CAPACITY_MAX }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {t('web:manage.people', { count: n })}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('web:manage.organizerRole')}>
          <select
            className="input"
            value={value.organizerRoleId ?? ''}
            disabled={!canEditRole}
            onChange={(e) =>
              onChange({ ...value, organizerRoleId: e.target.value === '' ? null : e.target.value })
            }
          >
            <option value="">{t('web:manage.organizerNone')}</option>
            {options.roles.map((role) => (
              <option key={role.id} value={role.id}>
                @{role.name}
              </option>
            ))}
          </select>
          {/* 押せない欄には、マウスを乗せてもフォーカスできないので、なぜかを文で出す */}
          {!canEditRole && <span className="note">{t('web:manage.organizerHint')}</span>}
        </Field>
      </div>
    </>
  )
}

/** datetime-local の値（端末の時刻）と ISO 8601 を行き来する */
export function toLocalInput(iso: string): string {
  const date = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function fromLocalInput(value: string): string | null {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/**
 * 締め切りの日時の入力。中身は ui/DateTimeInput.tsx
 * カレンダーと日付の計算で JS が約170kB 増えるので、締め切りの欄を開いたときに読み込む
 * 読み込むまでは、同じ大きさの空の枠を出しておく（開いた瞬間に周りの部品がずれないように）
 */
const LazyDateTimeInput = lazy(() =>
  import('./ui/DateTimeInput.tsx').then((m) => ({ default: m.DateTimeInput })),
)

export function DateTimeInput(props: ComponentProps<typeof LazyDateTimeInput>) {
  return (
    <Suspense fallback={<span className="datetime" aria-busy="true" />}>
      <LazyDateTimeInput {...props} />
    </Suspense>
  )
}

/**
 * 「…」のメニューから開く欄の、最初の入力欄に付ける。開いたらすぐ書けるよう、そこへ移る
 * メニューが閉じるまでは外側にフォーカスを移せず、autoFocus では効かないので、次の描画を待つ
 */
export function useFirstField<Field extends HTMLElement = HTMLInputElement>() {
  const ref = useRef<Field>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() => ref.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])
  return ref
}
