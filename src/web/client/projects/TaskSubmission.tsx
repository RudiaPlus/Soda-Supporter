import { Check, ExternalLink, FileUp, PenLine, Repeat } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { REVIEW_NOTE_MAX } from '../../../core/tasks.ts'
import type { ApiTaskDeadline } from '../../api-types.ts'
import { formatDateTime } from '../format.ts'
import { useT } from '../i18n.ts'
import { CloseButton } from '../manage.tsx'
import { Reveal, useLast } from '../ui/index.ts'
import { OpenedGuideLink } from './GuideLink.tsx'

/**
 * 締め切りの提出。名前と中身を、見出しとリンクの枠に描き分ける。状態は箱の上（TaskBox）に出す
 */
export function SubmissionRow({
  deadline,
  label,
  canSubmit,
  canReview,
  now,
  guideUrl,
  onSubmit,
  onReview,
}: {
  deadline: ApiTaskDeadline
  /** 何の提出か。タスクのリンクと見分けられるよう、イベントでは「チームの」を付ける */
  label: string
  canSubmit: boolean
  canReview: boolean
  now: Date
  /** 提出のガイド。提出したことの無い人にだけ渡す */
  guideUrl: string | null
  onSubmit: (url: string) => Promise<boolean>
  onReview: (review: ReviewInput) => Promise<boolean>
}) {
  const t = useT()
  const [url, setUrl] = useState('')
  const { submission } = deadline
  // 出し直すと修正の依頼が消える。畳むあいだは、消える前の文を出しておく
  const { review } = submission ?? {}
  const requested = review?.status === 'changes' && review.note ? review : null
  const note = useLast(requested)
  // 入力欄は押したときだけ開く。提出は締め切りに1回なので、いつも開いていると場所を取るため
  // タスクが全部終わってまだ出していなければ、すぐ出せるよう最初から開く
  const ready = deadline.allDone && submission === null && canSubmit
  const [editing, setEditing] = useState(ready)
  // 最後のタスクを完了にしたら、その場で欄を開く
  useEffect(() => {
    if (ready) setEditing(true)
  }, [ready])
  // 開いたら入力欄へ、閉じたらボタンへ移す。ひとりでに開いたときは動かさない
  const inputRef = useRef<HTMLInputElement>(null)
  const openRef = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)
  const toggle = (next: boolean) => {
    refocus.current = true
    setEditing(next)
  }
  useEffect(() => {
    if (!refocus.current) return
    refocus.current = false
    ;(editing ? inputRef : openRef).current?.focus()
  }, [editing])
  const past = new Date(deadline.dueAt).getTime() < now.getTime()
  const form = (
    <form
      className="inline-form submit-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!url.trim()) return
        void onSubmit(url.trim()).then((ok) => {
          if (ok) {
            setUrl('')
            toggle(false)
          }
        })
      }}
    >
      <input
        ref={inputRef}
        className="input"
        type="url"
        inputMode="url"
        value={url}
        placeholder="https://"
        aria-label={t('web:tasks.submitUrl')}
        onChange={(e) => setUrl(e.target.value)}
      />
      <button type="submit" className="button outline" disabled={!url.trim()}>
        {t(submission ? 'web:tasks.resubmit' : 'web:tasks.submit')}
      </button>
      <CloseButton onClose={() => toggle(false)} />
    </form>
  )
  return (
    <div className="submission">
      <div className="submission-head">
        <span className="submission-label">
          <FileUp size={15} aria-hidden="true" />
          {label}
        </span>
        {/* 提出の状態は、箱の上にいつも出ているので、ここには出さない */}
        {submission?.late && <span className="badge soon">{t('web:tasks.late')}</span>}
        {canSubmit && (
          <button
            ref={openRef}
            type="button"
            // 締め切りを過ぎたか、タスクが全部終わったものだけ目立たせる。先のものまで青いと、どれから出すか分からないため
            className={
              !submission && (past || deadline.allDone)
                ? 'button outline small'
                : 'button quiet small'
            }
            aria-expanded={editing}
            onClick={() => toggle(!editing)}
          >
            {/* 字だけでは押せるボタンに見えなかったので、出し直しと分かるアイコンを付ける */}
            {submission && <Repeat size={14} aria-hidden="true" />}
            {t(submission ? 'web:tasks.resubmit' : 'web:tasks.submit')}
          </button>
        )}
      </div>
      <Reveal open={canSubmit && editing}>
        {form}
        <OpenedGuideLink page="submitAndReview" url={guideUrl} />
      </Reveal>
      <Reveal open={submission !== null}>
        {submission && (
          <div className="submission-body">
            <a
              href={submission.url}
              target="_blank"
              rel="noreferrer noopener"
              className="submission-link"
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>{submission.url.replace(/^https:\/\//, '')}</span>
            </a>
            <span className="note">
              {t('web:tasks.submitted', {
                when: formatDateTime(t, submission.updatedAt),
                name: submission.by,
              })}
            </span>
          </div>
        )}
      </Reveal>
      <Reveal open={requested !== null}>
        <p className="submission-review-note">
          {t('web:tasks.review.note', { name: note?.by ?? '', note: note?.note ?? '' })}
        </p>
      </Reveal>
      {submission && canReview && (
        <ReviewControls status={submission.review.status} onReview={onReview} />
      )}
    </div>
  )
}

type ReviewInput = { status: 'approved' } | { status: 'changes'; note: string }
type ReviewStatus = 'pending' | 'approved' | 'changes'

// 確認待ちは灰色、確認済みはソーダ色、修正依頼はレモン色。修正依頼だけが手を動かす必要があるため目立たせる
const REVIEW_BADGE: Record<ReviewStatus, string> = {
  pending: 'badge waiting',
  approved: 'badge',
  changes: 'badge soon',
}

export function ReviewBadge({ status }: { status: ReviewStatus }) {
  const t = useT()
  return <span className={REVIEW_BADGE[status]}>{t(`web:tasks.review.${status}`)}</span>
}

/** 提出の状態。まだ出していないものは、空だと分かるよう塗らずに輪郭だけにし、過ぎたら急ぎの色にする */
export function SubmissionBadge({ deadline, now }: { deadline: ApiTaskDeadline; now: Date }) {
  const t = useT()
  if (deadline.submission) return <ReviewBadge status={deadline.submission.review.status} />
  const past = new Date(deadline.dueAt).getTime() < now.getTime()
  return (
    <span className={past ? 'badge overdue' : 'badge blank'}>{t('web:tasks.notSubmitted')}</span>
  )
}

/** リーダーの確認のボタン。いまの状態と同じものは出さない */
function ReviewControls({
  status,
  onReview,
}: {
  status: ReviewStatus
  onReview: (review: ReviewInput) => Promise<boolean>
}) {
  const t = useT()
  const [writing, setWriting] = useState(false)
  const [note, setNote] = useState('')
  // 欄を閉じる・「確認済みにする」を押すと消えるので、残る「修正を依頼」へ移す。body に戻るとキーボードで場所を見失うため
  const requestRef = useRef<HTMLButtonElement>(null)
  const finish = () => {
    setWriting(false)
    requestRef.current?.focus()
  }
  const form = (
    <form
      className="inline-form submit-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!note.trim()) return
        void onReview({ status: 'changes', note: note.trim() }).then((ok) => {
          if (ok) finish()
        })
      }}
    >
      <input
        className="input"
        value={note}
        maxLength={REVIEW_NOTE_MAX}
        aria-label={t('web:tasks.review.noteLabel')}
        placeholder={t('web:tasks.review.noteLabel')}
        // 開いたらすぐ書けるように
        // biome-ignore lint/a11y/noAutofocus: 押して開いた欄なので、そこへ移るのが自然
        autoFocus
        onChange={(e) => setNote(e.target.value)}
      />
      <button type="submit" className="button outline" disabled={!note.trim()}>
        {t('web:tasks.review.send')}
      </button>
      <CloseButton onClose={finish} />
    </form>
  )
  return (
    <>
      <span className="submission-review">
        {status !== 'approved' && (
          <button
            type="button"
            className="button outline small"
            onClick={() => {
              void onReview({ status: 'approved' }).then((ok) => ok && requestRef.current?.focus())
            }}
          >
            <Check size={14} aria-hidden="true" />
            {t('web:tasks.review.approve')}
          </button>
        )}
        <button
          ref={requestRef}
          type="button"
          className="button quiet small"
          aria-expanded={writing}
          onClick={() => {
            if (writing) return finish()
            setNote('')
            setWriting(true)
          }}
        >
          <PenLine size={14} aria-hidden="true" />
          {t('web:tasks.review.requestChanges')}
        </button>
      </span>
      <Reveal open={writing}>{form}</Reveal>
    </>
  )
}

// --- 運営の「全チーム」 ---
