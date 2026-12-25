import { inviteUrl } from '../config/invite.ts'
import { parseDescription } from '../core/description.ts'
import { capacityOf, TEAM_CAPACITY_MAX, TEAM_NAME_MAX } from '../core/events.ts'
import { placesOf, type TeamPlaces } from '../core/team-places.ts'
import type { EventView, TeamWithMembers } from '../db/events.ts'
import { DEADLINE_TITLE_MAX, PROJECT_NAME_MAX } from '../db/projects.ts'
import type { EventParticipant } from '../db/schema.ts'
import { eventJoinModes, projectVisibilities } from '../db/schema.ts'
import { parseSyncError } from '../services/discord-guild.ts'
import { boardUrl } from '../ui/projects.ts'
import type {
  ApiEvent,
  ApiTeam,
  AssignInput,
  BoardMove,
  DeadlineInput,
  EventSettings,
  EventUpdate,
  ProjectCreate,
  ProjectUpdate,
  TeamInput,
} from './api-types.ts'

// イベントの API が返す形を組み立てる。通信をしない純粋な関数にしてテストしやすくする

function syncErrorView(value: string | null): Pick<ApiTeam, 'syncError' | 'missingPermissions'> {
  if (!value) return { syncError: null, missingPermissions: [] }
  const { reason, missing } = parseSyncError(value)
  return { syncError: reason, missingPermissions: missing }
}

export function buildEventView(input: {
  view: EventView
  teams: readonly TeamWithMembers[]
  participants: readonly EventParticipant[]
  channelName: string | null
  canManage: boolean
  canEditRole: boolean
  canDelete: boolean
  // Bot のアプリケーション ID。無ければ招待 URL を出さない
  applicationId?: string
}): ApiEvent {
  const { view, teams, participants, channelName, canManage, canEditRole, canDelete } = input
  const { event, project } = view
  // 名前は「参加する」を押したときの表示名の控え。控えが無い人（古い割り振りなど）は ID のまま
  const names = new Map(participants.map((p) => [p.userId, p.displayName]))
  const nameOf = (userId: string) => names.get(userId) ?? userId
  const teamOf = new Map(teams.flatMap((team) => team.members.map((m) => [m.userId, team.id])))

  const apiTeams = teams.map(
    (team): ApiTeam => ({
      id: team.id,
      name: team.name,
      capacity: team.capacity,
      effectiveCapacity: capacityOf(team, event),
      recruiting: team.recruiting,
      members: team.members.map((m) => ({
        userId: m.userId,
        name: nameOf(m.userId),
        leader: m.role === 'leader',
      })),
      sync: team.syncState,
      ...syncErrorView(team.syncError),
      textChannelId: team.textChannelId,
      places: canManage ? placesOf(team) : null,
    }),
  )

  return {
    id: project.id,
    name: project.name,
    status: project.status,
    channelName,
    boardUrl: boardUrl(project) ?? null,
    joinMode: event.joinMode,
    maxTeamSize: event.maxTeamSize,
    registrationOpen: event.registrationOpen,
    formationLocked: event.formationLocked,
    canManage,
    canEditRole,
    canDelete,
    eventsInviteUrl:
      canManage && input.applicationId ? inviteUrl(input.applicationId, 'events') : null,
    organizerRoleId: event.organizerRoleId,
    channelId: project.channelId,
    teams: apiTeams,
    participants: canManage
      ? participants.map((p) => ({
          userId: p.userId,
          name: p.displayName,
          teamId: teamOf.get(p.userId) ?? null,
        }))
      : null,
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isSnowflake = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{17,20}$/.test(value)

const isCapacity = (value: unknown): value is number | null =>
  value === null ||
  (Number.isInteger(value) && Number(value) >= 1 && Number(value) <= TEAM_CAPACITY_MAX)

/** イベントの設定。足りない項目は undefined にする（部分的な変更に使えるように） */
function parseSettings(value: Record<string, unknown>): Partial<EventSettings> | undefined {
  const settings: Partial<EventSettings> = {}
  if (value.joinMode !== undefined) {
    if (!(eventJoinModes as readonly unknown[]).includes(value.joinMode)) return undefined
    settings.joinMode = value.joinMode as EventSettings['joinMode']
  }
  if (value.maxTeamSize !== undefined) {
    if (!isCapacity(value.maxTeamSize)) return undefined
    settings.maxTeamSize = value.maxTeamSize
  }
  if (value.organizerRoleId !== undefined) {
    if (value.organizerRoleId !== null && !isSnowflake(value.organizerRoleId)) return undefined
    settings.organizerRoleId = value.organizerRoleId
  }
  return settings
}

export function parseEventUpdate(value: unknown): EventUpdate | undefined {
  if (!isRecord(value)) return undefined
  const settings = parseSettings(value)
  if (!settings) return undefined
  const update: EventUpdate = { ...settings }
  for (const key of ['registrationOpen', 'formationLocked'] as const) {
    if (value[key] === undefined) continue
    if (typeof value[key] !== 'boolean') return undefined
    update[key] = value[key]
  }
  return Object.keys(update).length > 0 ? update : undefined
}

/** イベントとして作るときの設定。全部そろっていること */
export function parseEventSettings(value: unknown): EventSettings | undefined {
  if (!isRecord(value)) return undefined
  const settings = parseSettings(value)
  if (!settings?.joinMode) return undefined
  return {
    joinMode: settings.joinMode,
    maxTeamSize: settings.maxTeamSize ?? null,
    organizerRoleId: settings.organizerRoleId ?? null,
  }
}

function parseName(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const name = value.trim()
  return name.length > 0 && name.length <= max ? name : undefined
}

export function parseProjectCreate(value: unknown): ProjectCreate | undefined {
  if (!isRecord(value)) return undefined
  const name = parseName(value.name, PROJECT_NAME_MAX)
  if (!name || !isSnowflake(value.channelId)) return undefined
  if (value.event === undefined) return { name, channelId: value.channelId }
  const event = parseEventSettings(value.event)
  return event ? { name, channelId: value.channelId, event } : undefined
}

export function parseProjectUpdate(value: unknown): ProjectUpdate | undefined {
  if (!isRecord(value)) return undefined
  if (value.visibility !== undefined) {
    const visibility = projectVisibilities.find((one) => one === value.visibility)
    return visibility && { visibility }
  }
  const name = parseName(value.name, PROJECT_NAME_MAX)
  return name ? { name } : undefined
}

export function parseBoardMove(value: unknown): BoardMove | undefined {
  return isRecord(value) && isSnowflake(value.channelId)
    ? { channelId: value.channelId }
    : undefined
}

/** 締め切りを足す（required）・変える。日時は ISO 8601 */
export function parseDeadlineInput(value: unknown, required: boolean): DeadlineInput | undefined {
  if (!isRecord(value)) return undefined
  const input: DeadlineInput = {}
  if (value.title !== undefined) {
    const title = parseName(value.title, DEADLINE_TITLE_MAX)
    if (!title) return undefined
    input.title = title
  }
  if (value.description !== undefined) {
    const description = parseDescription(value.description)
    if (description === undefined) return undefined
    input.description = description
  }
  if (value.dueAt !== undefined) {
    if (typeof value.dueAt !== 'string' || Number.isNaN(Date.parse(value.dueAt))) return undefined
    input.dueAt = new Date(value.dueAt).toISOString()
  }
  if (value.status !== undefined) {
    if (value.status !== 'done' && value.status !== 'cancelled' && value.status !== 'open') {
      return undefined
    }
    input.status = value.status
  }
  if (required) return input.title && input.dueAt && !input.status ? input : undefined
  return Object.keys(input).length > 0 ? input : undefined
}

function parsePlaces(value: unknown): TeamPlaces | undefined {
  if (!isRecord(value)) return undefined
  const { role, text, voice } = value
  const channel = (choice: unknown): choice is string =>
    choice === 'create' || choice === 'none' || isSnowflake(choice)
  // ロールが無いと、だれがチームのチャンネルを見てよいかを決められないので、「使わない」は選べない
  if (!(role === 'create' || isSnowflake(role)) || !channel(text) || !channel(voice)) {
    return undefined
  }
  return { role, text, voice }
}

/** チームを作る・変える。required が true なら名前が要る（作るとき） */
export function parseTeamInput(value: unknown, required: boolean): TeamInput | undefined {
  if (!isRecord(value)) return undefined
  const input: TeamInput = {}
  if (value.name !== undefined) {
    if (typeof value.name !== 'string') return undefined
    const name = value.name.trim()
    if (name.length === 0 || name.length > TEAM_NAME_MAX) return undefined
    input.name = name
  } else if (required) return undefined
  if (value.capacity !== undefined) {
    if (!isCapacity(value.capacity)) return undefined
    input.capacity = value.capacity
  }
  if (value.recruiting !== undefined) {
    if (typeof value.recruiting !== 'boolean') return undefined
    input.recruiting = value.recruiting
  }
  if (value.places !== undefined) {
    const places = parsePlaces(value.places)
    if (!places) return undefined
    input.places = places
  }
  return required || Object.keys(input).length > 0 ? input : undefined
}

export function parseAssignInput(value: unknown): AssignInput | undefined {
  if (!isRecord(value)) return undefined
  const { teamId, leader } = value
  if (teamId !== null && !(Number.isInteger(teamId) && Number(teamId) > 0)) return undefined
  if (leader !== undefined && typeof leader !== 'boolean') return undefined
  return { teamId: teamId as number | null, ...(leader === undefined ? {} : { leader }) }
}

export const isUserId = (value: string) => /^\d{17,20}$/.test(value)
