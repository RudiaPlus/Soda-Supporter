import type {
  ChatInputCommandInteraction,
  MessageComponentInteraction,
  MessageContextMenuCommandInteraction,
  ModalSubmitInteraction,
} from 'discord.js'
import { beforeEach, describe, expect, it } from 'vitest'
import { findBoard, listKeyPoints, saveBoard } from '../../src/db/key-points.ts'
import {
  keyPointMenu,
  keyPointRemoveSelect,
  keyPointSaveModal,
  keyPointShareButton,
  keyPointsCommand,
} from '../../src/interactions/menus/key-points.ts'
import type { AppContext } from '../../src/interactions/router.ts'
import { TEST_NOW, testContext } from '../helpers/context.ts'
import { asReal, fakeInteraction, lastResponseText } from '../helpers/fake-interaction.ts'

const CHANNEL = '200000000000000002'
const ADDER = '300000000000000003'
const AUTHOR = '400000000000000004'

let ctx: AppContext
beforeEach(async () => {
  ctx = (await testContext()).ctx
})

async function save(messageId: string, note: string, userId = ADDER) {
  const modal = fakeInteraction('modal', { userId, fields: { note } })
  await keyPointSaveModal.execute(asReal<ModalSubmitInteraction>(modal), [messageId, AUTHOR], ctx)
  return modal
}

describe('右クリック →「要点に追加」', () => {
  it('元の発言を初期値にしたモーダルを開く', async () => {
    const interaction = fakeInteraction('message-menu', {
      targetMessage: { id: 'm1', content: '締め切りは12/20に決定', authorId: AUTHOR, url: 'u' },
    })
    await keyPointMenu.execute(asReal<MessageContextMenuCommandInteraction>(interaction), ctx)
    const modal = interaction.showModal.mock.calls[0]?.[0] as { toJSON: () => unknown }
    const json = JSON.stringify(modal.toJSON())
    expect(json).toContain('締め切りは12/20に決定')
    expect(json).toContain(`kp:save:m1:${AUTHOR}`)
  })

  it('保存すると件数を添えて本人に知らせる', async () => {
    const modal = await save('m1', '締め切りは12/20')
    const [point] = await listKeyPoints(ctx.db, CHANNEL)
    expect(point).toMatchObject({
      note: '締め切りは12/20',
      authorId: AUTHOR,
      addedBy: ADDER,
      messageUrl: `https://discord.com/channels/100000000000000001/${CHANNEL}/m1`,
    })
    expect(lastResponseText(modal)).toContain('1 件')
  })

  it('共有済みのボードがあれば、追加に合わせて書き換える', async () => {
    await saveBoard(ctx.db, CHANNEL, 'board-1', TEST_NOW)
    const modal = await save('m1', '新しい要点')
    expect(modal.channel.messages.edit).toHaveBeenCalledWith('board-1', expect.anything())
  })

  it('ボードが消されていたら、覚えていた ID を忘れる', async () => {
    await saveBoard(ctx.db, CHANNEL, 'board-1', TEST_NOW)
    const modal = fakeInteraction('modal', { fields: { note: 'x' } })
    modal.channel.messages.edit.mockRejectedValueOnce(new Error('Unknown Message'))
    await keyPointSaveModal.execute(asReal<ModalSubmitInteraction>(modal), ['m1', AUTHOR], ctx)
    expect(await findBoard(ctx.db, CHANNEL)).toBeUndefined()
  })
})

describe('/要点 と共有', () => {
  it('一覧を本人にだけ見せる', async () => {
    await save('m1', 'デザインは案Bで進める')
    const interaction = fakeInteraction('command')
    await keyPointsCommand.execute(asReal<ChatInputCommandInteraction>(interaction), ctx)
    expect(lastResponseText(interaction)).toContain('デザインは案Bで進める')
  })

  it('共有すると前のボードを消して出し直し、新しいボードを覚える', async () => {
    await save('m1', '要点')
    await saveBoard(ctx.db, CHANNEL, 'old-board', TEST_NOW)
    const button = fakeInteraction('component')
    await keyPointShareButton.execute(asReal<MessageComponentInteraction>(button), [], ctx)

    expect(button.channel.messages.delete).toHaveBeenCalledWith('old-board')
    expect((await findBoard(ctx.db, CHANNEL))?.messageId).toBe('reply-1')
    // ボードはみんなに見えるが、誰にも通知しない
    const shared = button.reply.mock.calls[0]?.[0] as { allowedMentions: unknown; flags: unknown[] }
    expect(shared.allowedMentions).toEqual({ parse: [], users: [] })
  })
})

describe('要点から外す', () => {
  async function pointId() {
    await save('m1', '外す候補')
    const [point] = await listKeyPoints(ctx.db, CHANNEL)
    return String(point?.id)
  }

  it('追加した本人は外せる', async () => {
    const id = await pointId()
    const select = fakeInteraction('component', { values: [id] })
    await keyPointRemoveSelect.execute(asReal<MessageComponentInteraction>(select), [], ctx)
    expect(await listKeyPoints(ctx.db, CHANNEL)).toEqual([])
    expect(select.update).toHaveBeenCalledOnce()
  })

  it('ほかの人は、管理権限が無ければ外せない', async () => {
    const id = await pointId()
    const select = fakeInteraction('component', { values: [id], userId: '399999999999999999' })
    await keyPointRemoveSelect.execute(asReal<MessageComponentInteraction>(select), [], ctx)
    expect(await listKeyPoints(ctx.db, CHANNEL)).toHaveLength(1)
    expect(lastResponseText(select)).toContain('外せるのは')
  })

  it('管理権限があれば外せる', async () => {
    const id = await pointId()
    const select = fakeInteraction('component', {
      values: [id],
      userId: '399999999999999999',
      canManageMessages: true,
    })
    await keyPointRemoveSelect.execute(asReal<MessageComponentInteraction>(select), [], ctx)
    expect(await listKeyPoints(ctx.db, CHANNEL)).toEqual([])
  })
})
