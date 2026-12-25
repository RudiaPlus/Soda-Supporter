import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  SectionBuilder,
  TextDisplayBuilder,
} from 'discord.js'
import { sodaColors } from '../config/theme.ts'
import type { DeliveryTarget, Reminder } from '../db/schema.ts'
import type { T } from '../i18n/index.ts'
import { discordTimestamp } from '../utils/time.ts'
import { type Random, say } from '../voice/lines.ts'
import { customIds } from './custom-ids.ts'
import {
  type PrivateMessage,
  type PublicMessage,
  privateMessage,
  publicMessage,
  quote,
  truncate,
} from './message.ts'
import { buildTextNotice } from './notice.ts'

// 「もう一度知らせる」の選択肢（分）。迷わないよう2つに絞っている
export const SNOOZE_MINUTES = [10, 60] as const

export const LIST_LIMIT = 10

const deliverLabel = (t: T, deliver: DeliveryTarget) => t(`reminders:deliver.${deliver}`)

function snoozeLabel(t: T, minutes: number): string {
  return minutes % 60 === 0
    ? t('reminders:snoozeHours', { count: minutes / 60 })
    : t('reminders:snoozeMinutes', { count: minutes })
}

function requireDueAt(reminder: Reminder): Date {
  if (!reminder.dueAt) throw new Error(`時刻が決まっていないリマインダーです: ${reminder.id}`)
  return reminder.dueAt
}

/**
 * 操作できなかったリマインダーの、いまの状態を本人に伝える
 * 行が無いときの文を引数で受け取るのは、「あとで返信」ではメッセージからやり直せて、次にすることが違うため
 */
export function buildReminderGone(
  t: T,
  reminder: Reminder | undefined,
  deleted: string = t('reminders:gone.deleted'),
): PrivateMessage {
  const at = (date: Date) => ({ at: discordTimestamp(date, 'f') })
  switch (reminder?.status) {
    case 'cancelled':
    case 'done':
    case 'failed':
      return buildTextNotice(t(`reminders:gone.${reminder.status}`, at(reminder.updatedAt)))
    // 送っている途中のものも、読むころには届いている
    case 'sending':
    case 'sent':
      return buildTextNotice(t('reminders:gone.sent', at(requireDueAt(reminder))))
    default:
      return buildTextNotice(deleted)
  }
}

/** 設定した直後に本人へ返す確認 */
export function buildReminderCreated(t: T, reminder: Reminder, random?: Random): PrivateMessage {
  const dueAt = requireDueAt(reminder)
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents(
      (text) => text.setContent(`### ${t(`reminders:createdHeading.${reminder.kind}`)}`),
      (text) => text.setContent(quote(reminder.content)),
      (text) =>
        text.setContent(
          t('reminders:createdWhen', {
            at: discordTimestamp(dueAt, 'F'),
            relative: discordTimestamp(dueAt, 'R'),
            deliver: deliverLabel(t, reminder.deliver),
            line: say(t, 'reminderSet', random),
          }),
        ),
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().setComponents(
        new ButtonBuilder()
          .setCustomId(customIds.reminderCancel(reminder.id, 'created'))
          .setStyle(ButtonStyle.Secondary)
          .setLabel(t('reminders:cancel')),
      ),
    )
  return privateMessage(container)
}

/** 時間になったときのお知らせ。チャンネルに送るときは本人にだけメンションする */
export function buildReminderDelivery(
  t: T,
  reminder: Reminder,
  { mention }: { mention: boolean },
): PublicMessage {
  const buttons = [
    new ButtonBuilder()
      .setCustomId(customIds.reminderDone(reminder.id))
      .setStyle(ButtonStyle.Success)
      .setLabel(t('reminders:done')),
    ...SNOOZE_MINUTES.map((minutes) =>
      new ButtonBuilder()
        .setCustomId(customIds.reminderSnooze(reminder.id, minutes))
        .setStyle(ButtonStyle.Secondary)
        .setLabel(snoozeLabel(t, minutes)),
    ),
  ]
  if (reminder.sourceUrl) {
    buttons.push(
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setURL(reminder.sourceUrl)
        .setLabel(t('reminders:openSource')),
    )
  }

  const lines = [
    ...(mention ? [t('reminders:mentionTo', { userId: reminder.userId })] : []),
    quote(reminder.content),
    t('reminders:setAt', { at: discordTimestamp(reminder.createdAt, 'f') }),
  ]
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents(
      (text) => text.setContent(`### ${t(`reminders:heading.${reminder.kind}`)}`),
      (text) => text.setContent(lines.join('\n')),
    )
    .addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().setComponents(buttons))

  return publicMessage([container], mention ? [reminder.userId] : [])
}

/**
 * 完了にしたあとのお知らせ。ボタンを消して、終わったことがひと目で分かるようにする
 * 色帯を付けないのは、まだ対応が必要なものと見分けやすくするため
 */
export function buildReminderDone(
  t: T,
  reminder: Reminder,
  now: Date,
  random?: Random,
): PublicMessage {
  const container = new ContainerBuilder().addTextDisplayComponents(
    (text) => text.setContent(t('reminders:doneHeading')),
    (text) =>
      text.setContent(
        t('reminders:doneAt', {
          content: quote(reminder.content),
          at: discordTimestamp(now, 'f'),
          line: say(t, 'reminderDone', random),
        }),
      ),
  )
  return publicMessage([container])
}

/** 「もう一度知らせる」を選んだあと */
export function buildReminderSnoozed(t: T, reminder: Reminder): PublicMessage {
  const dueAt = requireDueAt(reminder)
  const container = new ContainerBuilder().addTextDisplayComponents(
    (text) => text.setContent(t('reminders:snoozedHeading')),
    (text) =>
      text.setContent(
        t('reminders:snoozedWhen', {
          content: quote(reminder.content),
          at: discordTimestamp(dueAt, 'f'),
          relative: discordTimestamp(dueAt, 'R'),
        }),
      ),
  )
  return publicMessage([container])
}

/** 取り消したあと。確認画面をこの表示に置き換える */
export function buildReminderCancelled(t: T, reminder: Reminder): PublicMessage {
  return publicMessage([
    new TextDisplayBuilder().setContent(
      t('reminders:cancelled', { content: quote(truncate(reminder.content, 200)) }),
    ),
  ])
}

/** 自分のリマインダー一覧。それぞれに取り消しボタンを付ける */
export function buildReminderList(t: T, reminders: Reminder[]): PrivateMessage {
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents((text) => text.setContent(t('reminders:listHeading')))

  if (reminders.length === 0) {
    container.addTextDisplayComponents((text) => text.setContent(t('reminders:listEmpty')))
    return privateMessage(container)
  }

  for (const reminder of reminders.slice(0, LIST_LIMIT)) {
    const dueAt = requireDueAt(reminder)
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents((text) =>
          text.setContent(
            t('reminders:listItem', {
              at: discordTimestamp(dueAt, 'f'),
              relative: discordTimestamp(dueAt, 'R'),
              deliver: deliverLabel(t, reminder.deliver),
              content: quote(truncate(reminder.content, 100)),
            }),
          ),
        )
        .setButtonAccessory((button) =>
          button
            .setCustomId(customIds.reminderCancel(reminder.id, 'list'))
            .setStyle(ButtonStyle.Secondary)
            .setLabel(t('reminders:cancel')),
        ),
    )
  }
  if (reminders.length >= LIST_LIMIT) {
    container.addTextDisplayComponents((text) =>
      text.setContent(t('reminders:listLimit', { count: LIST_LIMIT })),
    )
  }
  return privateMessage(container)
}

/** 「いつ」が読み取れなかったときの案内。例を見せて、言い直しやすくする */
export function buildWhenError(t: T, input: string, reason: 'unparsed' | 'past'): PrivateMessage {
  const text =
    reason === 'past'
      ? t('reminders:whenPast', { input: truncate(input, 50) })
      : t('reminders:whenUnparsed', {
          input: truncate(input, 50),
          examples: t('reminders:whenExamples'),
        })
  return privateMessage(new TextDisplayBuilder().setContent(text))
}
