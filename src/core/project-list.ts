import { matchesName } from './search.ts'

// 「プロジェクト」のタブの一覧の並びと絞り込み（docs/features/web-dashboard.md）

/** どれを見るか。いつも1つだけ選ぶ */
export const LIST_SCOPES = ['active', 'ended'] as const
export type ListScope = (typeof LIST_SCOPES)[number]

export const LIST_SORTS = ['due', 'review', 'newest', 'name'] as const
export type ListSort = (typeof LIST_SORTS)[number]

export type Listed = {
  id: number
  name: string
  status: 'active' | 'ended'
  createdAt: string
  /** 次の締め切り。先のものが無く、過ぎたものだけが残っていれば、その過ぎた締め切り */
  next: { dueAt: string } | null
  joined: boolean
  favorite: boolean
  /** 見ている人が確認する、確認待ちの提出の数 */
  toReview: number
}

const collator = new Intl.Collator('ja', { numeric: true })
const newest = (a: Listed, b: Listed) => Date.parse(b.createdAt) - Date.parse(a.createdAt)

/** 期限切れ → 近い順 → 締め切りの無いもの（新しい順）。急ぎのものを上に出すため */
const byDue = (a: Listed, b: Listed) => {
  const due = (item: Listed) => (item.next ? Date.parse(item.next.dueAt) : Number.MAX_SAFE_INTEGER)
  return due(a) - due(b) || newest(a, b)
}

const COMPARE: Record<ListSort, (a: Listed, b: Listed) => number> = {
  due: byDue,
  review: (a, b) => b.toReview - a.toReview || byDue(a, b),
  newest,
  name: (a, b) => collator.compare(a.name, b.name),
}

/** 並べ替える。終了したものは、どの並びでも最後にする */
export function sortListed<Item extends Listed>(items: readonly Item[], sort: ListSort): Item[] {
  const ended = (item: Item) => (item.status === 'ended' ? 1 : 0)
  // 同じ順のものは、読み直しても入れ替わらないよう ID で決める
  return [...items].sort((a, b) => ended(a) - ended(b) || COMPARE[sort](a, b) || b.id - a.id)
}

/**
 * 画面に出す行。件数も同じ条件から出し、行の数と食い違わないようにする
 * favorites は、選んでいる対象の中のお気に入り。いちばん上にまとめて出すので、rows には入れない
 * others は、検索で当たったが、選んでいる対象の外にあるもの。選び直さなくても見つかるように出す
 */
export function arrangeListed<Item extends Listed>(
  items: readonly Item[],
  view: { scope: ListScope; sort: ListSort; joinedOnly: boolean; query: string },
): { favorites: Item[]; rows: Item[]; others: Item[]; counts: Record<ListScope, number> } {
  const shown = (scope: ListScope) => (item: Item) =>
    item.status === scope && (!view.joinedOnly || item.joined)
  const count = (scope: ListScope) => items.filter(shown(scope)).length
  const inView = shown(view.scope)
  const matched = sortListed(items, view.sort).filter((item) => matchesName(view.query, item.name))
  return {
    favorites: matched.filter((item) => inView(item) && item.favorite),
    rows: matched.filter((item) => inView(item) && !item.favorite),
    others: view.query.trim() === '' ? [] : matched.filter((item) => !inView(item)),
    counts: { active: count('active'), ended: count('ended') },
  }
}
