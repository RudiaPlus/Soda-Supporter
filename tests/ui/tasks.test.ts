import { ComponentType, MessageFlags } from 'discord.js'
import { describe, expect, it } from 'vitest'
import { DESCRIPTION_MAX } from '../../src/core/description.ts'
import { boardSubmissionOf, submissionTarget, TASK_TITLE_MAX } from '../../src/core/tasks.ts'
import type { TeamWithMembers } from '../../src/db/events.ts'
import { DEADLINE_TITLE_MAX, PROJECT_NAME_MAX } from '../../src/db/projects.ts'
import type { Deadline, Project, Task } from '../../src/db/schema.ts'
import { tJa } from '../../src/i18n/index.ts'
import { buildTeamBoard } from '../../src/ui/events.ts'
import { isWithinLimits, measureMessage } from '../../src/ui/limits.ts'
import type { SodaMessage } from '../../src/ui/message.ts'
import {
  BOARD_TASKS,
  buildSubmitModal,
  buildSubmitted,
  buildTaskCompleted,
  buildTaskList,
  LIST_TASKS,
  submitButton,
  taskWebUrl,
  teamBoardTaskTexts,
} from '../../src/ui/tasks.ts'
import { TEST_NOW } from '../helpers/context.ts'

// タスクの画面が、タスクが多いときにも Discord の上限に収まるか

const now = new Date('2026-12-01T03:00:00Z')
const project: Project = {
  id: 1,
  guildId: '100000000000000001',
  channelId: '200000000000000002',
  name: 'プ'.repeat(PROJECT_NAME_MAX),
  createdBy: '300000000000000003',
  status: 'active',
  visibility: 'members',
  boardMessageId: null,
  boardSignature: null,
  icsToken: null,
  createdAt: now,
  updatedAt: now,
}
const deadline: Deadline = {
  id: 1,
  projectId: 1,
  title: '締'.repeat(DEADLINE_TITLE_MAX),
  description: null,
  dueAt: new Date('2026-12-10T03:00:00Z'),
  status: 'open',
  createdBy: project.createdBy,
  closedBy: null,
  closedAt: null,
  createdAt: now,
  updatedAt: now,
}

function tasks(count: number): Task[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    projectId: 1,
    guildId: project.guildId,
    teamId: 1,
    deadlineId: i % 2 === 0 ? deadline.id : null,
    title: 'タ'.repeat(TASK_TITLE_MAX),
    description: null,
    assigneeId: i % 3 === 0 ? null : `${700000000000000000 + i}`,
    status: 'open',
    createdBy: project.createdBy,
    closedBy: null,
    closedAt: null,
    submissionUrl: null,
    version: 0,
    createdAt: now,
    updatedAt: now,
  }))
}

const team: TeamWithMembers = {
  id: 1,
  projectId: 1,
  name: 'チ'.repeat(40),
  capacity: null,
  recruiting: false,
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
  members: [],
}

const teamBoard = (count: number) =>
  buildTeamBoard(tJa, {
    team,
    project,
    next: deadline,
    tasks: teamBoardTaskTexts(tJa, {
      tasks: tasks(count),
      deadlines: [deadline],
      submission: { deadline, review: null },
    }),
    actions: [submitButton(tJa, deadline.id, team.id, false)],
  })

const messages: [string, SodaMessage][] = [
  ...[0, 1, BOARD_TASKS, BOARD_TASKS + 1, 60].map((n): [string, SodaMessage] => [
    `team-board-${n}`,
    teamBoard(n),
  ]),
  ...[0, 1, LIST_TASKS + 1, 60].map((n): [string, SodaMessage] => [
    `task-list-${n}`,
    buildTaskList(tJa, {
      where: project.name,
      tasks: tasks(n),
      deadlines: [deadline],
      userId: '700000000000000001',
    }),
  ]),
  [
    'completed-event',
    buildTaskCompleted(tJa, { task: tasks(1)[0] as Task, finished: deadline, isEvent: true }),
  ],
  [
    'submitted',
    buildSubmitted(tJa, {
      deadline,
      url: 'https://drive.google.com/x',
      again: false,
      webUrl: 'https://soda.example.com/?guild=1&p=1&view=tasks',
    }),
  ],
  [
    'completed-plain',
    buildTaskCompleted(tJa, { task: tasks(1)[0] as Task, finished: deadline, isEvent: false }),
  ],
]

describe.each(messages)('%s', (_name, message) => {
  it('Components V2 で、Discord の上限に収まる', () => {
    expect(message.flags).toContain(MessageFlags.IsComponentsV2)
    expect(isWithinLimits(measureMessage(message))).toBe(true)
  })
})

describe('提出物の説明', () => {
  // 打ち消しの記号が付いて、いちばん長くなる文字
  const longest = { ...deadline, description: '*\n'.repeat(DESCRIPTION_MAX / 2) }
  const texts = (value: Deadline) => {
    const modal = buildSubmitModal(tJa, { deadline: value, teamId: 1, current: undefined }).toJSON()
    return modal.components.flatMap((part) =>
      part.type === ComponentType.TextDisplay ? [part.content] : [],
    )
  }

  it('提出の画面に全文を出し、最大の長さでも上限に収まる。無ければ何も足さない', () => {
    const [text = ''] = texts(longest)
    expect(text.match(/\*/g)?.length).toBeGreaterThanOrEqual(DESCRIPTION_MAX / 2)
    expect(text.length).toBeLessThanOrEqual(4000)
    expect(texts(deadline)).toEqual([])
  })

  it('改行は残す。https のほかはリンクにせず、見出しや引用にもしない', () => {
    const [text] = texts({
      ...deadline,
      description: '# 動画\n> http://a.example\nhttps://b.example',
    })
    expect(text).toBe('**提出物の説明**\n> \\# 動画\n> \\> http:\\//a.example\n> https://b.example')
  })

  it('チームのボードは、最大の長さの説明とタスクがあっても上限に収まる', () => {
    for (const description of [longest.description, `https://example.com/${'a'.repeat(480)}`]) {
      const board = buildTeamBoard(tJa, {
        team,
        project,
        next: { ...deadline, description },
        tasks: teamBoardTaskTexts(tJa, {
          tasks: tasks(60),
          deadlines: [deadline],
          submission: { deadline, review: null },
        }),
      })
      expect(isWithinLimits(measureMessage(board))).toBe(true)
    }
  })
})

const json = (message: SodaMessage) =>
  JSON.stringify(message.components.map((component) => component.toJSON()))

describe('タスクの画面', () => {
  it('ボードに並べきれないタスクは「ほか○件」にまとめる', () => {
    expect(json(teamBoard(BOARD_TASKS))).not.toContain('ほか')
    expect(json(teamBoard(60))).toContain(`ほか ${60 - BOARD_TASKS} 件`)
  })

  it('全部終えたら、ふつうのプロジェクトは完了のボタン、イベントは提出のボタン', () => {
    const task = tasks(1)[0] as Task
    expect(json(buildTaskCompleted(tJa, { task, finished: deadline, isEvent: false }))).toContain(
      '締め切りを完了にする',
    )
    const event = json(buildTaskCompleted(tJa, { task, finished: deadline, isEvent: true }))
    expect(event).toContain('提出する')
    expect(event).toContain('task:submit:')
    expect(event).not.toContain('締め切りを完了にする')
    expect(
      json(buildTaskCompleted(tJa, { task, finished: undefined, isEvent: false })),
    ).not.toContain('すべて終わりました')
  })

  it('ボードの提出は、過ぎてまだ出していない締め切りを先に出す', () => {
    const at = (days: number) => new Date(TEST_NOW.getTime() + days * 86_400_000)
    const past = { id: 1, dueAt: at(-1) }
    const soon = { id: 2, dueAt: at(1) }
    const later = { id: 3, dueAt: at(5) }
    expect(submissionTarget([later, soon, past], new Set(), TEST_NOW)).toBe(past)
    expect(submissionTarget([later, soon, past], new Set([1]), TEST_NOW)).toBe(soon)
    expect(submissionTarget([past], new Set([1]), TEST_NOW)).toBeUndefined()
  })

  it('修正依頼の提出は、出し直すまで出していないのと同じに扱い、状態をボードに出す', () => {
    const at = (days: number) => new Date(TEST_NOW.getTime() + days * 86_400_000)
    const past = { id: 1, dueAt: at(-1) }
    const soon = { id: 2, dueAt: at(1) }
    expect(
      boardSubmissionOf([past, soon], [{ deadlineId: 1, reviewStatus: 'changes' }], TEST_NOW),
    ).toEqual({ deadline: past, review: 'changes' })
    expect(
      boardSubmissionOf([past, soon], [{ deadlineId: 1, reviewStatus: 'pending' }], TEST_NOW),
    ).toEqual({ deadline: soon, review: null })
    const overdue = { ...deadline, dueAt: at(-1) }
    const text = teamBoardTaskTexts(tJa, {
      tasks: [],
      deadlines: [overdue],
      submission: { deadline: overdue, review: 'changes' },
    }).join(' ')
    expect(text).toContain('修正依頼')
  })

  it('Web の URL は、その場所のタスクを開く', () => {
    expect(taskWebUrl('https://soda.example.com', { guildId: '1', projectId: 2, teamId: 3 })).toBe(
      'https://soda.example.com/?guild=1&p=2&view=tasks&team=3',
    )
    expect(
      taskWebUrl('https://soda.example.com', { guildId: '1', projectId: 2, teamId: null }),
    ).toBe('https://soda.example.com/?guild=1&p=2&view=tasks')
  })
})
