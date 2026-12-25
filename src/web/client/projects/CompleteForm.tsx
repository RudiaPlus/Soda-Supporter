import { useEffect, useRef, useState } from 'react'
import { useT } from '../i18n.ts'
import { PanelHead, useOnce } from '../manage.tsx'

/**
 * 「完了」を押すと行の下に開く欄。成果物のリンクを付けるか、付けずに完了にする
 * タスクの名前はすぐ上の行にあるので、見出しには出さない
 * 前はリンクを「…」の中に入れていて、付けられることに気づきにくかった。タスクの画面とホームで同じものを使う
 */
export function CompleteForm({
  title,
  link,
  onComplete,
  onClose,
}: {
  title: string
  /** もう付いているリンク。完了を戻しても残るので、変えずに完了にもできる */
  link: string | null
  /** url が undefined なら、リンクはそのままで完了にする */
  onComplete: (url?: string) => Promise<unknown>
  onClose: () => void
}) {
  const t = useT()
  const [url, setUrl] = useState(link ?? '')
  const { busy, once } = useOnce()
  const input = useRef<HTMLInputElement>(null)
  const skip = useRef<HTMLButtonElement>(null)
  // 指で使う画面で欄へ移すと、リンクを付けない人にも毎回キーボードが出るので、付けないほうのボタンへ移す
  useEffect(() => {
    const touch = window.matchMedia('(pointer: coarse)').matches
    ;(touch ? skip : input).current?.focus({ preventScroll: true })
  }, [])
  const next = url.trim()
  return (
    <form
      className="inline-form"
      aria-label={t('web:tasks.complete', { title })}
      onKeyDown={(e) => {
        // 日本語の変換をやめる Esc では閉じない
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) onClose()
      }}
      onSubmit={(e) => {
        e.preventDefault()
        if (next && next !== link) void once(() => onComplete(next))
      }}
    >
      <PanelHead title={t('web:tasks.link')} onClose={onClose} />
      <input
        ref={input}
        className="input"
        type="url"
        inputMode="url"
        value={url}
        placeholder="https://"
        aria-label={t('web:tasks.link')}
        onChange={(e) => setUrl(e.target.value)}
      />
      <span className="inline-actions complete-actions">
        <button
          ref={skip}
          type="button"
          className="button outline"
          disabled={busy}
          onClick={() => void once(() => onComplete())}
        >
          {t(link ? 'web:tasks.completeAsIs' : 'web:tasks.completeWithout')}
        </button>
        <button type="submit" className="button primary" disabled={busy || !next || next === link}>
          {t(link ? 'web:tasks.completeChanged' : 'web:tasks.completeWithLink')}
        </button>
      </span>
    </form>
  )
}
