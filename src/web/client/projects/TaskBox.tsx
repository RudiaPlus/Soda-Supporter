import { ChevronDown, Clock, Plus } from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { urgencyOf } from '../../../core/deadlines.ts'
import type { ApiTaskDeadline } from '../../api-types.ts'
import { formatDateTime } from '../format.ts'
import { useT } from '../i18n.ts'
import { CloseButton, useOnce } from '../manage.tsx'
import { Disclosure, DisclosureBody, DisclosureButton, Reveal } from '../ui/index.ts'
import { urgencyBadge } from './Deadlines.tsx'
import { DescriptionFoot, useDescription } from './Description.tsx'
import { TASK_TITLE_MAX } from './TaskRow.tsx'
import { SubmissionBadge } from './TaskSubmission.tsx'

/**
 * 1つの締め切りの箱。上に「締め切り」と日時・名前、中に提出物とタスクを入れる
 * 前は名前だけの見出しで、締め切りとタスクのどちらの名前なのか見分けられなかった
 * 上のどこを押しても畳める。締め切りが多いと縦に長くなるため
 * 上に出すものは、開いても畳んでも同じにする。前は件数と提出の様子を畳んだときだけ出していて、開閉が入れ替わりに見えた
 */
export function TaskBox({
  deadline,
  count,
  open,
  submits,
  now,
  onToggle,
  children,
}: {
  deadline: ApiTaskDeadline
  /** 未完了のタスクの数 */
  count: number
  open: boolean
  /** 提出のある場所か。運営のタスクには無い */
  submits: boolean
  now: Date
  onToggle: () => void
  children: ReactNode
}) {
  const t = useT()
  const urgency = deadline.status === 'done' ? 'done' : urgencyOf(new Date(deadline.dueAt), now)
  return (
    <Disclosure className="task-box" open={open} onToggle={onToggle}>
      <div className="task-box-head">
        <p className="task-box-when">
          <Clock size={14} aria-hidden="true" />
          <span>{t('web:tasks.deadline')}</span>
          <span>{formatDateTime(t, deadline.dueAt)}</span>
          {urgencyBadge(t, { urgency, dueAt: deadline.dueAt }, now)}
        </p>
        <h3 className="task-box-title">
          <DisclosureButton className="task-box-toggle">{deadline.title}</DisclosureButton>
        </h3>
        <p className="task-box-summary">
          {/* 完了した締め切りの「0件」は当たり前なので出さない */}
          {(count > 0 || deadline.status === 'open') && (
            <span>{t('web:tasks.taskCount', { count })}</span>
          )}
          {submits && <SubmissionBadge deadline={deadline} now={now} />}
        </p>
        <ChevronDown size={18} aria-hidden="true" className="task-box-mark" />
      </div>
      <DisclosureBody className="task-box-body">{children}</DisclosureBody>
    </Disclosure>
  )
}

/**
 * タスクを足す行。置いた箱の締め切りが付くので、締め切りは選ばない
 * 続けて足せるよう、足したあとも欄は開いたままにする
 */
export function AddTask({
  deadlineTitle,
  onAdd,
}: {
  deadlineTitle: string | null
  onAdd: (input: { title: string; description: string | null }) => Promise<boolean>
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const titleRef = useRef<HTMLInputElement>(null)
  const description = useDescription()
  const { busy, once } = useOnce()
  // 閉じたら、開いたボタンへ戻す。body に戻るとキーボードで場所を見失うため
  const button = useRef<HTMLButtonElement>(null)
  const start = () => {
    setTitle('')
    description.reset()
    setOpen(true)
  }
  const close = () => {
    setOpen(false)
    button.current?.focus()
  }
  const label = deadlineTitle
    ? t('web:tasks.addTaskTo', { title: deadlineTitle })
    : t('web:tasks.addTask')
  return (
    <>
      <button
        ref={button}
        type="button"
        className="task-add"
        aria-label={label}
        aria-expanded={open}
        onClick={() => (open ? close() : start())}
      >
        <Plus size={16} aria-hidden="true" />
        {t('web:tasks.addTask')}
        <ChevronDown size={18} aria-hidden="true" className="task-add-mark" />
      </button>
      <Reveal open={open}>
        <form
          className="inline-form task-add-form"
          aria-label={label}
          onKeyDown={(e) => {
            // 日本語の変換をやめる Esc では閉じない
            if (e.key === 'Escape' && !e.nativeEvent.isComposing) close()
          }}
          onSubmit={(e) => {
            e.preventDefault()
            if (!title.trim()) return
            void once(async () => {
              const text = description.text.trim() || null
              if (!(await onAdd({ title: title.trim(), description: text }))) return
              setTitle('')
              description.reset()
              // 送るボタンは名前が空だと押せなくなる。続けて書けるよう、名前へ戻す
              titleRef.current?.focus()
            })
          }}
        >
          <input
            ref={titleRef}
            className="input"
            value={title}
            maxLength={TASK_TITLE_MAX}
            placeholder={t('web:tasks.title')}
            aria-label={t('web:tasks.title')}
            // biome-ignore lint/a11y/noAutofocus: 押して開いた欄なので、そこへ移るのが自然
            autoFocus
            onChange={(e) => setTitle(e.target.value)}
          />
          <DescriptionFoot label={t('web:tasks.description')} draft={description}>
            <button type="submit" className="button outline" disabled={busy || !title.trim()}>
              {t('web:tasks.add')}
            </button>
            <CloseButton onClose={close} />
          </DescriptionFoot>
        </form>
      </Reveal>
    </>
  )
}
