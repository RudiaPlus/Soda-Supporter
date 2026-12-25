import { Check, ChevronRight, ExternalLink } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import type { T } from '../../i18n/index.ts'
import type {
  ApiHomeDeadline,
  ApiHomePlace,
  ApiHomeReview,
  ApiHomeTask,
  ApiReminder,
  HomeResponse,
} from '../api-types.ts'
import { ApiFailure, api } from './api.ts'
import { formatDateTime, formatRelative } from './format.ts'
import { arrangeHome, type HomeCard, type HomeLayout } from './home-layout.ts'
import { useT } from './i18n.ts'
import { Brand } from './Menu.tsx'
import { failureText } from './manage.tsx'
import { PomodoroCard } from './Pomodoro.tsx'
import type { Place, View } from './place.ts'
import { CompleteForm } from './projects/CompleteForm.tsx'
import { SodaGlass } from './SodaGlass.tsx'
import { closeToasts, FoldRows, Loading, Reveal, showToast } from './ui/index.ts'

// ホーム。だれでも最初に開くタブ（docs/features/home.md）
// いちばんよく見るのは「自分のタスクと、いつまでか」、よくするのは「終えたら完了にする」
// ダッシュボードとしてカードを足していけるよう、カードを左右の列に並べるだけの作りにしている

type HomeTarget = Pick<Place, 'project' | 'view' | 'team'>

/** 押した行の行き先。イベントのタスクは、自分のチームか運営のタスクを開く */
const targetOf = (place: ApiHomePlace, view: View): HomeTarget => ({
  project: place.projectId,
  view,
  team: view === 'tasks' ? (place.organizer ? 'organizers' : place.teamId) : null,
})

/** 狭い画面では、文字の代わりにロゴを見出しにする。広い画面のロゴは左の列にある（styles.css） */
function HomeHead() {
  const t = useT()
  return (
    <div className="page-head page-bar home-head">
      <h1>{t('web:tabs.home')}</h1>
      <Brand />
    </div>
  )
}

export function Home({
  guildId,
  onOpen,
  onOpenPomodoro,
}: {
  guildId: string
  onOpen: (target: HomeTarget) => void
  onOpenPomodoro: () => void
}) {
  const t = useT()
  const [home, setHome] = useState<HomeResponse | null>(null)
  // 取れなかったら null（カードの中で知らせる）
  const [reminders, setReminders] = useState<ApiReminder[] | null>(null)
  // 並びは開いたときに1回だけ決める。完了を押して空になるたびに動くと、続けて押すときに別の行を押しやすいため
  const [layout, setLayout] = useState<HomeLayout | null>(null)
  // いちばん上に出す締め切りも、開いたときに決めたまま替えない。最後のタスクを終えた瞬間に消えると、下が全部ずれるため
  const [nextId, setNextId] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const [now, setNow] = useState(() => new Date())
  // 完了・元に戻すのあとに、押していたボタンが消える。キーボードで続けられるよう、次に押すものへ移す
  const [focus, setFocus] = useState<'undo' | number | null>(null)
  const root = useRef<HTMLElement>(null)

  const load = useCallback(
    () =>
      api
        .home(guildId)
        .then((body) => {
          setHome(body)
          setNow(new Date())
        })
        .catch(() => setFailed(true)),
    [guildId],
  )
  useEffect(() => {
    let alive = true
    Promise.all([
      api.home(guildId),
      api.reminders().then(
        (body) => body.reminders,
        () => null,
      ),
    ])
      .then(([body, mine]) => {
        if (!alive) return
        setHome(body)
        setReminders(mine)
        setLayout(
          arrangeHome(
            {
              tasks: body.tasks.length,
              reminders: mine?.length ?? 0,
              reviews: body.reviews.length,
              deadlines: body.deadlines.filter((row) => row.id !== body.nextDeadlineId).length,
              places: body.places.length,
            },
            body.nextDeadlineId !== null,
          ),
        )
        setNextId(body.nextDeadlineId)
        setNow(new Date())
      })
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [guildId])
  // ほかのタブへ移ったら閉じる。ホームの外で「元に戻す」が残ると、何を戻すのか分からなくなるため
  useEffect(() => closeToasts, [])

  const change = async (
    task: ApiHomeTask,
    status: 'open' | 'done',
    version: number,
    submissionUrl?: string,
  ) => {
    try {
      const board = await api.updateTask(
        guildId,
        task.place.projectId,
        task.place.teamId,
        task.id,
        {
          version,
          status,
          ...(submissionUrl ? { submissionUrl } : {}),
        },
      )
      const latest = board.tasks.find((row) => row.id === task.id)
      if (status === 'done' && latest) {
        // 画面の端に出す。一覧の上に差し込むと行が下にずれ、続けて押すと別の行を押しやすかったため
        showToast({
          text: t('web:home.completed', { title: task.title }),
          action: {
            label: t('web:home.undo'),
            className: 'home-undo',
            onAction: () => void change(task, 'open', latest.version),
          },
        })
      } else {
        closeToasts()
      }
    } catch (error) {
      showToast({
        tone: 'error',
        text:
          error instanceof ApiFailure && error.code === 'conflict'
            ? t('web:tasks.conflict')
            : submissionUrl && error instanceof ApiFailure && error.code === 'bad-request'
              ? t('web:tasks.badUrl')
              : failureText(t, error),
      })
      // 書いたリンクを直せるよう、欄を開いたままにする
      if (submissionUrl) return
    }
    await load()
    // 読み直してから移す。戻したタスクの行は、読み直すまで画面に無いため
    setFocus(status === 'done' ? 'undo' : task.id)
  }

  useEffect(() => {
    if (focus === null || !home) return
    // 「元に戻す」は画面の端のお知らせの中にあり、このカードの外なので document から探す
    const target =
      focus === 'undo'
        ? document.querySelector<HTMLElement>('.home-undo')
        : root.current?.querySelector<HTMLElement>(`[data-task="${focus}"] .task-done-button`)
    target?.focus()
    setFocus(null)
  }, [focus, home])

  if (failed) return <p className="status error">{t('web:home.loadFailed')}</p>
  if (!home || !layout) {
    return (
      <section className="stack">
        <HomeHead />
        <div className="home-grid">
          <div className="home-column">
            <Loading rows={6} />
          </div>
          <div className="home-column home-side">
            <Loading rows={6} />
          </div>
        </div>
      </section>
    )
  }

  const next = home.deadlines.find((deadline) => deadline.id === nextId)
  const others = home.deadlines.filter((deadline) => deadline !== next)
  // イベントの提出は「タスク」に、ふつうのプロジェクトの完了は「締め切り」にある
  const openDeadline = ({ place }: ApiHomeDeadline) =>
    onOpen(targetOf(place, place.isEvent && place.teamId !== null ? 'tasks' : 'deadlines'))

  const cards: Record<HomeCard, ReactNode> = {
    tasks: (
      <section className="home-card" aria-labelledby="home-tasks">
        <h2 id="home-tasks" className="home-card-head">
          {t('web:home.tasks')}
          <span className="task-count">{t('web:tasks.count', { count: home.tasks.length })}</span>
        </h2>
        <FoldRows
          className="task-list"
          items={home.tasks}
          keyOf={(task) => task.id}
          empty={<p className="note">{t('web:home.noTasks')}</p>}
        >
          {(task) => (
            <TaskRow
              task={task}
              now={now}
              onOpen={() => onOpen(targetOf(task.place, 'tasks'))}
              onComplete={(url) => change(task, 'done', task.version, url)}
            />
          )}
        </FoldRows>
      </section>
    ),
    reminders: <RemindersCard initial={reminders} now={now} />,
    // リーダーにだけ出る。無い人にまで空のカードを見せると、自分に関係があるのかと迷うため
    reviews: home.reviews.length > 0 && (
      <section className="home-card" aria-labelledby="home-reviews">
        <h2 id="home-reviews" className="home-card-head">
          {t('web:home.reviews')}
          <span className="task-count">{t('web:tasks.count', { count: home.reviews.length })}</span>
        </h2>
        <ul className="home-list">
          {home.reviews.map((review) => (
            <ReviewRow
              key={`${review.deadlineId}:${review.place.teamId ?? ''}`}
              review={review}
              now={now}
              onOpen={() => onOpen(targetOf(review.place, 'tasks'))}
            />
          ))}
        </ul>
      </section>
    ),
    // 次の締め切りのほかに無ければ、カードごと出さない。上に大きく出ているのに「ありません」と読めてしまうため
    deadlines: (!next || others.length > 0) && (
      <section className="home-card" aria-labelledby="home-deadlines">
        <h2 id="home-deadlines" className="home-card-head">
          {t(next ? 'web:home.otherDeadlines' : 'web:home.deadlines')}
        </h2>
        {others.length === 0 ? (
          <p className="note">{t('web:home.noDeadlines')}</p>
        ) : (
          <ul className="home-list">
            {others.map((deadline) => (
              <DeadlineRow
                key={deadline.id}
                deadline={deadline}
                now={now}
                onOpen={() => openDeadline(deadline)}
              />
            ))}
          </ul>
        )}
      </section>
    ),
    places: (
      <section className="home-card" aria-labelledby="home-places">
        <h2 id="home-places" className="home-card-head">
          {t('web:home.places')}
        </h2>
        {home.places.length === 0 ? (
          <p className="note">{t('web:home.noPlaces')}</p>
        ) : (
          <ul className="home-list">
            {home.places.map((place) => (
              <PlaceRow
                key={`${place.projectId}:${place.organizer}`}
                place={place}
                // チームが決まっていない参加者には、見られるタスクが無い
                onOpen={() =>
                  onOpen(
                    targetOf(
                      place,
                      place.isEvent && !place.organizer && place.teamId === null
                        ? 'teams'
                        : 'tasks',
                    ),
                  )
                }
              />
            ))}
          </ul>
        )}
      </section>
    ),
  }
  const slot = (card: HomeCard) =>
    cards[card] && (
      <div
        key={card}
        className={layout.empty.has(card) ? 'home-slot home-slot-empty' : 'home-slot'}
      >
        {cards[card]}
      </div>
    )

  return (
    <section className="stack" ref={root}>
      <HomeHead />
      <div className="home-grid">
        <div className="home-column">
          {next && (
            <NextDeadline
              deadline={next}
              tasks={home.tasks.filter((task) => task.deadline?.id === next.id)}
              now={now}
              onOpen={(task) => (task ? onOpen(targetOf(task.place, 'tasks')) : openDeadline(next))}
            />
          )}
          {layout.left.map(slot)}
        </div>
        <div className="home-column home-side">
          {layout.right.map(slot)}
          <div className="home-slot home-slot-tools">
            <PomodoroCard onOpen={onOpenPomodoro} />
          </div>
        </div>
      </div>
    </section>
  )
}

/** 「ゲームジャム2027 › チームソーダ」。チームの無いところはプロジェクト名だけ */
function placeLabel(t: T, place: ApiHomePlace): string {
  const inside = place.organizer ? t('web:tasks.organizers') : place.teamName
  return inside ? `${place.projectName} › ${inside}` : place.projectName
}

function TaskRow({
  task,
  now,
  onOpen,
  onComplete,
}: {
  task: ApiHomeTask
  now: Date
  onOpen: () => void
  onComplete: (url?: string) => Promise<void>
}) {
  const t = useT()
  const [completing, setCompleting] = useState(false)
  // 閉じたら、開いた「完了」へ戻す
  const button = useRef<HTMLButtonElement>(null)
  const close = () => {
    setCompleting(false)
    button.current?.focus()
  }
  return (
    <>
      <div className="task-item home-task" data-task={task.id}>
        <button type="button" className="home-row-open" onClick={onOpen}>
          <span className="home-row-title">{task.title}</span>
          <span className="home-row-meta">
            <span className="home-row-place">{placeLabel(t, task.place)}</span>
            {task.deadline ? (
              <span className={task.overdue ? 'when home-late' : 'when'}>
                {task.overdue
                  ? t('web:projects.overdue')
                  : formatRelative(t, task.deadline.dueAt, now)}
              </span>
            ) : (
              <span className="when">{t('web:tasks.noDeadline')}</span>
            )}
          </span>
        </button>
        <button
          ref={button}
          type="button"
          className="button quiet small task-done-button"
          aria-label={t('web:tasks.complete', { title: task.title })}
          aria-expanded={completing}
          onClick={() => (completing ? close() : setCompleting(true))}
        >
          <Check size={14} aria-hidden="true" />
          {t('web:tasks.completeShort')}
        </button>
      </div>
      <Reveal open={completing} className="task-panel">
        <CompleteForm title={task.title} link={null} onComplete={onComplete} onClose={close} />
      </Reveal>
    </>
  )
}

/** チームの提出の様子。提出の無い場所（ふつうのプロジェクトなど）では何も出さない */
function SubmissionBadge({ deadline }: { deadline: ApiHomeDeadline }) {
  const t = useT()
  // 修正依頼は出し直す必要があるので、提出済みより先に知らせる
  if (deadline.review === 'changes') {
    return <span className="badge soon">{t('web:tasks.review.changes')}</span>
  }
  if (deadline.review === 'approved') {
    return <span className="badge">{t('web:tasks.review.approved')}</span>
  }
  if (deadline.submitted === null) return null
  if (deadline.submitted) return <span className="badge">{t('web:home.submitted')}</span>
  return (
    <span className={deadline.urgency === 'overdue' ? 'badge overdue' : 'badge ended'}>
      {t('web:tasks.notSubmitted')}
    </span>
  )
}

/**
 * いちばん上に1つだけ大きく出す、次の締め切り。プロジェクトの「締め切り」と同じ見せ方にする
 * 押すと、自分のタスクがあればその場所を、無ければ締め切りのある場所を開く
 */
function NextDeadline({
  deadline,
  tasks,
  now,
  onOpen,
}: {
  deadline: ApiHomeDeadline
  // この締め切りに付いた、自分の未完了のタスク
  tasks: ApiHomeTask[]
  now: Date
  onOpen: (task: ApiHomeTask | undefined) => void
}) {
  const t = useT()
  return (
    <section className={`next home-next ${deadline.urgency}`} aria-labelledby="home-next">
      {/* グラスは左に置く。右に置くと、行き先を示す矢印がカードの途中に浮き、何に付いたものか分からないため */}
      <SodaGlass deadline={deadline} />
      <div className="home-next-main">
        <h2 id="home-next" className="next-label">
          {t('web:projects.next')}
        </h2>
        <button
          type="button"
          className="home-row-open home-row"
          onClick={() =>
            onOpen(tasks.find((task) => task.place.teamId === deadline.place.teamId) ?? tasks[0])
          }
        >
          <span className="next-title">{deadline.title}</span>
          <span className="next-when">
            <span>{formatDateTime(t, deadline.dueAt)}</span>
            <span>{formatRelative(t, deadline.dueAt, now)}</span>
          </span>
          <span className="home-row-meta">
            <span className="home-row-place">{placeLabel(t, deadline.place)}</span>
            <span className="when">{t('web:home.nextTasks', { count: tasks.length })}</span>
            <SubmissionBadge deadline={deadline} />
          </span>
          <ChevronRight size={16} aria-hidden="true" className="home-row-chevron" />
        </button>
      </div>
    </section>
  )
}

function DeadlineRow({
  deadline,
  now,
  onOpen,
}: {
  deadline: ApiHomeDeadline
  now: Date
  onOpen: () => void
}) {
  const t = useT()
  const urgent = deadline.urgency !== 'calm'
  return (
    <li>
      <button type="button" className="home-row-open home-row" onClick={onOpen}>
        <span className="home-row-title">{deadline.title}</span>
        <span className="home-row-meta">
          <span className="home-row-place">{placeLabel(t, deadline.place)}</span>
          <span className="when">{formatDateTime(t, deadline.dueAt)}</span>
          <span className={urgent ? `badge ${deadline.urgency}` : 'badge'}>
            {deadline.urgency === 'overdue'
              ? t('web:projects.overdue')
              : formatRelative(t, deadline.dueAt, now)}
          </span>
          <SubmissionBadge deadline={deadline} />
        </span>
        <ChevronRight size={16} aria-hidden="true" className="home-row-chevron" />
      </button>
    </li>
  )
}

function ReviewRow({
  review,
  now,
  onOpen,
}: {
  review: ApiHomeReview
  now: Date
  onOpen: () => void
}) {
  const t = useT()
  return (
    <li>
      <button type="button" className="home-row-open home-row" onClick={onOpen}>
        <span className="home-row-title">{review.title}</span>
        <span className="home-row-meta">
          <span className="home-row-place">{placeLabel(t, review.place)}</span>
          <span className="when">
            {t('web:home.reviewSubmitted', { when: formatRelative(t, review.submittedAt, now) })}
          </span>
        </span>
        <ChevronRight size={16} aria-hidden="true" className="home-row-chevron" />
      </button>
    </li>
  )
}

function PlaceRow({ place, onOpen }: { place: ApiHomePlace; onOpen: () => void }) {
  const t = useT()
  return (
    <li>
      <button type="button" className="home-row-open home-row" onClick={onOpen}>
        <span className="home-row-title">{place.projectName}</span>
        <span className="home-row-meta">
          {place.isEvent && (
            <span className="home-row-place">
              {place.organizer
                ? t('web:tasks.organizers')
                : (place.teamName ?? t('web:home.noTeam'))}
            </span>
          )}
          {place.leader && <span className="badge">{t('web:tasks.leader')}</span>}
        </span>
        <ChevronRight size={16} aria-hidden="true" className="home-row-chevron" />
      </button>
    </li>
  )
}

/**
 * 自分のリマインダーとあとで返信。届いたのに完了にしていないもの → これから届くもの
 * サーバーをまたいで本人のものを出す。リマインダーは人に付くもので、どのサーバーで作ったかで分けると見落とすため
 */
function RemindersCard({ initial, now }: { initial: ApiReminder[] | null; now: Date }) {
  const t = useT()
  const [reminders, setReminders] = useState(initial)
  const [failure, setFailure] = useState<string | null>(null)
  const card = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  // 押したボタンは行ごと消えるので、同じ位置に来た行（無ければ見出し）へフォーカスを移す
  const [focusAt, setFocusAt] = useState<number | null>(null)

  useEffect(() => {
    if (focusAt === null || !reminders) return
    // 畳んでいる途中の行（inert）は数えない
    const rows = [
      ...(card.current?.querySelectorAll<HTMLElement>('.home-reminder-done') ?? []),
    ].filter((row) => !row.closest('[inert]'))
    const next = rows[Math.min(focusAt, rows.length - 1)]
    ;(next ?? heading.current)?.focus()
    setFocusAt(null)
  }, [focusAt, reminders])

  const change = async (reminder: ApiReminder, action: 'done' | 'cancel') => {
    const index = reminders?.findIndex((row) => row.id === reminder.id) ?? 0
    try {
      setReminders((await api.changeReminder(reminder.id, action)).reminders)
      setFailure(null)
    } catch (error) {
      setFailure(failureText(t, error))
      setReminders((await api.reminders().catch(() => null))?.reminders ?? reminders)
    }
    setFocusAt(index)
  }

  return (
    <section className="home-card" aria-labelledby="home-reminders" ref={card}>
      <h2 id="home-reminders" className="home-card-head" ref={heading} tabIndex={-1}>
        {t('web:home.reminders.title')}
        {reminders && (
          <span className="task-count">{t('web:tasks.count', { count: reminders.length })}</span>
        )}
      </h2>
      {!reminders ? (
        <p className="status error">{t('web:home.reminders.loadFailed')}</p>
      ) : (
        <FoldRows
          className="home-list"
          items={reminders}
          keyOf={(reminder) => reminder.id}
          empty={<p className="note">{t('web:home.reminders.none')}</p>}
        >
          {(reminder) => (
            <ReminderRow
              reminder={reminder}
              now={now}
              onComplete={() => void change(reminder, 'done')}
              onCancel={() => void change(reminder, 'cancel')}
            />
          )}
        </FoldRows>
      )}
      {failure && (
        <p className="status error" role="alert">
          {failure}
        </p>
      )}
    </section>
  )
}

function ReminderRow({
  reminder,
  now,
  onComplete,
  onCancel,
}: {
  reminder: ApiReminder
  now: Date
  onComplete: () => void
  onCancel: () => void
}) {
  const t = useT()
  return (
    <div className="task-item home-reminder">
      <div className="home-reminder-main">
        <span className="home-row-title">{reminder.content}</span>
        <span className="home-row-meta">
          {reminder.kind === 'later-reply' && (
            <span className="badge">{t('web:home.reminders.laterReply')}</span>
          )}
          <span className="when">{formatDateTime(t, reminder.dueAt)}</span>
          {reminder.delivered ? (
            <span className="badge soon">{t('web:home.reminders.delivered')}</span>
          ) : (
            <span className="when">{formatRelative(t, reminder.dueAt, now)}</span>
          )}
          {reminder.sourceUrl && (
            <a
              className="home-reminder-source"
              href={reminder.sourceUrl}
              target="_blank"
              rel="noreferrer"
            >
              {t('web:home.reminders.source')}
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          )}
        </span>
      </div>
      <div className="home-reminder-actions">
        {!reminder.delivered && (
          <button
            type="button"
            className="button quiet small"
            aria-label={t('web:home.reminders.cancelLabel', { content: reminder.content })}
            onClick={onCancel}
          >
            {t('web:home.reminders.cancel')}
          </button>
        )}
        <button
          type="button"
          className="button quiet small task-done-button home-reminder-done"
          aria-label={t('web:home.reminders.completeLabel', { content: reminder.content })}
          onClick={onComplete}
        >
          <Check size={14} aria-hidden="true" />
          {t('web:tasks.completeShort')}
        </button>
      </div>
    </div>
  )
}
