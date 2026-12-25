// 炭酸ゲージ（ソーダのグラス）の形の計算。DOM に触らない関数だけを置いてテストする
// 残り時間が減るとソーダの水位が下がり、泡も減っていく（炭酸が抜けていく）

// グラスの絵の座標（viewBox は 0 0 44 64）。中身が入るのは INNER_TOP〜INNER_BOTTOM
export const INNER_TOP = 6
export const INNER_BOTTOM = 59
// 泡が生まれる高さ。底の丸みより少し上
const BUBBLE_FLOOR = 57

// 倒れてこぼれる境目。残りが1割以下で、しかも最後の24時間に入ったとき
const SPILL_PERCENT = 10

/**
 * グラスが倒れてこぼれるか。「もう危ない」を色ではなく形で伝える
 * 割合だけで決めると、何か月も先の締め切りの「残り1割」（まだ数日ある）でも倒れてしまうので、24時間を切ったことも条件にする
 */
export function isSpilled(percent: number, urgency: string): boolean {
  return urgency === 'soon' && percent <= SPILL_PERCENT
}

/**
 * 水面の高さ（y 座標）。少しでも残っていれば、水面と泡1つが見える高さを残す
 * 時間が残っているのに空のグラスに見えると「もう終わった」と読めてしまうため（Discord の泡を1つ残すのと同じ）
 */
export function liquidTop(percent: number): number {
  if (percent <= 0) return INNER_BOTTOM
  const height = Math.max(6, ((INNER_BOTTOM - INNER_TOP) * Math.min(100, percent)) / 100)
  return INNER_BOTTOM - height
}

export type Bubble = { cx: number; cy: number; r: number; rise: number; delay: number }

// 泡の横の位置と大きさ。毎回同じ絵になるよう、乱数ではなく決まった並びにする
const SLOTS: readonly { x: number; r: number }[] = [
  { x: 15, r: 1.6 },
  { x: 27, r: 2.1 },
  { x: 21, r: 1.3 },
  { x: 31, r: 1.5 },
  { x: 13, r: 2 },
  { x: 24, r: 1.7 },
  { x: 18, r: 1.4 },
  { x: 29, r: 1.2 },
  { x: 22, r: 2.2 },
  { x: 16, r: 1.1 },
]

/**
 * 泡の並び。count 個を水の中に散らし、それぞれ水面まで上る距離（rise）を持たせる
 * 動きを止めている人にも泡の数が伝わるよう、止まった状態でも水の中に散らばって見える位置に置く
 */
export function bubbleLayout(count: number, top: number): Bubble[] {
  const surface = top + 2.5
  const depth = BUBBLE_FLOOR - surface
  if (count <= 0 || depth <= 0) return []
  return SLOTS.slice(0, Math.min(count, SLOTS.length)).map((slot, i) => {
    // 縦の位置は、決まった割合で散らす（底にかたまらないように）
    const cy = BUBBLE_FLOOR - depth * ((i * 0.37) % 1) * 0.9
    return { cx: slot.x, cy, r: slot.r, rise: surface - cy, delay: (i * 0.53) % 2.4 }
  })
}
