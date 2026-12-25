import { flushSync } from 'react-dom'

// 1つずつ出す幅で、一覧から中身へ「深く入る」・一覧へ「戻る」動き（docs/design.md の「動き」）
// 前の画面と次の画面を重ねて見せる必要があるので、ブラウザの View Transitions に任せる
// 動いているあいだは押しても届かないが、ページが替わった直後だけなので困らない（一覧の絞り込みでは使わない。ui/Slide.tsx）

/** 左のメニュー・一覧・中身の3つを並べると、中身が狭くなりすぎる幅（styles.css の .projects-page と同じ） */
export const STACKED = '(max-width: 1099px)'

let updating = false
let latest = 0

/**
 * update の前と後の画面をつなぐ。in は中身へ入る、out は一覧へ戻る
 * 広い画面では一覧と中身が並んだままなので、動かさずに替える
 * update の中で place.ts の go を呼んでも、動きは1つにまとまる
 */
export function movePage(direction: 'in' | 'out', update: () => void) {
  if (
    updating ||
    !document.startViewTransition ||
    !window.matchMedia(STACKED).matches ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    update()
    return
  }
  latest += 1
  const turn = latest
  const root = document.documentElement
  root.dataset.move = direction
  const transition = document.startViewTransition(() => {
    updating = true
    try {
      // 次の画面を写す前に、描き終えてスクロールの位置まで決めておく
      flushSync(update)
    } finally {
      updating = false
    }
  })
  // 続けて移ると前の動きは飛ばされる。画面は替わっているので、失敗ではない
  transition.ready.catch(() => {})
  void transition.finished.finally(() => {
    if (turn === latest) delete root.dataset.move
  })
}
