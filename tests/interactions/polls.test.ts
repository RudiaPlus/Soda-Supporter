import type {
  ChatInputCommandInteraction,
  MessageComponentInteraction,
  ModalSubmitInteraction,
} from 'discord.js'
import { beforeEach, describe, expect, it } from 'vitest'
import { loadPoll } from '../../src/db/polls.ts'
import { listUpcoming } from '../../src/db/reminders.ts'
import {
  pollClearButton,
  pollCloseButton,
  pollCommand,
  pollCreateModal,
  pollMaybeSelect,
  pollRemindButton,
  pollYesSelect,
} from '../../src/interactions/commands/polls.ts'
import type { AppContext } from '../../src/interactions/router.ts'
import { testContext } from '../helpers/context.ts'
import { asReal, fakeInteraction, lastResponseText } from '../helpers/fake-interaction.ts'

const OWNER = '300000000000000003'
const ALICE = '400000000000000004'
const BOB = '500000000000000005'

let ctx: AppContext
beforeEach(async () => {
  ctx = (await testContext()).ctx
})

async function create(candidates = '12/5 20時\n12/6 14時\n12/7') {
  const modal = fakeInteraction('modal', {
    userId: OWNER,
    fields: { title: '進捗ミーティング', candidates },
  })
  await pollCreateModal.execute(asReal<ModalSubmitInteraction>(modal), [], ctx)
  return modal
}

async function poll() {
  const view = await loadPoll(ctx.db, 1)
  if (!view) throw new Error('予定合わせがありません')
  return view
}

async function choose(kind: 'yes' | 'maybe', userId: string, positions: number[]) {
  const view = await poll()
  const values = positions.map((index) => String(view.candidates[index]?.id))
  const select = fakeInteraction('component', { userId, values })
  const module = kind === 'yes' ? pollYesSelect : pollMaybeSelect
  await module.execute(asReal<MessageComponentInteraction>(select), [String(view.poll.id)], ctx)
  return select
}

describe('/予定合わせ', () => {
  it('候補を書くためのモーダルを開く', async () => {
    const interaction = fakeInteraction('command', { commandName: 'poll' })
    await pollCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
    expect(interaction.showModal).toHaveBeenCalled()
  })

  it('時刻まで書いた候補だけを日時として扱い、メッセージを覚える', async () => {
    const modal = await create()
    const view = await poll()
    expect(view.poll.messageId).toBe('reply-1')
    expect(view.candidates.map((c) => [c.label, c.startsAt?.toISOString() ?? null])).toEqual([
      ['12/5 20時', '2026-12-05T11:00:00.000Z'],
      ['12/6 14時', '2026-12-06T05:00:00.000Z'],
      // 日付だけなら、補った9時を決まった時刻のように見せない
      ['12/7', null],
    ])
    expect(lastResponseText(modal)).toContain('進捗ミーティング')
  })

  it('候補が1つだけなら断る', async () => {
    const modal = await create('12/5 20時')
    expect(lastResponseText(modal)).toContain('2つ以上')
  })
})

describe('回答', () => {
  beforeEach(async () => {
    await create()
  })

  it('○ と △ を選ぶとメッセージを描き直し、いちばん多い候補に ★ を付ける', async () => {
    await choose('yes', ALICE, [0, 1])
    await choose('yes', BOB, [1])
    const select = await choose('maybe', BOB, [0])
    const text = lastResponseText(select)
    expect(text).toContain('回答 2人')
    expect(text).toContain('★ **<t:1796533200:f>**　○ 2 ・ △ 0')
    expect(text).toContain(`△ <@${BOB}>`)
  })

  it('△ を選んでも、既に ○ の候補は ○ のまま', async () => {
    await choose('yes', ALICE, [0])
    await choose('maybe', ALICE, [0, 1])
    const kinds = (await poll()).answers.map((a) => [a.candidateId, a.kind])
    expect(kinds).toEqual([
      [1, 'yes'],
      [2, 'maybe'],
    ])
  })

  it('選び直すと前の ○ は外れ、0個で閉じると全部外れる', async () => {
    await choose('yes', ALICE, [0, 1])
    await choose('yes', ALICE, [2])
    expect((await poll()).answers.map((a) => a.candidateId)).toEqual([3])
    await choose('yes', ALICE, [])
    expect((await poll()).answers).toEqual([])
  })

  it('「自分の回答を取り消す」で自分の分だけ消える', async () => {
    await choose('yes', ALICE, [0])
    await choose('yes', BOB, [0])
    const button = fakeInteraction('component', { userId: ALICE })
    await pollClearButton.execute(asReal<MessageComponentInteraction>(button), ['1'], ctx)
    expect((await poll()).answers.map((a) => a.userId)).toEqual([BOB])
  })
})

describe('締め切り', () => {
  beforeEach(async () => {
    await create()
    await choose('yes', ALICE, [1])
  })

  it('作った人以外は締め切れない', async () => {
    const button = fakeInteraction('component', { userId: ALICE })
    await pollCloseButton.execute(asReal<MessageComponentInteraction>(button), ['1'], ctx)
    expect(lastResponseText(button)).toContain('作った人とサーバーの管理者だけ')
    expect((await poll()).poll.status).toBe('open')
  })

  it('締め切ると決定を表示し、締め切った人にお知らせの設定を勧める', async () => {
    const button = fakeInteraction('component', { userId: OWNER })
    await pollCloseButton.execute(asReal<MessageComponentInteraction>(button), ['1'], ctx)
    expect(JSON.stringify(button.update.mock.calls[0])).toContain('決定：<t:1796533200:f>')
    expect(lastResponseText(button)).toContain('30分前にこのチャンネルでお知らせする')

    // 締め切ったあとの回答は受け付けない
    const late = await choose('yes', BOB, [0])
    expect(lastResponseText(late)).toContain('締め切られています')
  })

  it('○ が1つも無いときは、同数とは言わない', async () => {
    await choose('yes', ALICE, [])
    const button = fakeInteraction('component', { userId: OWNER })
    await pollCloseButton.execute(asReal<MessageComponentInteraction>(button), ['1'], ctx)
    expect(lastResponseText(button)).toContain('○ が付いた候補はありませんでした')
  })

  it('お知らせを設定すると、決まった時刻の30分前にリマインダーを入れる', async () => {
    const view = await poll()
    const button = fakeInteraction('component', { userId: OWNER })
    await pollRemindButton.execute(
      asReal<MessageComponentInteraction>(button),
      [String(view.poll.id), String(view.candidates[1]?.id)],
      ctx,
    )
    const [reminder] = await listUpcoming(ctx.db, OWNER)
    expect(reminder?.dueAt?.toISOString()).toBe('2026-12-06T04:30:00.000Z')
    expect(reminder?.content).toContain('進捗ミーティング')
  })
})
