// ソーダの水面の波の形。DOM に触らない関数だけを置いてテストする

/** 波の形。length は1つの波の長さ、height は平らな水面からの高さ（どちらも絵の座標） */
export type Wave = { length: number; height: number }

/**
 * 水面の線。平らな水面を y = 0 とし、上下に同じだけ揺れる
 * 横に1つぶん（length）動かしても絵の幅（width）を覆うよう、1つ以上長く描く。動かし終わりが始まりと同じ形になり、くり返しのつなぎ目が見えない
 */
export function waveLine({ length, height }: Wave, width: number): string {
  const count = Math.ceil(width / length) + 1
  // 2次のベジェ曲線は制御点の半分の高さまでしか届かないので、制御点は2倍の高さに置く
  const halves = ` t${length / 2} 0`.repeat(count * 2 - 1)
  return `M0 0 q${length / 4} ${-2 * height} ${length / 2} 0${halves}`
}

/** 水面から下の塗り */
export function waveBody(wave: Wave, width: number, depth: number): string {
  return `${waveLine(wave, width)} V${depth} H0 Z`
}
