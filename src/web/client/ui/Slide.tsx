import { Component, createRef, type ReactNode } from 'react'
import { easeOut, tokenMs } from './motion.ts'

// 一覧を絞る・並べ替えると、残った行が前の位置から新しい位置へ滑る
// View Transitions は使わない。動いているあいだ画面全体に写しが重なり、押しても届かないため（検索で1字打つたびに起きる）

type Props = {
  /** いまの並び。これが変わったときだけ動かす */
  order: string
  /** 見ている画面。order と一緒に変わったら、別の画面へ移ったので動かさずに替える */
  view?: string
  /** 滑らせる行。どの行かは data-key で見分ける */
  rows: string
  children: ReactNode
}

/**
 * 中身の行を滑らせる。場所は取らない（display: contents）
 * 変わる直前の位置を画面から読む必要があり、それができるのはクラスの部品だけ（getSnapshotBeforeUpdate）
 */
export class Slide extends Component<Props> {
  private root = createRef<HTMLDivElement>()
  private running: Animation[] = []

  private elements() {
    return [...(this.root.current?.querySelectorAll<HTMLElement>(this.props.rows) ?? [])]
  }

  override getSnapshotBeforeUpdate(previous: Props): Map<string, DOMRect> | null {
    if (previous.order === this.props.order) return null
    if (previous.view !== this.props.view) {
      this.stop()
      return null
    }
    return new Map(this.elements().map((el) => [el.dataset.key ?? '', el.getBoundingClientRect()]))
  }

  override componentDidUpdate(_props: Props, _state: unknown, before: Map<string, DOMRect> | null) {
    // 一覧の部品が行を描き直し、スクロールの位置も決まってから、描かれる前に始める
    if (before) queueMicrotask(() => this.play(before))
  }

  private stop() {
    for (const animation of this.running) animation.cancel()
    this.running = []
  }

  private play(before: Map<string, DOMRect>) {
    const duration = tokenMs('--motion-content')
    const elements = this.elements()
    if (duration === 0 || !elements[0]?.animate) return
    const easing = easeOut()
    // 滑っている途中で変わったら、いま見えている位置から始め直す
    this.stop()
    // 位置を全部読んでから動かす。1行ずつ読み書きを交ぜると、行の数だけ配置を計算し直して重くなる
    const places = elements.map((el) => el.getBoundingClientRect())
    const inView = ({ top, bottom }: DOMRect) => bottom > 0 && top < window.innerHeight
    for (const [i, el] of elements.entries()) {
      const to = places[i]
      if (!to || !inView(to)) continue
      const from = before.get(el.dataset.key ?? '')
      const x = from ? from.left - to.left : 0
      const y = from ? from.top - to.top : 0
      if (from && Math.hypot(x, y) < 1) continue
      // 新しく出た行と、画面の外にあった行は、来た方向が分からないのでその場に出す
      const frames =
        from && inView(from)
          ? [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }]
          : [{ opacity: 0 }, { opacity: 1 }]
      this.running.push(el.animate(frames, { duration, easing }))
    }
  }

  override render() {
    return (
      <div ref={this.root} className="slide">
        {this.props.children}
      </div>
    )
  }
}
