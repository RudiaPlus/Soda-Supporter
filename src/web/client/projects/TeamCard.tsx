import { Crown, GripVertical, Loader, TriangleAlert } from 'lucide-react'
import { type DragEvent, type FormEvent, useRef, useState } from 'react'
import { CREATE_ALL, usesExisting } from '../../../core/team-places.ts'
import type { T } from '../../../i18n/index.ts'
import type { ApiEvent, ApiTeam, TeamInput } from '../../api-types.ts'
import { api } from '../api.ts'
import { type DragAssign, type Draggable, DropCue, startDrag, zoneClass } from '../drag-assign.tsx'
import { useT } from '../i18n.ts'
import { Menu, PanelHead, useFirstField } from '../manage.tsx'
import { Reveal, Tooltip, useConfirm } from '../ui/index.ts'
import { inputOf, type TeamDraft, TeamFields } from './TeamForm.tsx'

function membersText(t: T, team: ApiTeam) {
  return team.effectiveCapacity === null
    ? t('web:events.members', { count: team.members.length })
    : t('web:events.membersOf', { count: team.members.length, capacity: team.effectiveCapacity })
}

/** 消す・終了するときの確認の文。既存のものを使っているチームがあれば、それは変わらないことを足す */
export const withKept = (t: T, detail: string, teams: readonly ApiTeam[]) =>
  teams.some((team) => team.places && usesExisting(team.places))
    ? `${detail}${t('web:places.kept')}`
    : detail

export type Change = (run: () => Promise<ApiEvent>) => Promise<boolean>

function TeamEditor({
  guildId,
  team,
  event,
  onSave,
  onCancel,
}: {
  guildId: string
  team: ApiTeam
  event: ApiEvent
  onSave: (input: TeamInput) => void
  onCancel: () => void
}) {
  const t = useT()
  const firstField = useFirstField()
  const ask = useConfirm()
  const saved = team.places ?? CREATE_ALL
  const [draft, setDraft] = useState<TeamDraft>({
    name: team.name,
    capacity: team.capacity === null ? '' : String(team.capacity),
    places: saved,
  })
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    // Bot が作ったものから替えると、前のロールが消えて元に戻せない
    const retires = (['role', 'text', 'voice'] as const).some(
      (key) => saved[key] === 'create' && draft.places[key] !== 'create',
    )
    if (retires) {
      const ok = await ask({
        title: t('web:places.confirmChange', { team: team.name }),
        detail: t('web:places.confirmChangeDetail'),
        action: t('web:places.change'),
      })
      if (!ok) return
    }
    onSave({
      ...inputOf(draft, saved),
      // うまく反映できていないチームは、同じものでも送り、もう一度試す
      ...(event.canEditRole && team.sync === 'error' ? { places: draft.places } : {}),
    })
  }
  return (
    <form className="team-form" onSubmit={(e) => void submit(e)}>
      <PanelHead title={t('web:manage.edit')} onClose={onCancel} />
      <TeamFields
        guildId={guildId}
        event={event}
        teamId={team.id}
        saved={saved}
        draft={draft}
        onChange={setDraft}
        nameRef={firstField}
      />
      <div className="team-form-actions">
        <button type="submit" className="button primary">
          {t('web:events.save')}
        </button>
      </div>
    </form>
  )
}

const isFull = (team: ApiTeam) =>
  team.effectiveCapacity !== null && team.members.length >= team.effectiveCapacity

// 割り振りで動かしている人。ドラッグ中か、名前を押して選んだ人
export type Picked = { userId: string; name: string; teamId: number | null }

// 共通の部品（drag-assign.tsx）では入れる先を文字で表す。チームは ID、決まっていない人の欄は pool
export const zoneOf = (target: number | null) => (target === null ? 'pool' : String(target))

/**
 * 割り振りの道具。チームのカードと「決まっていない人」の欄で共有する
 * ドラッグはマウス向け。スマホやキーボードでは、名前を押して選んでから「ここに入れる」を押す
 */
export type Assign = {
  picked: Picked | null
  accepts: (target: number | null) => boolean
  pick: (person: Picked) => void
  dragStart: (person: Picked) => void
  dragEnd: () => void
  zone: (target: number | null) => {
    onDragOver: (e: DragEvent) => void
    onDragLeave: (e: DragEvent) => void
    onDrop: (e: DragEvent) => void
  }
  move: (target: number | null) => void
  /** スマホの選び方（AssignSheet）にそのまま渡す、共通の部品 */
  drag: DragAssign<Picked & Draggable>
  setLeader: (userId: string, teamId: number, leader: boolean) => void
}

export function PersonChip({
  person,
  leader,
  assign,
}: {
  person: Picked
  leader: boolean
  assign?: Assign
}) {
  const t = useT()
  if (!assign) {
    return (
      <li className="person">
        <span className="person-chip still">
          {person.name}
          {leader && (
            <Crown
              size={13}
              className="leader-mark"
              aria-label={t('web:events.leader')}
              role="img"
            />
          )}
        </span>
      </li>
    )
  }
  const picked = assign.picked?.userId === person.userId
  const landed = assign.drag.landed?.key === person.userId
  return (
    <li
      data-key={person.userId}
      className={['person', picked && 'picked', landed && 'landed'].filter(Boolean).join(' ')}
    >
      <Tooltip text={t('web:events.dragHint')}>
        <button
          type="button"
          className="person-chip"
          draggable
          aria-pressed={picked}
          onClick={() => assign.pick(person)}
          onDragStart={(e) => startDrag(e, person.name, () => assign.dragStart(person))}
          onDragEnd={assign.dragEnd}
        >
          <GripVertical size={14} aria-hidden="true" className="grip" />
          <span className="person-name">{person.name}</span>
        </button>
      </Tooltip>
      {person.teamId !== null && (
        <Tooltip text={t(leader ? 'web:events.leader' : 'web:events.makeLeader')}>
          <button
            type="button"
            className={
              leader ? 'icon-button quiet leader-toggle on' : 'icon-button quiet leader-toggle'
            }
            aria-pressed={leader}
            aria-label={t('web:events.leaderOf', { name: person.name })}
            onClick={() => {
              if (person.teamId !== null) assign.setLeader(person.userId, person.teamId, !leader)
            }}
          >
            <Crown size={14} aria-hidden="true" />
          </button>
        </Tooltip>
      )}
    </li>
  )
}

/** 選んだ人をここに入れるボタン（ドラッグできない端末のため）と、ドラッグのあいだの案内 */
export function PutHere({ assign, team }: { assign: Assign; team: ApiTeam | null }) {
  const t = useT()
  const target = team?.id ?? null
  if (!assign.picked || !assign.accepts(target)) return null
  const key = !team ? 'putBack' : isFull(team) ? 'putHereFull' : 'putHere'
  const label = t(`web:events.${key}`, { name: assign.picked.name })
  if (assign.drag.dragging) {
    return <DropCue assign={assign.drag} zone={zoneOf(target)} label={label} />
  }
  return (
    <button type="button" className="put-here" onClick={() => assign.move(target)}>
      {label}
    </button>
  )
}

/** チームを Discord に作れなかったとき。権限が足りなければ、足りない権限と招待し直す URL を出す */
function SyncFailed({ team, inviteUrl }: { team: ApiTeam; inviteUrl: string | null }) {
  const t = useT()
  const reason = team.syncError ?? 'unknown'
  const named = reason === 'missing-permissions' && team.missingPermissions.length > 0
  return (
    <div className="warning">
      <TriangleAlert size={15} aria-hidden="true" />
      <div>
        <p>
          {t('web:events.syncFailed', {
            reason: named
              ? t('events:syncError.missingNamed', {
                  names: team.missingPermissions
                    .map((name) => t(`events:permission.${name}`, { defaultValue: name }))
                    .join(t('common:listSeparator')),
                })
              : t(`events:syncError.${reason}`),
          })}
        </p>
        {reason === 'missing-permissions' && inviteUrl && (
          <a href={inviteUrl} target="_blank" rel="noreferrer">
            {t('web:events.inviteForEvents')}
          </a>
        )}
      </div>
    </div>
  )
}

export function TeamCard({
  team,
  event,
  manage,
  change,
  guildId,
  assign,
  members = team.members,
}: {
  team: ApiTeam
  event: ApiEvent
  manage: boolean
  change: Change
  guildId: string
  assign?: Assign
  /** 検索で絞ったときに出すメンバー。人数の表示はチーム全体のまま */
  members?: ApiTeam['members']
}) {
  const t = useT()
  const ask = useConfirm()
  const [editing, setEditing] = useState(false)
  const full = isFull(team)
  // 閉じたら、開いたメニューへ戻す
  const menuButton = useRef<HTMLButtonElement>(null)
  const stopEditing = () => {
    setEditing(false)
    menuButton.current?.focus()
  }

  return (
    <li
      data-key={team.id}
      className={zoneClass('team-card', assign?.drag, zoneOf(team.id))}
      {...assign?.zone(team.id)}
    >
      <div className="team-head">
        {/* 名前・人数・募集中は折り返してよいが、「…」は1行目の右に残す */}
        <span className="team-title">
          <h3>{team.name}</h3>
          <span className={full ? 'team-count full' : 'team-count'}>{membersText(t, team)}</span>
          {team.recruiting && <span className="badge">{t('web:events.recruiting')}</span>}
        </span>
        {/* 編集と削除は、うっかり押さないよう「…」に入れる */}
        {manage && (
          <span className="team-actions">
            <Menu
              label={t('web:events.teamMore', { team: team.name })}
              buttonRef={menuButton}
              items={[
                { label: t('web:manage.edit'), onSelect: () => setEditing(true) },
                {
                  label: t('web:manage.delete'),
                  danger: true,
                  onSelect: async () => {
                    const ok = await ask({
                      title: t('web:events.confirmRemove', { team: team.name }),
                      detail: withKept(t, t('web:events.confirmRemoveDetail'), [team]),
                      action: t('web:manage.delete'),
                      danger: true,
                    })
                    if (ok) {
                      void change(() => api.removeTeam(guildId, event.id, team.id))
                    }
                  },
                },
              ]}
            />
          </span>
        )}
      </div>
      <Reveal open={editing} className="team-panel">
        <TeamEditor
          guildId={guildId}
          team={team}
          event={event}
          onCancel={stopEditing}
          onSave={(input) =>
            void change(() => api.updateTeam(guildId, event.id, team.id, input)).then(
              (ok) => ok && stopEditing(),
            )
          }
        />
      </Reveal>
      {team.members.length === 0 ? (
        <p className="note team-empty">{t('web:events.noMembers')}</p>
      ) : (
        <ul className="people">
          {members.map((member) => (
            <PersonChip
              key={member.userId}
              person={{ userId: member.userId, name: member.name, teamId: team.id }}
              leader={member.leader}
              assign={assign}
            />
          ))}
        </ul>
      )}
      {assign && <PutHere assign={assign} team={team} />}
      {team.sync === 'pending' && (
        <p className="team-sync">
          <Loader size={13} aria-hidden="true" className="spin" />
          {t('web:events.syncing')}
        </p>
      )}
      {team.sync === 'error' && <SyncFailed team={team} inviteUrl={event.eventsInviteUrl} />}
    </li>
  )
}
