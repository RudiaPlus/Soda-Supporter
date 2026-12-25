import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  ModalBuilder,
  SectionBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  TextInputStyle,
} from 'discord.js'
import { sodaColors } from '../config/theme.ts'
import { type Fizz, fizzOf, offsetParts, type Urgency, urgencyOf } from '../core/deadlines.ts'
import { DESCRIPTION_MAX, descriptionExcerpt } from '../core/description.ts'
import { DEADLINE_TITLE_MAX } from '../db/projects.ts'
import type { Deadline, DeadlineAlert, Project } from '../db/schema.ts'
import type { T } from '../i18n/index.ts'
import { discordTimestamp } from '../utils/time.ts'
import { type Random, say } from '../voice/lines.ts'
import { calendarLinks } from '../web/calendar-links.ts'
import { customIds, fieldIds } from './custom-ids.ts'
import {
  type PrivateMessage,
  type PublicMessage,
  plain,
  privateMessage,
  publicMessage,
  quoteText,
  truncate,
} from './message.ts'

// プロジェクトのカウントダウンボードと、締め切りのお知らせ
// ボードはチャンネルに1つだけ置き、新しく投稿せずに編集し続ける（埋もれないように）

// ボードに載せる件数。多すぎると「次に何をすればいいか」が見えなくなるので絞る
export const UPCOMING_LIMIT = 8
export const OVERDUE_LIMIT = 5
export const MANAGE_LIMIT = 10

// 泡メーターの見た目（暫定）。残りの泡と抜けた泡。幅がそろう絵文字どうしにしている
const BUBBLE = '🫧'
const FLAT = '⚪'

export type DeadlineGroups = { open: Deadline[]; closed: Deadline[] }

/** 泡メーターの1行。例: 🫧🫧🫧🫧🫧🫧⚪⚪⚪⚪ 残り 60% */
export function fizzMeter(t: T, fizz: Fizz): string {
  const bar = BUBBLE.repeat(fizz.bubbles) + FLAT.repeat(fizz.cells - fizz.bubbles)
  return t('projects:fizz', { bar, percent: fizz.percent })
}

/** お知らせの見出しの「あと○日」 */
export function offsetLabel(t: T, offsetMinutes: number): string {
  const { unit, count } = offsetParts(offsetMinutes)
  return t(`projects:offset.${unit}`, { count })
}

function accentFor(urgency: Urgency): number {
  // 普段はソーダ色、急ぐときだけレモン色（docs/design.md の「色」）
  return urgency === 'calm' ? sodaColors.soda : sodaColors.lemon
}

const when = (t: T, deadline: Deadline) =>
  t('projects:when', {
    at: discordTimestamp(deadline.dueAt, 'f'),
    relative: discordTimestamp(deadline.dueAt, 'R'),
  })

// ボードに出す提出物の説明の長さ。スマホで2〜3行に収まり、Drive の共有リンクが1つ入る
const BOARD_DESCRIPTION = 100

/** ボードの「次の締め切り」に続ける提出物の説明。短く切る。全文は提出の画面と Web で読める */
export function boardDescription(deadline: Pick<Deadline, 'description'>): string[] {
  return deadline.description
    ? [quoteText(descriptionExcerpt(deadline.description, BOARD_DESCRIPTION))]
    : []
}

function boardButtons(t: T, project: Project): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().setComponents(
    new ButtonBuilder()
      .setCustomId(customIds.deadlineAdd(project.id))
      .setStyle(ButtonStyle.Primary)
      .setLabel(t('projects:addDeadline')),
    new ButtonBuilder()
      .setCustomId(customIds.deadlineManage(project.id))
      .setStyle(ButtonStyle.Secondary)
      .setLabel(t('projects:manage')),
  )
}

/**
 * カウントダウンボード
 * 上から「過ぎてしまったもの → 次の締め切り → その先」の順に並べ、いま気にするべきものを先に見せる
 * 「あと○日」は Discord の相対時刻で表示されるので、時間がたっても書き換えずに済む
 */
export function buildProjectBoard(
  t: T,
  project: Project,
  groups: DeadlineGroups,
  now: Date,
): PublicMessage {
  return publicMessage([projectBoardContainer(t, project, groups, now)])
}

/** ボードの中身。イベントのボードは、この下に参加とチームの欄を足して使う */
export function projectBoardContainer(
  t: T,
  project: Project,
  { open, closed }: DeadlineGroups,
  now: Date,
): ContainerBuilder {
  const ended = project.status === 'ended'
  const overdue = open.filter((deadline) => deadline.dueAt.getTime() <= now.getTime())
  const upcoming = open.filter((deadline) => deadline.dueAt.getTime() > now.getTime())
  const [next, ...later] = upcoming

  const urgency: Urgency =
    overdue.length > 0 ? 'overdue' : next ? urgencyOf(next.dueAt, now) : 'calm'
  const container = new ContainerBuilder().addTextDisplayComponents((text) =>
    text.setContent(
      t(ended ? 'projects:boardTitleEnded' : 'projects:boardTitle', { name: plain(project.name) }),
    ),
  )
  // 終わったプロジェクトは色帯を外して、進行中のものと見分けやすくする
  if (!ended) container.setAccentColor(accentFor(urgency))

  if (overdue.length > 0) {
    const lines = overdue.slice(0, OVERDUE_LIMIT).map((deadline) =>
      t('projects:overdueItem', {
        title: plain(deadline.title),
        relative: discordTimestamp(deadline.dueAt, 'R'),
      }),
    )
    const more =
      overdue.length > OVERDUE_LIMIT
        ? [t('projects:more', { count: overdue.length - OVERDUE_LIMIT })]
        : []
    container.addTextDisplayComponents((text) =>
      text.setContent(
        [t('projects:overdueHeading'), ...lines, ...more, t('projects:overdueHint')].join('\n'),
      ),
    )
  }

  if (next) {
    const fizz = fizzOf(next.createdAt, next.dueAt, now)
    container.addTextDisplayComponents((text) =>
      text.setContent(
        [
          t('projects:next', { title: plain(next.title) }),
          when(t, next),
          fizzMeter(t, fizz),
          ...boardDescription(next),
        ].join('\n'),
      ),
    )
  } else if (overdue.length === 0 && (closed.length > 0 || !ended)) {
    container.addTextDisplayComponents((text) =>
      text.setContent(closed.length > 0 ? t('projects:allDone') : t('projects:noDeadlines')),
    )
  }

  if (later.length > 0) {
    const shown = later.slice(0, UPCOMING_LIMIT)
    const more =
      later.length > shown.length
        ? [t('projects:more', { count: later.length - shown.length })]
        : []
    container
      .addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small))
      .addTextDisplayComponents((text) =>
        text.setContent(
          [
            t('projects:laterHeading'),
            ...shown.map((deadline) =>
              t('projects:laterItem', { title: plain(deadline.title), when: when(t, deadline) }),
            ),
            ...more,
          ].join('\n'),
        ),
      )
  }

  if (closed.length > 0) {
    container.addTextDisplayComponents((text) =>
      text.setContent(
        t('projects:recentlyDone', {
          titles: closed
            .map((deadline) => plain(truncate(deadline.title, 30)))
            .join(t('separator')),
        }),
      ),
    )
  }

  if (!ended) container.addActionRowComponents(boardButtons(t, project))
  return container
}

/** ボードのメッセージへのリンク。お知らせから飛べるようにする */
export function boardUrl(project: Project): string | undefined {
  if (!project.boardMessageId) return undefined
  return `https://discord.com/channels/${project.guildId}/${project.channelId}/${project.boardMessageId}`
}

/** 締め切りが近づいたときのお知らせ。真剣な通知なので擬音は使わず、何がいつかを先に書く */
export function buildDeadlineAlert(
  t: T,
  alert: DeadlineAlert,
  deadline: Deadline,
  project: Project,
  now: Date,
): PublicMessage {
  const urgency = alert.offsetMinutes === 0 ? 'overdue' : urgencyOf(deadline.dueAt, now)
  const heading = alert.offsetMinutes === 0 ? '🔔' : '⏳'
  const buttons = [
    new ButtonBuilder()
      .setCustomId(customIds.deadlineDone(deadline.id, 'alert'))
      .setStyle(ButtonStyle.Success)
      .setLabel(t('projects:done')),
  ]
  const url = boardUrl(project)
  if (url) {
    buttons.push(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(t('projects:openBoard')),
    )
  }

  const container = new ContainerBuilder()
    .setAccentColor(accentFor(urgency))
    .addTextDisplayComponents(
      (text) =>
        text.setContent(
          t('projects:alertHeading', {
            icon: heading,
            offset: offsetLabel(t, alert.offsetMinutes),
            title: plain(deadline.title),
          }),
        ),
      (text) =>
        text.setContent(
          [
            t('projects:ofProject', { name: plain(project.name) }),
            when(t, deadline),
            ...(alert.offsetMinutes > 0
              ? [fizzMeter(t, fizzOf(deadline.createdAt, deadline.dueAt, now))]
              : []),
          ].join('\n'),
        ),
    )
    .addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().setComponents(buttons))
  return publicMessage([container])
}

/** お知らせから完了にしたあと。ボタンを外し、色帯も外して片付いたことを見せる */
export function buildDeadlineAlertDone(
  t: T,
  deadline: Deadline,
  project: Project,
  random?: Random,
): PublicMessage {
  const container = new ContainerBuilder().addTextDisplayComponents(
    (text) => text.setContent(t('projects:doneHeading', { title: plain(deadline.title) })),
    (text) =>
      text.setContent(
        t('projects:doneBy', {
          name: plain(project.name),
          userId: deadline.closedBy,
          line: say(t, 'deadlineDone', random),
        }),
      ),
  )
  // 押し間違えたときのために、未完了に戻せるようにする
  container.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      reopenDeadlineButton(t, deadline.id, 'alert'),
    ),
  )
  // 名前は見せるが、通知は飛ばさない
  return publicMessage([container])
}

/**
 * 完了にした締め切りを「未完了に戻す」ボタン。目立たせない（押す人は少ないため）
 * 取り消しと分かるよう ↩️ を付ける。🔁 は「提出し直す」で使っていて、繰り返しに見えるため
 */
export function reopenDeadlineButton(t: T, deadlineId: number, from: 'alert' | 'task') {
  return new ButtonBuilder()
    .setCustomId(customIds.deadlineReopen(deadlineId, from))
    .setStyle(ButtonStyle.Secondary)
    .setEmoji('↩️')
    .setLabel(t('projects:reopenDeadline'))
}

/** 終了したプロジェクトを「再開する」ボタン */
export function reopenProjectButton(t: T, projectId: number) {
  return new ButtonBuilder()
    .setCustomId(customIds.projectReopen(projectId))
    .setStyle(ButtonStyle.Secondary)
    .setLabel(t('projects:reopen'))
}

/** 文と、取り消すためのボタン1つ。締め切りの完了やプロジェクトの終了の返事に使う */
export function buildUndoableNotice(text: string, button: ButtonBuilder): PrivateMessage {
  return privateMessage(
    new ContainerBuilder()
      .addTextDisplayComponents((display) => display.setContent(text))
      .addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(button)),
  )
}

/** 追加した本人への確認。読み取った日時を見せて、読み違いに気づけるようにする */
export function buildDeadlineAdded(t: T, deadline: Deadline, project: Project): PrivateMessage {
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents(
      (text) => text.setContent(t('projects:addedHeading')),
      (text) =>
        text.setContent(
          [
            t('projects:addedTitle', {
              title: plain(deadline.title),
              project: plain(project.name),
            }),
            t('projects:when', {
              at: discordTimestamp(deadline.dueAt, 'F'),
              relative: discordTimestamp(deadline.dueAt, 'R'),
            }),
            ...(deadline.description ? [quoteText(deadline.description)] : []),
            t('projects:addedAlert', { channelId: project.channelId }),
          ].join('\n'),
        ),
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().setComponents(
        new ButtonBuilder()
          .setCustomId(customIds.deadlineManage(project.id))
          .setStyle(ButtonStyle.Secondary)
          .setLabel(t('projects:wrongCancel')),
      ),
    )
  return privateMessage(container)
}

/** ボードの「締め切りを追加」から開くモーダル */
export function buildDeadlineModal(t: T, project: Project): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(customIds.deadlineAddSubmit(project.id))
    .setTitle(truncate(t('projects:modalTitle', { name: project.name }), 45))
    .addLabelComponents(
      (label) =>
        label
          .setLabel(t('projects:modalWhat'))
          .setTextInputComponent((input) =>
            input
              .setCustomId(fieldIds.title)
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
              .setMaxLength(DEADLINE_TITLE_MAX)
              .setPlaceholder(t('projects:modalWhatPlaceholder')),
          ),
      (label) =>
        label
          .setLabel(t('projects:modalWhen'))
          .setDescription(t('projects:modalWhenDescription'))
          .setTextInputComponent((input) =>
            input
              .setCustomId(fieldIds.when)
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
              .setMaxLength(100)
              .setPlaceholder(t('projects:modalWhenPlaceholder')),
          ),
      (label) =>
        label
          .setLabel(t('projects:modalAbout'))
          .setTextInputComponent((input) =>
            input
              .setCustomId(fieldIds.about)
              .setStyle(TextInputStyle.Paragraph)
              .setRequired(false)
              .setMaxLength(DESCRIPTION_MAX)
              .setPlaceholder(t('projects:modalAboutPlaceholder')),
          ),
    )
}

/**
 * 本人だけに見える管理画面。完了と取り消しはここで行う
 * ボードに直接置かないのは、みんなが見る場所で誤って押されないようにするため
 */
export function buildDeadlineManager(t: T, project: Project, open: Deadline[]): PrivateMessage {
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents((text) =>
      text.setContent(t('projects:managerHeading', { name: plain(project.name) })),
    )

  if (open.length === 0) {
    container.addTextDisplayComponents((text) => text.setContent(t('projects:managerEmpty')))
    return privateMessage(container)
  }

  const shown = open.slice(0, MANAGE_LIMIT)
  for (const deadline of shown) {
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents((text) =>
          text.setContent(
            t('projects:managerItem', { title: plain(deadline.title), when: when(t, deadline) }),
          ),
        )
        .setButtonAccessory((button) =>
          button
            .setCustomId(customIds.deadlineDone(deadline.id, 'manage'))
            .setStyle(ButtonStyle.Success)
            .setLabel(t('projects:done')),
        ),
    )
  }
  const more = open.length > shown.length ? t('projects:managerShown', { count: shown.length }) : ''
  container.addTextDisplayComponents((text) => text.setContent(t('projects:managerNote', { more })))
  container.addActionRowComponents(
    new ActionRowBuilder<StringSelectMenuBuilder>().setComponents(
      new StringSelectMenuBuilder()
        .setCustomId(customIds.deadlineCancel(project.id))
        .setPlaceholder(t('projects:cancelPlaceholder'))
        .addOptions(
          shown.map((deadline) => ({
            label: truncate(deadline.title, 100),
            value: String(deadline.id),
          })),
        ),
    ),
  )
  return privateMessage(container)
}

/**
 * カレンダー購読の案内
 * URL だけを渡されても貼る場所が分からないので、Google カレンダーにはボタンで直接飛べるようにし、ほかは貼る場所を一言で添える
 * Discord のリンクボタンは http(s) しか使えないので、webcal:// で開く入口は Web の画面だけに置く
 */
export function buildCalendarNotice(
  t: T,
  project: Project,
  url: string,
  renewed: boolean,
): PrivateMessage {
  const links = calendarLinks(url)
  const body = [
    ...(renewed ? [t('projects:calendar.renewed')] : []),
    ...(links.local ? [t('projects:calendar.localOnly')] : []),
    ['```', url, '```'].join('\n'),
    t('projects:calendar.paste'),
    t('projects:calendar.note'),
  ]
  const container = new ContainerBuilder().setAccentColor(sodaColors.soda).addTextDisplayComponents(
    (text) => text.setContent(t('projects:calendar.heading', { name: plain(project.name) })),
    (text) => text.setContent(body.join('\n')),
  )
  if (!links.local) {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().setComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setURL(links.google)
          .setLabel(t('projects:calendar.google')),
      ),
    )
  }
  return privateMessage(container)
}
