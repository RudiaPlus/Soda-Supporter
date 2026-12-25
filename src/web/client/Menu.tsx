import {
  Bell,
  BookOpen,
  Check,
  ChevronRight,
  ChevronsUpDown,
  ClipboardList,
  Copy,
  ExternalLink,
  LogOut,
  Mail,
  Settings,
  SunMoon,
} from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { TIME_ZONE_CHOICES } from '../../config/time-zones.ts'
import { timeZoneLabel } from '../../i18n/format.ts'
import { type ReportInput, reportText } from '../../i18n/report.ts'
import type { ApiDigest, ApiGuild, MenuResponse, MeResponse } from '../api-types.ts'
import { api } from './api.ts'
import { Credit } from './Credit.tsx'
import { isDemo } from './demo.ts'
import { useT } from './i18n.ts'
import { failureText } from './manage.tsx'
import { canNotify, usePomodoro } from './PomodoroProvider.tsx'
import { THEMES, useTheme } from './theme.ts'
import { DropdownMenu, Mark, MenuChoices, MenuEntry, Sheet, Switch, Tooltip } from './ui/index.ts'

// メニュー。たまにしか使わないものをまとめる（docs/features/web-dashboard.md の「メニュー」）
// 狭い画面では1つのページに、広い画面では左の列の下に、同じ項目を出す

/** ソーダのロゴ。名前は隣の文字で伝えるので、画像は読み上げない */
export function SodaMark() {
  return <img className="soda-mark" src="/logo.svg" width={28} height={28} alt="" />
}

/** ロゴと名前 */
export function Brand() {
  const t = useT()
  return (
    <span className="brand">
      <SodaMark />
      {t('web:brand')}
    </span>
  )
}

export function GuildIcon({ guild }: { guild: ApiGuild }) {
  if (guild.iconUrl) return <img className="guild-icon" src={guild.iconUrl} alt="" />
  return (
    <span className="guild-icon" aria-hidden="true">
      {guild.name.slice(0, 1)}
    </span>
  )
}

export type MenuState = {
  data: MenuResponse | null
  failed: boolean
  setDigest: (digest: ApiDigest) => void
}

/** メニューの項目に出す値。ページと左の列で同じものを使うので、外枠で1回だけ読む */
export function useMenu(guildId: string | undefined): MenuState {
  const [loaded, setLoaded] = useState<{ guildId: string; data: MenuResponse | null } | null>(null)
  useEffect(() => {
    if (!guildId) return
    let alive = true
    api
      .menu(guildId)
      .then((data) => alive && setLoaded({ guildId, data }))
      .catch(() => alive && setLoaded({ guildId, data: null }))
    return () => {
      alive = false
    }
  }, [guildId])
  // サーバーを切り替えた直後に、前のサーバーの値を出さない
  const current = loaded?.guildId === guildId ? loaded : null
  return {
    data: current?.data ?? null,
    failed: current !== null && current.data === null,
    setDigest: (digest) =>
      setLoaded((now) => (now?.data ? { ...now, data: { ...now.data, digest } } : now)),
  }
}

/** サーバーの切り替え。押すとサーバーの一覧が出る。今のサーバーにはチェックを付ける */
export function ServerSwitcher({
  guilds,
  guild,
  onChoose,
}: {
  guilds: readonly ApiGuild[]
  guild: ApiGuild | undefined
  onChoose: (id: string) => void
}) {
  const t = useT()
  return (
    <div className="switcher">
      <DropdownMenu
        buttonClassName="switcher-button"
        tooltip={t('web:menu.switchServer')}
        label={t('web:menu.servers')}
        className="switcher-list"
        button={
          <>
            {guild ? <GuildIcon guild={guild} /> : <SodaMark />}
            <span className="switcher-name">{guild?.name ?? t('web:guilds.choose')}</span>
            <ChevronsUpDown size={16} aria-hidden="true" className="switcher-chevron" />
          </>
        }
        onAction={onChoose}
      >
        <MenuChoices label={t('web:menu.servers')} selected={guild?.id}>
          {guilds.map((g) => (
            <MenuEntry key={g.id} id={g.id} className="switcher-item" textValue={g.name}>
              {({ selected }) => (
                <>
                  <GuildIcon guild={g} />
                  <span className="switcher-name">{g.name}</span>
                  {selected && <Check size={16} aria-hidden="true" />}
                </>
              )}
            </MenuEntry>
          ))}
        </MenuChoices>
      </DropdownMenu>
    </div>
  )
}

/** 自分の名前とログアウト */
export function AccountRow({ me, onLogout }: { me: MeResponse; onLogout: () => void }) {
  const t = useT()
  return (
    <div className="side-account">
      {me.user.avatarUrl ? (
        <img className="avatar" src={me.user.avatarUrl} alt="" />
      ) : (
        <span className="avatar" aria-hidden="true" />
      )}
      <span className="side-item-name">{me.user.username}</span>
      {/* デモにはログインが無いので、ログアウトすると戻れない */}
      {!isDemo() && (
        <Tooltip text={t('web:logout')}>
          <button
            type="button"
            className="icon-button quiet"
            aria-label={t('web:logout')}
            onClick={onLogout}
          >
            <LogOut size={16} aria-hidden="true" />
          </button>
        </Tooltip>
      )}
    </div>
  )
}

function MenuRow({
  Icon,
  name,
  state,
  current,
  page,
  onClick,
}: {
  Icon: typeof Mail
  name: string
  state?: string
  current?: boolean
  /** 開くページ。戻ってきたときに、この行へフォーカスを戻す目印 */
  page?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="side-item"
      data-page={page}
      aria-current={current ? 'page' : undefined}
      onClick={onClick}
    >
      <Mark />
      <Icon size={18} aria-hidden="true" />
      <span className="side-item-name">{name}</span>
      {state && <span className="side-item-state">{state}</span>}
      <ChevronRight size={16} aria-hidden="true" className="side-item-go" />
    </button>
  )
}

/** 変えられるものが無い人には出さない。読めるまでも出さず、あとから消えないようにする */
export function ServerSettingsRow({
  menu,
  current,
  onOpen,
}: {
  menu: MenuState
  current: boolean
  onOpen: () => void
}) {
  const t = useT()
  if (!menu.data?.canConfigure) return null
  return (
    <MenuRow
      Icon={Settings}
      name={t('web:menu.serverSettings')}
      current={current}
      page="server"
      onClick={onOpen}
    />
  )
}

export function DigestRow({ menu }: { menu: MenuState }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (!menu.data) return null
  const { digest } = menu.data
  return (
    <>
      <MenuRow
        Icon={Mail}
        name={t('web:menu.digest.title')}
        state={
          digest.enabled ? t('digest:hourOption', { hour: digest.hour }) : t('web:menu.digest.off')
        }
        onClick={() => setOpen(true)}
      />
      <Sheet
        open={open}
        plain
        head={t('web:menu.digest.title')}
        label={t('web:menu.digest.title')}
        onClose={() => setOpen(false)}
      >
        <DigestForm digest={digest} onChange={menu.setDigest} />
      </Sheet>
    </>
  )
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

/** 毎日のまとめの DM の設定。変えたらすぐ保存する */
function DigestForm({
  digest,
  onChange,
}: {
  digest: ApiDigest
  onChange: (digest: ApiDigest) => void
}) {
  const t = useT()
  const [failure, setFailure] = useState<string | null>(null)
  const now = new Date()
  const save = async (next: ApiDigest) => {
    onChange(next)
    try {
      onChange(
        await api.updateDigest({
          enabled: next.enabled,
          hour: next.hour,
          timeZone: next.timeZone,
        }),
      )
      setFailure(null)
    } catch (error) {
      onChange(digest)
      setFailure(failureText(t, error))
    }
  }
  const zones: readonly string[] = TIME_ZONE_CHOICES.includes(digest.timeZone as never)
    ? TIME_ZONE_CHOICES
    : [digest.timeZone, ...TIME_ZONE_CHOICES]
  return (
    <div className="digest">
      <Switch
        on={digest.enabled}
        onToggle={() => void save({ ...digest, enabled: !digest.enabled })}
      >
        {t('web:menu.digest.receive')}
      </Switch>
      <div className="digest-fields">
        <label className="digest-field">
          <span className="digest-field-name">{t('web:menu.digest.hour')}</span>
          <select
            className="input"
            value={digest.hour}
            onChange={(e) => void save({ ...digest, hour: Number(e.target.value) })}
          >
            {HOURS.map((hour) => (
              <option key={hour} value={hour}>
                {t('digest:hourOption', { hour })}
              </option>
            ))}
          </select>
        </label>
        <label className="digest-field">
          <span className="digest-field-name">{t('web:menu.digest.timeZone')}</span>
          <select
            className="input"
            value={digest.timeZone}
            onChange={(e) => void save({ ...digest, timeZone: e.target.value })}
          >
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {timeZoneLabel(t, zone, now)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {digest.enabled && digest.dmFailed && <p className="status error">{t('dmFailed')}</p>}
      {failure && (
        <p className="status error" role="alert">
          {failure}
        </p>
      )}
    </div>
  )
}

/** 画面の明るさ。選ぶとすぐ変わる。同じ人でも端末ごとに見やすさが違うので、ブラウザに保存する */
export function ThemeRow() {
  const t = useT()
  const [theme, choose] = useTheme()
  return (
    <DropdownMenu
      buttonClassName="side-item"
      label={t('web:menu.theme.title')}
      className="switcher-list"
      button={
        <>
          <SunMoon size={18} aria-hidden="true" />
          <span className="side-item-name">{t('web:menu.theme.title')}</span>
          <span className="side-item-state">{t(`web:menu.theme.${theme}`)}</span>
          <ChevronsUpDown size={16} aria-hidden="true" className="side-item-go" />
        </>
      }
      onAction={(id) => {
        const next = THEMES.find((key) => key === id)
        if (next) choose(next)
      }}
    >
      <MenuChoices label={t('web:menu.theme.title')} selected={theme}>
        {THEMES.map((key) => (
          <MenuEntry
            key={key}
            id={key}
            className="switcher-item"
            textValue={t(`web:menu.theme.${key}`)}
          >
            {({ selected }) => (
              <>
                <span className="switcher-name">{t(`web:menu.theme.${key}`)}</span>
                {selected && <Check size={16} aria-hidden="true" />}
              </>
            )}
          </MenuEntry>
        ))}
      </MenuChoices>
    </DropdownMenu>
  )
}

/** ポモドーロの区切りのブラウザ通知。通知を出せないブラウザでは出さない */
export function NotifyRow() {
  const t = useT()
  const { notify, notifyBlocked, toggleNotify } = usePomodoro()
  if (!canNotify()) return null
  return (
    <>
      <Switch className="side-switch" on={notify} onToggle={() => void toggleNotify(!notify)}>
        <Bell size={18} aria-hidden="true" />
        <span className="side-item-name">{t('web:pomodoro.notify')}</span>
      </Switch>
      {notifyBlocked && (
        <p className="note side-note" role="alert">
          {t('web:pomodoro.notifyBlocked')}
        </p>
      )}
    </>
  )
}

/** 使い方のガイド。別のタブで開くので、＞ ではなく外へ出る印を付ける */
export function GuideRow({ menu }: { menu: MenuState }) {
  const t = useT()
  if (!menu.data?.guideUrl) return null
  return (
    <a className="side-item" href={menu.data.guideUrl} target="_blank" rel="noreferrer noopener">
      <BookOpen size={18} aria-hidden="true" />
      <span className="side-item-name">{t('help:guide.title')}</span>
      <ExternalLink size={16} aria-hidden="true" className="side-item-go" />
    </a>
  )
}

export function ReportRow({ menu }: { menu: MenuState }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (!menu.data) return null
  return (
    <>
      <MenuRow Icon={ClipboardList} name={t('help:report.button')} onClick={() => setOpen(true)} />
      <Sheet
        open={open}
        plain
        head={t('help:report.button')}
        label={t('help:report.button')}
        onClose={() => setOpen(false)}
      >
        <Report input={menu.data.report} />
      </Sheet>
    </>
  )
}

function Report({ input }: { input: ReportInput }) {
  const t = useT()
  const [result, setResult] = useState<'copied' | 'failed' | null>(null)
  const text = reportText(t, input)
  return (
    <div className="report">
      <pre>{text}</pre>
      <button
        type="button"
        className="button primary"
        onClick={() =>
          void navigator.clipboard.writeText(text).then(
            () => setResult('copied'),
            () => setResult('failed'),
          )
        }
      >
        {result === 'copied' ? (
          <Check size={16} aria-hidden="true" />
        ) : (
          <Copy size={16} aria-hidden="true" />
        )}
        {t(result === 'copied' ? 'web:projects.copied' : 'web:menu.copy')}
      </button>
      {result === 'failed' && (
        <p className="status error" role="alert">
          {t('web:menu.copyFailed')}
        </p>
      )}
    </div>
  )
}

/** 狭い画面の「メニュー」のページ */
export function MenuPage({
  me,
  guild,
  menu,
  onChoose,
  onServerSettings,
  onLogout,
}: {
  me: MeResponse
  guild: ApiGuild
  menu: MenuState
  onChoose: (id: string) => void
  onServerSettings: () => void
  onLogout: () => void
}) {
  const t = useT()
  const part = (key: 'server' | 'me' | 'about', children: ReactNode) => (
    <section className="menu-part" aria-labelledby={`menu-${key}`}>
      <h2 id={`menu-${key}`} className="menu-part-head">
        {t(`web:menu.parts.${key}`)}
      </h2>
      {children}
    </section>
  )
  return (
    <section className="menu-page">
      <div className="page-head page-bar">
        <h1>{t('web:tabs.menu')}</h1>
      </div>
      {menu.failed && <p className="status error">{t('web:menu.loadFailed')}</p>}
      {part(
        'server',
        <>
          <ServerSwitcher guilds={me.guilds} guild={guild} onChoose={onChoose} />
          <ServerSettingsRow menu={menu} current={false} onOpen={onServerSettings} />
        </>,
      )}
      {part(
        'me',
        <>
          <DigestRow menu={menu} />
          <NotifyRow />
          <ThemeRow />
          <AccountRow me={me} onLogout={onLogout} />
        </>,
      )}
      {menu.data &&
        part(
          'about',
          <>
            <GuideRow menu={menu} />
            <ReportRow menu={menu} />
          </>,
        )}
      <Credit />
    </section>
  )
}
