import { Check, ExternalLink, GripVertical, Loader, Undo2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ApiHelpRequest, ApiTask, ApiTaskBoard, ApiTaskDeadline } from '../../api-types.ts'
import { type DragAssign, startDrag } from '../drag-assign.tsx'
import { useT } from '../i18n.ts'
import { Menu, type MenuItem, PanelHead, useFirstField } from '../manage.tsx'
import { Reveal, Tooltip, useConfirm } from '../ui/index.ts'
import { CompleteForm } from './CompleteForm.tsx'
import { Description, DescriptionFoot, useDescription } from './Description.tsx'
import { HelpForm } from './Help.tsx'
import type { Picked } from './TaskPeople.tsx'

export const TASK_TITLE_MAX = 100
export function DeadlineSelect({
  deadlines,
  value,
  onChange,
}: {
  deadlines: ApiTaskDeadline[]
  value: number | null
  onChange: (value: number | null) => void
}) {
  const t = useT()
  return (
    <select
      className="input"
      aria-label={t('web:tasks.deadline')}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
    >
      <option value="">{t('web:tasks.noDeadline')}</option>
      {deadlines.map((deadline) => (
        <option key={deadline.id} value={deadline.id}>
          {deadline.title}
        </option>
      ))}
    </select>
  )
}

/** 一覧の1行と、その下に開く欄。行は動かさず、どのタスクの欄かが見えたままにする */
export function TaskRow({
  task,
  saving,
  me,
  deadlines,
  assign,
  item,
  update,
  help,
  onAskHelp,
  onResolveHelp,
}: {
  task: ApiTask
  /** 変えたことを保存している途中か */
  saving: boolean
  me: ApiTaskBoard['me']
  deadlines: ApiTaskDeadline[]
  assign: DragAssign<Picked> | undefined
  item: (task: ApiTask) => Picked
  update: (
    task: ApiTask,
    input: {
      title?: string
      description?: string | null
      deadlineId?: number | null
      status?: ApiTask['status']
      submissionUrl?: string
    },
  ) => Promise<boolean>
  /** このタスクの未解決のヘルプの依頼 */
  help: ApiHelpRequest | undefined
  onAskHelp: (taskId: number, content: string) => Promise<boolean>
  onResolveHelp: (request: ApiHelpRequest) => Promise<boolean>
}) {
  const t = useT()
  const ask = useConfirm()
  const [editing, setEditing] = useState(false)
  // 「完了」を押したか。リンクを付けるかを選ぶと完了になる
  const [completing, setCompleting] = useState(false)
  const [asking, setAsking] = useState(false)
  // 閉じたら、開いたボタンへ戻す。body に戻るとキーボードで場所を見失うため
  const doneButton = useRef<HTMLButtonElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const stopCompleting = () => {
    setCompleting(false)
    doneButton.current?.focus()
  }
  const stopEditing = () => {
    setEditing(false)
    menuButton.current?.focus()
  }
  const stopAsking = () => {
    setAsking(false)
    menuButton.current?.focus()
  }
  const done = task.status === 'done'
  // 完了にすると依頼も解決済みになる。返事を待たずに印を外す
  const waiting = done ? undefined : help

  const picked = assign?.picked?.key === String(task.id)
  const landed = assign?.landed?.key === String(task.id)
  const items: MenuItem[] = [
    ...(task.submissionUrl
      ? [{ label: t('web:tasks.openSubmission'), href: task.submissionUrl }]
      : []),
    ...(waiting && me.canResolveHelp
      ? [{ label: t('web:tasks.help.resolve'), onSelect: () => void onResolveHelp(waiting) }]
      : []),
    ...(!done && !help && me.canAskHelp
      ? [
          {
            label: t('web:tasks.help.ask'),
            onSelect: () => {
              setCompleting(false)
              setEditing(false)
              setAsking(true)
            },
          },
        ]
      : []),
    ...(task.canEdit
      ? [
          {
            label: t('web:tasks.edit'),
            onSelect: () => {
              setCompleting(false)
              setAsking(false)
              setEditing(true)
            },
          },
          {
            label: t('web:tasks.cancelTask'),
            danger: true,
            onSelect: async () => {
              const ok = await ask({
                title: t('web:tasks.cancelConfirm', { title: task.title }),
                detail: t('web:tasks.cancelConfirmDetail'),
                action: t('web:tasks.cancelTask'),
                danger: true,
              })
              if (ok) {
                void update(task, { status: 'cancelled' })
              }
            },
          },
        ]
      : []),
  ]
  // 担当の名前もボタンの中に入れ、行のどこを押しても選べるようにする
  // 名前が外にあると、そこを押しても反応せず、左の題名を狙って押す必要があった
  // 題名と担当をまとめ、狭いときは担当を題名の下へ回す（styles.css の .task-title-body）
  const body = (
    <span className="task-title-body">
      <span className="task-title-text">{task.title}</span>
      <span className="task-meta">
        <span className={task.assigneeId === me.userId ? 'task-who mine' : 'task-who'}>
          {task.assigneeName ?? t('web:tasks.unassigned')}
          {saving && (
            <Loader size={12} className="spin" aria-label={t('web:tasks.saving')} role="img" />
          )}
        </span>
        {waiting && <span className="badge soon">{t('web:tasks.help.open')}</span>}
      </span>
    </span>
  )
  const label = assign ? (
    <Tooltip text={t('web:tasks.dragHint')}>
      <button
        type="button"
        className="task-title draggable"
        draggable
        aria-pressed={picked}
        onClick={() => assign.pick(item(task))}
        onDragStart={(e) => startDrag(e, task.title, () => assign.dragStart(item(task)))}
        onDragEnd={assign.dragEnd}
      >
        <GripVertical size={14} aria-hidden="true" className="grip" />
        {body}
      </button>
    </Tooltip>
  ) : (
    <span className="task-title">{body}</span>
  )
  return (
    <>
      <div
        className={['task-item', done && 'done', picked && 'picked', landed && 'landed']
          .filter(Boolean)
          .join(' ')}
      >
        {label}
        {task.submissionUrl && (
          <Tooltip text={task.submissionUrl}>
            <a
              className="icon-button quiet"
              href={task.submissionUrl}
              target="_blank"
              rel="noreferrer noopener"
              aria-label={t('web:tasks.openTaskSubmission', { title: task.title })}
            >
              <ExternalLink size={15} aria-hidden="true" />
            </a>
          </Tooltip>
        )}
        {/* 四角のチェックだけでは押せるものに見えなかったので、言葉の付いたボタンにした。押せない人には出さない */}
        {task.canComplete && (
          <button
            ref={doneButton}
            type="button"
            className={
              done ? 'button quiet small task-done-button' : 'button small task-done-button'
            }
            aria-label={t(done ? 'web:tasks.reopen' : 'web:tasks.complete', { title: task.title })}
            aria-expanded={done ? undefined : completing}
            onClick={() => {
              if (done) void update(task, { status: 'open' })
              else if (completing) stopCompleting()
              else {
                setEditing(false)
                setAsking(false)
                setCompleting(true)
              }
            }}
          >
            {done ? <Undo2 size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
            {t(done ? 'web:tasks.reopenShort' : 'web:tasks.completeShort')}
          </button>
        )}
        <Menu
          label={t('web:tasks.more', { title: task.title })}
          items={items}
          buttonRef={menuButton}
        />
      </div>
      <Description
        label={t('web:tasks.description')}
        text={task.description}
        lines={1}
        className={assign ? 'task-description draggable' : 'task-description'}
      />
      <Reveal open={completing && !done} className="task-panel">
        <CompleteForm
          title={task.title}
          link={task.submissionUrl}
          onComplete={async (url) => {
            const ok = await update(task, {
              status: 'done',
              ...(url ? { submissionUrl: url } : {}),
            })
            if (ok) setCompleting(false)
          }}
          onClose={stopCompleting}
        />
      </Reveal>
      <Reveal open={asking && !done && !help} className="task-panel">
        <HelpForm
          label={t('web:tasks.help.askFor', { title: task.title })}
          onSend={async (content) => {
            const ok = await onAskHelp(task.id, content)
            if (ok) stopAsking()
            return ok
          }}
          onClose={stopAsking}
        />
      </Reveal>
      <Reveal open={editing} className="task-panel">
        <TaskEditor
          task={task}
          deadlines={deadlines}
          onSave={(input) => update(task, input).then((ok) => ok && stopEditing())}
          onClose={stopEditing}
        />
      </Reveal>
    </>
  )
}

/** 名前・締め切り・説明を変える欄。開くたびに今の値から始める */
function TaskEditor({
  task,
  deadlines,
  onSave,
  onClose,
}: {
  task: ApiTask
  deadlines: ApiTaskDeadline[]
  onSave: (input: {
    title: string
    description: string | null
    deadlineId: number | null
  }) => Promise<unknown>
  onClose: () => void
}) {
  const t = useT()
  const [title, setTitle] = useState(task.title)
  const firstField = useFirstField()
  const [deadlineId, setDeadlineId] = useState(task.deadlineId)
  const description = useDescription(task.description)
  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!title.trim()) return
        void onSave({
          title: title.trim(),
          description: description.text.trim() || null,
          deadlineId,
        })
      }}
    >
      <PanelHead title={t('web:tasks.edit')} onClose={onClose} />
      <input
        ref={firstField}
        className="input"
        value={title}
        maxLength={TASK_TITLE_MAX}
        aria-label={t('web:tasks.title')}
        onChange={(e) => setTitle(e.target.value)}
      />
      <DeadlineSelect deadlines={deadlines} value={deadlineId} onChange={setDeadlineId} />
      <DescriptionFoot label={t('web:tasks.description')} draft={description}>
        <button type="submit" className="button primary" disabled={!title.trim()}>
          {t('web:tasks.save')}
        </button>
      </DescriptionFoot>
    </form>
  )
}
