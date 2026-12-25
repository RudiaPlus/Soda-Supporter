import { Check, Plus, Undo2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { T } from '../../../i18n/index.ts'
import type { ApiDeadline, ApiProject, DeadlineInput } from '../../api-types.ts'
import { api } from '../api.ts'
import { formatDateTime, formatRelative } from '../format.ts'
import { useT } from '../i18n.ts'
import {
  CloseButton,
  DateTimeInput,
  fromLocalInput,
  Menu,
  PanelHead,
  toLocalInput,
  useFirstField,
  useOnce,
} from '../manage.tsx'
import { SodaGlass } from '../SodaGlass.tsx'
import { FoldRows, Reveal, Tooltip, useConfirm } from '../ui/index.ts'
import { Description, DescriptionFoot, useDescription } from './Description.tsx'
import { KeyPoints } from './KeyPoints.tsx'

const DEADLINE_TITLE_MAX = 100

// 中身のページの「締め切り」。次の締め切りと炭酸ゲージ、締め切りの一覧、要点

/** 締め切りの急ぎの印。タスクの箱と同じ見せ方にする */
export function urgencyBadge(t: T, deadline: Pick<ApiDeadline, 'urgency' | 'dueAt'>, now: Date) {
  switch (deadline.urgency) {
    case 'done':
      return <span className="badge ended">{t('web:projects.done')}</span>
    case 'overdue':
      return <span className="badge overdue">{t('web:projects.overdue')}</span>
    case 'soon':
      return <span className="badge soon">{formatRelative(t, deadline.dueAt, now)}</span>
    default:
      return <span className="note">{formatRelative(t, deadline.dueAt, now)}</span>
  }
}

/** 締め切りの1行。完了はだれでも、変える・取り消すは足した人・作った人・管理者 */
function DeadlineRow({
  deadline,
  now,
  active,
  change,
}: {
  deadline: ApiDeadline
  now: Date
  active: boolean
  change: (input: DeadlineInput, id: number) => Promise<boolean>
}) {
  const t = useT()
  const ask = useConfirm()
  const [editing, setEditing] = useState(false)
  // 閉じたら、開いたメニューへ戻す
  const menuButton = useRef<HTMLButtonElement>(null)
  const stopEditing = () => {
    setEditing(false)
    menuButton.current?.focus()
  }
  const open = deadline.status === 'open'

  return (
    <>
      <div className={`deadline-row ${deadline.status}`}>
        <span className="when">{formatDateTime(t, deadline.dueAt)}</span>
        <span className="title">{deadline.title}</span>
        <span className="deadline-tail">
          {urgencyBadge(t, deadline, now)}
          {/* 完了にしたものは、押し間違えたときのために戻せる */}
          {active && deadline.status === 'done' && (
            <span className="row-actions">
              <Tooltip text={t('web:manage.reopenDeadline', { title: deadline.title })}>
                <button
                  type="button"
                  className="icon-button quiet"
                  aria-label={t('web:manage.reopenDeadline', { title: deadline.title })}
                  onClick={() => void change({ status: 'open' }, deadline.id)}
                >
                  <Undo2 size={15} aria-hidden="true" />
                </button>
              </Tooltip>
            </span>
          )}
          {active && open && (
            <span className="row-actions">
              <Tooltip text={t('web:manage.done', { title: deadline.title })}>
                <button
                  type="button"
                  className="icon-button quiet"
                  aria-label={t('web:manage.done', { title: deadline.title })}
                  onClick={() => void change({ status: 'done' }, deadline.id)}
                >
                  <Check size={15} aria-hidden="true" />
                </button>
              </Tooltip>
              {/* 編集と取り消しは、うっかり押さないよう「…」に入れる。完了はよく押すので外に残す */}
              {deadline.canEdit && (
                <Menu
                  label={t('web:manage.deadlineMore', { title: deadline.title })}
                  buttonRef={menuButton}
                  items={[
                    { label: t('web:manage.edit'), onSelect: () => setEditing(true) },
                    {
                      label: t('web:manage.cancelShort'),
                      danger: true,
                      onSelect: async () => {
                        const ok = await ask({
                          title: t('web:manage.cancelConfirm', { title: deadline.title }),
                          detail: t('web:manage.cancelConfirmDetail'),
                          action: t('web:manage.cancelShort'),
                          danger: true,
                        })
                        if (ok) {
                          void change({ status: 'cancelled' }, deadline.id)
                        }
                      },
                    },
                  ]}
                />
              )}
            </span>
          )}
        </span>
      </div>
      <Description
        label={t('web:manage.deadlineDescription')}
        text={deadline.description}
        lines={1}
        className="deadline-description"
      />
      <Reveal open={editing} className="deadline-panel">
        <DeadlineEditor
          deadline={deadline}
          onSave={(input) => change(input, deadline.id).then((ok) => ok && stopEditing())}
          onClose={stopEditing}
        />
      </Reveal>
    </>
  )
}

/** 名前・日時・説明を変える欄。開くたびに今の値から始める */
function DeadlineEditor({
  deadline,
  onSave,
  onClose,
}: {
  deadline: ApiDeadline
  onSave: (input: DeadlineInput) => Promise<unknown>
  onClose: () => void
}) {
  const t = useT()
  const [title, setTitle] = useState(deadline.title)
  const firstField = useFirstField()
  const [when, setWhen] = useState(() => toLocalInput(deadline.dueAt))
  const description = useDescription(deadline.description)
  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault()
        const dueAt = fromLocalInput(when)
        if (dueAt) {
          void onSave({ title: title.trim(), dueAt, description: description.text.trim() || null })
        }
      }}
    >
      <PanelHead title={t('web:manage.edit')} onClose={onClose} />
      <input
        ref={firstField}
        className="input"
        value={title}
        maxLength={DEADLINE_TITLE_MAX}
        required
        aria-label={t('web:manage.deadlineTitle')}
        onChange={(e) => setTitle(e.target.value)}
      />
      <DateTimeInput value={when} onChange={setWhen} label={t('web:manage.deadlineWhen')} />
      <DescriptionFoot label={t('web:manage.deadlineDescription')} draft={description}>
        <button type="submit" className="button primary">
          {t('web:manage.save')}
        </button>
      </DescriptionFoot>
    </form>
  )
}

/**
 * 締め切りを足す欄。押したときだけ開く
 * 前は全部のカードに欄が出ていて、カードが縦に長くなっていた。足すのはたまにだけなので畳んでおく
 */
function AddDeadline({ onAdd }: { onAdd: (input: DeadlineInput) => Promise<boolean> }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [when, setWhen] = useState('')
  const description = useDescription()
  const { busy, once } = useOnce()
  const button = useRef<HTMLButtonElement>(null)
  const start = () => {
    setTitle('')
    setWhen('')
    description.reset()
    setOpen(true)
  }
  const close = () => {
    setOpen(false)
    button.current?.focus()
  }
  return (
    <div className="add-deadline">
      <button
        ref={button}
        type="button"
        className="button outline"
        aria-expanded={open}
        onClick={() => (open ? close() : start())}
      >
        <Plus size={16} aria-hidden="true" />
        {t('web:manage.newDeadline')}
      </button>
      <Reveal open={open} className="add-deadline-panel">
        <form
          className="panel inline-form"
          aria-label={t('web:manage.newDeadline')}
          onSubmit={(e) => {
            e.preventDefault()
            const dueAt = fromLocalInput(when)
            if (!title.trim() || !dueAt) return
            void once(async () => {
              const input = {
                title: title.trim(),
                dueAt,
                description: description.text.trim() || null,
              }
              if (await onAdd(input)) close()
            })
          }}
        >
          <input
            className="input"
            value={title}
            maxLength={DEADLINE_TITLE_MAX}
            placeholder={t('web:manage.deadlineTitle')}
            aria-label={t('web:manage.deadlineTitle')}
            // biome-ignore lint/a11y/noAutofocus: 「締め切りを追加」を押した直後に、名前から書けるようにする
            autoFocus
            onChange={(e) => setTitle(e.target.value)}
          />
          <DateTimeInput value={when} onChange={setWhen} label={t('web:manage.deadlineWhen')} />
          <DescriptionFoot label={t('web:manage.deadlineDescription')} draft={description}>
            <button
              type="submit"
              className="button primary"
              disabled={busy || !title.trim() || !when}
            >
              {t('web:manage.addDeadline')}
            </button>
            <CloseButton onClose={close} />
          </DescriptionFoot>
        </form>
      </Reveal>
    </div>
  )
}

/** 中身のページの「締め切り」。次の締め切りのグラス・締め切りの一覧・要点 */
export function DeadlinesView({
  guildId,
  project,
  change,
}: {
  guildId: string
  project: ApiProject
  change: (run: () => Promise<unknown>) => Promise<boolean>
}) {
  const t = useT()
  const [now] = useState(() => new Date())
  const active = project.status === 'active'
  // 終わったものには、次の締め切りも追加も要らない。記録の一覧だけを残す
  const next = active
    ? project.deadlines.find(
        (d) => d.status === 'open' && new Date(d.dueAt).getTime() > now.getTime(),
      )
    : undefined
  return (
    <div>
      {/* 次の締め切りを右に大きく、一覧と足す欄を左に。スマホでは次の締め切りを先に出す
          次の締め切りが無ければ右の欄を出さず、1列で低くする（1行だけが浮いて見えたため） */}
      <div className={next ? 'project-body' : 'project-body single'}>
        {next && (
          <div className="next-area">
            <div className={`next ${next.urgency}`}>
              <div>
                <div className="next-label">{t('web:projects.next')}</div>
                <div className="next-title">{next.title}</div>
                <div className="next-when">
                  <span>{formatDateTime(t, next.dueAt)}</span>
                  <span>{formatRelative(t, next.dueAt, now)}</span>
                </div>
              </div>
              <SodaGlass deadline={next} />
            </div>
          </div>
        )}
        <div className="list-area">
          <FoldRows
            className="deadlines"
            label={t('web:projects.deadlineList')}
            items={project.deadlines}
            keyOf={(deadline) => deadline.id}
            empty={<p className="note">{t('web:projects.noDeadlines')}</p>}
          >
            {(deadline) => (
              <DeadlineRow
                deadline={deadline}
                now={now}
                active={active}
                change={(input, id) =>
                  change(() => api.changeDeadline(guildId, project.id, id, input))
                }
              />
            )}
          </FoldRows>
          {active && (
            <AddDeadline
              onAdd={(input) => change(() => api.addDeadline(guildId, project.id, input))}
            />
          )}
        </div>
      </div>
      <KeyPoints guildId={guildId} project={project} />
    </div>
  )
}
