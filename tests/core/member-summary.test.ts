import { describe, expect, it } from 'vitest'
import {
  hasNews,
  nextDeadlineOf,
  type SummaryInput,
  type SummaryPlace,
  summarizeMember,
} from '../../src/core/member-summary.ts'

const NOW = new Date('2026-11-30T03:00:00Z')
const hours = (n: number) => new Date(NOW.getTime() + n * 60 * 60_000)

const plain: SummaryPlace = {
  guildId: 'g',
  projectId: 1,
  projectName: 'ゲーム',
  isEvent: false,
  teamId: null,
  teamName: null,
  leader: false,
  organizer: false,
}
const event: SummaryPlace = {
  guildId: 'g',
  projectId: 2,
  projectName: 'ジャム',
  isEvent: true,
  teamId: 20,
  teamName: 'ソーダ',
  leader: true,
  organizer: false,
}

const task = (id: number, projectId: number, deadlineId: number | null) => ({
  id,
  version: 0,
  title: `タスク${id}`,
  projectId,
  teamId: projectId === 2 ? 20 : null,
  deadlineId,
})

const deadline = (id: number, projectId: number, title: string, dueAt: Date) => ({
  id,
  projectId,
  title,
  dueAt,
  createdAt: hours(-24 * 40),
})

function input(overrides: Partial<SummaryInput> = {}): SummaryInput {
  return { places: [plain, event], tasks: [], deadlines: [], submissions: [], ...overrides }
}

describe('summarizeMember', () => {
  it('運営のタスクは運営の場所に付け、チームの決まっていない参加者には出さない', () => {
    const organizer = { ...event, teamId: null, teamName: null, leader: false, organizer: true }
    const tasks = [task(1, 2, null), { ...task(2, 2, null), teamId: null }]
    const both = summarizeMember(input({ places: [organizer, event], tasks }), NOW)
    expect(both.tasks.map((row) => [row.id, row.place.organizer])).toEqual([
      [1, false],
      [2, true],
    ])
    const waiting = { ...event, teamId: null, teamName: null }
    expect(summarizeMember(input({ places: [waiting], tasks }), NOW).tasks).toEqual([])
  })

  it('参加者でもある運営には、締め切りを参加者として1回だけ出す', () => {
    const organizer = { ...event, teamId: null, teamName: null, leader: false, organizer: true }
    const deadlines = [deadline(12, 2, '提出', hours(5))]
    for (const places of [
      [organizer, event],
      [event, organizer],
    ]) {
      const summary = summarizeMember(input({ places, deadlines }), NOW)
      expect(summary.deadlines.map((row) => row.submitted)).toEqual([false])
    }
  })

  it('タスクは締め切りの近い順、過ぎたものが先、締め切りの無いものは最後', () => {
    const summary = summarizeMember(
      input({
        tasks: [task(1, 1, null), task(2, 1, 11), task(3, 2, 12), task(4, 1, null)],
        deadlines: [deadline(11, 1, 'α版', hours(48)), deadline(12, 2, '提出', hours(-1))],
      }),
      NOW,
    )
    expect(summary.tasks.map((row) => row.id)).toEqual([3, 2, 1, 4])
    expect(summary.tasks[0]).toMatchObject({ overdue: true, deadline: { title: '提出' } })
    expect(summary.tasks[1]?.overdue).toBe(false)
  })

  const sub = (
    deadlineId: number,
    teamId: number | null,
    reviewStatus: 'pending' | 'approved' | 'changes' = 'pending',
    hoursAgo = 1,
  ) => ({ deadlineId, teamId, reviewStatus, updatedAt: hours(-hoursAgo) })

  it('入っていない場所（終わったプロジェクト）のタスクと締め切りは出さない', () => {
    const summary = summarizeMember(
      input({
        places: [plain],
        tasks: [task(1, 1, null), task(2, 2, null)],
        deadlines: [deadline(12, 2, '提出', hours(1))],
      }),
      NOW,
    )
    expect(summary.tasks.map((row) => row.id)).toEqual([1])
    expect(summary.deadlines).toEqual([])
  })

  it('締め切りは前後7日だけ。7日ちょうどは入る', () => {
    const summary = summarizeMember(
      input({
        deadlines: [
          deadline(1, 1, 'ちょうど', hours(7 * 24)),
          deadline(2, 1, '先すぎる', hours(7 * 24 + 1)),
          deadline(3, 1, '前すぎる', hours(-7 * 24 - 1)),
          deadline(4, 1, '今日', hours(3)),
        ],
      }),
      NOW,
    )
    expect(summary.deadlines.map((row) => [row.title, row.urgency])).toEqual([
      ['今日', 'soon'],
      ['ちょうど', 'calm'],
    ])
  })

  it('イベントは自分のチームの提出を見る。過ぎて出してあるものは出さない', () => {
    const summary = summarizeMember(
      input({
        deadlines: [
          deadline(1, 2, '出した・過ぎた', hours(-2)),
          deadline(2, 2, '出していない・過ぎた', hours(-1)),
          deadline(3, 2, '出した・先', hours(5)),
          deadline(4, 1, 'ふつう', hours(6)),
        ],
        submissions: [
          sub(1, 20),
          sub(3, 20),
          // ほかのチームの提出は数えない
          sub(2, 99),
        ],
      }),
      NOW,
    )
    expect(summary.deadlines.map((row) => [row.title, row.urgency, row.submitted])).toEqual([
      ['出していない・過ぎた', 'overdue', false],
      ['出した・先', 'soon', true],
      ['ふつう', 'soon', null],
    ])
  })

  it('修正依頼は、締め切りを過ぎていても出す', () => {
    const summary = summarizeMember(
      input({
        deadlines: [deadline(1, 2, '直す', hours(-2))],
        submissions: [sub(1, 20, 'changes')],
      }),
      NOW,
    )
    expect(summary.deadlines.map((row) => [row.title, row.review])).toEqual([['直す', 'changes']])
  })

  it('リーダーには、自分の場所の確認待ちの提出を出された順に出す', () => {
    const leaderEvent = { ...event, leader: true }
    const leaderPlain = { ...plain, leader: true }
    const deadlines = [
      deadline(1, 2, 'イベント', hours(-24 * 30)),
      deadline(2, 1, 'ふつう', hours(5)),
      deadline(3, 2, '確認済み', hours(5)),
      deadline(4, 2, 'ほかのチーム', hours(5)),
    ]
    const submissions = [
      sub(1, 20, 'pending', 2),
      sub(2, null, 'pending', 1),
      sub(3, 20, 'approved'),
      sub(4, 99, 'pending'),
    ]
    const summary = summarizeMember(
      input({ places: [leaderPlain, leaderEvent], deadlines, submissions }),
      NOW,
    )
    expect(summary.reviews.map((row) => row.deadline.title)).toEqual(['イベント', 'ふつう'])
    // リーダーでなければ出さない
    const members = [plain, { ...event, leader: false }]
    expect(
      summarizeMember(input({ places: members, deadlines, submissions }), NOW).reviews,
    ).toEqual([])
  })

  it('チームの決まっていない参加者には、提出の様子を出さない', () => {
    const noTeam = { ...event, teamId: null, teamName: null }
    const summary = summarizeMember(
      input({
        places: [noTeam],
        deadlines: [deadline(1, 2, '提出', hours(5))],
      }),
      NOW,
    )
    expect(summary.deadlines[0]?.submitted).toBeNull()
  })

  it('残りの割合は、ボードと同じ計算で出す', () => {
    const made = { ...deadline(1, 1, 'α版', hours(24)), createdAt: hours(-72) }
    const summary = summarizeMember(input({ deadlines: [made] }), NOW)
    expect(summary.deadlines[0]?.fizz).toMatchObject({ percent: 25, bubbles: 3 })
  })

  describe('次の締め切り（ホームでいちばん大きく出すもの）', () => {
    const next = (overrides: Partial<SummaryInput>) =>
      nextDeadlineOf(summarizeMember(input(overrides), NOW))?.title

    it('過ぎたものは飛ばして、これからのいちばん近いものを選ぶ', () => {
      const deadlines = [
        deadline(1, 1, '過ぎた', hours(-1)),
        deadline(2, 1, '3日後', hours(72)),
        deadline(3, 2, '明日', hours(24)),
      ]
      expect(next({ deadlines })).toBe('明日')
    })

    it('1週間以内に無ければ選ばない', () => {
      expect(next({ deadlines: [deadline(1, 1, '先', hours(7 * 24 + 1))] })).toBeUndefined()
      expect(next({ deadlines: [deadline(1, 1, '過ぎた', hours(-1))] })).toBeUndefined()
    })

    it('提出済みで自分のタスクも無ければ飛ばす。タスクが残っているか、修正依頼なら選ぶ', () => {
      const deadlines = [deadline(1, 2, '提出済み', hours(5)), deadline(2, 2, '次', hours(48))]
      const submissions = [sub(1, 20)]
      expect(next({ deadlines, submissions })).toBe('次')
      expect(next({ deadlines, submissions, tasks: [task(1, 2, 1)] })).toBe('提出済み')
      expect(next({ deadlines, submissions: [sub(1, 20, 'changes')] })).toBe('提出済み')
    })
  })

  it('伝えることが無ければ hasNews は false', () => {
    expect(hasNews(summarizeMember(input(), NOW))).toBe(false)
    expect(hasNews(summarizeMember(input({ tasks: [task(1, 1, null)] }), NOW))).toBe(true)
  })
})
