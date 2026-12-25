import type { MessageComponentInteraction } from 'discord.js'
import {
  cancelReminder,
  completeReminder,
  findReminder,
  listUpcoming,
  scheduleReminder,
} from '../../db/reminders.ts'
import type { Reminder } from '../../db/schema.ts'
import type { T } from '../../i18n/index.ts'
import { customIdKeys } from '../../ui/custom-ids.ts'
import { asUpdate } from '../../ui/message.ts'
import { buildTextNotice } from '../../ui/notice.ts'
import {
  buildReminderCancelled,
  buildReminderDone,
  buildReminderGone,
  buildReminderList,
  buildReminderSnoozed,
  LIST_LIMIT,
  SNOOZE_MINUTES,
} from '../../ui/reminders.ts'
import type { AppContext, ComponentModule } from '../router.ts'

// リマインダーのボタンは、本人しか操作できない
// チャンネルに出したお知らせは他の人にもボタンが見えるので、押されたときに確かめる

/** 操作できなかったとき。押す直前に状態が変わったこともあるので、読み直してから伝える */
async function replyGone(interaction: MessageComponentInteraction, id: number, ctx: AppContext) {
  const latest = await findReminder(ctx.db, id)
  await interaction.reply(
    latest && latest.userId !== interaction.user.id
      ? notYours(ctx.t, latest)
      : buildReminderGone(ctx.t, latest),
  )
}

function notYours(t: T, reminder: Reminder) {
  return buildTextNotice(t('reminders:notYours', { userId: reminder.userId }))
}

export const reminderDoneButton: ComponentModule = {
  key: customIdKeys.reminderDone,
  async execute(interaction, [id], ctx) {
    const reminder = await findReminder(ctx.db, Number(id))
    if (!reminder) return replyGone(interaction, Number(id), ctx)
    if (reminder.userId !== interaction.user.id)
      return void (await interaction.reply(notYours(ctx.t, reminder)))

    const now = ctx.now()
    const done = await completeReminder(ctx.db, reminder.id, interaction.user.id, now)
    if (!done) return replyGone(interaction, reminder.id, ctx)
    await interaction.update(buildReminderDone(ctx.tPublic, done, now))
  },
}

export const reminderSnoozeButton: ComponentModule = {
  key: customIdKeys.reminderSnooze,
  async execute(interaction, [id, minutesText], ctx) {
    const minutes = Number(minutesText)
    // 想定外の値で遠い未来に予約されないよう、用意した選択肢だけを受け付ける
    if (!SNOOZE_MINUTES.includes(minutes as (typeof SNOOZE_MINUTES)[number])) {
      throw new Error(`想定外のスヌーズ時間: ${minutesText}`)
    }
    const reminder = await findReminder(ctx.db, Number(id))
    if (!reminder) return replyGone(interaction, Number(id), ctx)
    if (reminder.userId !== interaction.user.id)
      return void (await interaction.reply(notYours(ctx.t, reminder)))

    const now = ctx.now()
    const dueAt = new Date(now.getTime() + minutes * 60_000)
    const snoozed = await scheduleReminder(ctx.db, reminder.id, interaction.user.id, dueAt, now)
    if (!snoozed) return replyGone(interaction, reminder.id, ctx)
    await interaction.update(buildReminderSnoozed(ctx.tPublic, snoozed))
  },
}

export const reminderCancelButton: ComponentModule = {
  key: customIdKeys.reminderCancel,
  async execute(interaction, [id, from], ctx) {
    const cancelled = await cancelReminder(ctx.db, Number(id), interaction.user.id, ctx.now())
    if (from === 'list') {
      // 一覧から取り消したときは、一覧を描き直して続けて操作できるようにする
      const reminders = await listUpcoming(ctx.db, interaction.user.id, LIST_LIMIT)
      await interaction.update(asUpdate(buildReminderList(ctx.t, reminders)))
      return
    }
    if (!cancelled) return replyGone(interaction, Number(id), ctx)
    await interaction.update(buildReminderCancelled(ctx.t, cancelled))
  },
}
