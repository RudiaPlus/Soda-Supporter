import type { ChatInputCommandInteraction, MessageComponentInteraction } from 'discord.js'
import { describe, expect, it } from 'vitest'
import { getPomodoro } from '../../src/db/pomodoros.ts'
import { pomodoroButton, pomodoroCommand } from '../../src/interactions/commands/pomodoro.ts'
import { customIds } from '../../src/ui/custom-ids.ts'
import { testContext } from '../helpers/context.ts'
import { asReal, fakeInteraction, lastResponseText } from '../helpers/fake-interaction.ts'

const USER = '300000000000000003'

describe('/ポモドーロ', () => {
  it('開始すると、指定の長さで始めて DM を送り、本人にだけ一言返す', async () => {
    const { ctx } = await testContext()
    const fake = fakeInteraction('command', {
      subcommand: 'start',
      options: { work: 50, break: 10 },
    })
    await pomodoroCommand.execute(asReal<ChatInputCommandInteraction>(fake), ctx)
    expect(await getPomodoro(ctx.db, USER)).toMatchObject({
      workMinutes: 50,
      breakMinutes: 10,
      status: 'running',
    })
    expect(JSON.stringify(fake.sent)).toContain('作業の時間です')
    expect(lastResponseText(fake)).toContain('DM でお知らせします')
  })

  it('動いていないのに止めると、そう伝える', async () => {
    const { ctx } = await testContext()
    const fake = fakeInteraction('command', { subcommand: 'stop' })
    await pomodoroCommand.execute(asReal<ChatInputCommandInteraction>(fake), ctx)
    expect(lastResponseText(fake)).toContain('動いているポモドーロはありません')
  })

  it('機能スイッチの対象になっている', () => {
    expect(pomodoroCommand.feature).toBe('pomodoro')
  })
})

describe('DM のボタン', () => {
  it('押したメッセージをその場で書き換え、新しい DM は送らない', async () => {
    const { ctx } = await testContext()
    const start = fakeInteraction('command', { subcommand: 'start' })
    await pomodoroCommand.execute(asReal<ChatInputCommandInteraction>(start), ctx)

    const press = fakeInteraction('component', { customId: customIds.pomodoro('pause') })
    await pomodoroButton.execute(asReal<MessageComponentInteraction>(press), ['pause'], ctx)
    expect(press.update).toHaveBeenCalledTimes(1)
    expect(lastResponseText(press)).toContain('一時停止中')
    expect(press.sent).toHaveLength(0)
    expect((await getPomodoro(ctx.db, USER))?.dmMessageId).toBe('clicked-1')
  })

  it('止めたあとのボタンは、もう一度始められる', async () => {
    const { ctx } = await testContext()
    const start = fakeInteraction('command', { subcommand: 'start' })
    await pomodoroCommand.execute(asReal<ChatInputCommandInteraction>(start), ctx)
    const stop = fakeInteraction('component', { customId: customIds.pomodoro('stop') })
    await pomodoroButton.execute(asReal<MessageComponentInteraction>(stop), ['stop'], ctx)
    expect(lastResponseText(stop)).toContain('もう一度開始')
  })

  it('タイマーが無いときに押されたら、本人にだけ伝える', async () => {
    const { ctx } = await testContext()
    const press = fakeInteraction('component', { customId: customIds.pomodoro('skip') })
    await pomodoroButton.execute(asReal<MessageComponentInteraction>(press), ['skip'], ctx)
    expect(press.update).not.toHaveBeenCalled()
    expect(lastResponseText(press)).toContain('動いているポモドーロはありません')
  })
})
