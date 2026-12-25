import type { MessageComponentInteraction } from 'discord.js'
import { describe, expect, it } from 'vitest'
import { setFeature } from '../../src/db/settings.ts'
import { reportButton } from '../../src/interactions/components/soda-buttons.ts'
import { TEST_NOW, testContext } from '../helpers/context.ts'
import { asReal, fakeInteraction, lastResponseText } from '../helpers/fake-interaction.ts'

describe('報告用の情報', () => {
  it('無効な機能・Web・タイムゾーンを出し、人や場所の分かるものは入れない', async () => {
    const { ctx } = await testContext()
    const interaction = fakeInteraction('component')
    const scope = {
      guildId: interaction.guildId ?? '',
      channelId: interaction.channelId,
      categoryId: null,
    }
    await setFeature(ctx.db, scope, 'channel', 'polls', false, interaction.user.id, TEST_NOW)
    await reportButton.execute(asReal<MessageComponentInteraction>(interaction), [], {
      ...ctx,
      webBaseUrl: 'https://soda.example.com/secret',
    })
    const text = lastResponseText(interaction)
    expect(text).toContain('無効な機能: polls')
    expect(text).toContain('Web ダッシュボード: 有効')
    expect(text).toContain('Asia/Tokyo')
    for (const secret of [
      interaction.user.id,
      interaction.user.username,
      interaction.guildId,
      interaction.channelId,
      'soda.example.com',
    ]) {
      expect(text).not.toContain(secret)
    }
  })

  it('DM では無効な機能を出さない', async () => {
    const { ctx } = await testContext()
    const interaction = fakeInteraction('component', { guildId: null })
    await reportButton.execute(asReal<MessageComponentInteraction>(interaction), [], ctx)
    const text = lastResponseText(interaction)
    expect(text).not.toContain('無効な機能')
    expect(text).toContain('Web ダッシュボード: 無効')
  })
})
