import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  MessageComponentInteraction,
} from 'discord.js'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { createReminder, findReminder, listUpcoming } from '../../src/db/reminders.ts'
import { type ReminderStatus, reminders } from '../../src/db/schema.ts'
import {
  remindCommand,
  remindersCommand,
  whenChoices,
} from '../../src/interactions/commands/remind.ts'
import {
  reminderCancelButton,
  reminderDoneButton,
  reminderSnoozeButton,
} from '../../src/interactions/components/reminder-buttons.ts'
import type { AppContext, ComponentModule } from '../../src/interactions/router.ts'
import { TEST_NOW, testContext } from '../helpers/context.ts'
import { asReal, fakeInteraction, lastResponseText } from '../helpers/fake-interaction.ts'

const OWNER = '300000000000000003'
const OTHER = '399999999999999999'

let ctx: AppContext
beforeEach(async () => {
  ctx = (await testContext()).ctx
})

async function scheduled(minutes = 30) {
  return createReminder(
    ctx.db,
    {
      kind: 'remind',
      guildId: 'g',
      channelId: 'c',
      userId: OWNER,
      deliver: 'channel',
      content: '資料を送る',
      dueAt: new Date(TEST_NOW.getTime() + minutes * 60_000),
    },
    TEST_NOW,
  )
}

describe('/remind', () => {
  it('日時を読み取って予約し、本人に確認を返す', async () => {
    const interaction = fakeInteraction('command', {
      options: { when: '明日の15時', what: '資料を送る', to: 'dm' },
    })
    await remindCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)

    const [reminder] = await listUpcoming(ctx.db, OWNER)
    expect(reminder).toMatchObject({
      content: '資料を送る',
      deliver: 'dm',
      dueAt: new Date('2026-12-01T06:00:00Z'),
    })
    expect(lastResponseText(interaction)).toContain('リマインダーを設定しました')
  })

  it('送り先を省略するとこのチャンネルになる', async () => {
    const interaction = fakeInteraction('command', { options: { when: '30分後', what: 'x' } })
    await remindCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
    expect((await listUpcoming(ctx.db, OWNER))[0]?.deliver).toBe('channel')
  })

  it('読めない日時なら保存せず、例を添えて案内する', async () => {
    const interaction = fakeInteraction('command', { options: { when: 'そのうち', what: 'x' } })
    await remindCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
    expect(await listUpcoming(ctx.db, OWNER)).toEqual([])
    expect(lastResponseText(interaction)).toContain('読み取れませんでした')
  })
})

describe('「いつ」のオートコンプリート', () => {
  it('空欄ならよく使う候補を、実際の日時付きで出す', () => {
    const choices = whenChoices('', ctx)
    expect(choices[0]).toEqual({ name: '30分後 → 11月30日(月) 12:30', value: '30分後' })
  })

  it('入力中の言葉を読み取った結果を見せる', () => {
    expect(whenChoices('明日の15時', ctx)).toEqual([
      { name: '12月1日(火) 15:00（明日の15時）', value: '明日の15時' },
    ])
    expect(whenChoices('そのうち', ctx)[0]?.name).toContain('読み取れませんでした')
  })

  it('Discord に候補を返す', async () => {
    const interaction = fakeInteraction('autocomplete', { focused: '' })
    await remindCommand.autocomplete?.(asReal<AutocompleteInteraction>(interaction), ctx)
    expect(interaction.respond).toHaveBeenCalledOnce()
  })
})

describe('/reminders', () => {
  it('自分の予定だけを一覧にする', async () => {
    await scheduled()
    const interaction = fakeInteraction('command')
    await remindersCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
    expect(lastResponseText(interaction)).toContain('資料を送る')
  })
})

describe('リマインダーのボタン', () => {
  it('完了にすると状態が変わり、メッセージからボタンが消える', async () => {
    const reminder = await scheduled()
    const interaction = fakeInteraction('component')
    await reminderDoneButton.execute(
      asReal<MessageComponentInteraction>(interaction),
      [String(reminder.id)],
      ctx,
    )
    expect((await findReminder(ctx.db, reminder.id))?.status).toBe('done')
    expect(interaction.update).toHaveBeenCalledOnce()
    expect(lastResponseText(interaction)).toContain('完了にしました')
    expect(lastResponseText(interaction)).not.toContain('remind:done')
  })

  it('ほかの人は完了にできない', async () => {
    const reminder = await scheduled()
    const interaction = fakeInteraction('component', { userId: OTHER })
    await reminderDoneButton.execute(
      asReal<MessageComponentInteraction>(interaction),
      [String(reminder.id)],
      ctx,
    )
    expect((await findReminder(ctx.db, reminder.id))?.status).toBe('scheduled')
    expect(lastResponseText(interaction)).toContain('操作できません')
  })

  it('もう一度知らせると、指定の分だけ後に予約し直す', async () => {
    const reminder = await scheduled()
    const interaction = fakeInteraction('component')
    await reminderSnoozeButton.execute(
      asReal<MessageComponentInteraction>(interaction),
      [String(reminder.id), '60'],
      ctx,
    )
    expect((await findReminder(ctx.db, reminder.id))?.dueAt).toEqual(
      new Date(TEST_NOW.getTime() + 60 * 60_000),
    )
  })

  it('用意していないスヌーズ時間は受け付けない', async () => {
    const reminder = await scheduled()
    const interaction = fakeInteraction('component')
    await expect(
      reminderSnoozeButton.execute(
        asReal<MessageComponentInteraction>(interaction),
        [String(reminder.id), '99999'],
        ctx,
      ),
    ).rejects.toThrow()
  })

  it('もう操作できないときは、いまの状態と日時を伝える', async () => {
    const row = await scheduled()
    const stamp = `<t:${TEST_NOW.getTime() / 1000}:f>`
    const press = async (button: ComponentModule, args: string[]) => {
      const interaction = fakeInteraction('component', { userId: OWNER })
      await button.execute(asReal<MessageComponentInteraction>(interaction), args, ctx)
      return lastResponseText(interaction)
    }
    const setStatus = (status: ReminderStatus) =>
      ctx.db.update(reminders).set({ status }).where(eq(reminders.id, row.id))

    await setStatus('cancelled')
    expect(await press(reminderDoneButton, [String(row.id)])).toContain(
      `${stamp} に取り消されています`,
    )
    await setStatus('done')
    expect(await press(reminderSnoozeButton, [String(row.id), '10'])).toContain(
      `${stamp} に完了しています`,
    )
    await setStatus('sent')
    expect(await press(reminderCancelButton, [String(row.id), 'created'])).toContain(
      'にお知らせしました',
    )
    await setStatus('failed')
    expect(await press(reminderDoneButton, [String(row.id)])).toContain('送信できなかった')
    await ctx.db.delete(reminders).where(eq(reminders.id, row.id))
    expect(await press(reminderDoneButton, [String(row.id)])).toContain('削除されています')
  })

  it('一覧から取り消すと、一覧を描き直す', async () => {
    const reminder = await scheduled()
    const interaction = fakeInteraction('component')
    await reminderCancelButton.execute(
      asReal<MessageComponentInteraction>(interaction),
      [String(reminder.id), 'list'],
      ctx,
    )
    expect((await findReminder(ctx.db, reminder.id))?.status).toBe('cancelled')
    expect(lastResponseText(interaction)).toContain('予定しているリマインダーはありません')
  })
})
