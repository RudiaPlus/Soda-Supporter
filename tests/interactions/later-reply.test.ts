import type {
  MessageComponentInteraction,
  MessageContextMenuCommandInteraction,
  ModalSubmitInteraction,
} from 'discord.js'
import { beforeEach, describe, expect, it } from 'vitest'
import { cancelReminder, findReminder, listUpcoming } from '../../src/db/reminders.ts'
import { tJa } from '../../src/i18n/index.ts'
import {
  laterAtButton,
  laterCustomButton,
  laterReplyContent,
  laterReplyMenu,
  laterWhenModal,
} from '../../src/interactions/menus/later-reply.ts'
import type { AppContext } from '../../src/interactions/router.ts'
import { TEST_NOW, testContext } from '../helpers/context.ts'
import { asReal, fakeInteraction, lastResponseText } from '../helpers/fake-interaction.ts'

const OWNER = '300000000000000003'
const target = {
  id: '500000000000000005',
  content: '仕様の確認をお願いできますか？',
  authorId: '400000000000000004',
  url: 'https://discord.com/channels/1/2/500000000000000005',
}

let ctx: AppContext
beforeEach(async () => {
  ctx = (await testContext()).ctx
})

/** 右クリック → 下書きができるところまで進めて、その ID を返す */
async function openPicker() {
  const interaction = fakeInteraction('message-menu', { targetMessage: target })
  await laterReplyMenu.execute(asReal<MessageContextMenuCommandInteraction>(interaction), ctx)
  const match = lastResponseText(interaction).match(/later:at:(\d+):/)
  if (!match?.[1]) throw new Error('時間を選ぶボタンが見つからない')
  return { interaction, draftId: match[1] }
}

describe('右クリック →「あとで返信する」', () => {
  it('下書きを作り、時間を選ぶボタンを本人にだけ見せる', async () => {
    const { interaction, draftId } = await openPicker()
    const draft = await findReminder(ctx.db, Number(draftId))
    expect(draft).toMatchObject({
      kind: 'later-reply',
      status: 'draft',
      deliver: 'dm',
      sourceUrl: target.url,
    })
    expect(draft?.content).toContain(target.content)
    const text = lastResponseText(interaction)
    expect(text).toContain('30分後')
    expect(text).toContain('日時を入力する')
  })

  it('ボタンで時間を選ぶと予約になり、画面が確認に変わる', async () => {
    const { draftId } = await openPicker()
    const button = fakeInteraction('component')
    await laterAtButton.execute(
      asReal<MessageComponentInteraction>(button),
      [draftId, '1時間後'],
      ctx,
    )
    expect((await listUpcoming(ctx.db, OWNER))[0]?.dueAt).toEqual(
      new Date(TEST_NOW.getTime() + 60 * 60_000),
    )
    expect(button.update).toHaveBeenCalledOnce()
    expect(lastResponseText(button)).toContain('あとでお知らせします')
  })

  it('「日時を入力する」でモーダルを開き、入力した日時で予約する', async () => {
    const { draftId } = await openPicker()
    const button = fakeInteraction('component')
    await laterCustomButton.execute(asReal<MessageComponentInteraction>(button), [draftId], ctx)
    expect(button.showModal).toHaveBeenCalledOnce()

    const modal = fakeInteraction('modal', { fields: { when: '明日の朝' } })
    await laterWhenModal.execute(asReal<ModalSubmitInteraction>(modal), [draftId], ctx)
    expect((await findReminder(ctx.db, Number(draftId)))?.dueAt).toEqual(
      new Date('2026-12-01T00:00:00Z'),
    )
  })

  it('読めない日時なら下書きのまま、言い直しを案内する', async () => {
    const { draftId } = await openPicker()
    const modal = fakeInteraction('modal', { fields: { when: 'いつか' } })
    await laterWhenModal.execute(asReal<ModalSubmitInteraction>(modal), [draftId], ctx)
    expect((await findReminder(ctx.db, Number(draftId)))?.status).toBe('draft')
    expect(lastResponseText(modal)).toContain('読み取れませんでした')
  })

  it('他人の下書きは操作できない', async () => {
    const { draftId } = await openPicker()
    const button = fakeInteraction('component', { userId: '399999999999999999' })
    await laterAtButton.execute(
      asReal<MessageComponentInteraction>(button),
      [draftId, '30分後'],
      ctx,
    )
    expect((await findReminder(ctx.db, Number(draftId)))?.status).toBe('draft')
  })
})

describe('選んだときに、もう操作できない「あとで返信」', () => {
  const press = async (id: string) => {
    const button = fakeInteraction('component', { userId: OWNER })
    await laterAtButton.execute(asReal<MessageComponentInteraction>(button), [id, '30分後'], ctx)
    return lastResponseText(button)
  }

  it('取り消したものは取り消した日時を、削除されたものはやり直し方を伝える', async () => {
    const { draftId } = await openPicker()
    await cancelReminder(ctx.db, Number(draftId), OWNER, TEST_NOW)
    expect(await press(draftId)).toContain('に取り消されています')
    expect(await press('999')).toContain('もう一度メッセージを右クリック')
  })
})

describe('laterReplyContent', () => {
  it('発言者と本文を載せ、長い本文は切り詰める', () => {
    const content = laterReplyContent(tJa, '42', 'あ'.repeat(500))
    expect(content.startsWith('<@42> さんのメッセージ\n')).toBe(true)
    expect(content.length).toBeLessThan(250)
  })

  it('本文が無い（画像だけ等）ときもそれと分かるようにする', () => {
    expect(laterReplyContent(tJa, '42', '')).toContain('本文なし')
  })
})
