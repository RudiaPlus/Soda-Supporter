import { Plus, Star, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  arrangeListed,
  LIST_SCOPES,
  LIST_SORTS,
  type ListScope,
  type ListSort,
  sortListed,
} from '../../../core/project-list.ts'
import type { ApiListedProject, ProjectListResponse } from '../../api-types.ts'
import { api } from '../api.ts'
import { useNarrow } from '../drag-assign.tsx'
import { formatRelative } from '../format.ts'
import { useT } from '../i18n.ts'
import { failureText, useOnce, useOptions } from '../manage.tsx'
import { movePage, STACKED } from '../page-move.ts'
import { forgetProject, lastProject, type Place } from '../place.ts'
import {
  LazyMenu,
  Loading,
  PickList,
  RowToggle,
  Segments,
  showToast,
  useSwipe,
} from '../ui/index.ts'
import { CreateForm } from './CreateForm.tsx'
import { EventTag } from './EventTag.tsx'
import { ProjectDetail } from './ProjectDetail.tsx'
import { type ProjectAction, projectMenu } from './project-menu.ts'

// 「プロジェクト」のタブ。イベントとプロジェクトの一覧から1つを選び、その中身を見る
// 広い画面は左に一覧・右に中身、狭い画面は一覧 → 中身（docs/features/web-dashboard.md）

/** 広い画面で、まだ何も開いたことが無いときに開くもの。自分が入っている実行中のものを先にする */
function firstOf({ projects }: ProjectListResponse): ApiListedProject | undefined {
  const all = sortListed(projects, 'due')
  return (
    all.find((item) => item.status === 'active' && item.joined) ??
    all.find((item) => item.status === 'active') ??
    all[0]
  )
}

// 並びだけは、このブラウザに覚える。見る対象や検索も覚えると、「終了」のまま開いてプロジェクトが消えたように見えるため
const SORT_KEY = 'soda:project-sort'

function readSort(): ListSort {
  try {
    const saved = localStorage.getItem(SORT_KEY)
    return LIST_SORTS.find((sort) => sort === saved) ?? 'due'
  } catch {
    return 'due'
  }
}

function saveSort(sort: ListSort) {
  try {
    localStorage.setItem(SORT_KEY, sort)
  } catch {
    // 覚えられなくても、開くたびに選べば済む
  }
}

// 件数の字数を抑える。狭い画面で、切り替えを1段に収めるため
const countText = (count: number) => (count > 999 ? '999+' : String(count))

export function ProjectsPage({
  guildId,
  place,
  go,
  toList,
  onMissing,
}: {
  guildId: string
  place: Place
  go: (change: Partial<Place>, options?: { replace?: boolean }) => void
  toList: () => void
  /** 開いたプロジェクトが見つからなかった */
  onMissing: (id: number) => void
}) {
  const t = useT()
  const options = useOptions(guildId)
  const stacked = useNarrow(STACKED)
  const [list, setList] = useState<ProjectListResponse | null>(null)
  const [failed, setFailed] = useState(false)
  const [scope, setScope] = useState<ListScope>('active')
  const [sort, setSort] = useState(readSort)
  const [joinedOnly, setJoinedOnly] = useState(false)
  // 行のメニューで選んだ操作。そのプロジェクトを開いてから行う
  const [request, setRequest] = useState<{ id: number; action: ProjectAction } | null>(null)
  const requestDone = useCallback(() => setRequest(null), [])
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [now, setNow] = useState(() => new Date())
  const root = useRef<HTMLElement>(null)

  // 続けて読んだときは、最後の結果だけを使う。先に出した古い結果が、あとから届いて上書きしないように
  const latest = useRef(0)
  const load = useCallback(() => {
    latest.current += 1
    const turn = latest.current
    api
      .projectList(guildId)
      .then((body) => {
        if (turn !== latest.current) return
        setList(body)
        setNow(new Date())
        setFailed(false)
      })
      .catch(() => {
        if (turn === latest.current) setFailed(true)
      })
  }, [guildId])
  useEffect(load, [load])

  // 広い画面では右を空けず、最後に開いたものを開く。並びが変わっても中身が入れ替わらないよう、選んだことにする
  const last = lastProject(guildId)
  const first =
    list && !stacked && !creating && place.project === null
      ? (list.projects.find((item) => item.id === last) ?? firstOf(list))?.id
      : undefined
  useEffect(() => {
    if (first !== undefined) go({ project: first }, { replace: true })
  }, [first, go])

  // 狭い画面で中身から戻ったら、一覧の元の位置に戻す
  const opened = stacked && place.project !== null
  const back = useRef({ opened, y: 0, id: place.project })
  useLayoutEffect(() => {
    if (back.current.opened === opened) return
    back.current.opened = opened
    if (opened) {
      window.scrollTo(0, 0)
      root.current?.querySelector<HTMLElement>('.detail-back')?.focus({ preventScroll: true })
    } else if (stacked) {
      window.scrollTo(0, back.current.y)
      // 開いた行へ戻す。絞り込みで消えていれば見出しへ。検索欄へ移すと、スマホで戻るたびにキーボードが出る
      const row = root.current?.querySelector<HTMLElement>(
        `.pick-item[data-key="${back.current.id}"]`,
      )
      ;(row ?? root.current?.querySelector<HTMLElement>('h1'))?.focus({ preventScroll: true })
    }
  }, [opened, stacked])

  // 1つずつ出す幅で、下のほうまで見てから絞ったら、結果の先頭を見せる。短くなった一覧の途中や終わりが出るため
  const view = `${scope}/${sort}/${joinedOnly}/${query}`
  const shownView = useRef(view)
  useLayoutEffect(() => {
    if (shownView.current === view) return
    shownView.current = view
    const tools = root.current?.querySelector<HTMLElement>('.pick-tools')
    if (!stacked || !tools?.nextElementSibling) return
    const hidden = tools.nextElementSibling.getBoundingClientRect().top - tools.offsetHeight
    if (hidden < 0) window.scrollBy(0, hidden)
  }, [view, stacked])

  const listRoot = useRef<HTMLDivElement>(null)
  useSwipe(listRoot, LIST_SCOPES, scope, setScope)

  const { once } = useOnce()

  const open = (id: number) => {
    back.current = { ...back.current, y: window.scrollY, id }
    movePage('in', () => {
      setCreating(false)
      setNotice(null)
      go({ project: id, team: null })
    })
  }
  const projects = list?.projects ?? []
  const listed = projects.find((item) => item.id === place.project)
  // 先に映し、うまくいかなければ戻す。途中で届く読み直しの結果には、変える前の印が入っているので使わない
  const mark = (id: number, on: boolean) => {
    latest.current += 1
    setList(
      (current) =>
        current && {
          ...current,
          projects: current.projects.map((item) =>
            item.id === id ? { ...item, favorite: on } : item,
          ),
        },
    )
  }
  const toggleFavorite = (id: number, on: boolean) =>
    once(async () => {
      mark(id, on)
      try {
        await api.setFavorite(guildId, id, on)
      } catch (error) {
        mark(id, !on)
        showToast({ tone: 'error', text: failureText(t, error) })
      }
      load()
    })
  // 提出を確認しない人には、選んでも並びが変わらないので出さない
  const sorts = LIST_SORTS.filter((key) => key !== 'review' || list?.canReview)
  const sorted = sorts.includes(sort) ? sort : 'due'
  const { favorites, rows, others, counts } = arrangeListed(projects, {
    scope,
    sort: sorted,
    joinedOnly,
    query,
  })
  const itemOf = (group: 'favorites' | 'rows' | 'others') => (item: ApiListedProject) => ({
    id: item.id,
    name: item.name,
    content: <ListedRow item={item} now={now} group={group} />,
    actions: (
      <>
        <RowToggle
          label={t('web:projects.favorite')}
          on={item.favorite}
          onToggle={() => void toggleFavorite(item.id, !item.favorite)}
        >
          <Star size={16} aria-hidden="true" />
        </RowToggle>
        <LazyMenu
          label={t('web:projects.menuOf', { name: item.name })}
          loading={t('web:loading')}
          failed={t('web:projects.loadFailed')}
          empty={t('web:projects.noActions')}
          load={async () =>
            projectMenu(t, await api.project(guildId, item.id), options).map((entry) =>
              'href' in entry
                ? entry
                : {
                    ...entry,
                    onSelect: () => {
                      open(item.id)
                      setRequest({ id: item.id, action: entry.action })
                    },
                  },
            )
          }
        />
      </>
    ),
  })
  const empty = () => {
    if (query.trim()) return t('web:search.noMatch', { query: query.trim() })
    return t('web:projects.noFiltered')
  }

  return (
    <section className="projects-page" ref={root}>
      <div
        className="projects-list"
        ref={listRoot}
        hidden={stacked && (creating || place.project !== null)}
      >
        <div className="page-head page-bar">
          <h1 tabIndex={-1}>{t('web:tabs.projects')}</h1>
          {options && options.channels.length > 0 && (
            <button
              type="button"
              className="button primary"
              onClick={() => movePage('in', () => setCreating(true))}
            >
              <Plus size={16} aria-hidden="true" />
              {t('web:manage.new')}
            </button>
          )}
        </div>
        {!list ? (
          failed ? (
            <p className="status error">{t('web:projects.loadFailed')}</p>
          ) : (
            <Loading rows={8} />
          )
        ) : projects.length === 0 ? (
          <p className="note">{t('web:projects.none')}</p>
        ) : (
          <PickList
            label={t('web:projects.list')}
            search={{ label: t('web:search.name'), value: query, onChange: setQuery }}
            tools={
              <Segments
                label={t('web:projects.scopes')}
                options={LIST_SCOPES.map((key) => ({
                  key,
                  label: t(`web:projects.scope.${key}`),
                  count: countText(counts[key]),
                }))}
                selected={scope}
                onChange={setScope}
              />
            }
            view={scope}
            options={
              <div className="pick-options">
                <select
                  className="pick-sort"
                  aria-label={t('web:projects.sortBy')}
                  value={sorted}
                  onChange={(e) => {
                    const next = sorts.find((key) => key === e.target.value) ?? 'due'
                    setSort(next)
                    saveSort(next)
                  }}
                >
                  {sorts.map((key) => (
                    <option key={key} value={key}>
                      {t(`web:projects.sort.${key}`)}
                    </option>
                  ))}
                </select>
                <label className="pick-joined">
                  <input
                    type="checkbox"
                    checked={joinedOnly}
                    onChange={(e) => setJoinedOnly(e.target.checked)}
                  />
                  {t('web:projects.joinedOnly')}
                </label>
              </div>
            }
            pinned={{
              label: t('web:projects.favorite'),
              icon: <Star size={13} aria-hidden="true" className="pick-mark filled" />,
              items: favorites.map(itemOf('favorites')),
            }}
            items={rows.map(itemOf('rows'))}
            others={{ label: t('web:projects.others'), items: others.map(itemOf('others')) }}
            selected={creating ? null : place.project}
            onSelect={open}
            empty={empty()}
          />
        )}
      </div>
      <div className="projects-content">
        {notice && (
          <p className="warning" role="status">
            <TriangleAlert size={16} aria-hidden="true" />
            <span>{notice}</span>
          </p>
        )}
        {creating && options ? (
          <CreateForm
            guildId={guildId}
            options={options}
            onCancel={() => movePage('out', () => setCreating(false))}
            onCreated={({ id, board }, place) => {
              open(id)
              setNotice(
                board === 'posted'
                  ? null
                  : t(
                      board === 'forbidden'
                        ? 'web:manage.boardForbidden'
                        : 'web:manage.boardFailed',
                      place,
                    ),
              )
              load()
            }}
          />
        ) : (
          place.project !== null && (
            <ProjectDetail
              key={place.project}
              guildId={guildId}
              id={place.project}
              view={place.view}
              team={place.team}
              go={go}
              options={options}
              listed={listed}
              favorite={listed?.favorite}
              onFavorite={(id, on) => void toggleFavorite(id, on)}
              request={request?.id === place.project ? request.action : null}
              onRequestDone={requestDone}
              onBack={stacked ? toList : undefined}
              onChanged={load}
              onMissing={onMissing}
              onRemoved={(id) => {
                forgetProject(guildId, id)
                setList(
                  (current) =>
                    current && {
                      ...current,
                      projects: current.projects.filter((p) => p.id !== id),
                    },
                )
                go({ project: null, team: null }, { replace: true })
              }}
            />
          )
        )}
      </div>
    </section>
  )
}

/** 一覧の1行。名前と印、確認待ちの数、次の締め切りまでの時間。どの並びでも同じものを出す */
function ListedRow({
  item,
  now,
  group,
}: {
  item: ApiListedProject
  now: Date
  /** どのまとまりの行か。見出しや「見るもの」で分かる印（☆・終了）は、ほかの一覧で見つかったものにだけ付ける */
  group: 'favorites' | 'rows' | 'others'
}) {
  const t = useT()
  return (
    <>
      <span className="pick-name">
        {item.name}
        {group === 'others' && item.favorite && (
          <>
            <Star size={13} aria-hidden="true" className="pick-mark filled" />
            <span className="visually-hidden">{t('web:projects.favorite')}</span>
          </>
        )}
        {/* 折り返して次の行の頭に来たときに、名前と左端がそろうよう、余白ではなく空白で離す */}
        {item.isEvent && ' '}
        {item.isEvent && <EventTag />}
      </span>
      <span className="pick-side">
        {item.toReview > 0 && (
          <span className="badge">{t('web:projects.toReview', { count: item.toReview })}</span>
        )}
        {item.status === 'ended'
          ? group === 'others' && <span className="badge ended">{t('web:projects.ended')}</span>
          : item.next && (
              <span
                className={
                  item.next.urgency === 'calm' ? 'pick-when' : `badge ${item.next.urgency}`
                }
              >
                {item.next.urgency === 'overdue'
                  ? t('web:projects.overdue')
                  : formatRelative(t, item.next.dueAt, now)}
              </span>
            )}
      </span>
    </>
  )
}
