import { type Key, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { Slide } from './Slide.tsx'

// 押すとその場に開く入力欄と、増える・消える行
// 前は行やボタンを欄に置き換え、消えた行はすぐ外していたので、押したものがどこへ行ったのか分からなかった
// 元の行を残して下に開き、消えるものは畳み終わってから外す（styles.css の .reveal）
// 見出しを押して開閉するものは Disclosure.tsx。あちらは畳んでも中身を持ち続け、こちらは外して次は最初から始める

type Phase = 'opening' | 'open' | 'closing' | 'closed'

/**
 * open のあいだだけ中身を出す。最初から開いていれば動かさない
 * まわりとの間隔は className（中身の側）に付ける。外側に付けると、畳み終わって外れるときにその分だけ跳ぶため
 */
export function Reveal({
  open,
  appear = false,
  onClosed,
  className,
  children,
}: {
  open: boolean
  /** 最初から開いていても、開く動きを付ける（あとから増えた行） */
  appear?: boolean
  /** 畳み終わって外したとき */
  onClosed?: () => void
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<Phase>(open ? (appear ? 'opening' : 'open') : 'closed')
  if (open && (phase === 'closing' || phase === 'closed')) setPhase('opening')
  if (!open && (phase === 'opening' || phase === 'open')) setPhase('closing')

  const closed = useRef(onClosed)
  closed.current = onClosed
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || (phase !== 'opening' && phase !== 'closing')) return
    let current = true
    const finish = () => {
      // 途中で向きが変わったら、そちらの終わりを待つ
      if (!current) return
      setPhase(phase === 'opening' ? 'open' : 'closed')
      if (phase === 'closing') closed.current?.()
      // 欄へ移ったときはまだ高さが無いので、開き終わってから画面に入れる
      else if (el.contains(document.activeElement)) {
        el.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
      }
    }
    // 動きを減らす設定の人と、テストの画面（jsdom）では、動きが無いのですぐ終わる
    const running = el.getAnimations?.() ?? []
    if (running.length === 0) finish()
    else void Promise.allSettled(running.map((animation) => animation.finished)).then(finish)
    return () => {
      current = false
    }
  }, [phase])

  if (phase === 'closed') return null
  return (
    <div ref={ref} className="reveal" data-phase={phase} inert={phase === 'closing'}>
      <div className={className}>{children}</div>
    </div>
  )
}

type Row<Item> = { key: Key; item: Item; present: boolean; added: boolean }

/** 消えたものを、前にあった所に残したまま並べる */
function mergeRows<Item>(
  before: readonly Row<Item>[],
  items: readonly Item[],
  keyOf: (item: Item) => Key,
): Row<Item>[] {
  const known = new Set(before.map((row) => row.key))
  const rows = items.map((item): Row<Item> => {
    const key = keyOf(item)
    return { key, item, present: true, added: !known.has(key) }
  })
  const present = new Set(rows.map((row) => row.key))
  for (const [index, row] of before.entries()) {
    if (present.has(row.key)) continue
    const previous = before[index - 1]?.key
    rows.splice(rows.findIndex(({ key }) => key === previous) + 1, 0, { ...row, present: false })
  }
  return rows
}

/** 行が増えたら開き、減ったら畳んでから外し、順番が変わったら滑らせる一覧。最初から並んでいる行は動かさない */
export function FoldRows<Item>({
  items,
  keyOf,
  className,
  rowClassName,
  label,
  empty,
  children,
}: {
  items: readonly Item[]
  keyOf: (item: Item) => Key
  className: string
  rowClassName?: string
  label?: string
  /** 1つも無いときに出すもの。最後の行が畳まれるのと一緒に開く */
  empty?: ReactNode
  children: (item: Item) => ReactNode
}) {
  const [seen, setSeen] = useState({
    items,
    rows: items.map((item): Row<Item> => ({ key: keyOf(item), item, present: true, added: false })),
  })
  let { rows } = seen
  if (seen.items !== items) {
    rows = mergeRows(rows, items, keyOf)
    setSeen({ items, rows })
  }
  const drop = (key: Key) =>
    setSeen((now) => ({
      ...now,
      rows: now.rows.filter((row) => row.present || row.key !== key),
    }))
  return (
    <>
      {rows.length > 0 && (
        <Slide order={rows.map((row) => row.key).join()} rows=":scope > ul > li">
          <ul className={className} aria-label={label}>
            {rows.map(({ key, item, present, added }) => (
              <li key={key} data-key={key}>
                <Reveal
                  open={present}
                  appear={added}
                  className={rowClassName}
                  onClosed={() => drop(key)}
                >
                  {children(item)}
                </Reveal>
              </li>
            ))}
          </ul>
        </Slide>
      )}
      {empty && <Reveal open={items.length === 0}>{empty}</Reveal>}
    </>
  )
}

/** 最後にあった値。消える動きのあいだ、消える前の中身を出しておくため */
export function useLast<Value>(value: Value | null | undefined): Value | null {
  const [last, setLast] = useState<Value | null>(value ?? null)
  if (value !== null && value !== undefined && value !== last) setLast(value)
  return value ?? last
}
