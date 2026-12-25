// ホームのカードの並び。中身のあるカードを上に、空のカードを下に置く

export type HomeCard = 'tasks' | 'reminders' | 'reviews' | 'deadlines' | 'places'

export type HomeLayout = { left: HomeCard[]; right: HomeCard[]; empty: ReadonlySet<HomeCard> }

const LEFT: readonly HomeCard[] = ['tasks', 'reminders']
const RIGHT: readonly HomeCard[] = ['reviews', 'deadlines', 'places']

/**
 * 左右それぞれの列で、中身のあるものを先にする
 * 左の列が全部空なら、右のいちばん上の中身のあるカードを左の先頭へ移す（広い左上が空のカードにならないように）
 * 次の締め切り（hasNext）は左のいちばん上に出るので、あるときは移さない
 */
export function arrangeHome(counts: Record<HomeCard, number>, hasNext: boolean): HomeLayout {
  const filled = (card: HomeCard) => counts[card] > 0
  const left = LEFT.filter(filled)
  const right = RIGHT.filter(filled)
  if (left.length === 0 && !hasNext) left.push(...right.splice(0, 1))
  const empty = (card: HomeCard) => !filled(card)
  return {
    left: [...left, ...LEFT.filter(empty)],
    right: [...right, ...RIGHT.filter(empty)],
    empty: new Set([...LEFT, ...RIGHT].filter(empty)),
  }
}
