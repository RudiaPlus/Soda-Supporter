import { Check, ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { matchesName, needsSearch } from '../../../core/search.ts'
import type { ApiTaskPlaces } from '../../api-types.ts'
import { useT } from '../i18n.ts'
import { resolveTeam, type TeamChoice } from '../place.ts'
import { SearchField, Sheet } from '../ui/index.ts'
import { TaskBoard } from './TaskBoard.tsx'
import { Overview } from './TaskOverview.tsx'

/**
 * 中身のページの「タスク」（docs/features/tasks.md）
 * ふつうのプロジェクトは1つだけ。イベントの参加者は自分のチームだけで、切り替えるのは運営だけ
 */
export function TasksView({
  guildId,
  projectId,
  isEvent,
  places,
  team,
  narrow,
  onTeam,
  onChanged,
}: {
  guildId: string
  projectId: number
  isEvent: boolean
  places: ApiTaskPlaces | null
  team: TeamChoice | null
  narrow: boolean
  onTeam: (team: TeamChoice) => void
  onChanged: () => void
}) {
  const t = useT()
  const [picking, setPicking] = useState(false)
  const [query, setQuery] = useState('')
  // 見出しの行の右端。「ヘルプを依頼」を、下のボードからここへ置く
  const [actions, setActions] = useState<HTMLElement | null>(null)
  if (!isEvent) {
    return (
      <TaskBoard
        guildId={guildId}
        projectId={projectId}
        teamId={null}
        narrow={narrow}
        onChanged={onChanged}
      />
    )
  }
  const current = places && resolveTeam(places, team)
  if (!places || current === null) return <p className="note">{t('web:tasks.noTeamYet')}</p>

  const choices: { key: TeamChoice; label: string }[] = [
    ...(places.canOverview
      ? [
          { key: 'all' as const, label: t('web:tasks.allTeams') },
          { key: 'organizers' as const, label: t('web:tasks.organizers') },
        ]
      : []),
    ...places.teams.map((row) => ({ key: row.id, label: row.name })),
  ]
  const label = choices.find((choice) => choice.key === current)?.label
  const shown = choices.filter((choice) => matchesName(query, choice.label))
  const close = () => {
    setPicking(false)
    setQuery('')
  }
  return (
    <div className="task-view">
      <div className={choices.length > 1 ? 'task-place switchable' : 'task-place'}>
        {choices.length > 1 ? (
          <button type="button" className="place-button" onClick={() => setPicking(true)}>
            <span className="place-name">{label}</span>
            <ChevronDown size={18} aria-hidden="true" className="place-open" />
          </button>
        ) : (
          <h3 className="place-title">
            <span className="place-name">{label}</span>
          </h3>
        )}
        <div className="task-place-actions" ref={setActions} />
      </div>
      <Sheet
        open={picking}
        plain
        head={t('web:tasks.placeQuestion')}
        label={t('web:tasks.placeQuestion')}
        onClose={close}
      >
        {needsSearch(0, choices.length) && (
          <SearchField
            className="sheet-search"
            value={query}
            onChange={setQuery}
            label={t('web:search.team')}
          />
        )}
        {shown.length === 0 && (
          <p className="note search-empty">{t('web:search.noMatch', { query: query.trim() })}</p>
        )}
        <ul className="sheet-options">
          {shown.map((choice) => (
            <li key={choice.key}>
              <button
                type="button"
                className={choice.key === current ? 'sheet-option current' : 'sheet-option'}
                aria-current={choice.key === current ? 'true' : undefined}
                onClick={() => {
                  onTeam(choice.key)
                  close()
                }}
              >
                <span className="sheet-option-label">{choice.label}</span>
                {choice.key === current && <Check size={16} aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
      {current === 'all' ? (
        <Overview guildId={guildId} projectId={projectId} />
      ) : (
        <TaskBoard
          key={current}
          guildId={guildId}
          projectId={projectId}
          teamId={current === 'organizers' ? null : current}
          narrow={narrow}
          actions={actions}
          onChanged={onChanged}
        />
      )}
    </div>
  )
}
