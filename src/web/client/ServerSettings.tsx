import { ChevronLeft, Lock } from 'lucide-react'
import { useEffect, useState } from 'react'
import { TIME_ZONE_CHOICES } from '../../config/time-zones.ts'
import { timeZoneLabel } from '../../i18n/format.ts'
import type { SettingsResponse } from '../api-types.ts'
import { ApiFailure, api } from './api.ts'
import { useT } from './i18n.ts'
import { failureText } from './manage.tsx'
import { SettingsMatrix } from './SettingsMatrix.tsx'
import { Loading } from './ui/index.ts'

/**
 * サーバーの設定（メニューから開く）。タイムゾーンと機能のオン・オフ
 * 機能のオン・オフは前は独立したタブだった。変えるのは管理する人がたまにだけで、毎日見るタブの間にあると邪魔なので、ここへ移した
 * タイムゾーンは変えられない人にも今の値を見せる。機能の表は1つも変えられない人には出さない
 */
export function ServerSettings({ guildId, onBack }: { guildId: string; onBack: () => void }) {
  const t = useT()
  const [data, setData] = useState<SettingsResponse | null>(null)
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null)

  useEffect(() => {
    api
      .settings(guildId)
      .then(setData)
      .catch(() => setStatus({ text: t('web:settings.loadFailed'), error: true }))
  }, [guildId, t])

  const change = async (zone: string) => {
    try {
      setData(await api.updatePreferences(guildId, { timeZone: zone }))
      setStatus({
        text: t('web:settings.timeZoneSaved', { zone: timeZoneLabel(t, zone, new Date()) }),
      })
    } catch (error) {
      setStatus({
        text:
          error instanceof ApiFailure && error.status === 403
            ? t('web:settings.forbidden')
            : failureText(t, error),
        error: true,
      })
    }
  }

  return (
    <section className="stack">
      <div className="page-head page-bar">
        {/* 広い画面では左の列から開くので、戻る先が無い（styles.css で隠す） */}
        <button
          type="button"
          className="icon-button quiet detail-back page-back"
          aria-label={t('web:menu.back')}
          onClick={onBack}
        >
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <h1>{t('web:menu.serverSettings')}</h1>
      </div>
      {/* 保存の知らせは欄のすぐ下に置く。間を空けると、下の機能の表の見出しが離れすぎるため */}
      <div>
        {data ? (
          <TimeZonePicker
            current={data.timeZone.current}
            canEdit={data.timeZone.canEdit}
            onChange={(zone) => void change(zone)}
          />
        ) : (
          !status && <Loading rows={3} />
        )}
        <p className={`status${status?.error ? ' error' : ''}`} role="status" aria-live="polite">
          {status?.text}
        </p>
      </div>
      {data?.canConfigure && <SettingsMatrix guildId={guildId} data={data} setData={setData} />}
    </section>
  )
}

function TimeZonePicker({
  current,
  canEdit,
  onChange,
}: {
  current: string
  canEdit: boolean
  onChange: (zone: string) => void
}) {
  const t = useT()
  const now = new Date()
  const zones: readonly string[] = TIME_ZONE_CHOICES.includes(current as never)
    ? TIME_ZONE_CHOICES
    : [current, ...TIME_ZONE_CHOICES]
  return (
    <div className="preference">
      {canEdit ? (
        <label className="preference-row">
          <span className="preference-name">{t('web:settings.timeZone')}</span>
          <select value={current} onChange={(e) => onChange(e.target.value)}>
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {timeZoneLabel(t, zone, now)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div className="preference-row">
          <span className="preference-name">{t('web:settings.timeZone')}</span>
          <span>
            {timeZoneLabel(t, current, now)}
            <Lock size={13} className="row-lock" aria-label={t('web:settings.locked')}>
              <title>{t('web:settings.locked')}</title>
            </Lock>
          </span>
        </div>
      )}
    </div>
  )
}
