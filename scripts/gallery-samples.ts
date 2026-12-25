import { openDatabase } from '../src/db/client.ts'
import { createEvent, createTeam, joinTeam, listTeams } from '../src/db/events.ts'
import { createHelpRequest } from '../src/db/help-requests.ts'
import { addKeyPoint } from '../src/db/key-points.ts'
import { addDeadline, createProject } from '../src/db/projects.ts'
import { createReminder } from '../src/db/reminders.ts'
import type { DeadlineAlert, Project } from '../src/db/schema.ts'
import type { T } from '../src/i18n/index.ts'
import {
  buildBoardMoved,
  buildChangeNotice,
  buildProjectDeleted,
  type ChangeSummary,
} from '../src/ui/change-notices.ts'
import { buildEventBoard, buildTeamBoard } from '../src/ui/events.ts'
import { buildHelpMessage } from '../src/ui/help.ts'
import { buildHelpRequest, helpButton } from '../src/ui/help-requests.ts'
import { buildKeyPointBoard } from '../src/ui/key-points.ts'
import type { PrivateMessage, PublicMessage } from '../src/ui/message.ts'
import { buildDeadlineAlert, buildProjectBoard } from '../src/ui/projects.ts'
import { buildReminderDelivery } from '../src/ui/reminders.ts'
import { buildReviewNotice } from '../src/ui/tasks.ts'

// Discord に出すメッセージの見本。デモのデータで全種類を組み立てる
// スナップショットのテスト（tests/ui/gallery.test.ts）と、開発用のチャンネルに並べるスクリプト（post-gallery.ts）で同じものを使う
// 時刻は引数で受け取る。テストでは固定し、投稿では「いま」にして相対時刻を実際の見え方にする

export type GallerySample = {
  name: string
  // 投稿のときに区切りとして出す説明。作る側向けなので翻訳しない
  label: string
  message: PublicMessage | PrivateMessage
}

const GUILD = '900000000000000001'
const CHANNEL = '900000000000000011'
const USER = '900000000000000099'
// 数で足すと桁が大きすぎて丸まり、全員が同じ ID になるので、文字でつなぐ
const player = (n: number) => `9000000000000010${String(n).padStart(2, '0')}`

export async function gallerySamples(t: T, now: Date): Promise<GallerySample[]> {
  const db = await openDatabase({ url: ':memory:' })
  const hours = (n: number) => new Date(now.getTime() + n * 60 * 60_000)
  const created = hours(-24 * 14)

  const project = async (name: string): Promise<Project> => {
    const row = await createProject(
      db,
      { guildId: GUILD, channelId: CHANNEL, name, createdBy: USER },
      created,
    )
    if (!row) throw new Error(`見本のプロジェクトを作れませんでした: ${name}`)
    return row
  }

  // プロジェクトのボード。過ぎたもの・急ぎ（12時間）・ふつう（1週間）を混ぜる
  const game = await project('ゲームジャム2027')
  const overdue = await addDeadline(
    db,
    { projectId: game.id, title: '企画書', dueAt: hours(-3), createdBy: USER },
    created,
  )
  const soon = await addDeadline(
    db,
    {
      projectId: game.id,
      title: 'アルファ版',
      description: 'Windows で動く実行ファイルと、操作の説明\n動画は無くてもかまいません',
      dueAt: hours(12),
      createdBy: USER,
    },
    created,
  )
  const later = await addDeadline(
    db,
    { projectId: game.id, title: 'ベータ版', dueAt: hours(24 * 7), createdBy: USER },
    created,
  )
  const groups = { open: [overdue, soon, later], closed: [] }

  // 締め切りのお知らせ。1時間前（急ぎ）・1週間前（ふつう）・締め切りの時刻
  const alert = (deadlineId: number, offsetMinutes: number): DeadlineAlert => ({
    id: offsetMinutes,
    deadlineId,
    offsetMinutes,
    dueAt: now,
    status: 'sending',
    attempts: 0,
    updatedAt: now,
  })

  // 要点のボード
  const keyPoints = []
  for (const [i, note] of [
    'テーマは「つながり」',
    '中間提出は動画1分以内',
    '金曜21時に定例',
  ].entries()) {
    keyPoints.push(
      await addKeyPoint(
        db,
        {
          guildId: GUILD,
          channelId: CHANNEL,
          messageId: `90000000000000800${i}`,
          messageUrl: `https://discord.com/channels/${GUILD}/${CHANNEL}/90000000000000800${i}`,
          authorId: USER,
          addedBy: USER,
          note,
        },
        hours(-24 + i),
      ),
    )
  }

  // イベントのボードとチームのボード。定員ちょうどのチームと、2人のチーム
  const jam = await project('秋のゲームジャム')
  const event = await createEvent(
    db,
    {
      projectId: jam.id,
      guildId: GUILD,
      joinMode: 'both',
      maxTeamSize: 4,
      organizerRoleId: null,
      createdBy: USER,
    },
    created,
  )
  for (const [i, name] of ['チームソーダ', 'レモネード'].entries()) {
    const team = await createTeam(
      db,
      { projectId: jam.id, name, capacity: null, recruiting: i === 1, createdBy: USER },
      created,
    )
    if (!team) continue
    const members = i === 0 ? [0, 1, 2, 3] : [4, 5]
    for (const [m, n] of members.entries()) {
      await joinTeam(
        db,
        {
          teamId: team.id,
          userId: player(n),
          role: m === 0 ? 'leader' : 'member',
          addedBy: USER,
          by: 'assign',
          event,
        },
        created,
      )
    }
  }
  const jamDeadline = await addDeadline(
    db,
    {
      projectId: jam.id,
      title: '中間提出',
      description:
        '遊べるところまでの実行ファイルを1つにまとめて提出してください。操作の説明は、同じフォルダーに置いたテキストに書きます。スクリーンショットを3枚まで付けられます。見本は https://example.com/sample にあります',
      dueAt: hours(24 * 3),
      createdBy: USER,
    },
    created,
  )
  const teams = await listTeams(db, jam.id)
  const firstTeam = teams[0]
  if (!firstTeam) throw new Error('見本のチームを作れませんでした')

  const reminder = await createReminder(
    db,
    {
      kind: 'remind',
      guildId: GUILD,
      channelId: CHANNEL,
      userId: USER,
      deliver: 'channel',
      content: 'BGM の候補を3つ聞き比べる',
      dueAt: now,
    },
    created,
  )
  const laterReply = await createReminder(
    db,
    {
      kind: 'later-reply',
      guildId: GUILD,
      channelId: CHANNEL,
      userId: USER,
      deliver: 'dm',
      content: '当たり判定の大きさ、どうしますか？',
      sourceUrl: `https://discord.com/channels/${GUILD}/${CHANNEL}/900000000000009000`,
      dueAt: now,
    },
    created,
  )
  const { request: helpRequest } = await createHelpRequest(
    db,
    {
      projectId: jam.id,
      guildId: GUILD,
      teamId: firstTeam.id,
      taskId: null,
      content: '書き出した画像のふちが白く残ります。\n使っているのは https://example.com/tool です',
      createdBy: player(1),
    },
    now,
  )
  const helpTask = { title: 'タイトルのロゴ' }
  const notice = (summary: Partial<ChangeSummary> & Pick<ChangeSummary, 'name' | 'project'>) => {
    const message = buildChangeNotice(t, {
      projectChanges: [],
      deadlines: [],
      tasks: [],
      submissions: [],
      leaders: [],
      changedBy: [player(0)],
      webUrl: 'https://soda.example.com/?p=1&view=tasks',
      ...summary,
    })
    if (!message) throw new Error('見本の変更のお知らせを作れませんでした')
    return message
  }
  const boarded = { ...jam, boardMessageId: '900000000000008888' }
  db.$client.close()

  return [
    {
      name: 'project-board',
      label: 'プロジェクトのボード',
      message: buildProjectBoard(t, game, groups, now),
    },
    {
      name: 'key-point-board',
      label: '要点のボード',
      message: buildKeyPointBoard(t, keyPoints, keyPoints.length),
    },
    {
      name: 'event-board',
      label: 'イベントのボード',
      message: buildEventBoard(t, {
        project: jam,
        event,
        groups: { open: [jamDeadline], closed: [] },
        teams,
        participants: 8,
        now,
      }),
    },
    {
      name: 'team-board',
      label: 'チームのボード',
      message: buildTeamBoard(t, {
        team: firstTeam,
        project: jam,
        next: jamDeadline,
        actions: [helpButton(t, jam.id, firstTeam.id)],
      }),
    },
    {
      name: 'deadline-alert-urgent',
      label: '締め切りのお知らせ（1時間前・急ぎ）',
      message: buildDeadlineAlert(t, alert(soon.id, 60), { ...soon, dueAt: hours(1) }, game, now),
    },
    {
      name: 'deadline-alert-calm',
      label: '締め切りのお知らせ（1週間前・ふつう）',
      message: buildDeadlineAlert(t, alert(later.id, 60 * 24 * 7), later, game, now),
    },
    {
      name: 'deadline-alert-due',
      label: '締め切りのお知らせ（締め切りの時刻）',
      message: buildDeadlineAlert(t, alert(soon.id, 0), { ...soon, dueAt: now }, game, now),
    },
    {
      name: 'reminder-delivery',
      label: 'リマインダーのお知らせ（チャンネル）',
      message: buildReminderDelivery(t, reminder, { mention: true }),
    },
    {
      name: 'later-reply-delivery',
      label: 'あとで返信のお知らせ（DM）',
      message: buildReminderDelivery(t, laterReply, { mention: false }),
    },
    {
      name: 'review-approved',
      label: '提出の確認（確認済み）',
      message: buildReviewNotice(t, {
        deadline: jamDeadline,
        submittedBy: player(1),
        reviewer: 'あおい',
        review: { status: 'approved' },
        url: 'https://soda.example.com/?p=1&view=tasks',
      }),
    },
    {
      name: 'review-changes',
      label: '提出の確認（修正依頼）',
      message: buildReviewNotice(t, {
        deadline: jamDeadline,
        submittedBy: player(1),
        reviewer: 'あおい',
        review: {
          status: 'changes',
          note: 'ロゴが小さくてスマホで読めないので、1.5倍くらいにしてください。\n背景の青ももう少し明るく',
        },
        url: 'https://soda.example.com/?p=1&view=tasks',
      }),
    },
    {
      name: 'change-notice-project',
      label: '変更のお知らせ（プロジェクトのチャンネル）',
      message: notice({
        name: jam.name,
        project: boarded,
        deadlines: [
          { title: '最終提出', dueAt: hours(24 * 21), change: { kind: 'added' } },
          {
            title: jamDeadline.title,
            dueAt: jamDeadline.dueAt,
            change: { kind: 'moved', from: hours(24 * 2).getTime() },
          },
          {
            title: 'ベータ版',
            dueAt: hours(24 * 7),
            change: { kind: 'renamed', from: '中間発表' },
          },
          { title: '最終提出', dueAt: hours(24 * 21), change: { kind: 'described' } },
          { title: '企画書', dueAt: hours(-3), change: { kind: 'done' } },
          { title: 'アルファ版', dueAt: hours(12), change: { kind: 'reopened' } },
          { title: '体験会', dueAt: hours(24 * 5), change: { kind: 'cancelled' } },
        ],
        changedBy: [player(0), player(4)],
      }),
    },
    {
      name: 'change-notice-team',
      label: '変更のお知らせ（チームのチャンネル）',
      message: notice({
        name: t('tasks:whereTeam', { team: firstTeam.name, project: jam.name }),
        project: boarded,
        tasks: [
          {
            title: 'タイトル画面',
            change: { kind: 'assigned', from: null, to: player(1) },
            by: player(0),
          },
          {
            title: 'BGM を選ぶ',
            change: { kind: 'assigned', from: player(1), to: player(2) },
            by: player(0),
          },
          { title: '背景を描く', change: { kind: 'unassigned', from: player(3) }, by: player(0) },
          { title: '動画の撮影', change: { kind: 'cancelled', from: player(2) }, by: player(0) },
        ],
        submissions: [{ deadline: jamDeadline.title, submittedBy: player(1), again: false }],
        leaders: [player(0)],
      }),
    },
    {
      name: 'change-notice-ended',
      label: '変更のお知らせ（終了）',
      message: notice({
        name: jam.name,
        project: boarded,
        projectChanges: [{ kind: 'ended' }],
      }),
    },
    {
      name: 'change-board-moved',
      label: 'ボードの移動（前のチャンネル）',
      message: buildBoardMoved(t, jam),
    },
    {
      name: 'change-project-deleted',
      label: 'プロジェクトの削除',
      message: buildProjectDeleted(t, jam.name, player(0)),
    },
    {
      name: 'help-request',
      label: 'ヘルプの依頼',
      message: buildHelpRequest(t, { request: helpRequest, task: helpTask }),
    },
    {
      name: 'help-request-resolved',
      label: 'ヘルプの依頼（解決済み）',
      message: buildHelpRequest(t, {
        request: { ...helpRequest, status: 'resolved', resolvedBy: player(2), resolvedAt: now },
        task: helpTask,
      }),
    },
    {
      name: 'help',
      label: '使い方（/soda つかいかた）',
      message: buildHelpMessage(t, 'https://example.com/guides'),
    },
  ]
}

/**
 * 見本を送ってよい送り先か。だめなら理由を返す
 * 開発用のサーバー（SODA_DEV_GUILD_ID）のチャンネルにしか送らない。実際に使っているサーバーに見本が流れないようにするため
 */
export function galleryTargetProblem(
  channel: { guild_id?: string | null },
  devGuildId: string | undefined,
): string | undefined {
  if (!devGuildId)
    return 'SODA_DEV_GUILD_ID が書かれていません。開発用のサーバーを決めてから使ってください'
  if (channel.guild_id !== devGuildId) {
    return `このチャンネルは開発用のサーバー（${devGuildId}）のものではありません`
  }
  return undefined
}
