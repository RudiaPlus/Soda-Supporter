import { ExternalLink, LifeBuoy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { HELP_MAX } from '../../../core/help.ts'
import type { ApiHelpRequest, ApiTask } from '../../api-types.ts'
import { formatDateTime } from '../format.ts'
import { useT } from '../i18n.ts'
import { PanelHead, useOnce } from '../manage.tsx'
import { FoldRows, Reveal } from '../ui/index.ts'
import { LinkedText, LongText } from './Description.tsx'

// ヘルプの依頼（docs/features/tasks.md）。書く欄・未解決の一覧・行に付ける印

/** 依頼を書く欄。書くのは「どこで止まっているか」だけ */
export function HelpForm({
  label,
  onSend,
  onClose,
}: {
  /** 読み上げで、どのタスクの欄かが分かる名前 */
  label: string
  onSend: (content: string) => Promise<boolean>
  onClose: () => void
}) {
  const t = useT()
  const [content, setContent] = useState('')
  const { busy, once } = useOnce()
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    area.current?.focus({ preventScroll: true })
  }, [])
  return (
    <form
      className="inline-form help-form"
      aria-label={label}
      onKeyDown={(e) => {
        // 日本語の変換をやめる Esc では閉じない
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) onClose()
      }}
      onSubmit={(e) => {
        e.preventDefault()
        if (content.trim()) void once(() => onSend(content.trim()))
      }}
    >
      <PanelHead title={t('web:tasks.help.ask')} onClose={onClose} />
      <LongText
        ref={area}
        label={t('web:tasks.help.content')}
        value={content}
        max={HELP_MAX}
        onChange={setContent}
      />
      <span className="inline-actions">
        <button type="submit" className="button primary" disabled={busy || !content.trim()}>
          {t('web:tasks.help.send')}
        </button>
      </span>
    </form>
  )
}

/**
 * 未解決の依頼。タスクの欄のいちばん上に、タスクに付いたものも付いていないものもまとめて出す
 * 行の中に出すと、畳んだ箱に隠れて、だれが止まっているかに気づけないため
 */
export function HelpList({
  requests,
  tasks,
  canResolve,
  onResolve,
  onEmptied,
}: {
  requests: readonly ApiHelpRequest[]
  tasks: readonly ApiTask[]
  canResolve: boolean
  onResolve: (request: ApiHelpRequest) => Promise<boolean>
  /** 最後の1件を解決したあと。一覧ごと消えるので、フォーカスの移り先は外で決める */
  onEmptied: () => void
}) {
  const t = useT()
  const list = useRef<HTMLElement>(null)
  const { once } = useOnce()
  const resolve = async (request: ApiHelpRequest) => {
    if (!(await onResolve(request))) return
    // 押したボタンは消えるので、残っている次の依頼へ移す
    const next = requests.find((other) => other.id !== request.id)
    const button = next && list.current?.querySelector<HTMLElement>(`[data-help="${next.id}"]`)
    if (button) button.focus()
    else onEmptied()
  }
  return (
    <Reveal open={requests.length > 0}>
      <section className="help-list" ref={list}>
        <h3>
          <LifeBuoy size={16} aria-hidden="true" />
          {t('web:tasks.help.open')}
        </h3>
        <FoldRows className="help-rows" items={[...requests]} keyOf={(request) => request.id}>
          {(request) => {
            const task = tasks.find((candidate) => candidate.id === request.taskId)
            return (
              <div className="help-item">
                {task && <p className="help-task">{task.title}</p>}
                <LinkedText text={request.content} />
                <div className="help-foot">
                  <span className="note">
                    {t('web:tasks.submitted', {
                      when: formatDateTime(t, request.at),
                      name: request.by,
                    })}
                  </span>
                  <span className="inline-actions">
                    {request.url && (
                      <a
                        className="button quiet small"
                        href={request.url}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        <ExternalLink size={14} aria-hidden="true" />
                        {t('web:tasks.help.openInDiscord')}
                      </a>
                    )}
                    {canResolve && (
                      <button
                        type="button"
                        className="button outline small"
                        data-help={request.id}
                        // 2度押しは once が止める。押せなくすると、解決したあとに次のボタンへフォーカスを移せない
                        onClick={() => void once(() => resolve(request))}
                      >
                        {t('web:tasks.help.resolve')}
                      </button>
                    )}
                  </span>
                </div>
              </div>
            )
          }}
        </FoldRows>
      </section>
    </Reveal>
  )
}
