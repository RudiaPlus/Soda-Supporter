import { and, asc, count, desc, eq, inArray, lt, or, type SQL, sql } from 'drizzle-orm'
import { type JoinRefusal, selfJoinRefusal } from '../core/events.ts'
import type { AllowedGuilds } from '../core/guild-access.ts'
import { CREATE_ALL, columnsOf, type PlaceColumns, type TeamPlaces } from '../core/team-places.ts'
import type { Database } from './client.ts'
import { writeTransaction } from './exclusive.ts'
import {
  type EventJoinMode,
  type EventParticipant,
  type EventRow,
  eventParticipants,
  events,
  type Project,
  projects,
  type Team,
  type TeamMember,
  type TeamRole,
  teamMembers,
  teams,
} from './schema.ts'
import { deleteTeamWork, unassignFromTeam } from './tasks.ts'

// イベント・参加者・チームの読み書き
// Discord・Web・見回りが同時に書くので、数えてから足す操作はトランザクションの中で行う

export type EventView = { event: EventRow; project: Project }

export type NewEvent = {
  projectId: number
  guildId: string
  joinMode: EventJoinMode
  maxTeamSize: number | null
  organizerRoleId: string | null
  createdBy: string
}

export async function createEvent(db: Database, input: NewEvent, now: Date): Promise<EventRow> {
  const [row] = await db
    .insert(events)
    .values({ ...input, createdAt: now, updatedAt: now })
    .returning()
  if (!row) throw new Error(`イベントを保存できませんでした: ${input.projectId}`)
  return row
}

export async function getEvent(db: Database, projectId: number): Promise<EventView | undefined> {
  const [row] = await db
    .select({ event: events, project: projects })
    .from(events)
    .innerJoin(projects, eq(projects.id, events.projectId))
    .where(eq(events.projectId, projectId))
  return row
}

/** visible は見られる人の条件（project-access.ts） */
export async function listGuildEvents(
  db: Database,
  guildId: string,
  visible?: SQL,
): Promise<EventView[]> {
  return db
    .select({ event: events, project: projects })
    .from(events)
    .innerJoin(projects, eq(projects.id, events.projectId))
    .where(and(eq(events.guildId, guildId), visible))
    .orderBy(asc(projects.status), asc(projects.createdAt))
}

export type EventPatch = Partial<
  Pick<
    EventRow,
    'joinMode' | 'maxTeamSize' | 'registrationOpen' | 'formationLocked' | 'organizerRoleId'
  >
>

/** 読んだときの version のままなら書き換える。ほかで先に書き換えられていたら undefined */
export async function updateEvent(
  db: Database,
  projectId: number,
  patch: EventPatch,
  version: number,
  now: Date,
): Promise<EventRow | undefined> {
  const [row] = await db
    .update(events)
    .set({ ...patch, version: version + 1, updatedAt: now })
    .where(and(eq(events.projectId, projectId), eq(events.version, version)))
    .returning()
  return row
}

/** チームのチャンネルを入れるカテゴリー。Discord から ID が返るたびに保存する */
export async function saveCategoryIds(db: Database, projectId: number, categoryIds: string[]) {
  await db.update(events).set({ categoryIds }).where(eq(events.projectId, projectId))
}

// --- 参加者 ---

/** 「参加する」を押した。2回目以降は表示名の控えだけ新しくする */
export async function registerParticipant(
  db: Database,
  projectId: number,
  userId: string,
  displayName: string,
  now: Date,
): Promise<EventParticipant> {
  const [row] = await db
    .insert(eventParticipants)
    .values({ projectId, userId, displayName, joinedAt: now })
    .onConflictDoUpdate({
      target: [eventParticipants.projectId, eventParticipants.userId],
      set: { displayName },
    })
    .returning()
  if (!row) throw new Error(`参加を保存できませんでした: ${projectId}`)
  return row
}

export async function listParticipants(db: Database, projectId: number) {
  return db
    .select()
    .from(eventParticipants)
    .where(eq(eventParticipants.projectId, projectId))
    .orderBy(asc(eventParticipants.joinedAt), asc(eventParticipants.id))
}

/** 参加をやめた。チームに入っていれば抜ける（ロールは見回りが外す） */
export async function withdrawParticipant(
  db: Database,
  projectId: number,
  userId: string,
): Promise<boolean> {
  return writeTransaction(db, async (tx) => {
    const removed = await tx
      .delete(eventParticipants)
      .where(and(eq(eventParticipants.projectId, projectId), eq(eventParticipants.userId, userId)))
      .returning({ id: eventParticipants.id })
    await leaveIn(tx, projectId, userId)
    return removed.length > 0
  })
}

// --- チーム ---

export type NewTeam = {
  projectId: number
  name: string
  capacity: number | null
  recruiting: boolean
  createdBy: string
  // 使うロールとチャンネル。省くと全部新しく作る
  places?: TeamPlaces
}

/** チームを作る。同じイベントに同じ名前があれば作らずに undefined を返す */
export async function createTeam(
  db: Database,
  { places = CREATE_ALL, ...input }: NewTeam,
  now: Date,
): Promise<Team | undefined> {
  const [row] = await db
    .insert(teams)
    .values({ ...input, ...columnsOf(places), createdAt: now, updatedAt: now })
    .onConflictDoNothing()
    .returning()
  return row
}

export async function findTeam(db: Database, teamId: number) {
  return db.query.teams.findFirst({ where: eq(teams.id, teamId) })
}

export type TeamWithMembers = Team & { members: TeamMember[] }

/** イベントのチームを作った順に。抜けた途中の人（leaving）は数えない */
export async function listTeams(db: Database, projectId: number): Promise<TeamWithMembers[]> {
  const rows = await db
    .select()
    .from(teams)
    .where(eq(teams.projectId, projectId))
    .orderBy(asc(teams.id))
  if (rows.length === 0) return []
  const members = await db
    .select()
    .from(teamMembers)
    .where(
      and(
        inArray(
          teamMembers.teamId,
          rows.map((team) => team.id),
        ),
        eq(teamMembers.status, 'active'),
      ),
    )
    .orderBy(asc(teamMembers.joinedAt), asc(teamMembers.id))
  return rows.map((team) => ({
    ...team,
    members: members.filter((member) => member.teamId === team.id),
  }))
}

export type TeamPatch = Partial<Pick<Team, 'name' | 'capacity' | 'recruiting'>>

/** 名前や定員を変える。名前が変わったら Discord のロールとチャンネルも直すので、見回りに回す */
export async function updateTeam(
  db: Database,
  teamId: number,
  patch: TeamPatch,
  now: Date,
): Promise<Team | undefined> {
  const [row] = await db
    .update(teams)
    .set({ ...patch, ...(patch.name ? { syncState: 'pending' as const } : {}), updatedAt: now })
    .where(eq(teams.id, teamId))
    .returning()
  return row
}

export async function deleteTeam(db: Database, teamId: number) {
  await writeTransaction(db, async (tx) => {
    await deleteTeamWork(tx, teamId)
    await tx.delete(teamMembers).where(eq(teamMembers.teamId, teamId))
    await tx.delete(teams).where(eq(teams.id, teamId))
  })
}

/** 今入っているチーム（抜けた途中は除く） */
export async function membershipOf(
  db: Database,
  projectId: number,
  userId: string,
): Promise<TeamMember | undefined> {
  return db.query.teamMembers.findFirst({
    where: and(
      eq(teamMembers.projectId, projectId),
      eq(teamMembers.userId, userId),
      eq(teamMembers.status, 'active'),
    ),
  })
}

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0]

/** 今のチームを抜ける。ロールを外すまで行は残し、見回りに回す */
async function leaveIn(tx: Tx | Database, projectId: number, userId: string) {
  const left = await tx
    .update(teamMembers)
    .set({ status: 'leaving', roleSynced: false })
    .where(
      and(
        eq(teamMembers.projectId, projectId),
        eq(teamMembers.userId, userId),
        eq(teamMembers.status, 'active'),
      ),
    )
    .returning({ teamId: teamMembers.teamId })
  await markPending(
    tx,
    left.map((row) => row.teamId),
  )
  // 抜けたチームで担当していた未完了のタスクは、未割り当てに戻す。残ったメンバーが引き継げるように
  await unassignFromTeam(
    tx,
    left.map((row) => row.teamId),
    userId,
    new Date(),
  )
  return left.map((row) => row.teamId)
}

async function markPending(tx: Tx | Database, teamIds: number[]) {
  if (teamIds.length === 0) return
  await tx
    .update(teams)
    .set({ syncState: 'pending', syncAttempts: 0 })
    .where(inArray(teams.id, teamIds))
}

export async function leaveTeam(db: Database, projectId: number, userId: string) {
  return writeTransaction(db, (tx) => leaveIn(tx, projectId, userId))
}

export type JoinResult =
  | { ok: true; member: TeamMember; movedFrom: number | null }
  | { ok: false; reason: JoinRefusal | 'already' | 'gone' }

/**
 * チームに入れる。ほかのチームにいれば移る
 * - self: 参加者が自分で入る。募集中か・定員・チームの確定を確かめる
 * - assign: 運営が割り振る。確かめずに入れる（運営は定員を超えて入れることもある）
 * 数えてから足すまでを1つのトランザクションにして、同時に押しても定員を超えないようにする
 */
export async function joinTeam(
  db: Database,
  input: {
    teamId: number
    userId: string
    role: TeamRole
    addedBy: string
    by: 'self' | 'assign'
    event: Pick<
      EventRow,
      'joinMode' | 'maxTeamSize' | 'registrationOpen' | 'formationLocked' | 'organizerRoleId'
    >
  },
  now: Date,
): Promise<JoinResult> {
  return writeTransaction(db, async (tx) => {
    const team = await tx.query.teams.findFirst({ where: eq(teams.id, input.teamId) })
    if (!team) return { ok: false, reason: 'gone' }
    const current = await tx.query.teamMembers.findFirst({
      where: and(
        eq(teamMembers.projectId, team.projectId),
        eq(teamMembers.userId, input.userId),
        eq(teamMembers.status, 'active'),
      ),
    })
    if (current?.teamId === team.id) return { ok: false, reason: 'already' }

    if (input.by === 'self') {
      const [counted] = await tx
        .select({ value: count() })
        .from(teamMembers)
        .where(and(eq(teamMembers.teamId, team.id), eq(teamMembers.status, 'active')))
      const refusal = selfJoinRefusal(input.event, team, counted?.value ?? 0)
      if (refusal) return { ok: false, reason: refusal }
    }

    const movedFrom = current
      ? ((await leaveIn(tx, team.projectId, input.userId))[0] ?? null)
      : null
    const [member] = await tx
      .insert(teamMembers)
      .values({
        teamId: team.id,
        projectId: team.projectId,
        userId: input.userId,
        role: input.role,
        addedBy: input.addedBy,
        joinedAt: now,
      })
      .returning()
    if (!member) throw new Error(`チームに入れられませんでした: ${team.id}`)
    await markPending(tx, [team.id])
    return { ok: true, member, movedFrom }
  })
}

export async function setMemberRole(db: Database, memberId: number, role: TeamRole) {
  await db.update(teamMembers).set({ role }).where(eq(teamMembers.id, memberId))
}

// --- Discord との同期（services/team-sync.ts から使う） ---

// 失敗したチームを何回までやり直すか。権限が足りないなどで失敗し続けるときに、毎回 Discord を叩かないため
export const TEAM_SYNC_MAX_ATTEMPTS = 5

export async function listTeamsToSync(
  db: Database,
  limit = 10,
  allowed?: AllowedGuilds,
): Promise<Team[]> {
  return db
    .select()
    .from(teams)
    .where(
      and(
        or(
          eq(teams.syncState, 'pending'),
          and(eq(teams.syncState, 'error'), lt(teams.syncAttempts, TEAM_SYNC_MAX_ATTEMPTS)),
        ),
        allowed &&
          inArray(
            teams.projectId,
            db
              .select({ id: projects.id })
              .from(projects)
              .where(inArray(projects.guildId, [...allowed])),
          ),
      ),
    )
    .orderBy(asc(teams.updatedAt))
    .limit(limit)
}

export type TeamDiscordPatch = Partial<
  Pick<
    Team,
    | 'roleId'
    | 'textChannelId'
    | 'voiceChannelId'
    | 'grantedChannelIds'
    | 'boardMessageId'
    | 'boardSignature'
  >
>

export async function saveTeamDiscord(db: Database, teamId: number, patch: TeamDiscordPatch) {
  await db.update(teams).set(patch).where(eq(teams.id, teamId))
}

export async function setTeamSync(
  db: Database,
  teamId: number,
  result: { ok: true } | { ok: false; error: string },
  now: Date,
) {
  await db
    .update(teams)
    .set(
      result.ok
        ? { syncState: 'synced', syncError: null, syncAttempts: 0, updatedAt: now }
        : {
            syncState: 'error',
            syncError: result.error,
            syncAttempts: sql`${teams.syncAttempts} + 1`,
            updatedAt: now,
          },
    )
    .where(eq(teams.id, teamId))
}

/** ロールを付け外しする相手（付けていない人と、抜けた途中の人） */
export async function membersToSync(db: Database, teamId: number): Promise<TeamMember[]> {
  return db
    .select()
    .from(teamMembers)
    .where(
      and(
        eq(teamMembers.teamId, teamId),
        or(eq(teamMembers.status, 'leaving'), eq(teamMembers.roleSynced, false)),
      ),
    )
}

export async function markRoleSynced(db: Database, memberId: number) {
  await db.update(teamMembers).set({ roleSynced: true }).where(eq(teamMembers.id, memberId))
}

/** ロールを外し終えた、またはサーバーにもういない人の行を消す */
export async function forgetMember(db: Database, memberId: number) {
  await db.delete(teamMembers).where(eq(teamMembers.id, memberId))
}

/** チームの並び（作った順）での位置。カテゴリーを決めるのに使う */
export async function teamIndexOf(db: Database, projectId: number, teamId: number) {
  const [row] = await db
    .select({ value: count() })
    .from(teams)
    .where(and(eq(teams.projectId, projectId), lt(teams.id, teamId)))
  return row?.value ?? 0
}

/** 本人のデータを消すときに、参加とチームから外す。ロールを外すまで、抜けた途中の行だけを残す */
export async function forgetEventUser(db: Database, userId: string): Promise<number> {
  return writeTransaction(db, async (tx) => {
    const removed = await tx
      .delete(eventParticipants)
      .where(eq(eventParticipants.userId, userId))
      .returning({ projectId: eventParticipants.projectId })
    const memberships = await tx
      .select({ projectId: teamMembers.projectId })
      .from(teamMembers)
      .where(and(eq(teamMembers.userId, userId), eq(teamMembers.status, 'active')))
    for (const { projectId } of memberships) await leaveIn(tx, projectId, userId)
    return removed.length
  })
}

/** イベントのチームをすべて見回りの列に戻す。運営ロールを変えたときなど、チャンネルの権限を書き直すため */
export async function requeueEventTeams(db: Database, projectId: number, now: Date) {
  await db
    .update(teams)
    .set({ syncState: 'pending', syncAttempts: 0, updatedAt: now })
    .where(eq(teams.projectId, projectId))
}

/**
 * テキストチャンネルからチームを探す。チームのチャンネルで打ったコマンドを、そのチームのことと読むため
 * 既存のチャンネルは、終了したイベントのチームも使っていることがあるので、進行中のものを先にする
 */
export async function findTeamByChannel(db: Database, channelId: string) {
  const [row] = await db
    .select({ team: teams })
    .from(teams)
    .innerJoin(projects, eq(projects.id, teams.projectId))
    .where(eq(teams.textChannelId, channelId))
    .orderBy(asc(projects.status), desc(teams.id))
    .limit(1)
  return row?.team
}

/** チームの全部の行。抜けた途中の人も含める */
export async function allMembers(db: Database, teamId: number): Promise<TeamMember[]> {
  return db.select().from(teamMembers).where(eq(teamMembers.teamId, teamId))
}

/** 使うロールとチャンネルを選び直す。前のものの後片付け（services/team-sync.ts の relinkTeam）を終えてから呼ぶ */
export async function saveTeamPlaces(
  db: Database,
  teamId: number,
  patch: Partial<PlaceColumns> & TeamDiscordPatch,
  roleChanged: boolean,
  now: Date,
) {
  await writeTransaction(db, async (tx) => {
    await tx
      .update(teams)
      .set({ ...patch, syncState: 'pending', syncError: null, syncAttempts: 0, updatedAt: now })
      .where(eq(teams.id, teamId))
    if (!roleChanged) return
    // 前のロールは外し終えているので、抜けた途中の人はここで消し、残った人には新しいロールを付け直す
    await tx
      .delete(teamMembers)
      .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.status, 'leaving')))
    await tx.update(teamMembers).set({ roleSynced: false }).where(eq(teamMembers.teamId, teamId))
  })
}

/**
 * サーバーのチームが使っているロールとチャンネル。ID → チーム名
 * 同じロールを2つのチームで使うと、片方を抜けただけでロールが外れるので、選べないようにするため
 * 終了したイベントの既存のものは、次のイベントでまた使えるように除く
 * ソーダが作ったものは、そのチームを消すと一緒に消えるので、終了していても除かない
 */
export async function placesInUse(
  db: Database,
  guildId: string,
  // このチームが選んでいる既存のものは、そのまま選び続けられる
  exceptTeamId?: number,
): Promise<Map<string, string>> {
  const rows = await db
    .select({ team: teams, status: projects.status })
    .from(teams)
    .innerJoin(projects, eq(projects.id, teams.projectId))
    .where(eq(projects.guildId, guildId))
  const used = new Map<string, string>()
  for (const { team, status } of rows) {
    for (const [source, id] of [
      [team.roleSource, team.roleId],
      [team.textSource, team.textChannelId],
      [team.voiceSource, team.voiceChannelId],
    ] as const) {
      if (!id) continue
      if (source === 'existing' && (status === 'ended' || team.id === exceptTeamId)) continue
      used.set(id, team.name)
    }
  }
  return used
}
