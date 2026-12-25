import { Plus } from 'lucide-react'
import { type ReactNode, type Ref, useEffect, useRef, useState } from 'react'
import { DESCRIPTION_MAX, descriptionParts } from '../../../core/description.ts'
import { useT } from '../i18n.ts'
import { Field } from '../manage.tsx'
import { Fold, Reveal } from '../ui/index.ts'

// 締め切りの「提出物の説明」とタスクの「説明」。見せる部品と、書く欄

// 何文字で1行とみなすか。スマホの幅で1行に入る字数に近い
const LINE_CHARS = 30

const lineCount = (text: string) =>
  text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / LINE_CHARS)), 0)

/** 利用者が書いた長めの文。改行を残し、https だけをリンクにする */
export function LinkedText({ text }: { text: string }) {
  return (
    <p className="description-text">
      {descriptionParts(text).map((part, index) =>
        part.href ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: 文を前から分けただけで、並びは変わらない
          <a key={index} href={part.href} target="_blank" rel="noreferrer noopener">
            {part.text}
          </a>
        ) : (
          part.text
        ),
      )}
    </p>
  )
}

/** 長めの文を書く欄。貼り付けた文は上限で切れる。気づけるよう、近づいたら文字数を出す */
export function LongText({
  ref,
  label,
  value,
  max,
  onChange,
}: {
  ref: Ref<HTMLTextAreaElement>
  label: string
  value: string
  max: number
  onChange: (value: string) => void
}) {
  const t = useT()
  return (
    <div className="long-text">
      <Field label={label}>
        <textarea
          ref={ref}
          className="input"
          rows={3}
          value={value}
          maxLength={max}
          onChange={(e) => onChange(e.target.value)}
        />
        {value.length > max * 0.9 && (
          <span className="note long-text-count">
            {t('web:manage.length', { count: value.length, max })}
          </span>
        )}
      </Field>
    </div>
  )
}

/**
 * 説明。長いものは名前（label）だけにして畳む。書いていなければ何も出さない
 * 1行だけのものは名前も付けない。題名のすぐ下に続くので、何の説明かが分かるため
 */
export function Description({
  label,
  text,
  lines,
  className,
}: {
  label: string
  text: string | null
  /** 畳まずに出す行数 */
  lines: number
  className: string
}) {
  if (!text) return null
  const body = <LinkedText text={text} />
  return (
    <div className={`description ${className}`}>
      {lineCount(text) > lines ? (
        <Fold className="description-fold" label={label}>
          {body}
        </Fold>
      ) : (
        <>
          {lines > 1 && <span className="description-label">{label}</span>}
          {body}
        </>
      )}
    </div>
  )
}

export type DescriptionDraft = {
  text: string
  open: boolean
  set: (text: string) => void
  start: () => void
  reset: () => void
}

/** 書きかけの説明。もう書いてあれば、最初から開いておく */
export function useDescription(initial: string | null = null): DescriptionDraft {
  const [text, setText] = useState(initial ?? '')
  const [open, setOpen] = useState(initial !== null)
  return {
    text,
    open,
    set: setText,
    start: () => setOpen(true),
    reset: () => {
      setText('')
      setOpen(false)
    },
  }
}

/**
 * 欄のいちばん下。左に「説明を追加」、右に送るボタン（children）を並べ、説明の欄はその上に開く
 * 説明はたまにしか書かないので、ふだんは欄を出さない。ボタンの行の上に開くのは、送るボタンの場所を跳ばせないため
 */
export function DescriptionFoot({
  label,
  draft,
  children,
}: {
  label: string
  draft: DescriptionDraft
  children: ReactNode
}) {
  const t = useT()
  const area = useRef<HTMLTextAreaElement>(null)
  // 押したボタンは消えるので、開いた欄へ移す。最初から開いているときは動かさない
  const pressed = useRef(false)
  useEffect(() => {
    if (draft.open && pressed.current) area.current?.focus({ preventScroll: true })
    pressed.current = false
  }, [draft.open])
  return (
    <div className="description-foot">
      <Reveal open={draft.open} className="description-field">
        <LongText
          ref={area}
          label={label}
          value={draft.text}
          max={DESCRIPTION_MAX}
          onChange={draft.set}
        />
      </Reveal>
      <div className="description-actions">
        {!draft.open && (
          <button
            type="button"
            className="button quiet small"
            onClick={() => {
              pressed.current = true
              draft.start()
            }}
          >
            <Plus size={14} aria-hidden="true" />
            {t('web:manage.addDescription')}
          </button>
        )}
        <span className="inline-actions">{children}</span>
      </div>
    </div>
  )
}
