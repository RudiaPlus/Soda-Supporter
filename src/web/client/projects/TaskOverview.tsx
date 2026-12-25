import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ApiTaskOverview } from '../../api-types.ts'
import { api } from '../api.ts'
import { useT } from '../i18n.ts'
import { Loading } from '../ui/index.ts'
import { ReviewBadge } from './TaskSubmission.tsx'

export function Overview({ guildId, projectId }: { guildId: string; projectId: number }) {
  const t = useT()
  const [overview, setOverview] = useState<ApiTaskOverview | null>(null)
  const [failed, setFailed] = useState(false)
  const [now] = useState(() => new Date())
  useEffect(() => {
    api
      .taskOverview(guildId, projectId)
      .then(setOverview)
      .catch(() => setFailed(true))
  }, [guildId, projectId])
  if (failed) return <p className="status error">{t('web:tasks.loadFailed')}</p>
  if (!overview) return <Loading rows={6} />
  if (overview.teams.length === 0) return <p className="note">{t('web:tasks.noTeams')}</p>
  return (
    <section>
      <h2>{t('web:tasks.overview')}</h2>
      <div className="table-scroll">
        <table className="overview-table">
          <thead>
            <tr>
              <th scope="col">{t('web:tasks.team')}</th>
              <th scope="col" className="num">
                {t('web:tasks.open')}
              </th>
              <th scope="col" className="num">
                {t('web:tasks.done')}
              </th>
              {overview.deadlines.map((deadline) => (
                <th key={deadline.id} scope="col">
                  {deadline.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {overview.teams.map((team) => (
              <tr key={team.id}>
                <th scope="row">
                  {team.name}
                  {team.help > 0 && (
                    <span className="badge soon overview-help">
                      {t('web:tasks.help.count', { count: team.help })}
                    </span>
                  )}
                </th>
                <td className="num">{team.open}</td>
                <td className="num">{team.done}</td>
                {team.submissions.map((submission, index) => (
                  <td key={overview.deadlines[index]?.id ?? index}>
                    {submission ? (
                      <span className="overview-submission">
                        <a href={submission.url} target="_blank" rel="noreferrer noopener">
                          <Check size={14} aria-hidden="true" />
                          {t('web:tasks.submission')}
                        </a>
                        {submission.late && (
                          <span className="badge soon">{t('web:tasks.late')}</span>
                        )}
                        <ReviewBadge status={submission.review.status} />
                      </span>
                    ) : new Date(overview.deadlines[index]?.dueAt ?? 0).getTime() <
                      now.getTime() ? (
                      // 締め切りを過ぎて出していないものだけを目立たせる。まだ先のものは空けておく
                      <span className="badge overdue">{t('web:tasks.missing')}</span>
                    ) : (
                      <span className="note">
                        <span aria-hidden="true">—</span>
                        <span className="visually-hidden">{t('web:tasks.notYet')}</span>
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
