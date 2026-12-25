import { type RefObject, useEffect, useRef } from 'react'

// 指で左右に払って、隣の切り替えへ移る（Segments と ViewTabs）
// ポインターではなくタッチを見る。ポインターは、ブラウザがスクロールを始めると途中で切れるため

/** これより短い動きは、押すつもりの指の揺れと見分けられない */
const DISTANCE = 56
/** 縦のスクロールが斜めになっただけのものを除く。横が縦のこの倍より大きいときだけ */
const SLOPE = 1.8
/** これより長いのは、行をつかんで運ぶ（長押しから始まる）か、字を選んでいる */
const LIMIT_MS = 600
/** 画面の端から始まるのは、端末の「戻る」 */
const EDGE = 24
/** 払った指を離したあとに届く「押した」を捨てる時間。行の上で払うと、その行が開いてしまうため */
const CLICK_MS = 400

/** 触れた所から region までに、横へ動かすもの（入力欄・横にスクロールする所）があるか */
function ownsSideways(target: Element, region: Element): boolean {
  if (target.closest('input, textarea, select, [contenteditable="true"], [role="slider"]')) {
    return true
  }
  for (let el: Element | null = target; el && el !== region; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX)) {
      return true
    }
  }
  return false
}

/** 書いている途中か。払って切り替えると、書いたものが消える。検索は切り替えても残るので除く */
function isWriting(region: Element): boolean {
  const at = document.activeElement
  return (
    region.contains(at) &&
    !!at?.matches('textarea, input:not([type="search"], [type="checkbox"], [type="radio"])')
  )
}

/** region の中を左へ払うと次、右へ払うと前へ移る。端では何もしない */
export function useSwipe<Key extends string>(
  region: RefObject<HTMLElement | null>,
  keys: readonly Key[],
  selected: Key,
  onSelect: (key: Key) => void,
) {
  const now = useRef({ keys, selected, onSelect })
  useEffect(() => {
    now.current = { keys, selected, onSelect }
  })
  useEffect(() => {
    const el = region.current
    if (!el) return
    let start: { x: number; y: number; at: number } | null = null
    let swipedAt = Number.NEGATIVE_INFINITY
    const onStart = (e: TouchEvent) => {
      const touch = e.touches[0]
      start = null
      swipedAt = Number.NEGATIVE_INFINITY
      if (!touch || e.touches.length > 1 || !(e.target instanceof Element)) return
      if (touch.clientX < EDGE || touch.clientX > window.innerWidth - EDGE) return
      // 拡大しているときの横の動きは、見る所をずらす操作
      if ((window.visualViewport?.scale ?? 1) > 1.01) return
      if (ownsSideways(e.target, el) || isWriting(el)) return
      start = { x: touch.clientX, y: touch.clientY, at: e.timeStamp }
    }
    const onEnd = (e: TouchEvent) => {
      const touch = e.changedTouches[0]
      const from = start
      start = null
      if (!from || !touch || e.timeStamp - from.at > LIMIT_MS) return
      const x = touch.clientX - from.x
      const y = touch.clientY - from.y
      if (Math.abs(x) < DISTANCE || Math.abs(x) < Math.abs(y) * SLOPE) return
      swipedAt = e.timeStamp
      const { keys, selected, onSelect } = now.current
      const next = keys[keys.indexOf(selected) + (x < 0 ? 1 : -1)]
      if (next !== undefined) onSelect(next)
    }
    const onCancel = () => {
      start = null
    }
    const onClick = (e: MouseEvent) => {
      if (e.timeStamp - swipedAt > CLICK_MS) return
      e.preventDefault()
      e.stopPropagation()
    }
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchend', onEnd)
    el.addEventListener('touchcancel', onCancel)
    el.addEventListener('click', onClick, true)
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onCancel)
      el.removeEventListener('click', onClick, true)
    }
  }, [region])
}
