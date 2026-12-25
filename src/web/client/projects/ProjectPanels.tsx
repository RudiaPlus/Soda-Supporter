import { type ReactNode, useState } from 'react'
import type {
  ApiEvent,
  ApiProject,
  EventSettings,
  EventUpdate,
  GuildOptionsResponse,
} from '../../api-types.ts'
import { useT } from '../i18n.ts'
import {
  ChannelSelect,
  defaultEventSettings,
  EventSettingsFields,
  Field,
  PanelHead,
  useFirstField,
} from '../manage.tsx'
import { Switch } from '../ui/index.ts'
import { PROJECT_NAME_MAX } from './CreateForm.tsx'

// 中身のページの名前のメニューから開く欄。開くたびに今の値から始める

function PanelForm({
  title,
  action,
  stacked = false,
  onSubmit,
  onClose,
  children,
}: {
  title: string
  action: string
  stacked?: boolean
  onSubmit: () => void
  onClose: () => void
  children: ReactNode
}) {
  return (
    <form
      className={stacked ? 'panel stack-form' : 'panel inline-form'}
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
    >
      <PanelHead title={title} onClose={onClose} />
      {children}
      <span className="inline-actions">
        <button type="submit" className="button primary">
          {action}
        </button>
      </span>
    </form>
  )
}

export function RenamePanel({
  project,
  onSave,
  onClose,
}: {
  project: ApiProject
  onSave: (name: string) => void
  onClose: () => void
}) {
  const t = useT()
  const firstField = useFirstField()
  const [name, setName] = useState(project.name)
  return (
    <PanelForm
      title={t('web:manage.rename')}
      action={t('web:manage.save')}
      onSubmit={() => onSave(name.trim())}
      onClose={onClose}
    >
      <input
        ref={firstField}
        className="input"
        value={name}
        maxLength={PROJECT_NAME_MAX}
        required
        aria-label={t('web:manage.name')}
        onChange={(e) => setName(e.target.value)}
      />
    </PanelForm>
  )
}

export function VisibilityPanel({
  project,
  onSave,
  onClose,
}: {
  project: ApiProject
  onSave: (visibility: ApiProject['visibility']) => void
  onClose: () => void
}) {
  const t = useT()
  const firstField = useFirstField<HTMLSelectElement>()
  const [visibility, setVisibility] = useState(project.visibility)
  return (
    <PanelForm
      stacked
      title={t('web:manage.visibility')}
      action={t('web:manage.save')}
      onSubmit={() => onSave(visibility)}
      onClose={onClose}
    >
      <Field label={t('web:manage.visibilityWho')}>
        <select
          ref={firstField}
          className="input"
          value={visibility}
          onChange={(e) => setVisibility(e.target.value === 'public' ? 'public' : 'members')}
        >
          <option value="members">{t('projects:visibility.members')}</option>
          <option value="public">{t('projects:visibility.public')}</option>
        </select>
        <span className="note">{t('web:manage.visibilityHint')}</span>
      </Field>
    </PanelForm>
  )
}

export function BoardPanel({
  project,
  options,
  onSave,
  onClose,
}: {
  project: ApiProject
  options: GuildOptionsResponse
  onSave: (channelId: string) => void
  onClose: () => void
}) {
  const t = useT()
  const [channelId, setChannelId] = useState(project.channelId)
  return (
    <PanelForm
      title={t('web:manage.moveBoard')}
      action={t('web:manage.post')}
      onSubmit={() => onSave(channelId)}
      onClose={onClose}
    >
      <ChannelSelect
        channels={options.channels}
        value={options.channels.some((c) => c.id === channelId) ? channelId : ''}
        onChange={setChannelId}
        label={t('web:manage.channel')}
      />
    </PanelForm>
  )
}

export function MakeEventPanel({
  options,
  onSave,
  onClose,
}: {
  options: GuildOptionsResponse
  onSave: (settings: EventSettings) => void
  onClose: () => void
}) {
  const t = useT()
  const [settings, setSettings] = useState<EventSettings>(defaultEventSettings)
  return (
    <PanelForm
      stacked
      title={t('web:manage.makeEvent')}
      action={t('web:manage.makeEvent')}
      onSubmit={() => onSave(settings)}
      onClose={onClose}
    >
      <EventSettingsFields
        value={settings}
        onChange={setSettings}
        options={options}
        canEditRole={options.canCreateEvent}
      />
    </PanelForm>
  )
}

export function EventSettingsPanel({
  event,
  options,
  onSave,
  onClose,
}: {
  event: ApiEvent
  options: GuildOptionsResponse
  onSave: (input: EventUpdate) => void
  onClose: () => void
}) {
  const t = useT()
  const [settings, setSettings] = useState<EventSettings>({
    joinMode: event.joinMode,
    maxTeamSize: event.maxTeamSize,
    organizerRoleId: event.organizerRoleId,
  })
  const [registrationOpen, setRegistrationOpen] = useState(event.registrationOpen)
  return (
    <PanelForm
      stacked
      title={t('web:manage.settings')}
      action={t('web:manage.save')}
      onSubmit={() =>
        onSave({
          joinMode: settings.joinMode,
          maxTeamSize: settings.maxTeamSize,
          registrationOpen,
          // 変えられない人は送らない（送ると、同じ値でも権限を確かめられて断られる）
          ...(event.canEditRole ? { organizerRoleId: settings.organizerRoleId } : {}),
        })
      }
      onClose={onClose}
    >
      <Switch on={registrationOpen} onToggle={() => setRegistrationOpen(!registrationOpen)}>
        {t('web:events.registration')}
      </Switch>
      <EventSettingsFields
        value={settings}
        onChange={setSettings}
        options={options}
        canEditRole={event.canEditRole}
      />
    </PanelForm>
  )
}
