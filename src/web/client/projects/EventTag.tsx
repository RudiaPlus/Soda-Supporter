import { Flag } from 'lucide-react'
import { useT } from '../i18n.ts'

/** イベントの印。旗だけでは何の印か分からなかったので、言葉も出す。乗せると、ふつうのプロジェクトとの違いを出す */
export function EventTag() {
  const t = useT()
  return (
    // 一覧の行の中にも置くので、フォーカスの要る吹き出し（ui/Tooltip.tsx）は使わない。要る情報は言葉で出ている
    <span className="event-tag" title={t('web:projects.eventHint')}>
      <Flag size={12} aria-hidden="true" />
      {t('web:manage.event')}
    </span>
  )
}
