import type { T } from '../i18n/index.ts'
import { type ReportInput, reportText } from '../i18n/report.ts'
import type { PrivateMessage } from './message.ts'
import { buildTextNotice } from './notice.ts'

/** 押した人にだけ見せる。スマホでもまとめて写せるよう、コードブロックにする */
export function buildReport(t: T, input: ReportInput): PrivateMessage {
  return buildTextNotice(
    `${t('help:report.title')}\n\`\`\`\n${reportText(t, input)}\n\`\`\`\n${t('help:report.note')}`,
  )
}
