import { type CSSProperties, useId } from 'react'
import type { ApiDeadline } from '../api-types.ts'
import { bubbleLayout, isSpilled, liquidTop } from './gauge.ts'
import { useT } from './i18n.ts'
import { pauseOffscreen } from './pause-offscreen.ts'
import { InfoPopover } from './ui/index.ts'
import { Water } from './Water.tsx'

/*
 * 炭酸ゲージ。ソーダのグラスで、残り時間を水位、炭酸の元気さを泡の数で見せる
 * - 締め切りが近づくと水位が下がり、泡が減っていく
 * - 最後の24時間で残りが1割を切ると、グラスが倒れてこぼれる。色を変えずに「もう危ない」と伝えるため
 *   ソーダの色はソーダそのものなので、急ぎを色で表すと別の飲み物に見えてしまう
 */

// 立っているグラス（viewBox 0 0 44 64）。内側（塗りと切り抜き用）は閉じた形、縁は口を開けた形にする
const STANDING_INSIDE = 'M4 4 L8.6 55.5 Q9 60 13.5 60 L30.5 60 Q35 60 35.4 55.5 L40 4 Z'
const STANDING_EDGE = 'M4 4 L8.6 55.5 Q9 60 13.5 60 L30.5 60 Q35 60 35.4 55.5 L40 4'

// 倒れたグラス（viewBox 0 0 80 56）。底が左、口が右。口が少し下がっているので、中身が口へ流れる
const FALLEN_INSIDE = 'M62 8 L10.5 12.4 Q6 12.8 6 17.3 L6 34.7 Q6 39.2 10.5 39.6 L62 44 Z'
const FALLEN_EDGE = 'M62 8 L10.5 12.4 Q6 12.8 6 17.3 L6 34.7 Q6 39.2 10.5 39.6 L62 44'
// 口からあふれて、床に広がった水たまり。口の中から始めて、グラスの内側の白で隠れる部分とつなげる
const PUDDLE =
  'M56 37.5 L62 37.5 Q67 38.2 68 42 Q69 45.4 74 46.6 Q80 47.8 78.5 50 Q75 52.2 62 52.2 Q50 52 51.5 49.4 Q53.5 47.2 58 46.6 L56 46 Z'
// 中に残ったソーダの水面。下側の壁にたまり、口のほうが深い
const FALLEN_SURFACE = 37.5

// 水面の2つの波（奥と手前）。残りの量を読み違えないよう、高さは水位の数％ぶんまでにする
const WAVES = [
  { length: 38, height: 2 },
  { length: 25, height: 1.4 },
] as const

// 切り抜きの id はページの中で重ならないようにする。useId の記号は url(#…) で使えないので取り除く
function useSvgId(): string {
  return `glass${useId().replace(/[^a-zA-Z0-9]/g, '')}`
}

function StandingGlass({ percent, bubbles }: { percent: number; bubbles: number }) {
  const id = useSvgId()
  const top = liquidTop(percent)
  return (
    <svg ref={pauseOffscreen} viewBox="0 0 44 64" width="52" height="76" aria-hidden="true">
      <defs>
        <clipPath id={`${id}-inside`}>
          <path d={STANDING_INSIDE} />
        </clipPath>
      </defs>
      <path className="glass-inside" d={STANDING_INSIDE} />
      <g clipPath={`url(#${id}-inside)`}>
        {percent > 0 && (
          <Water level={top} width={44} depth={60} waves={WAVES}>
            {bubbleLayout(bubbles, top).map((bubble) => (
              <circle
                key={bubble.cx}
                className="glass-bubble"
                cx={bubble.cx}
                cy={bubble.cy}
                r={bubble.r}
                // 負の遅れにして、開いたときにはもう泡が上っている途中にする
                style={
                  {
                    '--rise': `${bubble.rise}px`,
                    animationDelay: `-${bubble.delay}s`,
                  } as CSSProperties
                }
              />
            ))}
          </Water>
        )}
      </g>
      <path className="glass-edge" d={STANDING_EDGE} />
    </svg>
  )
}

function FallenGlass() {
  const id = useSvgId()
  return (
    <svg ref={pauseOffscreen} viewBox="0 0 80 56" width="94" height="66" aria-hidden="true">
      <defs>
        <clipPath id={`${id}-inside`}>
          <path d={FALLEN_INSIDE} />
        </clipPath>
      </defs>
      {/* 水たまりは、グラスが倒れきってから広がる */}
      <g className="spill">
        <path className="glass-liquid" d={PUDDLE} />
        <circle className="glass-liquid" cx="71" cy="42.6" r="1.3" />
        <circle className="glass-liquid" cx="75.5" cy="44.4" r="0.9" />
        <circle className="glass-bubble still" cx="66" cy="49" r="1" />
      </g>
      <g className="fall">
        <path className="glass-inside" d={FALLEN_INSIDE} />
        {/* 中に少しだけ残ったソーダ。下側の壁にたまる。量が少なく、波にすると水に見えないので平らにする */}
        <g clipPath={`url(#${id}-inside)`}>
          <rect className="water" x="0" y={FALLEN_SURFACE} width="80" height="20" />
          <path className="water-shine" d={`M0 ${FALLEN_SURFACE + 1.2} H80`} />
        </g>
        <path className="glass-edge" d={FALLEN_EDGE} />
      </g>
      {/* 口のふちから、しずくが落ち続ける */}
      <circle className="glass-liquid drip" cx="63" cy="45" r="1.1" />
    </svg>
  )
}

export function SodaGlass({
  deadline,
}: {
  deadline: Pick<ApiDeadline, 'urgency' | 'percent' | 'bubbles'>
}) {
  const t = useT()
  const spilled = isSpilled(deadline.percent, deadline.urgency)
  // 押すとグラスの意味が開く。title ではスマホで読めなかった
  return (
    <InfoPopover
      className={`glass${spilled ? ' spilled' : ''}`}
      label={t('web:glass.aria', { percent: deadline.percent })}
      trigger={
        <>
          {spilled ? (
            <FallenGlass />
          ) : (
            <StandingGlass percent={deadline.percent} bubbles={deadline.bubbles} />
          )}
          <span className="glass-text" aria-hidden="true">
            {t('web:glass.text', { percent: deadline.percent })}
          </span>
        </>
      }
    >
      {t('web:glass.title')}
    </InfoPopover>
  )
}
