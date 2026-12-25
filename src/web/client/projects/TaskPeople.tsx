import { Crown, UserMinus, X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { matchesName, needsSearch } from '../../../core/search.ts'
import type { ApiTask, ApiTaskBoard, ApiTaskMember } from '../../api-types.ts'
import { type DragAssign, type Draggable, DropCue, zoneClass } from '../drag-assign.tsx'
import { useT } from '../i18n.ts'
import { SearchField, Slide, Tooltip, useConfirm } from '../ui/index.ts'

// 未割り当ての欄。メンバーの ID と重ならない文字にする
export const NOBODY = 'nobody'
export type Picked = Draggable & { taskId: number; version: number; title: string }

/**
 * メンバー。タスクを落とす先。担当している未完了の数だけを出す
 * タスクの名前は左の行に担当と一緒にあり、ここにも並べると同じことを2回読むことになるため
 */
export function People({
  board,
  open,
  narrow,
  assign,
  onJoin,
  onRemove,
  onLeader,
}: {
  board: ApiTaskBoard
  open: ApiTask[]
  /** タスクの下に回る幅か。押して選ぶので、ドラッグの案内を変える */
  narrow: boolean
  assign: DragAssign<Picked> | undefined
  onJoin: () => void
  onRemove: (userId: string) => void
  onLeader: (userId: string, leader: boolean) => void
}) {
  const t = useT()
  const { me } = board
  const [query, setQuery] = useState('')
  const nobody = open.filter((task) => task.assigneeId === null)
  // 選んでいる（ドラッグしている）あいだは全員を出す。入れる先が検索で消えないように（チーム分けと同じ）
  const shown = board.members.filter((member) => assign?.picked || matchesName(query, member.name))
  return (
    <aside className="task-people">
      <div className="section-head">
        <h3>{t('web:tasks.members')}</h3>
      </div>
      {assign && !assign.dragging && open.length > 0 && board.members.length > 0 && (
        <p className="note task-people-hint">
          {t(narrow ? 'web:tasks.assignByPress' : 'web:tasks.assignByDrag')}
        </p>
      )}
      {needsSearch(board.members.length) && (
        <SearchField
          className="people-search"
          value={query}
          onChange={setQuery}
          label={t('web:search.name')}
        />
      )}
      {me.canJoin && (
        <div className="task-join">
          <button type="button" className="button primary" onClick={onJoin}>
            {t('web:tasks.join')}
          </button>
        </div>
      )}
      {board.members.length === 0 && <p className="note">{t('web:tasks.noMembers')}</p>}
      {board.members.length > 0 && shown.length === 0 && (
        <p className="note search-empty">{t('web:search.noPeople', { query: query.trim() })}</p>
      )}
      <Slide order={shown.map((member) => member.userId).join()} rows=".task-person">
        <ul className="task-people-list">
          {shown.map((member) => (
            <PersonZone
              key={member.userId}
              member={member}
              count={open.filter((task) => task.assigneeId === member.userId).length}
              assign={assign}
              controls={
                board.isEvent && board.teamId !== null ? null : (
                  <MemberControls
                    member={member}
                    board={board}
                    onRemove={onRemove}
                    onLeader={onLeader}
                  />
                )
              }
            />
          ))}
          <li
            data-key={NOBODY}
            className={zoneClass('task-person nobody', assign, NOBODY)}
            {...assign?.zone(NOBODY)}
          >
            <div className="task-person-head">
              <span className="task-person-name">{t('web:tasks.unassigned')}</span>
              <span className="task-count">{t('web:tasks.count', { count: nobody.length })}</span>
            </div>
            {assign && (
              <PutHere assign={assign} zone={NOBODY} label={t('web:tasks.unassignHere')} />
            )}
            <DropCue assign={assign} zone={NOBODY} label={t('web:tasks.unassignHere')} />
          </li>
        </ul>
      </Slide>
    </aside>
  )
}

function PersonZone({
  member,
  count,
  assign,
  controls,
}: {
  member: ApiTaskMember
  count: number
  assign: DragAssign<Picked> | undefined
  controls: ReactNode
}) {
  const t = useT()
  return (
    <li
      data-key={member.userId}
      className={zoneClass('task-person', assign, member.userId)}
      {...assign?.zone(member.userId)}
    >
      <div className="task-person-head">
        <span className="task-person-name">
          {member.name}
          {member.leader && (
            <Crown
              size={13}
              className="leader-mark"
              aria-label={t('web:tasks.leader')}
              role="img"
            />
          )}
        </span>
        <span className="task-count">{t('web:tasks.count', { count })}</span>
        {controls}
      </div>
      {assign && (
        <PutHere
          assign={assign}
          zone={member.userId}
          label={t('web:tasks.assignHere', { name: member.name })}
        />
      )}
      <DropCue
        assign={assign}
        zone={member.userId}
        label={t('web:tasks.assignHere', { name: member.name })}
      />
    </li>
  )
}

/** 押して選んだタスクをここに入れるボタン。ドラッグできない端末のため */
function PutHere({
  assign,
  zone,
  label,
}: {
  assign: DragAssign<Picked>
  zone: string
  label: string
}) {
  if (assign.dragging || !assign.accepts(zone)) return null
  return (
    <button type="button" className="put-here" onClick={() => assign.move(zone)}>
      {label}
    </button>
  )
}

/** ふつうのプロジェクトのメンバーと、イベントの運営の操作。リーダーの印（ふつうのプロジェクトだけ）と、外す（本人は抜ける） */
function MemberControls({
  member,
  board,
  onRemove,
  onLeader,
}: {
  member: ApiTaskMember
  board: ApiTaskBoard
  onRemove: (userId: string) => void
  onLeader: (userId: string, leader: boolean) => void
}) {
  const t = useT()
  const ask = useConfirm()
  const { me } = board
  const self = member.userId === me.userId
  const canRemove = self ? me.canLeave : me.canManageMembers
  return (
    <span className="team-actions">
      {me.canManageMembers && !board.isEvent && (
        <Tooltip text={t(member.leader ? 'web:tasks.leader' : 'web:tasks.makeLeader')}>
          <button
            type="button"
            className={
              member.leader
                ? 'icon-button quiet leader-toggle on'
                : 'icon-button quiet leader-toggle'
            }
            aria-pressed={member.leader}
            aria-label={t('web:tasks.leaderOf', { name: member.name })}
            onClick={() => onLeader(member.userId, !member.leader)}
          >
            <Crown size={14} aria-hidden="true" />
          </button>
        </Tooltip>
      )}
      {canRemove && (
        <Tooltip
          text={self ? t('web:tasks.leave') : t('web:tasks.removeMember', { name: member.name })}
        >
          <button
            type="button"
            className="icon-button quiet"
            aria-label={
              self ? t('web:tasks.leave') : t('web:tasks.removeMember', { name: member.name })
            }
            onClick={async () => {
              const ok = await ask(
                self
                  ? {
                      title: t('web:tasks.leaveConfirm'),
                      detail: t('web:tasks.leaveConfirmDetail'),
                      action: t('web:tasks.leave'),
                    }
                  : {
                      title: t('web:tasks.removeConfirm', { name: member.name }),
                      detail: t('web:tasks.removeConfirmDetail'),
                      action: t('web:confirm.remove'),
                      danger: true,
                    },
              )
              if (ok) onRemove(member.userId)
            }}
          >
            {self ? <X size={15} aria-hidden="true" /> : <UserMinus size={15} aria-hidden="true" />}
          </button>
        </Tooltip>
      )}
    </span>
  )
}
