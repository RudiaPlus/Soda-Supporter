import { Check, LifeBuoy } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { needsSearch } from '../../../core/search.ts'
import type {
  ApiHelpRequest,
  ApiTask,
  ApiTaskBoard,
  ApiTaskDeadline,
  HelpAsked,
  TaskUpdate,
} from '../../api-types.ts'
import { ApiFailure, api } from '../api.ts'
import { AssignSheet, useDragAssign } from '../drag-assign.tsx'
import { useT } from '../i18n.ts'
import { failureText } from '../manage.tsx'
import { TaskChart } from '../TaskChart.tsx'
import { closeErrorToasts, Fold, FoldRows, Loading, Reveal, showToast } from '../ui/index.ts'
import { usePending } from '../use-pending.ts'
import { Description } from './Description.tsx'
import { HelpForm, HelpList } from './Help.tsx'
import { applyBoardChanges, type BoardChange } from './pending-changes.ts'
import { AddTask, TaskBox } from './TaskBox.tsx'
import { NOBODY, People, type Picked } from './TaskPeople.tsx'
import { TaskRow } from './TaskRow.tsx'
import { SubmissionRow } from './TaskSubmission.tsx'
import { arrangeTasks, type TaskBoxItem } from './task-boxes.ts'

export function TaskBoard({
  guildId,
  projectId,
  teamId,
  narrow,
  actions,
  onChanged,
}: {
  guildId: string
  projectId: number
  teamId: number | null
  /** メンバーの欄が下に回る幅か。押して選んだら、入れる先を Sheet で出す */
  narrow: boolean
  /** 見出しの行の右端。ここに「ヘルプを依頼」を置く。見出しの無いところでは渡さない */
  actions?: HTMLElement | null
  /** 提出や締め切りの完了で、一覧の印と「締め切り」の中身も変わる */
  onChanged: () => void
}) {
  const t = useT()
  const [saved, setSaved] = useState<ApiTaskBoard | null>(null)
  // 担当や完了はすぐに映し、保存は裏で待つ
  const { pending, send } = usePending<BoardChange>()
  const board = saved && applyBoardChanges(saved, pending)
  // 続けて操作したときに送る番号。自分の前の操作で番号が進んだ分を、ほかの人の変更と間違えないようにする
  const versions = useRef(new Map<number, number>())
  // 担当が変わったことを、読み上げだけで伝える。見える側は、行と欄がその場で変わる
  const [announce, setAnnounce] = useState('')
  const [asking, setAsking] = useState(false)
  const askButton = useRef<HTMLButtonElement>(null)
  const main = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const [now] = useState(() => new Date())
  // 押して開いた・畳んだ箱。押していないものは arrangeTasks の決めたとおりにする
  const [toggled, setToggled] = useState<ReadonlyMap<number, boolean>>(new Map())

  const load = useCallback(() => {
    api
      .taskBoard(guildId, projectId, teamId)
      .then(setSaved)
      .catch(() => setFailed(true))
  }, [guildId, projectId, teamId])
  useEffect(load, [load])

  const changed = useRef(onChanged)
  changed.current = onChanged
  /**
   * 変える。読んだあとに誰かが変えていたら、最新を読み直して知らせる
   * うまくいかなかったことは画面の端に出す。上に差し込むと、下のほうで操作しているときに見えないため
   */
  const change = useCallback(
    async (run: () => Promise<ApiTaskBoard>, explain?: (error: unknown) => string | null) => {
      try {
        setSaved(await run())
        closeErrorToasts()
        changed.current()
        return true
      } catch (error) {
        if (error instanceof ApiFailure && error.code === 'conflict') {
          showToast({ tone: 'error', text: t('web:tasks.conflict') })
          load()
        } else {
          showToast({ tone: 'error', text: explain?.(error) ?? failureText(t, error) })
        }
        return false
      }
    },
    [load, t],
  )

  const saveTask = (
    { id, version }: Pick<ApiTask, 'id' | 'version'>,
    input: Omit<TaskUpdate, 'version'>,
  ) =>
    change(
      async () => {
        const next = await api.updateTask(guildId, projectId, teamId, id, {
          ...input,
          version: Math.max(version, versions.current.get(id) ?? 0),
        })
        const row = next.tasks.find((task) => task.id === id)
        if (row) versions.current.set(id, row.version)
        return next
      },
      (error) =>
        input.submissionUrl && error instanceof ApiFailure && error.code === 'bad-request'
          ? t('web:tasks.badUrl')
          : null,
    )

  const assign = useDragAssign<Picked>({
    accepts: (_, zone) =>
      zone === NOBODY || (board?.members.some((member) => member.userId === zone) ?? false),
    onMove: ({ taskId, version, title }, zone) => {
      const assigneeId = zone === NOBODY ? null : zone
      const name = board?.members.find((member) => member.userId === zone)?.name
      setAnnounce(
        name ? t('web:tasks.assigned', { title, name }) : t('web:tasks.unassignedNow', { title }),
      )
      void send({ taskId, patch: { assigneeId } }, () =>
        saveTask({ id: taskId, version }, { assigneeId }),
      )
    },
  })

  if (failed) return <p className="status error">{t('web:tasks.loadFailed')}</p>
  if (!board) return <Loading rows={3} shape="box" />

  const { me } = board
  const live = board.tasks.filter((task) => task.status !== 'cancelled')
  const open = live.filter((task) => task.status === 'open')
  const done = live.filter((task) => task.status === 'done')
  // 運営のタスク。締め切りに提出するのはチームなので、提出の欄は出さない
  const forOrganizers = board.isEvent && board.teamId === null
  const update = (task: ApiTask, input: Omit<TaskUpdate, 'version'>) => {
    // 欄から送るもの（名前・リンクなど）は、失敗しても書いた内容が残るよう、返事が来るまで欄を閉じない
    const patch = input.status && !input.submissionUrl ? { status: input.status } : {}
    return send({ taskId: task.id, patch }, () => saveTask(task, input))
  }
  const saving = new Set(pending.map((item) => ('taskId' in item ? item.taskId : null)))
  const openDeadlines = board.deadlines.filter((deadline) => deadline.status === 'open')
  const { boxes, loose, finished } = arrangeTasks(board, now)
  const item = (task: ApiTask): Picked => ({
    key: String(task.id),
    from: task.assigneeId ?? NOBODY,
    taskId: task.id,
    version: task.version,
    title: task.title,
  })
  const askHelp = async (taskId: number | null, content: string) => {
    let posting = 'posted' as HelpAsked['posting']
    const ok = await change(async () => {
      const asked = await api.askHelp(guildId, projectId, teamId, { content, taskId })
      posting = asked.posting
      return asked.board
    })
    // 依頼は一覧に出るので、知らせるのは投稿できなかったときだけ
    if (ok && posting !== 'posted') {
      showToast({ tone: 'error', text: t(`tasks:help.posting.${posting}`) })
    }
    return ok
  }
  const resolveHelp = (request: ApiHelpRequest) =>
    change(() => api.resolveHelp(guildId, projectId, teamId, request.id))
  const stopAsking = () => {
    setAsking(false)
    askButton.current?.focus()
  }
  const askHelpButton = me.canAskHelp && (
    <button
      ref={askButton}
      type="button"
      className="button quiet small"
      aria-expanded={asking}
      onClick={() => (asking ? stopAsking() : setAsking(true))}
    >
      <LifeBuoy size={14} aria-hidden="true" />
      {t('web:tasks.help.ask')}
    </button>
  )
  const rowProps = {
    me,
    deadlines: openDeadlines,
    assign: me.canAssign ? assign : undefined,
    item,
    update,
    onAskHelp: askHelp,
    onResolveHelp: resolveHelp,
  }

  const add =
    (deadlineId: number | null) => (input: { title: string; description: string | null }) =>
      change(() =>
        api.createTask(guildId, projectId, teamId, { ...input, deadlineId, assigneeId: null }),
      )
  const rows = (tasks: ApiTask[], fixed = false) => (
    <FoldRows className="task-list" items={tasks} keyOf={(task) => task.id}>
      {(task) => (
        <TaskRow
          task={task}
          saving={saving.has(task.id)}
          help={board.help.find((request) => request.taskId === task.id)}
          {...rowProps}
          {...(fixed ? { assign: undefined } : {})}
        />
      )}
    </FoldRows>
  )
  const box = ({ deadline, tasks, open: shown }: TaskBoxItem) => {
    const opened = toggled.get(deadline.id) ?? shown
    return (
      <TaskBox
        deadline={deadline}
        count={tasks.length}
        open={opened}
        submits={!forOrganizers}
        now={now}
        onToggle={() => setToggled(new Map(toggled).set(deadline.id, !opened))}
      >
        <Description
          label={t('web:manage.deadlineDescription')}
          text={deadline.description}
          lines={3}
          className="box-description"
        />
        {!forOrganizers && (
          <SubmissionRow
            deadline={deadline}
            label={t(board.isEvent ? 'web:tasks.teamSubmission' : 'web:tasks.submission')}
            canSubmit={me.canSubmit}
            canReview={me.canReview}
            now={now}
            guideUrl={board.submitGuideUrl}
            onReview={(review) =>
              change(
                () => api.reviewSubmission(guildId, projectId, teamId, deadline.id, review),
                () => null,
              )
            }
            onSubmit={(url) =>
              change(
                () => api.submit(guildId, projectId, teamId, deadline.id, url),
                (error) =>
                  error instanceof ApiFailure && error.code === 'bad-request'
                    ? t('web:tasks.badUrl')
                    : null,
              )
            }
          />
        )}
        <AllDone
          board={board}
          deadline={deadline}
          onClose={() =>
            void change(async () => {
              await api.changeDeadline(guildId, projectId, deadline.id, { status: 'done' })
              return api.taskBoard(guildId, projectId, teamId)
            })
          }
        />
        {rows(tasks)}
        {me.canCreate && deadline.status === 'open' && (
          <AddTask deadlineTitle={deadline.title} onAdd={add(deadline.id)} />
        )}
      </TaskBox>
    )
  }

  return (
    <div className="stack">
      {board.status === 'ended' && <p className="note">{t('web:tasks.readOnly')}</p>}
      <p className="visually-hidden" role="status">
        {announce}
      </p>
      <div className={assign.dragging ? 'task-layout dragging' : 'task-layout'}>
        <div className="task-main" ref={main} tabIndex={-1}>
          {actions === undefined
            ? askHelpButton && <div className="help-ask-row">{askHelpButton}</div>
            : actions && createPortal(askHelpButton, actions)}
          <Reveal open={asking && me.canAskHelp}>
            <HelpForm
              label={t('web:tasks.help.ask')}
              onSend={async (content) => {
                const ok = await askHelp(null, content)
                if (ok) stopAsking()
                return ok
              }}
              onClose={stopAsking}
            />
          </Reveal>
          <HelpList
            requests={board.help}
            tasks={board.tasks}
            canResolve={me.canResolveHelp}
            onResolve={resolveHelp}
            // 運営には「ヘルプを依頼」が無いので、欄そのものへ移す
            onEmptied={() => (askButton.current ?? main.current)?.focus({ preventScroll: true })}
          />
          {live.length === 0 && <p className="note">{t('web:tasks.empty')}</p>}
          <FoldRows
            className="task-boxes"
            rowClassName="task-box-slot"
            items={boxes}
            keyOf={(item) => item.deadline.id}
          >
            {box}
          </FoldRows>
          {(loose.length > 0 || me.canCreate) && (
            <section className="task-loose">
              {/* 締め切りが1つも無ければ、分ける相手がいないので見出しは要らない */}
              {boxes.length > 0 && <h3>{t('web:tasks.loose')}</h3>}
              {rows(loose)}
              {me.canCreate && <AddTask deadlineTitle={null} onAdd={add(null)} />}
            </section>
          )}
          {finished.length > 0 && (
            <section className="task-finished">
              <h3>{t('web:tasks.finished')}</h3>
              <FoldRows
                className="task-boxes"
                rowClassName="task-box-slot"
                items={finished}
                keyOf={(item) => item.deadline.id}
              >
                {box}
              </FoldRows>
            </section>
          )}
          <Reveal open={done.length > 0}>
            <Fold className="task-done" label={t('web:tasks.doneList', { count: done.length })}>
              {rows(done, true)}
            </Fold>
          </Reveal>
        </div>
        <People
          board={board}
          open={open}
          narrow={narrow}
          assign={me.canAssign ? assign : undefined}
          onJoin={() => void change(() => api.joinProject(guildId, projectId))}
          onRemove={(userId) => void change(() => api.removeMember(guildId, projectId, userId))}
          onLeader={(userId, leader) =>
            void send({ userId, leader }, () =>
              change(() => api.setProjectLeader(guildId, projectId, userId, leader)),
            )
          }
        />
      </div>
      {narrow && me.canAssign && (
        <AssignSheet
          assign={assign}
          picked={assign.picked?.title}
          question={t('web:tasks.sheetQuestion')}
          options={[
            ...board.members.map((member) => ({
              zone: member.userId,
              label: member.name,
              detail: t('web:tasks.count', {
                count: open.filter((task) => task.assigneeId === member.userId).length,
              }),
            })),
            {
              zone: NOBODY,
              label: t('web:tasks.unassigned'),
              detail: t('web:tasks.count', {
                count: open.filter((task) => task.assigneeId === null).length,
              }),
              fixed: true,
            },
          ]}
          {...(needsSearch(board.members.length) ? { search: t('web:search.name') } : {})}
        />
      )}
      <TaskChart board={board} now={now} />
    </div>
  )
}

/**
 * 締め切りのタスクが全部終わったときの勧め。ふつうのプロジェクトは完了、イベントは提出
 * 提出は、すぐ上の提出の欄を開いて勧める（ボタンを2つ並べないため）
 */
function AllDone({
  board,
  deadline,
  onClose,
}: {
  board: ApiTaskBoard
  deadline: ApiTaskDeadline
  onClose: () => void
}) {
  const t = useT()
  const suggested = deadline.allDone && deadline.status === 'open'
  const closable = !board.isEvent && board.me.canCloseDeadlines
  // 提出を勧めるのは、まだ出していないときだけ
  const submit = board.me.canSubmit && deadline.submission === null
  return (
    <Reveal open={suggested && (closable || submit)} className="task-suggest-slot">
      <p className="task-suggest">
        <Check size={16} aria-hidden="true" />
        <span>{t('web:tasks.allDone')}</span>
        {closable && (
          <button type="button" className="button outline small" onClick={onClose}>
            {t('web:tasks.closeDeadline')}
          </button>
        )}
      </p>
    </Reveal>
  )
}
