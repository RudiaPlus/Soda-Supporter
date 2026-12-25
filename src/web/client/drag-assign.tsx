import { Download } from 'lucide-react'
import { type DragEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { matchesName } from '../../core/search.ts'
import { useT } from './i18n.ts'
import { SearchField, Sheet } from './ui/index.ts'

// 「何かを、どこかへ入れる」操作の共通部分。イベントのチーム分けと、タスクの割り当てで使う
// ドラッグはマウス向け。スマホやキーボードでは、押して選んでから「ここに入れる」を押す
// 入れる先は文字の鍵（zone）で表す。チームの ID・担当の ID・「決まっていない欄」などを同じ形で扱うため

/** 動かすもの。key は選んでいるかの見分けに、from は今いる場所に使う */
export type Draggable = { key: string; from: string }

export type DropZoneProps = {
  onDragOver: (e: DragEvent) => void
  onDragLeave: (e: DragEvent) => void
  onDrop: (e: DragEvent) => void
}

export type DragAssign<I extends Draggable> = {
  picked: I | null
  /** ドラッグしている途中か。押して選んだときは false */
  dragging: boolean
  over: string | null
  /** 入れたばかりのものと入れた先。どこへ入ったかを目で追えるよう、少しのあいだ色を付ける */
  landed: { key: string; zone: string } | null
  accepts: (zone: string) => boolean
  pick: (item: I) => void
  dragStart: (item: I) => void
  dragEnd: () => void
  zone: (zone: string) => DropZoneProps
  move: (zone: string) => void
}

// 入れたばかりの色を消すまで。styles.css の landed の動きと同じ長さ
const LANDED_MS = 1600

export function useDragAssign<I extends Draggable>(options: {
  accepts: (item: I, zone: string) => boolean
  onMove: (item: I, zone: string) => void
}): DragAssign<I> {
  const [picked, setPicked] = useState<I | null>(null)
  const [dragging, setDragging] = useState(false)
  const [over, setOver] = useState<string | null>(null)
  const [landed, setLanded] = useState<DragAssign<I>['landed']>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  // 今いる場所へは入れない（何も変わらないので、入れられる見た目も出さない）
  const accepts = (zone: string) =>
    picked !== null && picked.from !== zone && options.accepts(picked, zone)
  const move = (zone: string) => {
    const item = picked
    setPicked(null)
    setDragging(false)
    setOver(null)
    if (!item) return
    options.onMove(item, zone)
    clearTimeout(timer.current)
    setLanded({ key: item.key, zone })
    timer.current = setTimeout(() => setLanded(null), LANDED_MS)
  }
  return {
    picked,
    dragging,
    over,
    landed,
    accepts,
    // もう一度押すと選ぶのをやめる
    pick: (item) => setPicked(picked?.key === item.key ? null : item),
    dragStart: (item) => {
      setPicked(item)
      setDragging(true)
    },
    dragEnd: () => {
      setPicked(null)
      setDragging(false)
      setOver(null)
    },
    zone: (zone) => ({
      onDragOver: (e) => {
        if (!accepts(zone)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setOver(zone)
      },
      onDragLeave: (e) => {
        // 中の名前の上に移っただけなら、外れたことにしない
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null)
      },
      onDrop: (e) => {
        e.preventDefault()
        if (accepts(zone)) move(zone)
      },
    }),
    move,
  }
}

/**
 * ドラッグを始めるときの共通の処理。文字も渡しておくと、ほかのアプリに落としても名前になる
 * マウスに付いてくるのは名前の札だけにする。任せると押したボタンの形になり、タスクでは行の幅いっぱいで先が見えなかった
 */
export function startDrag(e: DragEvent, label: string, start: () => void) {
  e.dataTransfer.setData('text/plain', label)
  e.dataTransfer.effectAllowed = 'move'
  const ghost = document.createElement('div')
  ghost.className = 'drag-ghost'
  ghost.textContent = label
  document.body.append(ghost)
  e.dataTransfer.setDragImage(ghost, 12, 16)
  // ブラウザが絵にするのはこの処理のあとなので、次の番まで残す
  setTimeout(() => ghost.remove())
  start()
}

/** 入れる先の見た目。選んでいるものを入れられるなら can-drop、上にあれば dropping、入れたばかりなら landed */
export function zoneClass<I extends Draggable>(
  base: string,
  assign: DragAssign<I> | undefined,
  zone: string,
) {
  return [
    base,
    assign?.accepts(zone) && 'can-drop',
    assign?.over === zone && 'dropping',
    assign?.landed?.zone === zone && 'landed',
  ]
    .filter(Boolean)
    .join(' ')
}

/**
 * ドラッグのあいだ、入れる先に重ねて出す案内。離れているうちは「ここにドロップ」、上に来たら欄を塗って、放すとどうなるかを出す
 * 欄の中に足すと高さが変わり、狙っている先が動くので、重ねるだけにする
 * 押して選ぶときは、欄の中のボタンがあるので出さない
 */
export function DropCue<I extends Draggable>({
  assign,
  zone,
  label,
}: {
  assign: DragAssign<I> | undefined
  zone: string
  /** 放すとどうなるか */
  label: string
}) {
  const t = useT()
  if (!assign?.dragging || !assign.accepts(zone)) return null
  return assign.over === zone ? (
    <span className="drop-cue over" aria-hidden="true">
      {label}
    </span>
  ) : (
    <span className="drop-cue" aria-hidden="true">
      <Download size={14} />
      {t('web:assign.dropHere')}
    </span>
  )
}

/** 画面の幅が条件に当てはまるか */
export function useNarrow(query: string): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const media = window.matchMedia(query)
    const sync = () => setNarrow(media.matches)
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [query])
  return narrow
}

/** fixed は検索で絞らない欄（「決まっていない人」「未割り当て」など、名前ではないもの） */
export type SheetOption = { zone: string; label: string; detail?: string; fixed?: boolean }

/**
 * 入れる先が下に回る幅での割り当て。選んだものを上に、入れる先を下に並べて、画面の下から出す
 * 一覧の中に「ここに入れる」を出す形だと、入れる先までスクロールする必要があった
 * いまいる場所は灰色にして押せない形で残す（どこから動かすかが分かるように）
 */
export function AssignSheet<I extends Draggable>({
  assign,
  picked,
  question,
  options,
  search,
}: {
  assign: DragAssign<I>
  picked: ReactNode
  question: string
  options: SheetOption[]
  /** 入れる先が多いときの検索欄の名前。渡さなければ欄を出さない */
  search?: string
}) {
  const t = useT()
  const [query, setQuery] = useState('')
  const item = assign.picked
  // 別のものを選び直したら、前の検索は消す（入れ終えた・閉じたときも picked が変わる）
  const key = item?.key
  useEffect(() => {
    if (key === undefined) setQuery('')
  }, [key])
  // ドラッグの途中で出すと、落とす先を覆ってしまう
  const open = item !== null && !assign.dragging
  const shown = options.filter((option) => option.fixed || matchesName(query, option.label))
  return (
    <Sheet open={open} head={<strong>{picked}</strong>} label={question} onClose={assign.dragEnd}>
      <p className="sheet-question">{question}</p>
      {search && (
        <SearchField className="sheet-search" value={query} onChange={setQuery} label={search} />
      )}
      {shown.every((option) => option.fixed) && query.trim() && (
        <p className="note search-empty">{t('web:search.noMatch', { query: query.trim() })}</p>
      )}
      <ul className="sheet-options">
        {shown.map((option) => {
          const here = option.zone === item?.from
          return (
            <li key={option.zone}>
              <button
                type="button"
                className={here ? 'sheet-option here' : 'sheet-option'}
                aria-current={here || undefined}
                disabled={here || !assign.accepts(option.zone)}
                onClick={() => assign.move(option.zone)}
              >
                <span className="sheet-option-label">{option.label}</span>
                {option.detail && <span className="sheet-option-detail">{option.detail}</span>}
              </button>
            </li>
          )
        })}
      </ul>
    </Sheet>
  )
}
