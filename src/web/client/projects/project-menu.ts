import type { T } from '../../../i18n/index.ts'
import type { GuildOptionsResponse, ProjectDetailResponse } from '../../api-types.ts'
import { isDemo } from '../demo.ts'

/** 中身のページで行う操作。一覧の行のメニューで選んだときも、そのページを開いてから行う */
export type ProjectAction =
  | 'board'
  | 'calendar'
  | 'settings'
  | 'rename'
  | 'visibility'
  | 'event'
  | 'end'
  | 'reopen'
  | 'delete'

export type ProjectMenuEntry =
  | { label: string; href: string }
  | { label: string; action: ProjectAction; danger?: boolean }

/**
 * プロジェクトのメニュー。ページの名前と、一覧の行の「…」で同じものを出す
 * 外へ出すもの（Discordボード・カレンダー）→ 中身を変えるもの → 終わらせるもの の順
 */
export function projectMenu(
  t: T,
  { project, event }: Pick<ProjectDetailResponse, 'project' | 'event'>,
  options: GuildOptionsResponse | null,
): ProjectMenuEntry[] {
  const active = project.status === 'active'
  // 運営は、作った人でなくても名前を変える・終了するができる。削除は作った人と管理者だけ
  const canManage = project.canManage || event?.canManage === true
  const canMoveBoard = (!event || event.canManage) && (options?.channels.length ?? 0) > 0
  const when = (shown: boolean, entry: ProjectMenuEntry) => (shown ? [entry] : [])
  return [
    ...(active && project.boardUrl
      ? [{ label: t('web:projects.openBoard'), href: project.boardUrl }]
      : []),
    ...when(active && canMoveBoard, { label: t('web:manage.moveBoard'), action: 'board' }),
    // カレンダーは外のアプリがサーバーに読みに来るもの。デモにはサーバーが無い
    ...when(active && !isDemo(), { label: t('web:projects.addToCalendar'), action: 'calendar' }),
    ...when(active && options !== null && event?.canManage === true, {
      label: t('web:manage.settings'),
      action: 'settings',
    }),
    ...when(active && canManage, { label: t('web:manage.rename'), action: 'rename' }),
    // 終了したあとも、記録を見られる人を変えられるように、いつでも出す
    ...when(canManage, { label: t('web:manage.visibility'), action: 'visibility' }),
    ...when(active && !event && options?.canCreateEvent === true, {
      label: t('web:manage.makeEvent'),
      action: 'event',
    }),
    ...when(active && canManage, { label: t('web:manage.end'), action: 'end' }),
    ...when(!active && canManage, { label: t('web:manage.reopen'), action: 'reopen' }),
    ...when(project.canManage, {
      label: t('web:manage.delete'),
      action: 'delete',
      danger: true,
    }),
  ]
}
