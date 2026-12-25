import type { TaskActor } from './tasks.ts'

// 「ヘルプを依頼」の決まり（docs/features/tasks.md）。Discord にも DB にも触らない純粋関数だけを置く

export const HELP_MAX = 300

/** 依頼できるのは、そのチーム（ふつうのプロジェクトではプロジェクト）のメンバー */
export const canAskHelp = (actor: TaskActor) => actor.member

/** 頼んだ本人でなくても解決済みにできる。助けた人が、その場で片付けられるように */
export const canResolveHelp = (actor: TaskActor) => actor.member || actor.organizer

/** 「どこで止まっているか」。空と長すぎるものは受け付けない */
export function parseHelpContent(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.replace(/\r\n?/g, '\n').trim()
  return text.length > 0 && text.length <= HELP_MAX ? text : undefined
}
