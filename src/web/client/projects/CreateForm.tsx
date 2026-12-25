import { type FormEvent, useState } from 'react'
import type { CreatedResponse, EventSettings, GuildOptionsResponse } from '../../api-types.ts'
import { api } from '../api.ts'
import { useT } from '../i18n.ts'
import {
  ChannelSelect,
  defaultEventSettings,
  EventSettingsFields,
  Field,
  failureText,
  PanelHead,
} from '../manage.tsx'

// 名前の長さの上限（サーバーと同じ。src/db/projects.ts）
export const PROJECT_NAME_MAX = 50

/** 新しく作る。イベントを選べるのは、作れる人（サーバーの管理者）だけ */
export function CreateForm({
  guildId,
  options,
  onCreated,
  onCancel,
}: {
  guildId: string
  options: GuildOptionsResponse
  // place は、ボードを出せなかったときの知らせに名前を出すため
  onCreated: (created: CreatedResponse, place: { name: string; channel: string }) => void
  onCancel: () => void
}) {
  const t = useT()
  const [asEvent, setAsEvent] = useState(false)
  const [name, setName] = useState('')
  const [channelId, setChannelId] = useState(options.channels[0]?.id ?? '')
  const [settings, setSettings] = useState<EventSettings>(defaultEventSettings)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const created = await api.createProject(guildId, {
        name: name.trim(),
        channelId,
        ...(asEvent ? { event: settings } : {}),
      })
      const channel = options.channels.find((ch) => ch.id === channelId)?.name ?? ''
      onCreated(created, { name: name.trim(), channel })
    } catch (error) {
      setMessage(failureText(t, error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack-form create-form" onSubmit={(e) => void submit(e)}>
      <PanelHead title={t('web:manage.new')} heading="h2" onClose={onCancel} />
      {options.canCreateEvent && (
        <Field label={t('web:manage.kind')}>
          <select
            className="input"
            value={asEvent ? 'event' : 'project'}
            onChange={(e) => setAsEvent(e.target.value === 'event')}
          >
            <option value="project">{t('web:tabs.projects')}</option>
            <option value="event">{t('web:manage.event')}</option>
          </select>
        </Field>
      )}
      <div className="field-row">
        <Field label={t('web:manage.name')}>
          <input
            className="input"
            value={name}
            maxLength={PROJECT_NAME_MAX}
            required
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label={t('web:manage.channel')}>
          {options.channels.length === 0 ? (
            <p className="note">{t('web:manage.noChannel')}</p>
          ) : (
            <ChannelSelect
              channels={options.channels}
              value={channelId}
              onChange={setChannelId}
              label={t('web:manage.channel')}
            />
          )}
        </Field>
      </div>
      {asEvent && (
        <EventSettingsFields
          value={settings}
          onChange={setSettings}
          options={options}
          canEditRole={options.canCreateEvent}
        />
      )}
      {message && (
        <p className="status error" role="alert">
          {message}
        </p>
      )}
      <span className="inline-actions">
        <button
          type="submit"
          className="button primary"
          disabled={busy || !name.trim() || !channelId}
        >
          {t('web:manage.create')}
        </button>
      </span>
    </form>
  )
}
