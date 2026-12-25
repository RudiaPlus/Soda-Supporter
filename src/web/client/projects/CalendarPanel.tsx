import { AppWindow, Check, Copy, ExternalLink, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Trans } from 'react-i18next'
import type { ApiProject } from '../../api-types.ts'
import { type CalendarLinks, calendarLinks } from '../../calendar-links.ts'
import { ApiFailure, api } from '../api.ts'
import { useT } from '../i18n.ts'
import { PanelHead } from '../manage.tsx'
import { Tooltip, useConfirm } from '../ui/index.ts'

/** 名前のメニューの「カレンダーに追加」で開く欄。URL は開く前に取っておく（開いてから中身がずれないように） */
export function CalendarPanel({
  guildId,
  project,
  initial,
  onClose,
}: {
  guildId: string
  project: ApiProject
  initial: CalendarLinks
  onClose: () => void
}) {
  const t = useT()
  const ask = useConfirm()
  const [links, setLinks] = useState(initial)
  const [copied, setCopied] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)

  const renew = async () => {
    try {
      setLinks(calendarLinks((await api.calendar(guildId, project.id, true)).url))
      setMessage({ text: t('web:projects.renewed') })
    } catch (error) {
      setMessage({
        text:
          error instanceof ApiFailure && error.status === 403
            ? t('web:projects.cannotRenew')
            : t('web:projects.urlFailed'),
        error: true,
      })
    }
  }

  const copy = (url: string) => {
    void navigator.clipboard
      ?.writeText(url)
      .then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      })
      .catch(() =>
        setMessage({
          text: t('web:projects.copyFailed'),
          error: true,
        }),
      )
  }

  return (
    <section className="panel calendar-panel" aria-label={t('web:projects.addToCalendar')}>
      <PanelHead title={t('web:projects.addToCalendar')} onClose={onClose} />

      {links.local && (
        <p className="warning">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>
            <Trans t={t} i18nKey="web:projects.localOnly" components={{ code: <code /> }} />
          </span>
        </p>
      )}

      <p className="note">{t('web:projects.anyone')}</p>

      <div className="calendar-actions">
        {!links.local && (
          <a className="button primary" href={links.google} target="_blank" rel="noreferrer">
            {t('web:projects.google')}
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        )}
        <a className="button outline" href={links.webcal}>
          <AppWindow size={16} aria-hidden="true" />
          {t('web:projects.webcal')}
        </a>
      </div>

      <div className="calendar-copy">
        <input
          readOnly
          value={links.url}
          aria-label={t('web:projects.subscribeUrl')}
          onFocus={(e) => e.target.select()}
        />
        <Tooltip text={copied ? t('web:projects.copied') : t('web:projects.copy')}>
          <button
            type="button"
            className="icon-button"
            aria-label={copied ? t('web:projects.copied') : t('web:projects.copy')}
            onClick={() => copy(links.url)}
          >
            {copied ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <Copy size={16} aria-hidden="true" />
            )}
          </button>
        </Tooltip>
      </div>
      <p className="note">
        <button
          type="button"
          className="link-button"
          onClick={async () => {
            const ok = await ask({
              title: t('web:projects.renewConfirm'),
              detail: t('web:projects.renewConfirmDetail'),
              action: t('web:confirm.renew'),
            })
            if (ok) {
              void renew()
            }
          }}
        >
          {t('web:projects.renew')}
        </button>
      </p>
      <p className={`status${message?.error ? ' error' : ''}`} role="status" aria-live="polite">
        {copied ? t('web:projects.copiedStatus') : message?.text}
      </p>
    </section>
  )
}
