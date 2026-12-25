// チームのチャンネルをどのカテゴリーに入れるか、Discord の上限に収まるかの計算

// Discord の上限
export const CHANNELS_PER_CATEGORY = 50
export const GUILD_CHANNEL_LIMIT = 500
export const GUILD_ROLE_LIMIT = 250

// 1チームにテキストとボイスの2つ
export const CHANNELS_PER_TEAM = 2
export const TEAMS_PER_CATEGORY = Math.floor(CHANNELS_PER_CATEGORY / CHANNELS_PER_TEAM)

/** チームの並び（イベントの中で作った順）から、何番目のカテゴリーに入れるか */
export function categoryIndexFor(teamIndex: number): number {
  return Math.floor(teamIndex / TEAMS_PER_CATEGORY)
}

/** カテゴリーの名前。2つ目からは番号を付けて見分ける */
export function categoryName(eventName: string, index: number): string {
  return index === 0 ? eventName : `${eventName} (${index + 1})`
}

export type GuildCounts = { channels: number; roles: number }
export type BudgetProblem = 'channels' | 'roles'

/**
 * 新しくチームを作ったとき、サーバーのチャンネルとロールの上限に収まるか
 * 新しいカテゴリーが要るときは、その分も数える
 */
export function budgetProblem(
  counts: GuildCounts,
  newTeams: number,
  newCategories: number,
): BudgetProblem | null {
  if (counts.roles + newTeams > GUILD_ROLE_LIMIT) return 'roles'
  if (counts.channels + newTeams * CHANNELS_PER_TEAM + newCategories > GUILD_CHANNEL_LIMIT) {
    return 'channels'
  }
  return null
}
