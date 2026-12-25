import { useEffect, useState } from 'react'
import { chosenId, type TeamPlaces } from '../../../core/team-places.ts'
import type { T } from '../../../i18n/index.ts'
import type { ApiTeamChannel, ApiTeamRole, TeamPlacesResponse } from '../../api-types.ts'
import { api } from '../api.ts'
import { useT } from '../i18n.ts'
import { byCategory, Field } from '../manage.tsx'

/**
 * 既存のロールとチャンネルの候補。欄を開くたびに読む。Discord でロールを作ってから戻ってきた人にも出すため
 * version が変わったら読み直す。ほかのチームが使い始めたものは選べなくなるため
 */
function usePlaceOptions(guildId: string, eventId: number, teamId: number | null, version: string) {
  const [options, setOptions] = useState<TeamPlacesResponse | null>(null)
  const [failed, setFailed] = useState(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: version は読み直すきっかけにだけ使う
  useEffect(() => {
    let alive = true
    api
      .teamPlaces(guildId, eventId, teamId)
      .then((body) => {
        if (!alive) return
        setOptions(body)
        setFailed(false)
      })
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [guildId, eventId, teamId, version])
  return { options, failed }
}

function blockedText(t: T, option: ApiTeamRole | ApiTeamChannel): string {
  if (option.blocked === 'used') {
    return t('web:places.blocked.used', { team: option.usedBy ?? '' })
  }
  return option.blocked ? t(`web:places.blocked.${option.blocked}`) : ''
}

/** 選べないものも、理由を付けて出す。黙って外すと、あるはずのものが無い理由が分からないため */
function PlaceOption({
  option,
  mark,
  current,
}: {
  option: ApiTeamRole | ApiTeamChannel
  mark: string
  current: string
}) {
  const t = useT()
  const name = `${mark}${option.name}`
  const reason = blockedText(t, option)
  return (
    <option value={option.id} disabled={option.blocked !== null && option.id !== current}>
      {reason ? t('web:places.blockedOption', { name, reason }) : name}
    </option>
  )
}

/** チームが使うロールとチャンネル。新しく作るか、既存のものから選ぶ */
export function PlaceFields({
  guildId,
  eventId,
  teamId,
  version,
  saved,
  value,
  onChange,
}: {
  guildId: string
  eventId: number
  /** 編集しているチーム。新しく作るときは null */
  teamId: number | null
  version: string
  /** いま保存されているもの。あとで選べなくなっていても、そのまま残せる */
  saved: TeamPlaces
  value: TeamPlaces
  onChange: (next: TeamPlaces) => void
}) {
  const t = useT()
  const { options, failed } = usePlaceOptions(guildId, eventId, teamId, version)
  if (failed && !options) return <p className="status error">{t('web:places.loadFailed')}</p>

  const field = (key: keyof TeamPlaces, known: readonly { id: string }[], mark: string) => {
    const id = chosenId(value[key])
    const channels = key === 'role' ? null : options?.[key]
    return (
      <Field label={t(`web:places.${key}`)}>
        <select
          className="input"
          value={value[key]}
          disabled={!options}
          onChange={(e) => onChange({ ...value, [key]: e.target.value })}
        >
          <option value="create">{t('web:places.create')}</option>
          {key !== 'role' && <option value="none">{t('web:places.none')}</option>}
          {options && id && !known.some((option) => option.id === id) && (
            <option value={id}>{t('web:places.missing')}</option>
          )}
          {key === 'role' &&
            options?.roles.map((role) => (
              <PlaceOption key={role.id} option={role} mark={mark} current={saved.role} />
            ))}
          {channels &&
            byCategory(channels).map((group) => {
              const items = group.channels.map((channel) => (
                <PlaceOption key={channel.id} option={channel} mark={mark} current={saved[key]} />
              ))
              return group.name === null ? (
                items
              ) : (
                <optgroup key={group.channels[0]?.id} label={group.name}>
                  {items}
                </optgroup>
              )
            })}
        </select>
      </Field>
    )
  }
  return (
    <>
      {field('role', options?.roles ?? [], '@')}
      {field('text', options?.text ?? [], '# ')}
      {field('voice', options?.voice ?? [], '')}
      {value.text === 'none' && <p className="note places-note">{t('web:places.noTextHint')}</p>}
    </>
  )
}
