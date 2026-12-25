import { type CSSProperties, useId } from 'react'
import { pauseOffscreen } from './pause-offscreen.ts'
import { fillLevel, RING_LENGTH, ringOffset, swell, tomatoBubbles } from './pomodoro-gauge.ts'
import { RING, TOMATO_BODY, TOMATO_CALYX, TOMATO_STEM, TOMATO_VIEWBOX } from './tomato-shape.ts'
import { Water } from './Water.tsx'

// 水面の2つの波（奥と手前）
const WAVES = [
  { length: 62, height: 3.4 },
  { length: 41, height: 2.2 },
] as const

/*
 * 青いトマトのタイマー
 * - 周りの輪: 区切りの残り時間（作業も休憩も同じ向きに減る）
 * - 実の塗り: 作業中は輪と一緒に減り、休憩中は下から満ちていく
 * - 泡: 塗りの中を上る。休憩中はゆっくり、一時停止中はその場で止まる
 * - 水面: 2つの波が揺れる。一時停止中は泡と一緒に止まる
 */

export type TomatoStatus = 'running' | 'paused' | 'stopped'

export function Tomato({
  phase,
  status,
  remainingMs,
  totalMs,
  still = false,
}: {
  phase: 'work' | 'break'
  status: TomatoStatus
  remainingMs: number
  totalMs: number
  /** 泡を出さず、水面も揺らさない。小さく出すところでは見えず、画面の端で動き続けると気が散るため */
  still?: boolean
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const bodyClip = `tomato-body${id}`
  const level = fillLevel(phase, remainingMs, totalMs)
  const rough = swell(level)
  const motion = status === 'running' ? (phase === 'work' ? 'work' : 'rest') : 'paused'
  return (
    <svg
      ref={pauseOffscreen}
      className={`tomato ${motion}`}
      viewBox={`0 0 ${TOMATO_VIEWBOX} ${TOMATO_VIEWBOX}`}
      width="220"
      height="220"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={bodyClip}>
          <path d={TOMATO_BODY} />
        </clipPath>
      </defs>
      <circle className="tomato-track" cx={RING.cx} cy={RING.cy} r={RING.r} />
      <circle
        className="tomato-ring"
        cx={RING.cx}
        cy={RING.cy}
        r={RING.r}
        strokeDasharray={RING_LENGTH}
        strokeDashoffset={ringOffset(remainingMs, totalMs)}
        // 12時の位置から時計回りに残りを描く。時間が減ると、輪の先が12時へ戻っていく
        transform={`rotate(-90 ${RING.cx} ${RING.cy})`}
      />
      <path className="tomato-empty" d={TOMATO_BODY} />
      <g clipPath={`url(#${bodyClip})`}>
        <Water
          level={level}
          width={TOMATO_VIEWBOX}
          depth={TOMATO_VIEWBOX / 2 + 2}
          waves={[
            { ...WAVES[0], height: WAVES[0].height * rough },
            { ...WAVES[1], height: WAVES[1].height * rough },
          ]}
          shine={rough}
          still={still}
          cut
        >
          {(still ? [] : tomatoBubbles()).map((bubble) => (
            <circle
              key={bubble.cx}
              className="tomato-bubble"
              cx={bubble.cx}
              cy={bubble.cy}
              r={bubble.r}
              style={
                {
                  '--rise': `${bubble.rise}px`,
                  animationDelay: `-${bubble.delay}s`,
                } as CSSProperties
              }
            />
          ))}
        </Water>
      </g>
      <path className="tomato-outline" d={TOMATO_BODY} />
      <path className="tomato-stem" d={TOMATO_STEM} />
      <path className="tomato-calyx" d={TOMATO_CALYX} />
    </svg>
  )
}
