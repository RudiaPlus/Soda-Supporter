import { beforeEach, describe, expect, it } from 'vitest'
import { TEAMS_PER_CATEGORY } from '../../src/core/team-layout.ts'
import type { TeamPlaces } from '../../src/core/team-places.ts'
import type { Database } from '../../src/db/client.ts'
import {
  createEvent,
  createTeam,
  findTeam,
  findTeamByChannel,
  getEvent,
  joinTeam,
  leaveTeam,
  listTeams,
  placesInUse,
} from '../../src/db/events.ts'
import { addDeadline, createProject, endProject, findProject } from '../../src/db/projects.ts'
import type { EventRow } from '../../src/db/schema.ts'
import { refreshProjectBoard } from '../../src/services/project-board.ts'
import {
  CannotRelink,
  reconcileTeam,
  relinkTeam,
  removeTeam,
  syncTeams,
} from '../../src/services/team-sync.ts'
import { memoryDatabase } from '../helpers/db.ts'
import { fakeGateway, messageText } from '../helpers/gateway.ts'
import { type FakeGuild, fakeGuildGateway } from '../helpers/guild-gateway.ts'

const now = new Date('2026-11-30T03:00:00Z')

let db: Database
let guild: FakeGuild
let event: EventRow

beforeEach(async () => {
  db = await memoryDatabase()
  guild = fakeGuildGateway()
  const project = await createProject(
    db,
    { guildId: 'g', channelId: 'c', name: 'ゲームジャム', createdBy: 'organizer' },
    now,
  )
  if (!project) throw new Error('プロジェクトを作れませんでした')
  event = await createEvent(
    db,
    {
      projectId: project.id,
      guildId: 'g',
      joinMode: 'both',
      maxTeamSize: 4,
      organizerRoleId: 'organizers',
      createdBy: 'organizer',
    },
    now,
  )
})

async function team(name: string) {
  const created = await createTeam(
    db,
    { projectId: event.projectId, name, capacity: null, recruiting: true, createdBy: 'organizer' },
    now,
  )
  if (!created) throw new Error('チームを作れませんでした')
  return created
}

const assign = (teamId: number, userId: string) =>
  joinTeam(db, { teamId, userId, role: 'member', addedBy: 'organizer', by: 'assign', event }, now)

describe('チームを Discord に合わせる', () => {
  it('登録していないサーバーには作らず、登録すれば作る', async () => {
    await team('Red')
    expect((await syncTeams(db, guild, now, undefined, ['other'])).synced).toBe(0)
    expect(guild.roles.size).toBe(0)
    expect((await syncTeams(db, guild, now, undefined, ['g'])).synced).toBe(1)
  })

  it('ロール・カテゴリー・テキストとボイスのチャンネルを作り、メンバーにロールを付ける', async () => {
    const red = await team('Red Team')
    await assign(red.id, 'u1')
    await assign(red.id, 'u2')

    expect(await reconcileTeam(db, guild, red.id, now)).toBe('synced')
    const saved = await findTeam(db, red.id)
    expect(saved?.syncState).toBe('synced')
    expect(guild.roles.get(saved?.roleId ?? '')?.members).toEqual(new Set(['u1', 'u2']))
    // よくあるチーム名でも見分けられるよう、イベント名を前に付ける
    expect(guild.roles.get(saved?.roleId ?? '')?.name).toBe('ゲームジャム - Red Team')
    expect(guild.channels.get(saved?.textChannelId ?? '')?.name).toBe('red-team')
    expect(guild.channels.get(saved?.voiceChannelId ?? '')?.name).toBe('Red Team')
    const category = (await getEvent(db, event.projectId))?.event.categoryIds[0]
    expect(guild.channels.get(category ?? '')).toMatchObject({
      kind: 'category',
      name: 'ゲームジャム',
    })
  })

  it('チャンネルはチームと運営とソーダだけが見られる', async () => {
    const red = await team('Red')
    await reconcileTeam(db, guild, red.id, now)
    const saved = await findTeam(db, red.id)
    const overwrites = guild.channels.get(saved?.textChannelId ?? '')?.overwrites ?? []
    expect(overwrites.find((o) => o.id === 'everyone')?.deny).toContain('ViewChannel')
    expect(overwrites.find((o) => o.id === saved?.roleId)?.allow).toContain('SendMessages')
    expect(overwrites.find((o) => o.id === 'organizers')?.allow).toContain('ViewChannel')
    expect(overwrites.find((o) => o.id === 'bot')?.allow).toContain('ManageChannels')
  })

  it('2回呼んでも作り直さない', async () => {
    const red = await team('Red')
    await reconcileTeam(db, guild, red.id, now)
    await reconcileTeam(db, guild, red.id, now)
    expect(guild.roles.size).toBe(1)
    // カテゴリー・テキスト・ボイス
    expect(guild.channels.size).toBe(3)
  })

  it('途中で失敗したら、作れたところは残して続きから作る', async () => {
    const red = await team('Red')
    guild.failNext.add('createChannel')
    expect(await reconcileTeam(db, guild, red.id, now)).toBe('error')
    const failed = await findTeam(db, red.id)
    expect(failed).toMatchObject({ syncState: 'error', syncError: 'unknown', syncAttempts: 1 })
    expect(failed?.roleId).not.toBeNull()

    expect(await syncTeams(db, guild, now)).toMatchObject({ synced: 1 })
    expect(guild.roles.size).toBe(1)
    expect(guild.channels.size).toBe(3)
  })

  it('権限が足りなければ何も作らず、足りない権限があることを残す', async () => {
    guild.missing = ['ManageRoles']
    const red = await team('Red')
    expect(await reconcileTeam(db, guild, red.id, now)).toBe('error')
    expect((await findTeam(db, red.id))?.syncError).toBe('missing-permissions:ManageRoles')
    expect(guild.roles.size).toBe(0)
  })

  it('サーバーのロールが上限に近ければ作らない', async () => {
    guild.counts.roles = 250
    const red = await team('Red')
    await reconcileTeam(db, guild, red.id, now)
    expect((await findTeam(db, red.id))?.syncError).toBe('limit')
  })

  it('1つのカテゴリーに入りきらなければ、2つ目のカテゴリーを作る', async () => {
    for (let i = 0; i <= TEAMS_PER_CATEGORY; i += 1) await team(`T${i}`)
    await syncTeams(db, guild, now)
    await syncTeams(db, guild, now)
    await syncTeams(db, guild, now)
    const categories = (await getEvent(db, event.projectId))?.event.categoryIds ?? []
    expect(categories.map((id) => guild.channels.get(id)?.name)).toEqual([
      'ゲームジャム',
      'ゲームジャム (2)',
    ])
  })

  it('抜けた人のロールを外し、サーバーにもういない人はチームから消す', async () => {
    const red = await team('Red')
    await assign(red.id, 'u1')
    await assign(red.id, 'u2')
    await reconcileTeam(db, guild, red.id, now)
    const roleId = (await findTeam(db, red.id))?.roleId ?? ''

    await leaveTeam(db, event.projectId, 'u1')
    guild.gone.add('u3')
    await assign(red.id, 'u3')
    await syncTeams(db, guild, now)

    expect(guild.roles.get(roleId)?.members).toEqual(new Set(['u2']))
    expect((await listTeams(db, event.projectId))[0]?.members.map((m) => m.userId)).toEqual(['u2'])
  })

  it('チームを移ると、前のチームのロールを外して新しいチームのロールを付ける', async () => {
    const red = await team('Red')
    const blue = await team('Blue')
    await assign(red.id, 'u1')
    await syncTeams(db, guild, now)
    const move = await assign(blue.id, 'u1')
    expect(move).toMatchObject({ ok: true, movedFrom: red.id })
    await syncTeams(db, guild, now)
    const redRole = (await findTeam(db, red.id))?.roleId ?? ''
    const blueRole = (await findTeam(db, blue.id))?.roleId ?? ''
    expect(guild.roles.get(redRole)?.members.size).toBe(0)
    expect(guild.roles.get(blueRole)?.members).toEqual(new Set(['u1']))
  })

  it('イベントが終わったら、チームのチャンネルは読むだけになる', async () => {
    const red = await team('Red')
    await reconcileTeam(db, guild, red.id, now)
    await endProject(db, event.projectId, now)
    // 終えるとチームが見回りの列に戻り、見回りが権限を書き換える
    expect((await findTeam(db, red.id))?.syncState).toBe('pending')
    await syncTeams(db, guild, now)
    const saved = await findTeam(db, red.id)
    const own = guild.channels
      .get(saved?.textChannelId ?? '')
      ?.overwrites.find((o) => o.id === saved?.roleId)
    expect(own?.allow).toContain('ViewChannel')
    expect(own?.deny).toContain('SendMessages')
  })

  it('チームを消すと、ロールは消し、チャンネルは「削除済み」を付けて残す', async () => {
    const red = await team('Red Team')
    await reconcileTeam(db, guild, red.id, now)
    const saved = await findTeam(db, red.id)
    if (!saved?.textChannelId || !saved.voiceChannelId) throw new Error('チームがありません')
    await removeTeam(db, guild, saved)
    expect(guild.roles.size).toBe(0)
    // カテゴリーとテキスト・ボイスの3つが残る
    expect(guild.channels.size).toBe(3)
    expect(guild.channels.get(saved.textChannelId)?.name).toBe('削除済み-red-team')
    expect(guild.channels.get(saved.voiceChannelId)?.name).toBe('削除済み Red Team')
    expect(await findTeam(db, red.id)).toBeUndefined()
  })

  it('運営が先にチャンネルを消していても、チームを消せる', async () => {
    const red = await team('Red')
    await reconcileTeam(db, guild, red.id, now)
    const saved = await findTeam(db, red.id)
    if (!saved?.textChannelId) throw new Error('チームがありません')
    guild.channels.delete(saved.textChannelId)
    await removeTeam(db, guild, saved)
    expect(await findTeam(db, red.id)).toBeUndefined()
  })
})

describe('既存のロールとチャンネルを使う', () => {
  const PLACES: TeamPlaces = { role: 'role-1', text: 'text-1', voice: 'voice-1' }

  beforeEach(() => {
    for (const n of [1, 2]) {
      guild.roles.set(`role-${n}`, { name: `${n}班`, members: new Set(['mentor']) })
      const overwrites = [{ id: 'everyone', type: 'role' as const, deny: ['ViewChannel' as const] }]
      guild.channels.set(`text-${n}`, { name: `${n}班`, kind: 'text', overwrites })
      guild.channels.set(`voice-${n}`, { name: `${n}班 通話`, kind: 'voice', overwrites })
    }
  })

  async function linked(name: string, places: TeamPlaces) {
    const created = await createTeam(
      db,
      {
        projectId: event.projectId,
        name,
        capacity: null,
        recruiting: true,
        createdBy: 'organizer',
        places,
      },
      now,
    )
    if (!created) throw new Error('チームを作れませんでした')
    return created
  }
  const overwriteOf = (channelId: string, id: string) =>
    guild.channels.get(channelId)?.overwrites.find((o) => o.id === id)

  it('何も作らず名前も変えずに、ロールを付けてチャンネルを使えるようにする', async () => {
    const red = await linked('Red', PLACES)
    await assign(red.id, 'u1')
    expect(await reconcileTeam(db, guild, red.id, now)).toBe('synced')
    expect(guild.roles.size).toBe(2)
    expect(guild.channels.size).toBe(4)
    expect(guild.roles.get('role-1')).toEqual({ name: '1班', members: new Set(['mentor', 'u1']) })
    expect(guild.channels.get('text-1')?.name).toBe('1班')
    expect(overwriteOf('text-1', 'role-1')?.allow).toContain('SendMessages')
    // ほかの権限は残す
    expect(overwriteOf('text-1', 'everyone')?.deny).toEqual(['ViewChannel'])
    expect((await findTeam(db, red.id))?.grantedChannelIds).toEqual(['text-1', 'voice-1'])
  })

  it('ロールの権限がもう決めてあれば変えず、選び直しても外さない', async () => {
    const own = { id: 'role-1', type: 'role' as const, allow: ['ViewChannel' as const] }
    guild.channels.set('text-1', { name: '1班', kind: 'text', overwrites: [own] })
    const red = await linked('Red', PLACES)
    await reconcileTeam(db, guild, red.id, now)
    expect(overwriteOf('text-1', 'role-1')).toEqual(own)
    await relinkTeam(db, { guild }, red.id, { ...PLACES, text: 'text-2' }, now)
    expect(overwriteOf('text-1', 'role-1')).toEqual(own)
  })

  it('使わないチャンネルは作らず、カテゴリーも作らない', async () => {
    const red = await linked('Red', { role: 'create', text: 'text-1', voice: 'none' })
    expect(await reconcileTeam(db, guild, red.id, now)).toBe('synced')
    expect(guild.channels.size).toBe(4)
    const saved = await findTeam(db, red.id)
    expect(saved?.voiceChannelId).toBeNull()
    expect(overwriteOf('text-1', saved?.roleId ?? '')?.allow).toContain('ViewChannel')
  })

  it('消されていたら代わりを作らず、選び直してもらう', async () => {
    guild.roles.delete('role-1')
    const red = await linked('Red', PLACES)
    expect(await reconcileTeam(db, guild, red.id, now)).toBe('error')
    expect((await findTeam(db, red.id))?.syncError).toBe('place-missing')
    expect(guild.roles.size).toBe(1)
  })

  it('イベントを終了しても、チームを消しても、既存のものはそのまま残す', async () => {
    const channels = fakeGateway()
    const red = await linked('Red', PLACES)
    await assign(red.id, 'u1')
    await syncTeams(db, guild, now, channels)
    await endProject(db, event.projectId, now)
    await syncTeams(db, guild, now, channels)
    expect(overwriteOf('text-1', 'role-1')?.deny ?? []).toEqual([])

    const saved = await findTeam(db, red.id)
    if (!saved) throw new Error('チームがありません')
    await removeTeam(db, guild, saved, channels)
    expect(guild.roles.get('role-1')?.members).toEqual(new Set(['mentor', 'u1']))
    expect(guild.channels.get('text-1')?.name).toBe('1班')
    // 描き直されなくなったボードは残さない
    expect(channels.remove).toHaveBeenCalledWith('text-1', saved.boardMessageId)
  })

  it('作ったものから替えると、ロールは消し、チャンネルは「削除済み」にして、新しいロールを付ける', async () => {
    const red = await team('Red')
    await assign(red.id, 'u1')
    await reconcileTeam(db, guild, red.id, now)
    const before = await findTeam(db, red.id)
    await relinkTeam(db, { guild }, red.id, PLACES, now)
    expect(guild.roles.has(before?.roleId ?? '')).toBe(false)
    expect(guild.channels.get(before?.textChannelId ?? '')?.name).toBe('削除済み-red')
    expect(guild.channels.get(before?.voiceChannelId ?? '')?.name).toBe('削除済み Red')

    expect((await syncTeams(db, guild, now)).synced).toBe(1)
    expect(guild.roles.get('role-1')?.members).toEqual(new Set(['mentor', 'u1']))
  })

  it('ロールを選び直すと、前のロールをチームの人から外し、足した許可も外す', async () => {
    const channels = fakeGateway()
    const red = await linked('Red', PLACES)
    await assign(red.id, 'u1')
    await assign(red.id, 'u2')
    await syncTeams(db, guild, now, channels)
    // 外し終える前に抜けた人からも外す
    await leaveTeam(db, event.projectId, 'u2')
    await relinkTeam(db, { guild, channels }, red.id, { ...PLACES, role: 'role-2' }, now)
    expect(guild.roles.get('role-1')?.members).toEqual(new Set(['mentor']))
    expect(overwriteOf('text-1', 'role-1')).toBeUndefined()

    await syncTeams(db, guild, now, channels)
    expect(guild.roles.get('role-2')?.members).toEqual(new Set(['mentor', 'u1']))
    expect(overwriteOf('text-1', 'role-2')?.allow).toContain('ViewChannel')
    // チャンネルは同じなので、ボードは出し直さない
    expect(channels.remove).not.toHaveBeenCalled()
  })

  it('テキストチャンネルを選び直すと、ボードを移し、前のチャンネルの許可だけを外す', async () => {
    const channels = fakeGateway()
    const red = await linked('Red', PLACES)
    await syncTeams(db, guild, now, channels)
    await relinkTeam(db, { guild, channels }, red.id, { ...PLACES, text: 'text-2' }, now)
    expect(channels.remove).toHaveBeenCalledTimes(1)
    expect(overwriteOf('text-1', 'role-1')).toBeUndefined()
    expect(overwriteOf('voice-1', 'role-1')).toBeDefined()
    await syncTeams(db, guild, now, channels)
    expect(channels.send).toHaveBeenLastCalledWith('text-2', expect.anything())
    expect((await findTeam(db, red.id))?.grantedChannelIds.sort()).toEqual(['text-2', 'voice-1'])
  })

  it('同じものを保存し直すと、何も片付けずにもう一度試す', async () => {
    const red = await linked('Red', PLACES)
    guild.failNext.add('grantRole')
    expect(await reconcileTeam(db, guild, red.id, now)).toBe('error')
    await relinkTeam(db, {}, red.id, PLACES, now)
    expect(await findTeam(db, red.id)).toMatchObject({
      syncState: 'pending',
      syncError: null,
      syncAttempts: 0,
      roleId: 'role-1',
    })
  })

  it('Discord を操作できなければ、前のものを残したまま選び直さない', async () => {
    const red = await linked('Red', PLACES)
    await expect(
      relinkTeam(db, {}, red.id, { ...PLACES, role: 'create' }, now),
    ).rejects.toBeInstanceOf(CannotRelink)
    expect((await findTeam(db, red.id))?.roleId).toBe('role-1')
  })

  it('使用中のものは、終了したイベントと編集中のチームの既存のものを除く', async () => {
    const red = await linked('Red', PLACES)
    const blue = await team('Blue')
    await reconcileTeam(db, guild, blue.id, now)
    const blueRole = (await findTeam(db, blue.id))?.roleId ?? ''
    expect((await placesInUse(db, 'g')).get('role-1')).toBe('Red')
    expect((await placesInUse(db, 'g', red.id)).has('role-1')).toBe(false)
    await endProject(db, event.projectId, now)
    const ended = await placesInUse(db, 'g')
    expect(ended.has('role-1')).toBe(false)
    expect(ended.get(blueRole)).toBe('Blue')
  })

  it('同じチャンネルを次のイベントでも使っていたら、進行中のチームのことと読む', async () => {
    await linked('去年', PLACES)
    await endProject(db, event.projectId, now)
    const next = await createProject(
      db,
      { guildId: 'g', channelId: 'c', name: '次のジャム', createdBy: 'organizer' },
      now,
    )
    event = await createEvent(
      db,
      {
        projectId: next?.id ?? 0,
        guildId: 'g',
        joinMode: 'both',
        maxTeamSize: null,
        organizerRoleId: null,
        createdBy: 'organizer',
      },
      now,
    )
    const current = await linked('今年', PLACES)
    expect((await findTeamByChannel(db, 'text-1'))?.id).toBe(current.id)
  })
})

describe('チームのボード', () => {
  it('締め切りが変わると、プロジェクトのボードを描き直すときにチームのボードも描き直す', async () => {
    const channels = fakeGateway()
    const red = await team('Red')
    await syncTeams(db, guild, now, channels)
    expect(channels.send).toHaveBeenCalledTimes(1)

    await addDeadline(
      db,
      {
        projectId: event.projectId,
        title: '提出',
        dueAt: new Date('2026-12-20T00:00:00Z'),
        createdBy: 'organizer',
      },
      now,
    )
    const project = await findProject(db, event.projectId)
    if (!project) throw new Error('プロジェクトがありません')
    await refreshProjectBoard(db, channels, project, now)
    const saved = await findTeam(db, red.id)
    expect(channels.edit).toHaveBeenCalledWith(
      saved?.textChannelId,
      saved?.boardMessageId,
      expect.anything(),
    )
    expect(messageText(channels.edit.mock.calls.at(-1)?.[2])).toContain('提出')
  })
})
