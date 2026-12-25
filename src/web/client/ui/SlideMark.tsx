import { Component, type ReactNode, type RefObject } from 'react'
import { easeOut, tokenMs } from './motion.ts'

// メニュー・タブ・絞り込みで、選んだ印（地の色や線）だけが前の項目から滑る
// 画面の中身は動かさずすぐ替え、どこからどこへ移ったかは印で伝える（docs/design.md の「動き」）
// React Aria の SelectionIndicator は使わない。前の位置を画面の座標で覚えるので、
// 選ぶのと一緒にスクロールの位置や一覧の長さが変わると、印が関係のない所から飛んでくるため

type Place = { left: number; top: number; width: number; height: number }

type Props = {
  /** いま選んでいるもの。これが変わったときだけ動かす */
  selected: string
  /** 項目を並べている入れ物。位置はここから測る */
  within: RefObject<HTMLElement | null>
  children: ReactNode
}

/**
 * 項目の中に <Mark /> を置いて使う。見えるのは選んだ項目の印だけ（styles.css の .mark）
 * 止まっているときの場所は CSS だけで決まる。測った値を残さないので、幅や字の大きさが変わってもずれない
 */
export class SlideMark extends Component<Props> {
  private running: Animation[] = []

  /** 見えている印と、入れ物から見た場所 */
  private find(): { mark: HTMLElement; place: Place } | null {
    const root = this.props.within.current
    const mark = [...(root?.querySelectorAll<HTMLElement>('.mark') ?? [])].find(
      (el) => el.getClientRects().length > 0,
    )
    if (!root || !mark) return null
    const from = root.getBoundingClientRect()
    const { left, top, width, height } = mark.getBoundingClientRect()
    return {
      mark,
      place: {
        left: left - from.left + root.scrollLeft,
        top: top - from.top + root.scrollTop,
        width,
        height,
      },
    }
  }

  override getSnapshotBeforeUpdate(previous: Props): Place | null {
    // 滑っている途中で選び直したら、いま見えている位置から続ける
    return previous.selected === this.props.selected ? null : (this.find()?.place ?? null)
  }

  override componentDidUpdate(_props: Props, _state: unknown, before: Place | null) {
    if (!before) return
    for (const animation of this.running) animation.cancel()
    this.running = []
    const now = this.find()
    const duration = tokenMs('--motion-base')
    if (!now?.mark.animate || duration === 0) return
    const { mark, place } = now
    const options = { duration, easing: easeOut() }
    const move = `translate(${before.left - place.left}px, ${before.top - place.top}px)`
    this.running.push(mark.animate([{ transform: move }, { transform: 'none' }], options))
    // 大きさは別の動きに分ける。場所だけの動きなら、移った先の重い画面を描いているあいだも止まらない
    if (Math.abs(before.width - place.width) < 1 && Math.abs(before.height - place.height) < 1) {
      return
    }
    const size = ({ width, height }: Place) => ({ width: `${width}px`, height: `${height}px` })
    this.running.push(mark.animate([size(before), size(place)], options))
  }

  override render() {
    return this.props.children
  }
}

/** 選んだ印。項目の字の後ろに敷く */
export const Mark = () => <span className="mark" aria-hidden="true" />
