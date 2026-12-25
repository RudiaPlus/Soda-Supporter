// ハッカソン・ゲームジャムの運営の決まり。Discord にも DB にも触らない純粋関数だけを置く

export type EventRules = {
  joinMode: 'assign' | 'self' | 'both'
  maxTeamSize: number | null
  registrationOpen: boolean
  formationLocked: boolean
  organizerRoleId: string | null
}

export type Viewer = { manageGuild: boolean; roleIds: readonly string[] }

/** 運営かどうか。サーバーの管理権限がある人か、イベントの運営ロールを持つ人 */
export function isOrganizer(viewer: Viewer, event: Pick<EventRules, 'organizerRoleId'>): boolean {
  return (
    viewer.manageGuild ||
    (event.organizerRoleId !== null && viewer.roleIds.includes(event.organizerRoleId))
  )
}

/** 参加者が自分でチームを作ったり入ったりできるか */
export function canSelfJoin(event: EventRules): boolean {
  return event.joinMode !== 'assign' && !event.formationLocked
}

/** チームの定員。チームで決めていなければイベントの既定。null なら決めない */
export function capacityOf(
  team: { capacity: number | null },
  event: Pick<EventRules, 'maxTeamSize'>,
): number | null {
  return team.capacity ?? event.maxTeamSize
}

export function hasRoom(members: number, capacity: number | null): boolean {
  return capacity === null || members < capacity
}

export type JoinRefusal = 'locked' | 'assign-only' | 'not-recruiting' | 'full' | 'closed'

/**
 * 参加者が自分でそのチームに入れるか。入れないときは理由を返す（画面で理由ごとに言い分けるため）
 * 運営が割り振るときはこの確認を通さない
 */
export function selfJoinRefusal(
  event: EventRules,
  team: { capacity: number | null; recruiting: boolean },
  members: number,
): JoinRefusal | null {
  if (event.formationLocked) return 'locked'
  if (event.joinMode === 'assign') return 'assign-only'
  if (!event.registrationOpen) return 'closed'
  if (!team.recruiting) return 'not-recruiting'
  if (!hasRoom(members, capacityOf(team, event))) return 'full'
  return null
}

// Discord のチャンネル名の上限
export const CHANNEL_NAME_MAX = 100

/**
 * チームのテキストチャンネルの名前。Discord はテキストチャンネルの名前を小文字にし、空白を使えないので先にそろえる
 * 日本語はそのまま使える。記号だけの名前になったら team にする
 */
export function teamChannelName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}\-_]/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  return (slug || 'team').slice(0, CHANNEL_NAME_MAX)
}

// Discord のロール名の上限
const ROLE_NAME_MAX = 100

/**
 * チームのロールの名前。「イベント名 - チーム名」にする
 * チーム名だけだと、よくある名前（Red など）がほかのイベントやサーバーのロールと重なって見分けにくいため
 */
export function teamRoleName(eventName: string, teamName: string): string {
  return `${eventName} - ${teamName}`.slice(0, ROLE_NAME_MAX)
}

// チーム名の長さ。ロール名（100文字）とチャンネル名に収まり、ボードで読める長さにする
export const TEAM_NAME_MAX = 40

// 定員の上限。Discord のコマンドと Web の欄・API で同じにする。ずれると、選べるのに保存できない人数ができる
export const TEAM_CAPACITY_MAX = 50
