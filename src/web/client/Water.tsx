import { type CSSProperties, type ReactNode, useId, useLayoutEffect, useRef } from 'react'
import { type Wave, waveBody, waveLine } from './wave.ts'

/*
 * ソーダの水と、白く光る水面。グラス（SodaGlass.tsx）とトマト（Tomato.tsx）で使う
 * 長さ・高さ・速さ・向きの違う2つの波を重ねる。白い線が交わったり離れたりして、水面が光って見える
 * 奥の波の塗りは手前より薄くし、2つの波を見分けられるようにする
 */

/** 白い線を、波のふちからどれだけ水の中へ入れるか。ふちの上だと、白い地では線が見えず、波が途切れて見える */
const INSET = 1.4

/** 水位がこれより大きく変わったら（区切りを飛ばしたときなど）、水面をそこまで動かす。ふつうの減りはこれより小さい */
const JUMP = 3

export function Water({
  level,
  width,
  depth,
  waves: [back, front],
  shine = 1,
  still = false,
  cut = false,
  children,
}: {
  /** 平らにしたときの水面の高さ（y 座標） */
  level: number
  width: number
  /** 水面から下に塗る深さ。水位が一番高いときでも底まで届く長さ */
  depth: number
  /** 奥の波と、手前の波 */
  waves: readonly [Wave, Wave]
  /** 水面の線の濃さ。波を平らにしていくときに、線も一緒に消す */
  shine?: number
  still?: boolean
  /** 中のものを手前の波で切り取る。動く切り抜きは描き直しが重いので、水面より上へ出るものがあるときだけ付ける */
  cut?: boolean
  /** 水の中のもの（泡） */
  children?: ReactNode
}) {
  const clip = `water${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const moving = useRef<SVGGElement>(null)
  const before = useRef(level)

  useLayoutEffect(() => {
    const from = before.current - level
    before.current = level
    const water = moving.current
    // テスト（jsdom）には animate が無い
    if (Math.abs(from) < JUMP || !water?.animate) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    water.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], {
      duration: 900,
      easing: 'cubic-bezier(0.3, 0, 0.2, 1)',
    })
  }, [level])

  const drift = (name: 'back' | 'front', wave: Wave) => ({
    className: still ? undefined : `wave ${name}`,
    style: { '--wave': `${-wave.length}px` } as CSSProperties,
  })
  const line = (wave: Wave) => (
    <>
      <path className="water-glow" d={waveLine(wave, width)} />
      <path className="water-shine" d={waveLine(wave, width)} />
    </>
  )
  return (
    <g transform={`translate(0 ${level})`}>
      <g ref={moving}>
        {cut && (
          <clipPath id={clip}>
            <path {...drift('front', front)} d={waveBody(front, width, depth)} />
          </clipPath>
        )}
        <g {...drift('back', back)}>
          <path className="water back" d={waveBody(back, width, depth)} />
        </g>
        <g {...drift('front', front)}>
          <path className="water" d={waveBody(front, width, depth)} />
        </g>
        {children && (
          <g clipPath={cut ? `url(#${clip})` : undefined}>
            <g transform={`translate(0 ${-level})`}>{children}</g>
          </g>
        )}
        <g opacity={shine} transform={`translate(0 ${INSET})`}>
          <g {...drift('back', back)}>{line(back)}</g>
          <g {...drift('front', front)}>{line(front)}</g>
        </g>
      </g>
    </g>
  )
}
