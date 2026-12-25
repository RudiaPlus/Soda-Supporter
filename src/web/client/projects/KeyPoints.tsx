import { ExternalLink } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ApiKeyPoint, ApiProject } from '../../api-types.ts'
import { api } from '../api.ts'
import { formatDateTime } from '../format.ts'
import { useT } from '../i18n.ts'
import { FoldRows, Reveal } from '../ui/index.ts'

/**
 * プロジェクトのチャンネルの要点。新しい順に数件と「すべて見る」
 * 追加と削除は Discord（右クリックと /要点）だけ。どの発言かを選ぶのは Discord の上でしかできないため
 */
export function KeyPoints({ guildId, project }: { guildId: string; project: ApiProject }) {
  const t = useT()
  const [all, setAll] = useState<ApiKeyPoint[] | null>(null)
  const [failed, setFailed] = useState(false)
  const root = useRef<HTMLElement>(null)
  const summary = project.keyPoints
  if (!summary || summary.total === 0) return null
  const rows = all ?? summary.latest
  const headingId = `key-points-${project.id}`
  return (
    <section className="key-points" ref={root} aria-labelledby={headingId}>
      <h3 id={headingId} className="key-points-head">
        {t('web:projects.keyPoints')}
        <span className="task-count">{t('web:tasks.count', { count: summary.total })}</span>
      </h3>
      <FoldRows
        className="key-point-list"
        rowClassName="key-point"
        items={rows}
        keyOf={(point) => point.id}
      >
        {(point) => (
          <>
            <a href={point.messageUrl} target="_blank" rel="noreferrer">
              {point.note}
              <ExternalLink size={13} aria-hidden="true" />
            </a>
            <span className="when">{formatDateTime(t, point.createdAt)}</span>
          </>
        )}
      </FoldRows>
      <Reveal open={!all && summary.total > summary.latest.length}>
        <button
          type="button"
          className="button quiet small"
          onClick={() =>
            void api
              .keyPoints(guildId, project.id)
              .then((body) => {
                setAll(body.keyPoints)
                setFailed(false)
                // 「すべて見る」は押すと消えるので、増えた最初の要点へフォーカスを移して続きから読めるようにする
                requestAnimationFrame(() =>
                  root.current
                    ?.querySelectorAll<HTMLElement>('.key-point a')
                    [summary.latest.length]?.focus(),
                )
              })
              .catch(() => setFailed(true))
          }
        >
          {t('web:projects.keyPointsAll', { count: summary.total })}
        </button>
      </Reveal>
      {failed && (
        <p className="status error" role="alert">
          {t('web:projects.keyPointsFailed')}
        </p>
      )}
    </section>
  )
}
