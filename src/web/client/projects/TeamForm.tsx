import { ChevronDown, Plus } from 'lucide-react'
import { type RefObject, useRef, useState } from 'react'
import { TEAM_CAPACITY_MAX, TEAM_NAME_MAX } from '../../../core/events.ts'
import { CREATE_ALL, type TeamPlaces } from '../../../core/team-places.ts'
import type { ApiEvent, TeamInput } from '../../api-types.ts'
import { useT } from '../i18n.ts'
import { CloseButton, Field, useOnce } from '../manage.tsx'
import { Reveal } from '../ui/index.ts'
import { PlaceFields } from './PlaceFields.tsx'

/** 書いている途中のチーム。定員は、セレクトの値のまま持つ（空はイベントの定員） */
export type TeamDraft = { name: string; capacity: string; places: TeamPlaces }

const samePlaces = (a: TeamPlaces, b: TeamPlaces) =>
  a.role === b.role && a.text === b.text && a.voice === b.voice

/** 送る形にする。ロールとチャンネルは、変えたときだけ送る（変えられない運営の保存が断られないように） */
export const inputOf = (draft: TeamDraft, saved: TeamPlaces) => ({
  name: draft.name.trim(),
  capacity: draft.capacity === '' ? null : Number(draft.capacity),
  ...(samePlaces(draft.places, saved) ? {} : { places: draft.places }),
})

/** チームの名前・定員・ロールとチャンネル。追加と編集で同じ形にする */
export function TeamFields({
  guildId,
  event,
  teamId,
  saved,
  draft,
  onChange,
  nameRef,
}: {
  guildId: string
  event: ApiEvent
  /** 編集しているチーム。追加するときは null */
  teamId: number | null
  saved: TeamPlaces
  draft: TeamDraft
  onChange: (next: TeamDraft) => void
  nameRef: RefObject<HTMLInputElement | null>
}) {
  const t = useT()
  return (
    <>
      <div className="team-fields">
        <Field label={t('web:events.name')}>
          <input
            ref={nameRef}
            className="input"
            value={draft.name}
            maxLength={TEAM_NAME_MAX}
            required
            onChange={(e) => onChange({ ...draft, name: e.target.value })}
          />
        </Field>
        <Field label={t('web:events.capacity')}>
          <select
            className="input"
            value={draft.capacity}
            onChange={(e) => onChange({ ...draft, capacity: e.target.value })}
          >
            <option value="">
              {event.maxTeamSize === null
                ? t('web:events.capacityNone')
                : t('web:events.capacityDefault', { count: event.maxTeamSize })}
            </option>
            {Array.from({ length: TEAM_CAPACITY_MAX }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {t('web:events.members', { count: n })}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {event.canEditRole && (
        <div className="team-fields">
          <PlaceFields
            guildId={guildId}
            eventId={event.id}
            teamId={teamId}
            // どのチームが何を使っているかが変わったら、選べるものを読み直す
            version={JSON.stringify(event.teams.map((team) => [team.id, team.places, team.sync]))}
            saved={saved}
            value={draft.places}
            onChange={(places) => onChange({ ...draft, places })}
          />
        </div>
      )}
    </>
  )
}

const EMPTY: TeamDraft = { name: '', capacity: '', places: CREATE_ALL }

/**
 * チームを追加する行。押すと、下に1つのフォームが開く（タスクの追加と同じ形）
 * 続けて追加できるよう、追加したあとも欄は開いたままにする
 */
export function AddTeam({
  guildId,
  event,
  onAdd,
}: {
  guildId: string
  event: ApiEvent
  onAdd: (input: TeamInput) => Promise<boolean>
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(EMPTY)
  const { busy, once } = useOnce()
  const nameRef = useRef<HTMLInputElement>(null)
  // 閉じたら、開いたボタンへ戻す。body に戻るとキーボードで場所を見失うため
  const button = useRef<HTMLButtonElement>(null)
  const start = () => {
    setDraft(EMPTY)
    setOpen(true)
    // 欄が描かれてから移る
    requestAnimationFrame(() => nameRef.current?.focus())
  }
  const close = () => {
    setOpen(false)
    button.current?.focus()
  }
  const label = t('web:events.addTeam')
  return (
    <div className="team-add">
      <button
        ref={button}
        type="button"
        className="task-add"
        aria-expanded={open}
        onClick={() => (open ? close() : start())}
      >
        <Plus size={16} aria-hidden="true" />
        {label}
        <ChevronDown size={18} aria-hidden="true" className="task-add-mark" />
      </button>
      <Reveal open={open}>
        <form
          className="team-form team-add-form"
          aria-label={label}
          onKeyDown={(e) => {
            // 日本語の変換や、セレクトの一覧をやめる Esc では閉じない
            if (e.nativeEvent.isComposing || e.target instanceof HTMLSelectElement) return
            if (e.key === 'Escape') close()
          }}
          onSubmit={(e) => {
            e.preventDefault()
            if (!draft.name.trim()) return
            void once(async () => {
              if (!(await onAdd(inputOf(draft, CREATE_ALL)))) return
              // 使ったものは次のチームでは選べない。定員と「使わない」は、続けて作るチームでも同じことが多いので残す
              const { text, voice } = draft.places
              setDraft({
                ...draft,
                name: '',
                places: {
                  role: 'create',
                  text: text === 'none' ? 'none' : 'create',
                  voice: voice === 'none' ? 'none' : 'create',
                },
              })
              // 送るボタンは名前が空だと押せなくなる。続けて書けるよう、名前へ戻す
              nameRef.current?.focus()
            })
          }}
        >
          <TeamFields
            guildId={guildId}
            event={event}
            teamId={null}
            saved={CREATE_ALL}
            draft={draft}
            onChange={setDraft}
            nameRef={nameRef}
          />
          <div className="team-form-actions">
            <button type="submit" className="button outline" disabled={busy || !draft.name.trim()}>
              {t('web:events.add')}
            </button>
            <CloseButton onClose={close} />
          </div>
        </form>
      </Reveal>
    </div>
  )
}
