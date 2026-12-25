import { useState } from 'react'
import type { ApiTaskBoard } from '../api-types.ts'
import { useT } from './i18n.ts'
import { Fold } from './ui/index.ts'
import { useWidth } from './use-width.ts'

// 未完了のタスクの推移。1本の折れ線で、締め切りの日に縦の印を置く（docs/features/tasks.md）
// 部品（グラフのライブラリ）は使わず SVG を手で描く。線が1本と印だけなので、入れるほどの重さが無いため
// 数は src/core/tasks.ts の remainingByDay がサーバーで日ごとに出したものをそのまま使う

const HEIGHT = 180
const PAD = { top: 28, right: 56, bottom: 26, left: 32 }
const DAY_MS = 24 * 60 * 60 * 1000

type Point = { day: string; remaining: number }

const dayTime = (day: string) => Date.parse(`${day}T00:00:00Z`)

/** 目盛りの数。0 から最大までを3〜4本の整数で */
function yTicks(max: number): number[] {
  const step = Math.max(1, Math.ceil(max / 4))
  const ticks: number[] = []
  for (let v = 0; v <= max; v += step) ticks.push(v)
  if ((ticks.at(-1) ?? 0) < max) ticks.push((ticks.at(-1) ?? 0) + step)
  return ticks
}

export function TaskChart({ board, now }: { board: ApiTaskBoard; now: Date }) {
  const t = useT()
  const { ref, width } = useWidth()
  const [hover, setHover] = useState<number | null>(null)
  const points: Point[] = board.remaining
  const lang = document.documentElement.lang || 'ja'
  const short = new Intl.DateTimeFormat(lang, { month: 'numeric', day: 'numeric', timeZone: 'UTC' })
  const long = new Intl.DateTimeFormat(lang, {
    month: 'long',
    day: 'numeric',
    weekday: 'short',
    timeZone: 'UTC',
  })
  const label = (day: string) => short.format(dayTime(day))

  // 1日分だけでは線にならないので、2日分たまるまではカードごと出さない
  if (points.length < 2) return null

  // 横は最初の日から今日まで。次の締め切りがその先にあれば、そこまで空けて「あと何日あるか」も見せる
  const first = dayTime(points[0]?.day ?? '')
  const last = dayTime(points.at(-1)?.day ?? '')
  const next = board.deadlines
    .filter((d) => d.status === 'open' && Date.parse(d.dueAt) >= now.getTime())
    .map((d) => Date.parse(d.dueAt))
    .sort((a, b) => a - b)[0]
  // 点が1つ（作った当日）でも線の場所が分かるよう、前後に1日ずつ空ける
  const start = points.length === 1 ? first - DAY_MS : first
  const end = Math.max(last + (points.length === 1 ? DAY_MS : 0), next ?? 0)
  const max = Math.max(1, ...points.map((p) => p.remaining))
  const ticks = yTicks(max)
  const top = ticks.at(-1) ?? max
  const plotW = Math.max(1, width - PAD.left - PAD.right)
  const plotH = HEIGHT - PAD.top - PAD.bottom
  const x = (time: number) => PAD.left + ((time - start) / Math.max(1, end - start)) * plotW
  const y = (value: number) => PAD.top + plotH - (value / top) * plotH
  const path = points
    .map(
      (p, i) =>
        `${i === 0 ? 'M' : 'L'}${x(dayTime(p.day)).toFixed(1)},${y(p.remaining).toFixed(1)}`,
    )
    .join(' ')

  // 締め切りの印。範囲の中のものだけ。名前が重なるほど近いときは、名前を出さずに印だけにする
  let lastLabelX = Number.NEGATIVE_INFINITY
  const marks = board.deadlines
    .map((d) => ({ d, at: Date.parse(d.dueAt) }))
    .filter(({ at }) => at >= start && at <= end + DAY_MS)
    .sort((a, b) => a.at - b.at)
    .map(({ d, at }) => {
      const px = Math.min(x(at), PAD.left + plotW)
      const showLabel = px - lastLabelX > 72
      if (showLabel) lastLabelX = px
      return { d, px, showLabel }
    })

  // 横の目盛り。5つくらいに間引く
  const xTickCount = Math.min(points.length, Math.max(2, Math.floor(plotW / 90)))
  const xTickDays = [
    ...new Set(
      Array.from({ length: xTickCount }, (_, i) =>
        Math.round((i * (points.length - 1)) / Math.max(1, xTickCount - 1)),
      ),
    ),
  ].map((i) => points[i]?.day ?? '')

  const end_ = points.at(-1)
  const hovered = hover === null ? null : points[hover]

  return (
    <section className="task-chart">
      <h3>{t('web:tasks.chart')}</h3>
      <div className="chart-box" ref={ref}>
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={t('web:tasks.chart')}
            onPointerLeave={() => setHover(null)}
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              const px = e.clientX - box.left
              // いちばん近い日を選ぶ。点の上でなくても読めるよう、当たりは広く取る
              let best = 0
              let bestDist = Number.POSITIVE_INFINITY
              for (const [i, p] of points.entries()) {
                const dist = Math.abs(x(dayTime(p.day)) - px)
                if (dist < bestDist) {
                  best = i
                  bestDist = dist
                }
              }
              setHover(best)
            }}
          >
            {ticks.map((v) => (
              <g key={v}>
                <line
                  className="chart-grid"
                  x1={PAD.left}
                  x2={PAD.left + plotW}
                  y1={y(v)}
                  y2={y(v)}
                />
                <text className="chart-tick" x={PAD.left - 6} y={y(v) + 4} textAnchor="end">
                  {v}
                </text>
              </g>
            ))}
            {xTickDays.map((day) => (
              <text
                key={day}
                className="chart-tick"
                x={x(dayTime(day))}
                y={HEIGHT - 6}
                textAnchor="middle"
              >
                {label(day)}
              </text>
            ))}
            {marks.map(({ d, px, showLabel }) => (
              <g key={d.id} className="chart-deadline">
                <title>{t('web:tasks.chartDeadline', { title: d.title })}</title>
                <line x1={px} x2={px} y1={PAD.top - 6} y2={PAD.top + plotH} />
                {showLabel && (
                  <text x={px} y={PAD.top - 12} textAnchor="middle">
                    {d.title.length > 8 ? `${d.title.slice(0, 7)}…` : d.title}
                  </text>
                )}
              </g>
            ))}
            <path className="chart-line" d={path} />
            {end_ && (
              <>
                <circle
                  className="chart-dot"
                  cx={x(dayTime(end_.day))}
                  cy={y(end_.remaining)}
                  r={4}
                />
                <text
                  className="chart-value"
                  x={x(dayTime(end_.day)) + 8}
                  y={y(end_.remaining) + 4}
                >
                  {t('web:tasks.count', { count: end_.remaining })}
                </text>
              </>
            )}
            {hovered && (
              <g className="chart-hover">
                <line
                  x1={x(dayTime(hovered.day))}
                  x2={x(dayTime(hovered.day))}
                  y1={PAD.top}
                  y2={PAD.top + plotH}
                />
                <circle cx={x(dayTime(hovered.day))} cy={y(hovered.remaining)} r={4} />
              </g>
            )}
          </svg>
        )}
        {hovered && (
          <div
            className="chart-tooltip"
            style={{
              left: Math.min(Math.max(x(dayTime(hovered.day)), 70), width - 70),
              top: Math.max(0, y(hovered.remaining) - 44),
            }}
          >
            {t('web:tasks.chartPoint', {
              day: long.format(dayTime(hovered.day)),
              count: hovered.remaining,
            })}
          </div>
        )}
      </div>
      <Fold className="chart-table" label={t('web:tasks.chartTable')}>
        <div className="table-scroll">
          <table className="overview-table">
            <thead>
              <tr>
                <th scope="col">{t('web:tasks.day')}</th>
                <th scope="col" className="num">
                  {t('web:tasks.remaining')}
                </th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.day}>
                  <td>{long.format(dayTime(p.day))}</td>
                  <td className="num">{p.remaining}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Fold>
    </section>
  )
}
