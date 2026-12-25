import { CHANNEL_NAME_MAX, teamChannelName, teamRoleName } from '../core/events.ts'
import type { AllowedGuilds } from '../core/guild-access.ts'
import { budgetProblem, categoryIndexFor, categoryName } from '../core/team-layout.ts'
import {
  type ChannelPlace,
  columnsOf,
  type PlaceColumns,
  placesOf,
  type TeamPlaces,
} from '../core/team-places.ts'
import type { Database } from '../db/client.ts'
import {
  allMembers,
  deleteTeam,
  findTeam,
  forgetMember,
  getEvent,
  listTeamsToSync,
  markRoleSynced,
  membersToSync,
  saveCategoryIds,
  saveTeamDiscord,
  saveTeamPlaces,
  setTeamSync,
  type TeamDiscordPatch,
  teamIndexOf,
} from '../db/events.ts'
import type { Team } from '../db/schema.ts'
import {
  type GuildCapabilities,
  type GuildGateway,
  isRefused,
  LINK_ALLOW,
  missingPermissionsError,
  type Overwrite,
  type Permission,
  SyncError,
  syncErrorOf,
} from './discord-guild.ts'
import type { ChannelGateway } from './gateway.ts'
import { guildTranslator } from './locale.ts'
import { refreshTeamBoard } from './team-board.ts'

// イベントのチームを、Discord のロールとチャンネルに合わせる
// DB が正しい状態で、Discord をそれに近づける。何度呼んでも同じ結果になるように書き、
// 途中で失敗しても、保存した ID から続きを作れるようにする

const MEMBER_ALLOW: readonly Permission[] = [
  'ViewChannel',
  'SendMessages',
  'ReadMessageHistory',
  'Connect',
  'Speak',
]
// イベントが終わったら、チームのチャンネルは読むだけにする（消さない。あとで見返せるように）
const ARCHIVED_DENY: readonly Permission[] = ['SendMessages', 'Connect', 'Speak']
// Bot 自身にも許可を付ける。付けないと、自分で作ったチャンネルに入れなくなるため
const BOT_ALLOW: readonly Permission[] = [
  'ViewChannel',
  'SendMessages',
  'ReadMessageHistory',
  'ManageChannels',
  'PinMessages',
  'Connect',
]

export type OverwriteInput = {
  everyoneRoleId: string
  botUserId: string
  teamRoleId: string
  organizerRoleId: string | null
  archived: boolean
}

/** チームのチャンネルの権限。チームのロールと運営だけが見られる */
export function teamOverwrites(input: OverwriteInput): Overwrite[] {
  const member: Pick<Overwrite, 'allow' | 'deny'> = input.archived
    ? { allow: ['ViewChannel', 'ReadMessageHistory'], deny: ARCHIVED_DENY }
    : { allow: MEMBER_ALLOW }
  return [
    { id: input.everyoneRoleId, type: 'role', deny: ['ViewChannel'] },
    { id: input.teamRoleId, type: 'role', ...member },
    ...(input.organizerRoleId
      ? [{ id: input.organizerRoleId, type: 'role' as const, allow: MEMBER_ALLOW }]
      : []),
    { id: input.botUserId, type: 'member', allow: BOT_ALLOW },
  ]
}

/** カテゴリーの権限。中のチャンネルは自分の権限を持つので、ここではほかの人に見えないことだけを決める */
export function categoryOverwrites(caps: Pick<GuildCapabilities, 'everyoneRoleId' | 'botUserId'>) {
  return [
    { id: caps.everyoneRoleId, type: 'role', deny: ['ViewChannel'] },
    { id: caps.botUserId, type: 'member', allow: BOT_ALLOW },
  ] satisfies Overwrite[]
}

// 同じサーバーへの操作は1つずつ行う。並べて作ると、カテゴリーを2つ作ってしまうことなどがあるため
// Bot は1台で動かす前提（docs/deploy.md）なので、プロセスの中で順番を守れば足りる
const chains = new Map<string, Promise<unknown>>()

export function serialized<T>(guildId: string, task: () => Promise<T>): Promise<T> {
  const previous = chains.get(guildId) ?? Promise.resolve()
  const next = previous.then(task, task)
  chains.set(
    guildId,
    next.catch(() => {}),
  )
  return next
}

export type SyncOutcome = 'synced' | 'error' | 'gone'

/** 1つのチームを Discord に合わせる */
export async function reconcileTeam(
  db: Database,
  gateway: GuildGateway,
  teamId: number,
  now: Date,
): Promise<SyncOutcome> {
  const guildId = await guildOfTeam(db, teamId)
  if (!guildId) return 'gone'

  return serialized(guildId, async (): Promise<SyncOutcome> => {
    // 順番を待つ間に、使うロールやチャンネルを選び直されていることがあるので、ここで読む
    const team = await findTeam(db, teamId)
    const view = team && (await getEvent(db, team.projectId))
    if (!team || !view) return 'gone'
    const { event, project } = view
    try {
      const caps = await gateway.capabilities(guildId)
      if (caps.missing.length > 0) throw new SyncError(missingPermissionsError(caps.missing))

      const roleId = await ensureRole(db, gateway, guildId, team, view.project.name, caps)
      const creates = team.textSource === 'created' || team.voiceSource === 'created'
      const categoryId = creates
        ? await ensureCategory(db, gateway, guildId, team, caps, {
            projectName: project.name,
            categoryIds: event.categoryIds,
          })
        : null
      const overwrites = teamOverwrites({
        everyoneRoleId: caps.everyoneRoleId,
        botUserId: caps.botUserId,
        teamRoleId: roleId,
        organizerRoleId: event.organizerRoleId,
        archived: project.status === 'ended',
      })
      for (const kind of ['text', 'voice'] as const) {
        const source = team[sourceKey[kind]]
        if (source === 'existing') await linkChannel(db, gateway, guildId, team.id, kind, roleId)
        else if (source === 'created' && categoryId) {
          await ensureChannel(db, gateway, guildId, team, kind, categoryId, overwrites, caps)
        }
      }
      await syncMembers(db, gateway, guildId, team.id, roleId)

      await setTeamSync(db, team.id, { ok: true }, now)
      return 'synced'
    } catch (error) {
      await setTeamSync(db, team.id, { ok: false, error: syncErrorOf(error) }, now)
      throw error
    }
  }).catch(() => 'error' as const)
}

const sourceKey = { text: 'textSource', voice: 'voiceSource' } as const
const channelKey = { text: 'textChannelId', voice: 'voiceChannelId' } as const

async function guildOfTeam(db: Database, teamId: number) {
  const team = await findTeam(db, teamId)
  return team && (await getEvent(db, team.projectId))?.project.guildId
}

/**
 * 既存のチャンネルを、チームのロールの人が使えるようにする
 * 名前とほかの権限は運営が決めたものなので触らない。終了したイベントでも、読むだけにはしない
 */
async function linkChannel(
  db: Database,
  gateway: GuildGateway,
  guildId: string,
  teamId: number,
  kind: ChannelPlace,
  roleId: string,
) {
  // テキストとボイスで続けて書くので、足した許可の控えは読み直してから足す
  const team = await findTeam(db, teamId)
  const channelId = team?.[channelKey[kind]]
  if (!team || !channelId || !(await gateway.exists(guildId, 'channel', channelId))) {
    throw new SyncError('place-missing')
  }
  if (await gateway.grantRole(guildId, channelId, roleId, LINK_ALLOW[kind])) {
    await saveTeamDiscord(db, teamId, {
      grantedChannelIds: [...new Set([...team.grantedChannelIds, channelId])],
    })
  }
}

async function ensureRole(
  db: Database,
  gateway: GuildGateway,
  guildId: string,
  team: Team,
  eventName: string,
  caps: GuildCapabilities,
): Promise<string> {
  if (team.roleSource === 'existing') {
    if (team.roleId && (await gateway.exists(guildId, 'role', team.roleId))) return team.roleId
    // 運営が選んだロールの代わりを勝手に作らず、選び直してもらう
    throw new SyncError('place-missing')
  }
  const name = teamRoleName(eventName, team.name)
  if (team.roleId && (await gateway.exists(guildId, 'role', team.roleId))) {
    // 名前を変えたときに合わせる。同じ名前なら Discord 側で何も起きない
    await gateway.renameRole(guildId, team.roleId, name)
    return team.roleId
  }
  if (budgetProblem({ channels: caps.channels, roles: caps.roles }, 1, 0) === 'roles') {
    throw new SyncError('limit')
  }
  const roleId = await gateway.createRole(guildId, name)
  await saveTeamDiscord(db, team.id, { roleId })
  return roleId
}

async function ensureCategory(
  db: Database,
  gateway: GuildGateway,
  guildId: string,
  team: Team,
  caps: GuildCapabilities,
  event: { projectName: string; categoryIds: string[] },
): Promise<string> {
  const index = categoryIndexFor(await teamIndexOf(db, team.projectId, team.id))
  const existing = event.categoryIds[index]
  if (existing && (await gateway.exists(guildId, 'channel', existing))) return existing
  if (budgetProblem({ channels: caps.channels, roles: caps.roles }, 1, 1)) {
    throw new SyncError('limit')
  }
  const categoryId = await gateway.createChannel(guildId, {
    name: categoryName(event.projectName, index),
    kind: 'category',
    overwrites: categoryOverwrites(caps),
  })
  // 他のチームの作成と同時に書いても消えないよう、読み直してから足す
  const latest = (await getEvent(db, team.projectId))?.event.categoryIds ?? event.categoryIds
  const next = [...latest]
  next[index] = categoryId
  await saveCategoryIds(db, team.projectId, next)
  return categoryId
}

async function ensureChannel(
  db: Database,
  gateway: GuildGateway,
  guildId: string,
  team: Team,
  kind: 'text' | 'voice',
  parentId: string,
  overwrites: readonly Overwrite[],
  caps: GuildCapabilities,
) {
  const key = channelKey[kind]
  // テキストチャンネルは小文字・空白なしの名前になるので先にそろえる。ボイスはそのまま使える
  const name = kind === 'text' ? teamChannelName(team.name) : team.name
  const current = team[key]
  if (current && (await gateway.exists(guildId, 'channel', current))) {
    await gateway.setOverwrites(guildId, current, overwrites)
    await gateway.renameChannel(guildId, current, name)
    return current
  }
  if (budgetProblem({ channels: caps.channels, roles: caps.roles }, 0, 1)) {
    throw new SyncError('limit')
  }
  const channelId = await gateway.createChannel(guildId, { name, kind, parentId, overwrites })
  await saveTeamDiscord(db, team.id, { [key]: channelId })
  return channelId
}

async function syncMembers(
  db: Database,
  gateway: GuildGateway,
  guildId: string,
  teamId: number,
  roleId: string,
) {
  for (const member of await membersToSync(db, teamId)) {
    if (member.status === 'leaving') {
      await gateway.removeRole(guildId, member.userId, roleId)
      await forgetMember(db, member.id)
      continue
    }
    const result = await gateway.addRole(guildId, member.userId, roleId)
    // サーバーにもういない人はチームから外す（抜けた通知は来ないので、ここで気づく）
    if (result === 'gone') await forgetMember(db, member.id)
    else await markRoleSynced(db, member.id)
  }
}

/** 見回り。作っている途中か、失敗したチームを続きから作る */
export async function syncTeams(
  db: Database,
  gateway: GuildGateway,
  now: Date,
  // チームのボードを出す先。作り終えたチームのチャンネルに出す（テストでは省ける）
  channels?: ChannelGateway,
  allowed?: AllowedGuilds,
): Promise<Record<SyncOutcome, number>> {
  const result: Record<SyncOutcome, number> = { synced: 0, error: 0, gone: 0 }
  for (const team of await listTeamsToSync(db, undefined, allowed)) {
    const outcome = await reconcileTeam(db, gateway, team.id, now)
    result[outcome] += 1
    if (outcome === 'synced' && channels) {
      // ボードを出せなくてもチームはできているので、次の変更のときにもう一度試す
      await refreshTeamBoard(db, channels, team.id, now).catch(() => {})
    }
  }
  return result
}

/**
 * チームを消す。チャンネルは消さずに名前の頭に「削除済み」を付けて残す（話した中身を誤って失わないため）
 * ロールは消す。ロールの数には上限があるのと、消すとメンバーはチャンネルを見られなくなり、運営だけが読めるようになる
 * 既存のロールとチャンネルは運営の持ち物なので、付けたロールも含めてそのまま残し、チームのボードだけを片付ける
 */
export async function removeTeam(
  db: Database,
  gateway: GuildGateway,
  team: Team,
  channels?: ChannelGateway,
) {
  const guildId = await guildOfTeam(db, team.id)
  if (guildId) {
    await serialized(guildId, async () => {
      if (team.textSource === 'existing') await removeBoard(team, channels)
      else await retireChannel(db, gateway, guildId, team, 'text')
      if (team.voiceSource === 'created') {
        await retireChannel(db, gateway, guildId, team, 'voice')
      }
      if (team.roleSource === 'created' && team.roleId) {
        await gateway.deleteRole(guildId, team.roleId)
      }
    })
  }
  await deleteTeam(db, team.id)
}

/** ソーダが作ったチャンネルを使わなくなった。名前の頭に「削除済み」を付けて残す */
async function retireChannel(
  db: Database,
  gateway: GuildGateway,
  guildId: string,
  team: Team,
  kind: ChannelPlace,
) {
  const channelId = team[channelKey[kind]]
  if (!channelId) return
  const t = await guildTranslator(db, guildId)
  const name =
    kind === 'text'
      ? t('events:removedText', { name: teamChannelName(team.name) })
      : t('events:removedVoice', { name: team.name })
  await renameIfExists(gateway, guildId, channelId, name.slice(0, CHANNEL_NAME_MAX))
}

/** 既存のチャンネルは使われ続けるので、描き直されなくなったボードを残さない */
async function removeBoard(team: Team, channels: ChannelGateway | undefined) {
  if (!channels || !team.textChannelId || !team.boardMessageId) return
  // 先に手で消されていたり、入れなくなっていたりしても、ほかの片付けは進める
  await channels.remove(team.textChannelId, team.boardMessageId).catch(() => {})
}

/** Discord を操作する道具が無く、前のロールやチャンネルを片付けられない */
export class CannotRelink extends Error {}

/**
 * チームが使うロールとチャンネルを選び直す。前のものを片付けて保存し、新しいものは見回りが反映する
 * ソーダが作ったものは、チームを消すときと同じく、ロールは消し、チャンネルは「削除済み」を付けて残す
 * 既存のものは、ソーダが付けたロールと足した許可だけを外す。選び間違えたロールの人が、チームの話を読み続けないように
 */
export async function relinkTeam(
  db: Database,
  tools: { guild?: GuildGateway; channels?: ChannelGateway },
  teamId: number,
  next: TeamPlaces,
  now: Date,
) {
  const guildId = await guildOfTeam(db, teamId)
  if (!guildId) return
  await serialized(guildId, async () => {
    const team = await findTeam(db, teamId)
    if (!team) return
    const current = placesOf(team)
    const roleChanged = current.role !== next.role
    const changed = (['text', 'voice'] as const).filter((kind) => current[kind] !== next[kind])
    const columns = columnsOf(next)
    const patch: Partial<PlaceColumns> & TeamDiscordPatch = {}

    const leftBehind =
      (roleChanged && team.roleId) || changed.some((kind) => team[channelKey[kind]] !== null)
    if (leftBehind && !tools.guild) throw new CannotRelink()

    // 足した許可は、チャンネルを替えたらその分を、ロールを替えたら全部を外す
    const dropped = team.grantedChannelIds.filter(
      (id) => roleChanged || changed.some((kind) => team[channelKey[kind]] === id),
    )
    if (tools.guild) {
      for (const id of dropped) {
        if (team.roleId) await revokeQuietly(tools.guild, guildId, id, team.roleId)
      }
      for (const kind of changed) {
        if (team[sourceKey[kind]] === 'created') {
          await retireChannel(db, tools.guild, guildId, team, kind)
        }
      }
      if (roleChanged && team.roleId) await dropRole(db, tools.guild, guildId, team, team.roleId)
    }
    if (dropped.length > 0) {
      patch.grantedChannelIds = team.grantedChannelIds.filter((id) => !dropped.includes(id))
    }
    if (roleChanged) {
      patch.roleSource = columns.roleSource
      patch.roleId = columns.roleId
    }
    for (const kind of changed) {
      patch[sourceKey[kind]] = columns[sourceKey[kind]]
      patch[channelKey[kind]] = columns[channelKey[kind]]
    }
    if (changed.includes('text')) {
      if (team.textSource === 'existing') await removeBoard(team, tools.channels)
      patch.boardMessageId = null
      patch.boardSignature = null
    }
    // 何も替えていなくても見回りに回す。Discord の側を直したあと、保存し直せばもう一度試せるように
    await saveTeamPlaces(db, team.id, patch, roleChanged, now)
  })
}

/** 前のロールを使うのをやめる。既存のロールは消さずに、チームの人から外す */
async function dropRole(
  db: Database,
  gateway: GuildGateway,
  guildId: string,
  team: Team,
  roleId: string,
) {
  if (team.roleSource === 'created') return gateway.deleteRole(guildId, roleId)
  if (!(await gateway.exists(guildId, 'role', roleId))) return
  for (const member of await allMembers(db, team.id)) {
    await gateway.removeRole(guildId, member.userId, roleId)
  }
}

/** Bot が入れなくなったチャンネルの許可は外せない。そこで止めると選び直せなくなるので、先へ進む */
async function revokeQuietly(
  gateway: GuildGateway,
  guildId: string,
  channelId: string,
  roleId: string,
) {
  await gateway.revokeRole(guildId, channelId, roleId).catch((error) => {
    if (!isRefused(error)) throw error
    console.warn(`[soda] チャンネル ${channelId} からロール ${roleId} の許可を外せませんでした`)
  })
}

/** 運営が先に手で消していたら、何もしない */
async function renameIfExists(
  gateway: GuildGateway,
  guildId: string,
  channelId: string,
  name: string,
) {
  if (await gateway.exists(guildId, 'channel', channelId)) {
    await gateway.renameChannel(guildId, channelId, name)
  }
}
