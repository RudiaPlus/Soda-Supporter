import { CalendarClock, House, LogIn, Menu as MenuIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Trans } from 'react-i18next'
import type { ApiGuild, MeResponse, Policies } from '../api-types.ts'
import { ApiFailure, api } from './api.ts'
import { Credit } from './Credit.tsx'
import { DemoNote, useDemoLinks } from './Demo.tsx'
import { Home } from './Home.tsx'
import { useT } from './i18n.ts'
import {
  AccountRow,
  Brand,
  DigestRow,
  GuideRow,
  GuildIcon,
  MenuPage,
  type MenuState,
  NotifyRow,
  ReportRow,
  ServerSettingsRow,
  ServerSwitcher,
  ThemeRow,
  useMenu,
} from './Menu.tsx'
import { MiniTimer, PomodoroFocus } from './Pomodoro.tsx'
import { PomodoroProvider, usePomodoro } from './PomodoroProvider.tsx'
import { type Tab, usePlace } from './place.ts'
import { GuideLink } from './projects/GuideLink.tsx'
import { ProjectsPage } from './projects/ProjectsPage.tsx'
import { ServerSettings } from './ServerSettings.tsx'
import { Loading, Mark, SlideMark } from './ui/index.ts'

// ダッシュボードの外枠。ログイン → サーバーを選ぶ → 「ホーム」「プロジェクト」「メニュー」を見る

type Load =
  | { state: 'loading' }
  | { state: 'ready'; me: MeResponse }
  | { state: 'signed-out'; policies: Policies | undefined }
  | { state: 'login-disabled' }
  | { state: 'error' }

// だれでも最初に開く。自分のタスクと締め切りを、場所をまたいで見る（docs/features/home.md）
const HOME = { key: 'home', Icon: House } as const
// プロジェクトとイベント。締め切り・タスク・チームは、選んだものの中にある
const PROJECTS = { key: 'projects', Icon: CalendarClock } as const
const MENU = { key: 'menu', Icon: MenuIcon } as const

// 指で押す下のタブ。いちばん使うホームを、どちらの手でも届く真ん中に置く
const TABS = [PROJECTS, HOME, MENU]
// 広い画面の左の列。上から読むので、最初に開くホームを先頭にする。メニューの項目は、同じ列の下に並べたままにする
const SIDE_TABS = [HOME, PROJECTS]

export function App() {
  const t = useT()
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  // ログインの前から読む。URL の場所を覚えておき、ログインから戻ったときに開くため
  const places = usePlace()

  const loadMe = useCallback(() => {
    api
      .me()
      .then((me) => setLoad({ state: 'ready', me }))
      .catch((error: unknown) => {
        if (error instanceof ApiFailure && error.code === 'unauthorized') {
          setLoad({ state: 'signed-out', policies: error.policies })
        } else if (error instanceof ApiFailure && error.code === 'login-disabled') {
          setLoad({ state: 'login-disabled' })
        } else {
          setLoad({ state: 'error' })
        }
      })
  }, [])
  useEffect(loadMe, [loadMe])

  if (load.state === 'ready') {
    return (
      <PomodoroProvider>
        <Dashboard me={load.me} places={places} onLogout={() => void api.logout().then(loadMe)} />
      </PomodoroProvider>
    )
  }
  return (
    <>
      <header className="header">
        <Brand />
      </header>
      <main className="main">
        {load.state === 'loading' && <Loading rows={4} />}
        {load.state === 'signed-out' && <Welcome policies={load.policies} />}
        {load.state === 'login-disabled' && <LoginDisabled />}
        {load.state === 'error' && (
          <div className="card welcome">
            <h1>{t('web:offline.title')}</h1>
            <p className="lead">{t('web:offline.lead')}</p>
          </div>
        )}
        {load.state !== 'loading' && <Credit />}
      </main>
    </>
  )
}

function Dashboard({
  me,
  places,
  onLogout,
}: {
  me: MeResponse
  places: ReturnType<typeof usePlace>
  onLogout: () => void
}) {
  const t = useT()
  const { place, go, openTab: setTab, onMissing, toList, closeFocus } = places
  const { tab } = place
  // サーバーが1つだけなら、選ぶ画面を飛ばしてそのまま開く
  const only = me.guilds.length === 1 ? me.guilds[0] : undefined
  const guild = me.guilds.find((g) => g.id === place.guild) ?? only
  const menu = useMenu(guild?.id)
  useDemoLinks(me.hostGuideUrl)
  // 選ぶ画面を飛ばしたときも、URL にサーバーを書く。URL を渡した相手にも同じ場所が開くように
  const opened = guild?.id
  useEffect(() => {
    if (opened && opened !== place.guild) go({ guild: opened }, { replace: true })
  }, [opened, place.guild, go])

  // 前のポモドーロのタブから来たときは、動いているときだけ集中の画面を開く
  const { loaded, active } = usePomodoro()
  const fromOldTab = useRef(place.focus === 'if-running')
  useEffect(() => {
    if (!fromOldTab.current || !loaded) return
    fromOldTab.current = false
    go({ focus: active }, { replace: true })
  }, [loaded, active, go])

  const choose = (id: string) => go({ guild: id, project: null, team: null })
  const openFocus = () => go({ focus: true })
  // メニューのページとサーバーの設定の行き来。押したものが消えるので、フォーカスは次の画面の「戻る」と、開いた行へ移す
  const panel = useRef<HTMLDivElement>(null)
  const openServer = () => {
    flushSync(() => setTab('server'))
    window.scrollTo(0, 0)
    panel.current?.querySelector<HTMLElement>('.page-back')?.focus({ preventScroll: true })
  }
  const closeServer = () => {
    // 履歴に設定を残すと、端末の「戻る」で閉じた設定がまた開く
    flushSync(() => go({ tab: 'menu' }, { replace: true }))
    window.scrollTo(0, 0)
    panel.current?.querySelector<HTMLElement>('[data-page="server"]')?.focus()
  }
  // サーバーの設定は、メニューの中のページ
  const inTabs = tab === 'server' ? 'menu' : tab
  const tabList = useRef<HTMLDivElement>(null)

  return (
    <div className={active ? 'shell with-timer' : 'shell'}>
      <SidePanel
        me={me}
        guild={guild}
        menu={menu}
        tab={tab}
        onChoose={choose}
        onTab={setTab}
        onLogout={onLogout}
      />
      <div className="shell-body">
        {/* 広い画面では左の列に出す。どちらを出すかは styles.css */}
        <DemoNote guideUrl={me.hostGuideUrl} />
        {/* 「プロジェクト」は一覧と中身を地の色で分けるので、画面の端まで使う */}
        <main className={guild && tab === 'projects' ? 'main main-split' : 'main'}>
          {!guild && (
            <>
              <GuildPicker
                guilds={me.guilds}
                limited={me.limited}
                guideUrl={me.hostGuideUrl}
                onChoose={choose}
              />
              {/* 狭い画面では、サーバーを選ぶまでメニューのタブが無い。ログアウトはここでもできるように */}
              <div className="picker-account">
                <AccountRow me={me} onLogout={onLogout} />
                <Credit />
              </div>
            </>
          )}
          {guild && (
            <>
              <SlideMark selected={inTabs} within={tabList}>
                <div ref={tabList} className="tabs" role="tablist" aria-label={t('web:tabs.label')}>
                  {TABS.map(({ key, Icon }) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      className="tab"
                      data-tab={key}
                      aria-selected={inTabs === key}
                      onClick={() => setTab(key)}
                    >
                      <Mark />
                      <Icon size={16} aria-hidden="true" />
                      {t(`web:tabs.${key}`)}
                    </button>
                  ))}
                </div>
              </SlideMark>
              <div role="tabpanel" ref={panel}>
                {tab === 'home' && (
                  <Home
                    key={guild.id}
                    guildId={guild.id}
                    onOpen={(target) => go({ tab: 'projects', ...target })}
                    onOpenPomodoro={openFocus}
                  />
                )}
                {tab === 'projects' && (
                  <ProjectsPage
                    key={guild.id}
                    guildId={guild.id}
                    place={place}
                    go={go}
                    toList={toList}
                    onMissing={onMissing}
                  />
                )}
                {tab === 'menu' && (
                  <MenuPage
                    me={me}
                    guild={guild}
                    menu={menu}
                    onChoose={choose}
                    onServerSettings={openServer}
                    onLogout={onLogout}
                  />
                )}
                {tab === 'server' && (
                  <ServerSettings key={guild.id} guildId={guild.id} onBack={closeServer} />
                )}
              </div>
            </>
          )}
        </main>
      </div>
      {/* 集中の画面の下に隠れるが、消さない。閉じたときに、押したここへフォーカスを戻すため */}
      {active && <MiniTimer onOpen={openFocus} />}
      <PomodoroFocus open={place.focus === true} onClose={closeFocus} />
    </div>
  )
}

/** 広い画面の左の列。上にサーバーの切り替えとタブ、下にメニューの項目（狭い画面では出さない。styles.css） */
function SidePanel({
  me,
  guild,
  menu,
  tab,
  onChoose,
  onTab,
  onLogout,
}: {
  me: MeResponse
  guild: ApiGuild | undefined
  menu: MenuState
  tab: Tab
  onChoose: (id: string) => void
  onTab: (tab: Tab) => void
  onLogout: () => void
}) {
  const t = useT()
  const root = useRef<HTMLElement>(null)
  return (
    <SlideMark selected={tab} within={root}>
      <aside ref={root} className="side" aria-label={t('web:tabs.menu')}>
        {guild ? (
          <button type="button" className="side-brand" onClick={() => onTab('home')}>
            <Brand />
          </button>
        ) : (
          <Brand />
        )}
        <ServerSwitcher guilds={me.guilds} guild={guild} onChoose={onChoose} />
        {guild && (
          <nav aria-label={t('web:tabs.label')}>
            <ul className="side-list">
              {SIDE_TABS.map(({ key, Icon }) => (
                <li key={key} data-tab={key}>
                  <button
                    type="button"
                    className="side-item"
                    aria-current={tab === key ? 'page' : undefined}
                    onClick={() => onTab(key)}
                  >
                    <Mark />
                    <Icon size={18} aria-hidden="true" />
                    <span className="side-item-name">{t(`web:tabs.${key}`)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        )}
        {/* たまにしか開かないので、毎日使うタブから離して下に置く */}
        <div className="side-settings">
          <ServerSettingsRow
            menu={menu}
            current={tab === 'server'}
            onOpen={() => onTab('server')}
          />
          <DigestRow menu={menu} />
          <NotifyRow />
          <ThemeRow />
          <GuideRow menu={menu} />
          <ReportRow menu={menu} />
        </div>
        <DemoNote guideUrl={me.hostGuideUrl} />
        <AccountRow me={me} onLogout={onLogout} />
        <Credit />
      </aside>
    </SlideMark>
  )
}

function Welcome({ policies }: { policies: Policies | undefined }) {
  const t = useT()
  const result = new URLSearchParams(location.search).get('login')
  return (
    <div className="card welcome">
      <h1>{t('web:welcome.title')}</h1>
      <p className="lead">{t('web:welcome.lead')}</p>
      {(result === 'failed' || result === 'busy') && (
        <p className="status error" role="alert">
          {t(`web:welcome.${result}`)}
        </p>
      )}
      <p className="note">{t('web:welcome.privacy')}</p>
      <a className="button primary" href="/auth/login">
        <LogIn size={16} aria-hidden="true" />
        {t('web:welcome.login')}
      </a>
      {policies && (
        <p className="note welcome-policies">
          {(['terms', 'privacy'] as const).map((key) => (
            <a key={key} href={policies[key]} target="_blank" rel="noreferrer noopener">
              {t(`web:welcome.policies.${key}`)}
            </a>
          ))}
        </p>
      )}
    </div>
  )
}

function LoginDisabled() {
  const t = useT()
  return (
    <div className="card welcome">
      <h1>{t('web:loginDisabled.title')}</h1>
      <p className="lead">
        <Trans t={t} i18nKey="web:loginDisabled.lead" components={{ code: <code /> }} />
      </p>
      <pre>
        SODA_DISCORD_CLIENT_SECRET=…{'\n'}SODA_WEB_SESSION_SECRET=…
        {t('web:loginDisabled.secretHint')}
      </pre>
      <p className="note">{t('web:loginDisabled.note')}</p>
    </div>
  )
}

function GuildPicker({
  guilds,
  limited,
  guideUrl,
  onChoose,
}: {
  guilds: ApiGuild[]
  limited: boolean
  guideUrl: string | null
  onChoose: (id: string) => void
}) {
  const t = useT()
  if (guilds.length === 0) {
    return (
      <div className="card welcome">
        <h1>{t(limited ? 'web:guilds.limitedTitle' : 'web:guilds.noneTitle')}</h1>
        <p className="lead">{t(limited ? 'web:guilds.limitedLead' : 'web:guilds.noneLead')}</p>
        {guideUrl && <GuideLink page="hostYourOwn" url={guideUrl} />}
      </div>
    )
  }
  return (
    <section>
      <h1>{t('web:guilds.choose')}</h1>
      <div className="guild-picker">
        {guilds.map((guild) => (
          <button
            key={guild.id}
            type="button"
            className="guild-button"
            onClick={() => onChoose(guild.id)}
          >
            <GuildIcon guild={guild} />
            {guild.name}
          </button>
        ))}
      </div>
    </section>
  )
}
