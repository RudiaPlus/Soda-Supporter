import { Lock, LockOpen } from 'lucide-react'
import { useState } from 'react'
import { matchesName, needsSearch } from '../../../core/search.ts'
import type { ApiEvent } from '../../api-types.ts'
import { api } from '../api.ts'
import { AssignSheet, type Draggable, useDragAssign, zoneClass } from '../drag-assign.tsx'
import { useT } from '../i18n.ts'
import { SearchField, Slide, useConfirm } from '../ui/index.ts'
import { usePending } from '../use-pending.ts'
import { applyTeamChanges, type TeamChange } from './pending-changes.ts'
import {
  type Assign,
  type Change,
  PersonChip,
  type Picked,
  PutHere,
  TeamCard,
  zoneOf,
} from './TeamCard.tsx'
import { AddTeam } from './TeamForm.tsx'

function useAssign(event: ApiEvent, move: (change: TeamChange) => void): Assign {
  const targetOf = (zone: string) => (zone === 'pool' ? null : Number(zone))
  const drag = useDragAssign<Picked & Draggable>({
    // 満員のチームにも入れられる。運営は事情を分かったうえで定員を超えることがあるため（Discord と同じ）
    accepts: (_, zone) => zone === 'pool' || event.teams.some((team) => String(team.id) === zone),
    onMove: (person, zone) => move({ userId: person.userId, teamId: targetOf(zone) }),
  })
  const item = (person: Picked) => ({ ...person, key: person.userId, from: zoneOf(person.teamId) })
  return {
    picked: drag.picked,
    accepts: (target) => drag.accepts(zoneOf(target)),
    pick: (person) => drag.pick(item(person)),
    dragStart: (person) => drag.dragStart(item(person)),
    dragEnd: drag.dragEnd,
    zone: (target) => drag.zone(zoneOf(target)),
    move: (target) => drag.move(zoneOf(target)),
    drag,
    setLeader: (userId, teamId, leader) => move({ userId, teamId, leader }),
  }
}

/** チームが決まっていない人。ここからチームへドラッグする。チームから戻すときもここへ */
function Pool({ event, assign, query }: { event: ApiEvent; assign: Assign; query: string }) {
  const t = useT()
  const participants = event.participants ?? []
  const waiting = participants.filter((p) => p.teamId === null)
  const shown = waiting.filter((p) => matchesName(query, p.name))
  return (
    <section className={zoneClass('pool', assign.drag, 'pool')} {...assign.zone(null)}>
      <div className="section-head">
        <h3>{t('web:events.waiting')}</h3>
        {participants.length > 0 && (
          <span className={waiting.length > 0 ? 'badge soon' : 'badge'}>
            {t('web:events.members', { count: waiting.length })}
          </span>
        )}
      </div>
      {participants.length === 0 ? (
        <p className="note">{t('web:events.noParticipants')}</p>
      ) : waiting.length === 0 ? null : shown.length === 0 ? (
        <p className="note search-empty">{t('web:search.noPeople', { query: query.trim() })}</p>
      ) : (
        <Slide order={shown.map((person) => person.userId).join()} rows=".person">
          <ul className="people">
            {shown.map((person) => (
              <PersonChip
                key={person.userId}
                person={{ userId: person.userId, name: person.name, teamId: null }}
                leader={false}
                assign={assign}
              />
            ))}
          </ul>
        </Slide>
      )}
      <PutHere assign={assign} team={null} />
    </section>
  )
}

/**
 * チームを確定する。参加者の動きを止める重い操作なので、スイッチではなく確認つきのボタンにする
 * 割り振りを終えてから押すものなので、チームの見出しの右に置く
 * 確定すると、同じ形のまま色と鍵が変わって「確定済み」になる。もう一度押すと解除する
 * 解除は軽い操作なので確認しない
 */
function LockFormation({
  event,
  busy,
  change,
  guildId,
}: {
  event: ApiEvent
  busy: boolean
  change: Change
  guildId: string
}) {
  const t = useT()
  const ask = useConfirm()
  const set = (formationLocked: boolean) =>
    void change(() => api.updateEvent(guildId, event.id, { formationLocked }))
  const locked = event.formationLocked
  const Icon = locked ? Lock : LockOpen
  return (
    <button
      type="button"
      className={locked ? 'button small section-action on' : 'button small section-action'}
      aria-pressed={locked}
      disabled={busy}
      onClick={async () => {
        if (locked) return set(false)
        const ok = await ask({
          title: t('web:events.lockConfirm'),
          detail: t('web:events.lockConfirmDetail'),
          action: t('web:confirm.lock'),
        })
        if (ok) set(true)
      }}
    >
      <Icon size={14} aria-hidden="true" />
      {t(locked ? 'web:events.locked' : 'web:events.lock')}
    </button>
  )
}

/** 中身のページの「チーム」。運営は参加者をチームに分け、ほかの人はチームを見る */
export function TeamsView({
  guildId,
  event: saved,
  busy,
  narrow,
  change,
}: {
  guildId: string
  event: ApiEvent
  busy: boolean
  /** チームの欄が下に回る幅か。押して選んだら、入れる先を Sheet で出す */
  narrow: boolean
  change: Change
}) {
  const t = useT()
  const [query, setQuery] = useState('')
  // 入れた先はすぐに映し、Discord への反映は裏で待つ
  const { pending, send } = usePending<TeamChange>()
  const event = applyTeamChanges(saved, pending)
  const assign = useAssign(event, (move) => {
    const { userId, ...input } = move
    void send(move, () => change(() => api.assign(guildId, event.id, userId, input)))
  })
  const manage = event.canManage && event.status === 'active'
  // チーム名が当たればチームの全員を、当たらなければ当たった人だけを出す
  // 「ソーダ はる」のように、チーム名と人の名前を続けて打っても絞れるようにする
  // 人を選んでいる（ドラッグしている）あいだは全チームを出す。名前で探した人を入れる先が消えないように
  const shownTeams = event.teams.flatMap((team) => {
    if (assign.picked || matchesName(query, team.name)) return [{ team, members: team.members }]
    const members = team.members.filter((member) => matchesName(query, team.name, member.name))
    return members.length > 0 ? [{ team, members }] : []
  })
  return (
    <div>
      {manage && needsSearch(event.participants?.length ?? 0, event.teams.length) && (
        <SearchField
          className="assign-search"
          value={query}
          onChange={setQuery}
          label={t('web:search.nameOrTeam')}
        />
      )}
      {manage ? (
        <div className="assign">
          <Pool event={event} assign={assign} query={query} />
          <section className="event-section">
            <div className="section-head">
              <h3>{t('web:events.teams')}</h3>
              <LockFormation event={event} busy={busy} change={change} guildId={guildId} />
            </div>
            <AddTeam
              guildId={guildId}
              event={event}
              onAdd={(input) => change(() => api.createTeam(guildId, event.id, input))}
            />
            {event.teams.length === 0 ? (
              <p className="note">{t('web:events.noTeams')}</p>
            ) : shownTeams.length === 0 ? (
              <p className="note search-empty">
                {t('web:search.noTeamMatch', { query: query.trim() })}
              </p>
            ) : (
              <Slide order={shownTeams.map(({ team }) => team.id).join()} rows=".team-card">
                <ul className="team-grid">
                  {shownTeams.map(({ team, members }) => (
                    <TeamCard
                      key={team.id}
                      team={team}
                      event={event}
                      manage
                      change={change}
                      guildId={guildId}
                      assign={assign}
                      members={members}
                    />
                  ))}
                </ul>
              </Slide>
            )}
          </section>
          {narrow && (
            <AssignSheet
              assign={assign.drag}
              picked={assign.picked?.name}
              question={t('web:events.sheetQuestion')}
              options={[
                ...event.teams.map((team) => ({
                  zone: String(team.id),
                  label: team.name,
                  detail:
                    team.effectiveCapacity === null
                      ? t('web:events.sheetCount', { count: team.members.length })
                      : t('web:events.sheetCapacity', {
                          count: team.members.length,
                          capacity: team.effectiveCapacity,
                        }),
                })),
                { zone: 'pool', label: t('web:events.waiting'), fixed: true },
              ]}
              {...(needsSearch(0, event.teams.length) ? { search: t('web:search.team') } : {})}
            />
          )}
        </div>
      ) : (
        <section className="event-section">
          <div className="section-head">
            <h3>{t('web:events.teams')}</h3>
          </div>
          {event.teams.length === 0 ? (
            <p className="note">{t('web:events.noTeams')}</p>
          ) : (
            <ul className="team-grid">
              {event.teams.map((team) => (
                <TeamCard
                  key={team.id}
                  team={team}
                  event={event}
                  manage={false}
                  change={change}
                  guildId={guildId}
                />
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
