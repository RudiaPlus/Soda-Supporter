import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  ModalBuilder,
  TextInputStyle,
} from 'discord.js'
import { sodaColors } from '../config/theme.ts'
import { SUBMISSION_URL_MAX } from '../core/tasks.ts'
import type { Deadline, Task } from '../db/schema.ts'
import type { T } from '../i18n/index.ts'
import { customIds, fieldIds } from './custom-ids.ts'
import { guideLine } from './help.ts'
import {
  type PrivateMessage,
  type PublicMessage,
  plain,
  privateMessage,
  publicMessage,
  quoteText,
  truncate,
} from './message.ts'

// タスクの画面（Discord）。docs/features/tasks.md

// 1つの TextDisplay に並べるタスクの数。多いときは「ほか○件」で Web へ案内する
export const LIST_TASKS = 15
export const BOARD_TASKS = 10

function taskLine(t: T, task: Task, deadlines: readonly Deadline[], withWho: boolean): string {
  const deadline = deadlines.find((candidate) => candidate.id === task.deadlineId)
  return t('tasks:item', {
    title: plain(task.title),
    deadline: deadline ? t('tasks:itemDeadline', { title: plain(deadline.title) }) : '',
    who: withWho
      ? task.assigneeId
        ? t('tasks:itemWho', { userId: task.assigneeId })
        : t('tasks:itemNobody')
      : '',
  })
}

function lines(
  t: T,
  tasks: readonly Task[],
  deadlines: readonly Deadline[],
  limit: number,
  withWho: boolean,
) {
  const shown = tasks.slice(0, limit).map((task) => taskLine(t, task, deadlines, withWho))
  if (tasks.length > limit) shown.push(t('tasks:more', { count: tasks.length - limit }))
  return shown.join('\n')
}

/** 自分の担当と、チームの未完了のタスク。本人だけに見せる */
export function buildTaskList(
  t: T,
  input: { where: string; tasks: readonly Task[]; deadlines: readonly Deadline[]; userId: string },
): PrivateMessage {
  const open = input.tasks.filter((task) => task.status === 'open')
  const mine = open.filter((task) => task.assigneeId === input.userId)
  const others = open.filter((task) => task.assigneeId !== input.userId)
  const container = new ContainerBuilder().setAccentColor(sodaColors.soda).addTextDisplayComponents(
    (text) => text.setContent(t('tasks:listTitle', { where: plain(input.where) })),
    (text) =>
      text.setContent(
        mine.length === 0
          ? t('tasks:noneMine')
          : t('tasks:mine', { tasks: lines(t, mine, input.deadlines, LIST_TASKS, false) }),
      ),
    (text) =>
      text.setContent(
        others.length === 0
          ? t('tasks:noneOpen')
          : t('tasks:open', { tasks: lines(t, others, input.deadlines, LIST_TASKS, true) }),
      ),
  )
  return privateMessage(container)
}

/**
 * 完了にしたときの返事。締め切りのタスクが全部終わったら、締め切りの完了（ふつうのプロジェクト）か
 * 提出（イベント）を勧める
 * 前はイベントでは `/タスク 提出` の案内だけで、締め切りと URL を打ち直す必要があった。いまはボタンで提出の画面を開く
 */
export function buildTaskCompleted(
  t: T,
  input: { task: Task; finished: Deadline | undefined; isEvent: boolean },
): PrivateMessage {
  const { task, finished, isEvent } = input
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents((text) =>
      text.setContent(t('tasks:completed', { title: plain(task.title) })),
    )
  if (finished) {
    container
      .addTextDisplayComponents((text) =>
        text.setContent(t('tasks:allDone', { deadline: plain(finished.title) })),
      )
      .addActionRowComponents(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          isEvent
            ? submitButton(t, finished.id, task.teamId, false)
            : new ButtonBuilder()
                .setCustomId(customIds.deadlineDone(finished.id, 'task'))
                .setStyle(ButtonStyle.Primary)
                .setLabel(t('tasks:closeDeadline')),
        ),
      )
  }
  return privateMessage(container)
}

/**
 * 「提出する」のボタン。出したあとは目立たない「提出し直す」にする
 * 灰色の字だけではボタンに見えにくかったので、出し直しには 🔁 を付ける
 */
export function submitButton(
  t: T,
  deadlineId: number,
  teamId: number | null,
  submitted: boolean,
): ButtonBuilder {
  const button = new ButtonBuilder()
    .setCustomId(customIds.taskSubmit(deadlineId, teamId))
    .setStyle(submitted ? ButtonStyle.Secondary : ButtonStyle.Primary)
    .setLabel(t(submitted ? 'tasks:board.resubmit' : 'tasks:board.submit'))
  return submitted ? button.setEmoji('🔁') : button
}

/** 提出の画面。リンクの欄だけにする。出し直すときは、前に出したリンクを入れておく */
export function buildSubmitModal(
  t: T,
  input: {
    deadline: Deadline
    teamId: number | null
    current: string | undefined
    guideUrl?: string | undefined
  },
): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(customIds.taskSubmitModal(input.deadline.id, input.teamId))
    .setTitle(t('tasks:submitModal.title'))
  const about = input.deadline.description
  // 欄の説明は100文字までなので、提出物の説明は、4000文字まで出せる文の部品で欄の上に全部出す
  if (about) {
    modal.addTextDisplayComponents((text) =>
      text.setContent(t('tasks:submitModal.about', { text: quoteText(about) })),
    )
  }
  modal.addLabelComponents((label) =>
    label
      .setLabel(t('tasks:submitModal.url'))
      .setDescription(
        truncate(t('tasks:submitModal.description', { deadline: input.deadline.title }), 100),
      )
      .setTextInputComponent((field) => {
        field
          .setCustomId(fieldIds.url)
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(SUBMISSION_URL_MAX)
          .setPlaceholder(t('tasks:submitModal.placeholder'))
        if (input.current) field.setValue(input.current)
        return field
      }),
  )
  const guide = input.guideUrl
  if (guide) {
    modal.addTextDisplayComponents((text) =>
      text.setContent(guideLine(t, 'submitAndReview', guide)),
    )
  }
  return modal
}

/**
 * リンクが読めなかったときの返事。Discord の入力欄は送ると閉じ、送ったあとの返事で開き直すこともできない
 * 押すともう一度開くボタンを付けて、ボードやコマンドまで戻らずに直せるようにする
 */
export function buildBadSubmission(
  t: T,
  input: { deadlineId: number; teamId: number | null },
): PrivateMessage {
  return privateMessage(
    new ContainerBuilder()
      .setAccentColor(sodaColors.lemon)
      .addTextDisplayComponents((text) => text.setContent(t('tasks:badUrl')))
      .addActionRowComponents(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(customIds.taskSubmit(input.deadlineId, input.teamId))
            .setStyle(ButtonStyle.Primary)
            .setLabel(t('tasks:retry')),
        ),
      ),
  )
}

/** 提出したときの返事。Web があるときは、そのタスクの場所を開くボタンを付ける */
export function buildSubmitted(
  t: T,
  input: { deadline: Deadline; url: string; again: boolean; webUrl: string | undefined },
): PrivateMessage {
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents((text) =>
      text.setContent(
        t(input.again ? 'tasks:resubmitted' : 'tasks:submitted', {
          deadline: plain(input.deadline.title),
          url: input.url,
        }),
      ),
    )
  if (input.webUrl) {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setURL(input.webUrl)
          .setLabel(t('tasks:openWeb')),
      ),
    )
  }
  return privateMessage(container)
}

/**
 * 提出を確認したお知らせ。出した人にメンションする（直してほしいときに気付かないと締め切りに間に合わないため）
 * 確認した人の名前は表示だけ。メンションはしない
 */
export function buildReviewNotice(
  t: T,
  input: {
    deadline: Pick<Deadline, 'title'>
    submittedBy: string
    reviewer: string
    review: { status: 'approved' } | { status: 'changes'; note: string }
    url: string
  },
): PublicMessage {
  const params = {
    user: `<@${input.submittedBy}>`,
    deadline: plain(input.deadline.title),
    reviewer: plain(input.reviewer),
  }
  const content =
    input.review.status === 'approved'
      ? t('tasks:reviewNotice.approved', params)
      : t('tasks:reviewNotice.changes', {
          ...params,
          note: plain(input.review.note).replaceAll('\n', '\n> '),
        })
  const container = new ContainerBuilder()
    .setAccentColor(input.review.status === 'approved' ? sodaColors.soda : sodaColors.lemon)
    .addTextDisplayComponents((text) => text.setContent(content))
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setURL(input.url)
          .setLabel(t('tasks:reviewNotice.open')),
      ),
    )
  return publicMessage([container], [input.submittedBy])
}

/** ボードの「Web で開く」。タスクと提出は Web で行う */
export function openWebButton(t: T, url: string): ButtonBuilder {
  return new ButtonBuilder()
    .setStyle(ButtonStyle.Link)
    .setURL(url)
    .setLabel(t('tasks:board.openWeb'))
}

/** Web で、そのプロジェクト（チーム）のタスクを開く URL（src/web/client/place.ts が読む） */
export function taskWebUrl(
  base: string,
  input: { guildId: string; projectId: number; teamId: number | null },
): string {
  const params = new URLSearchParams({
    guild: input.guildId,
    p: String(input.projectId),
    view: 'tasks',
  })
  if (input.teamId !== null) params.set('team', String(input.teamId))
  return `${base}/?${params.toString()}`
}

/** ボードの提出の欄。出す先の締め切り（core/tasks.ts の submissionTarget）と、出したかどうか */
export type BoardSubmission = {
  deadline: Deadline
  // リーダーの確認の結果。出していなければ null
  review: 'pending' | 'approved' | 'changes' | null
}

/** チームのボードに足すタスクと提出の欄（ui/events.ts の buildTeamBoard から使う） */
export function teamBoardTaskTexts(
  t: T,
  input: {
    tasks: readonly Task[]
    deadlines: readonly Deadline[]
    submission: BoardSubmission | undefined
  },
): string[] {
  const open = input.tasks.filter((task) => task.status === 'open')
  const texts = [
    open.length === 0
      ? t('tasks:board.none')
      : t('tasks:board.heading', {
          count: open.length,
          tasks: lines(t, open, input.deadlines, BOARD_TASKS, true),
        }),
  ]
  if (input.submission) texts.push(submissionText(t, input.submission))
  return texts
}

function submissionText(t: T, { deadline, review }: BoardSubmission) {
  return t('tasks:board.submission', {
    deadline: plain(deadline.title),
    state: t(review === null ? 'tasks:board.notSubmitted' : `tasks:board.review.${review}`),
  })
}

/**
 * ふつうのプロジェクトのボードに足す欄。未完了のタスクの数・提出の様子と、「プロジェクトに参加」「Web で開く」ボタン
 */
export function addProjectMembersRow(
  t: T,
  container: ContainerBuilder,
  input: {
    guildId: string
    projectId: number
    open: number
    members: number
    submission: BoardSubmission | undefined
    // Web の外向きの URL。あれば、このプロジェクトのタスクを開くボタンを付ける
    webUrl: string | undefined
  },
) {
  const { submission } = input
  const summary = t('tasks:board.projectTasks', { open: input.open, members: input.members })
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(customIds.projectJoin(input.projectId))
      .setStyle(ButtonStyle.Secondary)
      .setLabel(t('tasks:board.join')),
  )
  if (input.webUrl) {
    row.addComponents(
      openWebButton(
        t,
        taskWebUrl(input.webUrl, {
          guildId: input.guildId,
          projectId: input.projectId,
          teamId: null,
        }),
      ),
    )
  }
  container
    .addTextDisplayComponents((text) =>
      text.setContent(submission ? `${submissionText(t, submission)}\n${summary}` : summary),
    )
    .addActionRowComponents(row)
}
