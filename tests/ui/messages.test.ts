import { ComponentType, MessageFlags } from 'discord.js'
import { describe, expect, it } from 'vitest'
import { FEATURE_KEYS } from '../../src/config/features.ts'
import { DESCRIPTION_MAX } from '../../src/core/description.ts'
import { CANDIDATE_LABEL_MAX, CANDIDATES_MAX } from '../../src/core/polls.ts'
import { type PomodoroState, pauseTimer, startTimer, stopTimer } from '../../src/core/pomodoro.ts'
import { WHEN_PRESETS } from '../../src/core/when.ts'
import type { PollView } from '../../src/db/polls.ts'
import { DEADLINE_TITLE_MAX, PROJECT_NAME_MAX } from '../../src/db/projects.ts'
import type { Deadline, DeadlineAlert, KeyPoint, Project, Reminder } from '../../src/db/schema.ts'
import { tJa } from '../../src/i18n/index.ts'
import { REMIND_CONTENT_MAX } from '../../src/interactions/commands/remind.ts'
import { customIds } from '../../src/ui/custom-ids.ts'
import { buildErrorNotice } from '../../src/ui/errors.ts'
import { buildHelloMessage } from '../../src/ui/hello.ts'
import { buildHelpMessage } from '../../src/ui/help.ts'
import {
  BOARD_LIMIT,
  buildKeyPointAdded,
  buildKeyPointBoard,
  buildKeyPointList,
  NOTE_MAX,
} from '../../src/ui/key-points.ts'
import { buildLaterReplyPicker } from '../../src/ui/later-reply.ts'
import { isWithinLimits, measureMessage } from '../../src/ui/limits.ts'
import type { SodaMessage } from '../../src/ui/message.ts'
import { buildNoticeMessage, buildTextNotice } from '../../src/ui/notice.ts'
import { buildPollClosedNotice, buildPollMessage } from '../../src/ui/polls.ts'
import { buildPomodoroNotice, buildPomodoroReply } from '../../src/ui/pomodoro.ts'
import {
  buildDeadlineAdded,
  buildDeadlineAlert,
  buildDeadlineAlertDone,
  buildDeadlineManager,
  buildProjectBoard,
  MANAGE_LIMIT,
  OVERDUE_LIMIT,
  UPCOMING_LIMIT,
} from '../../src/ui/projects.ts'
import {
  buildReminderCancelled,
  buildReminderCreated,
  buildReminderDelivery,
  buildReminderDone,
  buildReminderList,
  buildReminderSnoozed,
  buildWhenError,
  LIST_LIMIT,
} from '../../src/ui/reminders.ts'
import { buildSettingsPanel } from '../../src/ui/settings.ts'

// 朝9時（日本時間）に固定して、あいさつ文が毎回同じになるようにする
const hello = buildHelloMessage(tJa, { now: new Date('2026-11-30T00:00:00Z'), random: () => 0 })

// 上限の確認は、いちばん長くなる場合で行う
const longReminder: Reminder = {
  id: 123456,
  kind: 'later-reply',
  locale: null,
  status: 'scheduled',
  guildId: '100000000000000001',
  channelId: '200000000000000002',
  userId: '300000000000000003',
  deliver: 'channel',
  content: 'あ'.repeat(REMIND_CONTENT_MAX),
  sourceUrl: 'https://discord.com/channels/1/2/3',
  dueAt: new Date('2026-12-01T06:00:00Z'),
  attempts: 0,
  deliveredChannelId: null,
  deliveredMessageId: null,
  createdAt: new Date('2026-11-30T03:00:00Z'),
  updatedAt: new Date('2026-11-30T03:00:00Z'),
}
const fullList = Array.from({ length: LIST_LIMIT }, (_, index) => ({
  ...longReminder,
  id: index,
}))

const fullBoard: KeyPoint[] = Array.from({ length: BOARD_LIMIT }, (_, index) => ({
  id: index,
  guildId: '100000000000000001',
  channelId: '200000000000000002',
  messageId: '500000000000000005',
  messageUrl:
    'https://discord.com/channels/100000000000000001/200000000000000002/500000000000000005',
  authorId: '400000000000000004',
  addedBy: '300000000000000003',
  note: 'い'.repeat(NOTE_MAX),
  createdAt: new Date('2026-11-30T03:00:00Z'),
}))

const boardNow = new Date('2026-11-30T03:00:00Z')
const longProject: Project = {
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
  createdAt: boardNow,
  updatedAt: boardNow,
}
const deadlineAt = (id: number, dayOffset: number): Deadline => ({
  id,
  projectId: 1,
  // Markdown の記号は打ち消し用の  が付いて長くなるので、いちばん長くなる文字で試す
  title: '*'.repeat(DEADLINE_TITLE_MAX),
  description: '*'.repeat(DESCRIPTION_MAX),
  dueAt: new Date(boardNow.getTime() + dayOffset * 24 * 60 * 60_000),
  status: 'open',
  createdBy: '300000000000000003',
  closedBy: '400000000000000004',
  closedAt: boardNow,
  createdAt: new Date(boardNow.getTime() - 10 * 24 * 60 * 60_000),
  updatedAt: boardNow,
})
// 期限切れ・次・その先のすべてが上限を超えるほどある、いちばん長いボード
const crowdedDeadlines = [
  ...Array.from({ length: OVERDUE_LIMIT + 2 }, (_, i) => deadlineAt(i, -1 - i)),
  ...Array.from({ length: UPCOMING_LIMIT + 3 }, (_, i) => deadlineAt(100 + i, 1 + i)),
]
const closedDeadlines = [1, 2, 3].map((i) => ({
  ...deadlineAt(200 + i, -5),
  status: 'done' as const,
}))
const alert: DeadlineAlert = {
  id: 1,
  deadlineId: 100,
  offsetMinutes: 1440,
  dueAt: boardNow,
  status: 'sending',
  attempts: 0,
  updatedAt: boardNow,
}

// 候補・回答者ともに上限まで。名前が省略されるほど大勢が ○ と △ に分かれて答えたとき
function crowdedPoll(candidateCount: number, status: 'open' | 'closed' = 'open'): PollView {
  const candidates = Array.from({ length: candidateCount }, (_, i) => ({
    id: i + 1,
    pollId: 1,
    position: i,
    label: '*'.repeat(CANDIDATE_LABEL_MAX),
    startsAt: null,
  }))
  const voters = Array.from({ length: 30 }, (_, i) => `${700000000000000000 + i}`)
  return {
    poll: {
      id: 1,
      guildId: '100000000000000001',
      channelId: '200000000000000002',
      messageId: '600000000000000006',
      title: '*'.repeat(80),
      createdBy: '300000000000000003',
      status,
      createdAt: boardNow,
      closedAt: null,
    },
    candidates,
    answers: candidates.flatMap((candidate) =>
      voters.map((userId, i) => ({
        pollId: 1,
        candidateId: candidate.id,
        userId,
        kind: i % 2 === 0 ? ('yes' as const) : ('maybe' as const),
        answeredAt: boardNow,
      })),
    ),
  }
}

const POMO_NOW = new Date('2026-11-30T03:00:00Z')
const working = startTimer({ workMinutes: 25, breakMinutes: 5 }, POMO_NOW)
const resting: PomodoroState = { ...working, phase: 'break', round: 3 }
const pomodoroNotices: [string, PomodoroState][] = [
  ['作業中', working],
  ['休憩中', resting],
  ['一時停止中', pauseTimer(working, new Date(POMO_NOW.getTime() + 10 * 60_000))],
  ['止めた', stopTimer(working)],
]

const allMessages: [string, SodaMessage][] = [
  ...pomodoroNotices.map(([name, state]): [string, SodaMessage] => [
    `pomodoro-${name}`,
    buildPomodoroNotice(tJa, state, POMO_NOW, { tomato: '<:soda_tomato:1>', random: () => 0 }),
  ]),
  ['pomodoro-reply', buildPomodoroReply(tJa, 'dm-failed')],
  ['hello', hello],
  ['help', buildHelpMessage(tJa)],
  ['help-with-guide', buildHelpMessage(tJa, 'https://example.com/guides')],
  ['poke', buildNoticeMessage(tJa, 'poke', () => 0)],
  ['error', buildErrorNotice(tJa, { kind: 'internal' }, 'E-7K3Q')],
  ['unknown', buildTextNotice(tJa('unknownButton'))],
  ['reminder-created', buildReminderCreated(tJa, longReminder)],
  ['reminder-delivery', buildReminderDelivery(tJa, longReminder, { mention: true })],
  ['reminder-done', buildReminderDone(tJa, longReminder, new Date())],
  ['reminder-snoozed', buildReminderSnoozed(tJa, longReminder)],
  ['reminder-cancelled', buildReminderCancelled(tJa, longReminder)],
  ['reminder-list', buildReminderList(tJa, fullList)],
  ['reminder-list-empty', buildReminderList(tJa, [])],
  ['when-error', buildWhenError(tJa, 'x'.repeat(100), 'unparsed')],
  [
    'later-reply-picker',
    buildLaterReplyPicker(
      tJa,
      longReminder,
      WHEN_PRESETS.map((label) => ({ label })),
    ),
  ],
  ['key-point-added', buildKeyPointAdded(tJa, 99)],
  ['key-point-list', buildKeyPointList(tJa, fullBoard, 25)],
  ['key-point-list-empty', buildKeyPointList(tJa, [], 0)],
  ['key-point-board', buildKeyPointBoard(tJa, fullBoard, 25)],
  [
    'project-board',
    buildProjectBoard(
      tJa,
      longProject,
      { open: crowdedDeadlines, closed: closedDeadlines },
      boardNow,
    ),
  ],
  ['project-board-empty', buildProjectBoard(tJa, longProject, { open: [], closed: [] }, boardNow)],
  [
    'project-board-ended',
    buildProjectBoard(
      tJa,
      { ...longProject, status: 'ended' },
      { open: [], closed: closedDeadlines },
      boardNow,
    ),
  ],
  ['deadline-alert', buildDeadlineAlert(tJa, alert, deadlineAt(100, 1), longProject, boardNow)],
  [
    'deadline-alert-due',
    buildDeadlineAlert(
      tJa,
      { ...alert, offsetMinutes: 0 },
      deadlineAt(100, 0),
      longProject,
      boardNow,
    ),
  ],
  ['deadline-alert-done', buildDeadlineAlertDone(tJa, deadlineAt(100, 1), longProject)],
  ['deadline-added', buildDeadlineAdded(tJa, deadlineAt(100, 1), longProject)],
  [
    'deadline-manager',
    buildDeadlineManager(
      tJa,
      longProject,
      Array.from({ length: MANAGE_LIMIT + 5 }, (_, i) => deadlineAt(i, i + 1)),
    ),
  ],
  ['deadline-manager-empty', buildDeadlineManager(tJa, longProject, [])],
  ['poll-many', buildPollMessage(tJa, crowdedPoll(CANDIDATES_MAX), 'Asia/Tokyo')],
  ['poll-few', buildPollMessage(tJa, crowdedPoll(5), 'Asia/Tokyo')],
  ['poll-closed', buildPollMessage(tJa, crowdedPoll(CANDIDATES_MAX, 'closed'), 'Asia/Tokyo')],
  [
    'settings-panel',
    buildSettingsPanel(tJa, {
      level: 'category',
      // すべての機能で、すべての階層に上書きがあるとき（説明がいちばん長くなる）
      overrides: Object.fromEntries(
        FEATURE_KEYS.map((key) => [key, { channel: false, category: true, guild: false }]),
      ) as never,
      hasCategory: true,
      canEdit: true,
    }),
  ],
  [
    // サーバー全体はタイムゾーンの欄も出る。一覧に無い地域（環境変数の既定）も選べるまま並ぶ
    'settings-panel-guild',
    buildSettingsPanel(tJa, {
      level: 'guild',
      overrides: Object.fromEntries(
        FEATURE_KEYS.map((key) => [key, { channel: false, category: true, guild: false }]),
      ) as never,
      hasCategory: true,
      canEdit: true,
      timeZone: { current: 'Europe/Madrid', now: boardNow },
    }),
  ],
  [
    'poll-closed-notice',
    buildPollClosedNotice(tJa, crowdedPoll(CANDIDATES_MAX, 'closed'), boardNow),
  ],
]

type ContainerJson = { accent_color?: number; components?: { content?: string }[] }
const firstContainer = (message: SodaMessage) =>
  message.components[0]?.toJSON() as ContainerJson | undefined

describe('カウントダウンボード', () => {
  it('期限切れ・次の締め切り・その先の順に並べ、泡メーターを付ける', () => {
    const board = buildProjectBoard(
      tJa,
      { ...longProject, name: 'ハッカソン' },
      { open: [deadlineAt(1, -1), deadlineAt(2, 4), deadlineAt(3, 9)], closed: [] },
      boardNow,
    )
    const json = JSON.stringify(board.components.map((component) => component.toJSON()))
    const order = ['締め切りを過ぎています', '次の締め切り', 'このあとの締め切り'].map((word) =>
      json.indexOf(word),
    )
    expect(order).toEqual([...order].sort((a, b) => a - b))
    // 10日前に登録した、4日後の締め切り。残り 4/14 ≒ 29% で泡3つ
    expect(json).toContain('🫧🫧🫧⚪⚪⚪⚪⚪⚪⚪ 残り 29%')
  })

  it('期限切れや24時間以内の締め切りがあるときだけレモン色にする', () => {
    const accent = (open: Deadline[]) =>
      firstContainer(buildProjectBoard(tJa, longProject, { open, closed: [] }, boardNow))
        ?.accent_color
    expect(accent([deadlineAt(1, 5)])).toBe(0x2fb5de)
    expect(accent([deadlineAt(1, 0.5)])).toBe(0xf2cf4a)
    expect(accent([deadlineAt(1, -1)])).toBe(0xf2cf4a)
  })

  it('名前の Markdown 記号は打ち消して表示する', () => {
    const board = buildProjectBoard(
      tJa,
      { ...longProject, name: '**太字**' },
      { open: [], closed: [] },
      boardNow,
    )
    const heading = firstContainer(board)?.components?.[0]?.content
    expect(heading).toBe(String.raw`### ⏳ \*\*太字\*\*`)
  })
})

describe('通知（メンション）', () => {
  it('お知らせは本人にだけメンションし、@everyone などは無効にする', () => {
    const delivery = buildReminderDelivery(tJa, longReminder, { mention: true })
    expect(delivery.allowedMentions).toEqual({ parse: [], users: [longReminder.userId] })
    expect(
      buildReminderDelivery(tJa, longReminder, { mention: false }).allowedMentions.users,
    ).toEqual([])
  })
})

describe.each(allMessages)('%s メッセージ', (_name, message) => {
  // 読む順番と押す順番をそろえるため（docs/ui-checklist.md）
  it('注意書きが、ボタンや選ぶ欄の後ろに残っていない', () => {
    for (const container of message.components.map((component) => component.toJSON())) {
      if (!('components' in container)) continue
      const parts = container.components
      const last = parts.at(-1)
      if (!parts.some((part) => part.type === ComponentType.ActionRow)) continue
      if (last?.type === ComponentType.TextDisplay) expect(last.content).not.toMatch(/^-# /)
    }
  })

  it('Components V2 として送られる', () => {
    expect(message.flags).toContain(MessageFlags.IsComponentsV2)
  })

  it('Discord の上限に収まる', () => {
    expect(isWithinLimits(measureMessage(message))).toBe(true)
  })
})

describe('ポモドーロの DM', () => {
  const text = (state: PomodoroState) =>
    JSON.stringify(
      buildPomodoroNotice(tJa, state, POMO_NOW, { random: () => 0 }).components.map((c) =>
        c.toJSON(),
      ),
    )

  it.each(pomodoroNotices)('%s の見た目が意図せず変わっていない', (_name, state) => {
    expect(
      buildPomodoroNotice(tJa, state, POMO_NOW, {
        tomato: '<:soda_tomato:1>',
        random: () => 0,
      }).components.map((c) => c.toJSON()),
    ).toMatchSnapshot()
  })

  it('動いている間は、Discord が数え直す時刻と回数を出す', () => {
    expect(text(resting)).toContain(':R>')
    expect(text(resting)).toContain('3回目')
  })

  it('次の区切りへのボタンは、行き先を書く', () => {
    expect(text(working)).toContain('休憩に進む')
    expect(text(resting)).toContain('作業に進む')
  })

  it('絵文字を登録していなければ付けない', () => {
    expect(text(working)).not.toContain('<:')
  })

  it('Web を使えるときだけ、集中の画面を開くボタンを付ける', () => {
    const json = (decor = {}) =>
      JSON.stringify(
        buildPomodoroNotice(tJa, working, POMO_NOW, decor).components.map((c) => c.toJSON()),
      )
    expect(json({ webBaseUrl: 'https://soda.example.com' })).toContain(
      'https://soda.example.com/?focus=pomodoro',
    )
    expect(json()).not.toContain('focus=pomodoro')
  })

  it('だれにもメンションしない', () => {
    expect(buildPomodoroNotice(tJa, working, POMO_NOW).allowedMentions).toEqual({
      parse: [],
      users: [],
    })
  })
})

describe('あいさつ', () => {
  it('チャンネルのみんなに見える', () => {
    expect(hello.flags).not.toContain(MessageFlags.Ephemeral)
  })

  it('見た目が意図せず変わっていない', () => {
    expect(hello.components.map((component) => component.toJSON())).toMatchSnapshot()
  })

  it('ボタンが登録済みの customId を使っている', () => {
    const json = JSON.stringify(hello.components.map((component) => component.toJSON()))
    expect(json).toContain(customIds.help)
    expect(json).toContain(customIds.poke)
  })
})

describe('measureMessage', () => {
  it('入れ子の部品と TextDisplay の文字数を数える', () => {
    const size = measureMessage(hello)
    // Container 1 + TextDisplay 3 + Separator 1 + ActionRow 1 + Button 2
    expect(size.components).toBe(8)
    expect(size.textLength).toBeGreaterThan(0)
  })
})

describe('本人にだけ見えるメッセージ', () => {
  it.each([
    buildHelpMessage(tJa),
    buildNoticeMessage(tJa, 'poke'),
    buildErrorNotice(tJa, { kind: 'internal' }, 'E-7K3Q'),
  ])('エフェメラルで返す', (message) => {
    expect(message.flags).toContain(MessageFlags.Ephemeral)
  })
})
