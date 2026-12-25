import { ChevronLeft, Star } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ApiEvent,
  ApiListedProject,
  EventSettings,
  GuildOptionsResponse,
  ProjectDetailResponse,
} from '../../api-types.ts'
import { type CalendarLinks, calendarLinks } from '../../calendar-links.ts'
import { ApiFailure, api } from '../api.ts'
import { useT } from '../i18n.ts'
import { failureText, type MenuItem } from '../manage.tsx'
import type { Place, TeamChoice, View } from '../place.ts'
import {
  closeErrorToasts,
  Loading,
  Reveal,
  showToast,
  TitleMenu,
  Tooltip,
  useConfirm,
  useLast,
  ViewTabs,
} from '../ui/index.ts'
import { useWidth } from '../use-width.ts'
import { CalendarPanel } from './CalendarPanel.tsx'
import { DeadlinesView } from './Deadlines.tsx'
import { EventTag } from './EventTag.tsx'
import {
  BoardPanel,
  EventSettingsPanel,
  MakeEventPanel,
  RenamePanel,
  VisibilityPanel,
} from './ProjectPanels.tsx'
import { type ProjectAction, projectMenu } from './project-menu.ts'
import { TasksView } from './TasksView.tsx'
import { withKept } from './TeamCard.tsx'
import { TeamsView } from './Teams.tsx'

// Discord に作っている途中のチームがあれば、この間隔で取り直す
const SYNC_POLL_MS = 4000

// これより狭いと、割り当てる先が一覧の下に回る（styles.css の @container detail と同じ幅）
const ONE_COLUMN = 700

type Panel = 'calendar' | 'rename' | 'visibility' | 'board' | 'event' | 'settings' | null

/** 一覧で選んだものの中身。名前（押すと操作の一覧）の下を、締め切り・タスク・チーム（イベントだけ）で切り替える */
export function ProjectDetail({
  guildId,
  id,
  view: wanted,
  team,
  go,
  options,
  listed,
  favorite,
  onFavorite,
  request,
  onRequestDone,
  onBack,
  onChanged,
  onMissing,
  onRemoved,
}: {
  guildId: string
  id: number
  view: View
  team: TeamChoice | null
  go: (change: Partial<Place>, options?: { replace?: boolean }) => void
  options: GuildOptionsResponse | null
  /** 一覧で分かっていること。読み終わるまで、これで名前を出す */
  listed: ApiListedProject | undefined
  /** お気に入りか。一覧に無いものは分からないので、ボタンを出さない */
  favorite: boolean | undefined
  onFavorite: (id: number, on: boolean) => void
  /** 一覧の行のメニューで選んだ操作。中身を読み終えたら行う */
  request: ProjectAction | null
  onRequestDone: () => void
  /** 狭い画面で一覧へ戻る。広い画面では一覧が横にあるので渡さない */
  onBack: (() => void) | undefined
  /** 一覧の名前や締め切りが変わったかもしれない */
  onChanged: () => void
  /** 開いたが、見つからなかった。見ているあいだに削除されたときは呼ばない */
  onMissing: (id: number) => void
  onRemoved: (id: number) => void
}) {
  const t = useT()
  const ask = useConfirm()
  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null)
  const [failed, setFailed] = useState<'missing' | 'error' | null>(null)
  const [panel, setPanel] = useState<Panel>(null)
  // 畳んでいる間も、閉じる前の欄を出しておく
  const shownPanel = useLast(panel)
  const [calendar, setCalendar] = useState<CalendarLinks | null>(null)
  const [busy, setBusy] = useState(false)
  const { ref, width } = useWidth<HTMLElement>()
  const narrow = width <= ONE_COLUMN

  // 続けて読んだときは、最後の結果だけを使う。先に出した古い結果が、あとから届いて上書きしないように
  const latest = useRef(0)
  const load = useCallback(async () => {
    latest.current += 1
    const turn = latest.current
    try {
      const body = await api.project(guildId, id)
      if (turn !== latest.current) return
      setDetail(body)
      setFailed(null)
    } catch (error) {
      if (turn !== latest.current) return
      setFailed(error instanceof ApiFailure && error.status === 404 ? 'missing' : 'error')
    }
  }, [guildId, id])
  useEffect(() => {
    void load()
    return () => {
      latest.current += 1
    }
  }, [load])

  const missing = failed === 'missing' && !detail
  useEffect(() => {
    if (missing) onMissing(id)
  }, [missing, id, onMissing])

  const perform = useRef<((action: ProjectAction) => void) | null>(null)
  useEffect(() => {
    if (!request || !detail) return
    onRequestDone()
    perform.current?.(request)
  }, [request, detail, onRequestDone])

  const syncing = detail?.event?.teams.some((row) => row.sync === 'pending') ?? false
  useEffect(() => {
    if (!syncing) return
    const timer = setInterval(() => void load(), SYNC_POLL_MS)
    return () => clearInterval(timer)
  }, [syncing, load])

  const back = onBack && (
    <button
      type="button"
      className="icon-button quiet detail-back"
      aria-label={t('web:projects.back')}
      onClick={onBack}
    >
      <ChevronLeft size={22} aria-hidden="true" />
    </button>
  )
  /** 名前の並び。読み込む前と後で同じ部品にして、「戻る」に置いたフォーカスと名前の位置を保つ */
  const headOf = (name: string, isEvent: boolean, ended: boolean, menu: MenuItem[]) => (
    <div className="project-head">
      {back}
      <h2>
        <TitleMenu title={name} label={t('web:manage.more', { name })} items={menu} />
      </h2>
      {isEvent && <EventTag />}
      {favorite !== undefined && (
        <Tooltip text={t('web:projects.favorite')}>
          <button
            type="button"
            className={favorite ? 'icon-button quiet favorite on' : 'icon-button quiet favorite'}
            aria-label={t('web:projects.favorite')}
            aria-pressed={favorite}
            onClick={() => onFavorite(id, !favorite)}
          >
            <Star size={18} aria-hidden="true" />
          </button>
        </Tooltip>
      )}
      {ended && <span className="badge ended">{t('web:projects.ended')}</span>}
    </div>
  )
  const viewsOf = (isEvent: boolean): { key: View; label: string }[] => [
    { key: 'deadlines', label: t('web:projects.view.deadlines') },
    { key: 'tasks', label: t('web:projects.view.tasks') },
    ...(isEvent ? [{ key: 'teams' as const, label: t('web:projects.view.teams') }] : []),
  ]
  const select = (next: View) => go({ view: next }, { replace: true })

  if (failed === 'missing' || (!detail && (failed || !listed))) {
    return (
      <article className="detail" ref={ref}>
        {back}
        {failed === 'missing' ? (
          <p className="note">{t('web:projects.missing')}</p>
        ) : failed ? (
          <p className="status error">{t('web:projects.loadFailed')}</p>
        ) : (
          <Loading rows={3} shape="box" />
        )}
      </article>
    )
  }
  if (!detail) {
    // 一覧で分かっている名前と見出しを先に出す。読み終わったときに変わるのは中身だけにするため
    const view = wanted === 'teams' && !listed?.isEvent ? 'deadlines' : wanted
    return (
      <article className="detail" ref={ref}>
        <ViewTabs
          label={t('web:projects.views')}
          head={headOf(
            listed?.name ?? '',
            listed?.isEvent ?? false,
            listed?.status === 'ended',
            [],
          )}
          startKey={`${view}/`}
          views={viewsOf(listed?.isEvent ?? false)}
          selected={view}
          onSelect={select}
        >
          <Loading rows={3} shape="box" />
        </ViewTabs>
      </article>
    )
  }

  const { project, event, tasks } = detail
  const active = project.status === 'active'

  // うまくいかなかったことは画面の端に出す。上に差し込むと、下のほうで操作しているときに見えないため
  const fail = (text: string) => showToast({ tone: 'error', text })
  // 閉じたら、欄を開いた名前のメニューへ戻す
  const close = () => {
    setPanel(null)
    ref.current?.querySelector<HTMLElement>('button.title-menu')?.focus()
  }
  const run = async (
    change: () => Promise<unknown>,
    explain: (error: unknown) => string | null = () => null,
  ) => {
    setBusy(true)
    try {
      await change()
      closeErrorToasts()
      if (panel) close()
      await load()
      onChanged()
      return true
    } catch (error) {
      fail(explain(error) ?? failureText(t, error))
      return false
    } finally {
      setBusy(false)
    }
  }
  const codeOf = (error: unknown) => (error instanceof ApiFailure ? error.code : null)
  const changeDeadlines = (change: () => Promise<unknown>) =>
    run(change, (error) => (codeOf(error) === 'bad-request' ? t('web:manage.pastDate') : null))
  const changeTeams = (change: () => Promise<ApiEvent>) =>
    run(
      async () => {
        const event = await change()
        // 読み直すのを待たずに出す。ドラッグした人がすぐ移るように
        setDetail((current) => current && { ...current, event })
      },
      (error) => (codeOf(error) === 'conflict' ? t('web:events.duplicate') : null),
    )

  // タスクがあるときだけ確かめる。メンバーから見えなくなり、担当が外れることもあるため
  // やめたときは、選んだ設定のまま欄を残す
  const makeEvent = async (settings: EventSettings) => {
    try {
      const preview = await api.eventPreview(guildId, id, settings.organizerRoleId)
      if (preview.tasks > 0) {
        const ok = await ask({
          title: t('web:manage.eventConfirm', { name: project.name }),
          detail: [
            t('web:manage.eventConfirmTasks', { count: preview.tasks }),
            preview.unassigned > 0
              ? t('web:manage.eventConfirmUnassigned', { count: preview.unassigned })
              : '',
          ].join(''),
          action: t('web:manage.makeEvent'),
        })
        if (!ok) return
      }
    } catch (error) {
      fail(failureText(t, error))
      return
    }
    await run(() => api.makeEvent(guildId, id, settings))
  }
  const openCalendar = async () => {
    try {
      setCalendar(calendarLinks((await api.calendar(guildId, id, false)).url))
      setPanel('calendar')
    } catch {
      fail(t('web:projects.urlFailed'))
    }
  }
  const end = async () => {
    const ok = await ask({
      title: t('web:manage.endConfirm', { name: project.name }),
      detail: event
        ? withKept(t, t('web:manage.endEventConfirmDetail'), event.teams)
        : t('web:manage.endConfirmDetail'),
      action: t('web:manage.end'),
    })
    if (ok) void run(() => api.endProject(guildId, id))
  }
  const remove = async () => {
    const ok = await ask({
      title: t('web:manage.deleteConfirm', { name: project.name }),
      detail: event
        ? withKept(t, t('web:manage.deleteEventConfirmDetail'), event.teams)
        : t('web:manage.deleteConfirmDetail'),
      action: t('web:manage.delete'),
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteProject(guildId, id)
      onRemoved(id)
    } catch (error) {
      fail(failureText(t, error))
    }
  }

  const actions: Record<ProjectAction, () => void> = {
    board: () => setPanel('board'),
    calendar: () => void openCalendar(),
    settings: () => setPanel('settings'),
    rename: () => setPanel('rename'),
    visibility: () => setPanel('visibility'),
    event: () => setPanel('event'),
    end: () => void end(),
    reopen: () => void run(() => api.reopenProject(guildId, id)),
    delete: () => void remove(),
  }
  perform.current = (action) => actions[action]()
  const menu = projectMenu(t, detail, options).map(
    (entry): MenuItem => ('href' in entry ? entry : { ...entry, onSelect: actions[entry.action] }),
  )

  // 前に見ていたものの見出しを引き継ぐので、ここに無い見出し（チーム）のことがある
  const view = wanted === 'teams' && !event ? 'deadlines' : wanted
  return (
    <article className="detail" ref={ref} aria-busy={busy}>
      <ViewTabs
        label={t('web:projects.views')}
        head={headOf(project.name, event !== null, !active, menu)}
        startKey={`${view}/${panel ?? ''}`}
        below={
          <Reveal open={panel !== null}>
            {shownPanel === 'calendar' && calendar && (
              <CalendarPanel
                guildId={guildId}
                project={project}
                initial={calendar}
                onClose={close}
              />
            )}
            {shownPanel === 'rename' && (
              <RenamePanel
                project={project}
                onSave={(name) => void run(() => api.renameProject(guildId, id, name))}
                onClose={close}
              />
            )}
            {shownPanel === 'visibility' && (
              <VisibilityPanel
                project={project}
                onSave={(visibility) => void run(() => api.setVisibility(guildId, id, visibility))}
                onClose={close}
              />
            )}
            {shownPanel === 'board' && options && (
              <BoardPanel
                project={project}
                options={options}
                onSave={(channelId) => void run(() => api.moveBoard(guildId, id, channelId))}
                onClose={close}
              />
            )}
            {shownPanel === 'event' && options && (
              <MakeEventPanel
                options={options}
                onSave={(settings) => void makeEvent(settings)}
                onClose={close}
              />
            )}
            {shownPanel === 'settings' && options && event && (
              <EventSettingsPanel
                event={event}
                options={options}
                onSave={(input) => void run(() => api.updateEvent(guildId, id, input))}
                onClose={close}
              />
            )}
          </Reveal>
        }
        views={viewsOf(event !== null)}
        selected={view}
        onSelect={select}
      >
        {view === 'deadlines' && (
          <DeadlinesView guildId={guildId} project={project} change={changeDeadlines} />
        )}
        {view === 'tasks' && (
          <TasksView
            // 終了・再開すると、できることが変わるので読み直す
            key={project.status}
            guildId={guildId}
            projectId={id}
            isEvent={event !== null}
            places={tasks}
            team={team}
            narrow={narrow}
            onTeam={(next) => go({ team: next }, { replace: true })}
            onChanged={() => {
              void load()
              onChanged()
            }}
          />
        )}
        {view === 'teams' && event && (
          <TeamsView
            guildId={guildId}
            event={event}
            busy={busy}
            narrow={narrow}
            change={changeTeams}
          />
        )}
      </ViewTabs>
    </article>
  )
}
