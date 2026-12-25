import { MessageFlags } from 'discord.js'
import { describe, expect, it } from 'vitest'
import { TEAM_NAME_MAX } from '../../src/core/events.ts'
import type { TeamWithMembers } from '../../src/db/events.ts'
import { PROJECT_NAME_MAX } from '../../src/db/projects.ts'
import type { Deadline, EventRow, Project } from '../../src/db/schema.ts'
import { tJa } from '../../src/i18n/index.ts'
import {
  BOARD_TEAMS,
  buildEventBoard,
  buildTeamBoard,
  buildTeamPicker,
  PICKER_PAGE,
} from '../../src/ui/events.ts'
import { isWithinLimits, measureMessage } from '../../src/ui/limits.ts'
import type { SodaMessage } from '../../src/ui/message.ts'

// イベントの画面が、チームが多いときにも Discord の上限に収まるか

const now = new Date('2026-11-30T03:00:00Z')
const project: Project = {
  id: 1,
  guildId: '100000000000000001',
  channelId: '200000000000000002',
  name: 'プ'.repeat(PROJECT_NAME_MAX),
  createdBy: '300000000000000003',
  status: 'active',
  visibility: 'members',
  boardMessageId: '600000000000000006',
  boardSignature: null,
  icsToken: null,
  createdAt: now,
  updatedAt: now,
}
const event: EventRow = {
  projectId: 1,
  guildId: project.guildId,
  organizerRoleId: null,
  joinMode: 'both',
  maxTeamSize: 99,
  registrationOpen: true,
  formationLocked: false,
  categoryIds: [],
  version: 0,
  createdBy: project.createdBy,
  createdAt: now,
  updatedAt: now,
}

// 名前はいちばん長く、打ち消しで伸びる Markdown の記号にする
function teams(count: number, members = 99): TeamWithMembers[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    projectId: 1,
    name: '*'.repeat(TEAM_NAME_MAX - 3) + String(i).padStart(3, '0'),
    capacity: null,
    recruiting: true,
    roleSource: 'created',
    textSource: 'created',
    voiceSource: 'created',
    grantedChannelIds: [],
    roleId: null,
    textChannelId: null,
    voiceChannelId: null,
    boardMessageId: null,
    boardSignature: null,
    syncState: 'synced',
    syncError: null,
    syncAttempts: 0,
    version: 0,
    createdBy: project.createdBy,
    createdAt: now,
    updatedAt: now,
    members: Array.from({ length: members }, (_, m) => ({
      id: m,
      teamId: i + 1,
      projectId: 1,
      userId: `${700000000000000000 + m}`,
      role: m === 0 ? ('leader' as const) : ('member' as const),
      status: 'active' as const,
      roleSynced: true,
      addedBy: project.createdBy,
      joinedAt: now,
    })),
  }))
}

const board = (count: number) =>
  buildEventBoard(tJa, {
    project,
    event,
    groups: { open: [], closed: [] },
    teams: teams(count),
    participants: 9999,
    now,
  })

const messages: [string, SodaMessage][] = [
  ...[0, 1, 25, 26, 60].map((n): [string, SodaMessage] => [`event-board-${n}`, board(n)]),
  [
    'event-board-ended',
    buildEventBoard(tJa, {
      project: { ...project, status: 'ended' },
      event: { ...event, registrationOpen: false, formationLocked: true },
      groups: { open: [], closed: [] },
      teams: teams(3),
      participants: 12,
      now,
    }),
  ],
  ...[0, 1, 25, 26, 60].map((n): [string, SodaMessage] => [
    `team-picker-${n}`,
    buildTeamPicker(tJa, 1, event, teams(n), 1),
  ]),
  [
    'team-board',
    buildTeamBoard(tJa, { team: teams(1, 99)[0] as TeamWithMembers, project, next: undefined }),
  ],
]

describe.each(messages)('%s', (_name, message) => {
  it('Components V2 で、Discord の上限に収まる', () => {
    expect(message.flags).toContain(MessageFlags.IsComponentsV2)
    expect(isWithinLimits(measureMessage(message))).toBe(true)
  })
})

const json = (message: SodaMessage) =>
  JSON.stringify(message.components.map((component) => component.toJSON()))

describe('イベントのボード', () => {
  it('並べきれないチームは「ほか○チーム」にまとめる', () => {
    expect(json(board(BOARD_TEAMS))).not.toContain('ほか')
    expect(json(board(60))).toContain(`ほか ${60 - BOARD_TEAMS} チーム`)
  })

  it('締め切りが1つも無いのと、すべて完了したのを言い分ける', () => {
    const boardOf = (closed: Deadline[], status: 'active' | 'ended') =>
      json(
        buildEventBoard(tJa, {
          project: { ...project, status },
          event,
          groups: { open: [], closed },
          teams: [],
          participants: 0,
          now,
        }),
      )
    const done = { title: 'アルファ版', status: 'done' } as Deadline
    expect(boardOf([], 'active')).toContain('まだ締め切りはありません')
    expect(boardOf([done], 'active')).toContain('締め切りはすべて完了しました')
    expect(boardOf([], 'ended')).not.toContain('すべて完了しました')
  })

  it('終わったイベントにはボタンを出さない', () => {
    const [, ended] = messages.find(([name]) => name === 'event-board-ended') ?? []
    expect(json(ended as SodaMessage)).not.toContain('"type":2')
  })

  it('見た目が意図せず変わっていない', () => {
    const small = buildEventBoard(tJa, {
      project: { ...project, name: 'ゲームジャム' },
      event: { ...event, maxTeamSize: 4 },
      groups: { open: [], closed: [] },
      teams: teams(2, 3).map((team, i) => ({ ...team, name: `チーム${i + 1}` })),
      participants: 7,
      now,
    })
    expect(small.components.map((component) => component.toJSON())).toMatchSnapshot()
  })
})

describe('チームを選ぶ', () => {
  it('25件ずつに分け、2ページ目は26件目から', () => {
    const page = json(buildTeamPicker(tJa, 1, event, teams(PICKER_PAGE + 1), 1))
    expect(page).toContain('2 / 2')
    expect(page).toContain('"value":"26"')
    expect(page).not.toContain('"value":"25"')
  })

  it('範囲の外のページは、いちばん近いページにする', () => {
    expect(json(buildTeamPicker(tJa, 1, event, teams(60), 9))).toContain('3 / 3')
  })
})
