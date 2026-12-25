import type { T } from '../i18n/index.ts'
import type { ErrorCause } from '../utils/errors.ts'
import type { PrivateMessage } from './message.ts'
import { buildTextNotice } from './notice.ts'

/** 予期しないエラーを、押した本人に知らせる。番号は、ソーダの中のエラーのときだけ出す（ほかは報告しなくても直せるため） */
export function buildErrorNotice(t: T, cause: ErrorCause, id: string): PrivateMessage {
  return buildTextNotice(errorText(t, cause, id))
}

function errorText(t: T, cause: ErrorCause, id: string): string {
  switch (cause.kind) {
    case 'permission': {
      const permission = cause.permission && t(`events:permission.${cause.permission}`)
      if (permission && cause.channelId)
        return t('error.permissionIn', { permission, channelId: cause.channelId })
      if (permission) return t('error.permission', { permission })
      return t('error.permissionUnnamed')
    }
    case 'dm':
      return t('error.dm')
    case 'gone':
      return t(`error.gone.${cause.what}`)
    case 'discord':
      return t('error.discord')
    case 'internal':
      return t('error.internal', { id })
  }
}
