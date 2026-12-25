import {
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js'
import {
  addKeyPoint,
  countKeyPoints,
  findBoard,
  findKeyPoint,
  forgetBoard,
  listKeyPoints,
  removeKeyPoint,
  saveBoard,
} from '../../db/key-points.ts'
import { localized } from '../../i18n/discord.ts'
import { customIdKeys, fieldIds } from '../../ui/custom-ids.ts'
import {
  BOARD_LIMIT,
  buildKeyPointAdded,
  buildKeyPointBoard,
  buildKeyPointList,
  buildKeyPointModal,
} from '../../ui/key-points.ts'
import { asUpdate } from '../../ui/message.ts'
import { buildTextNotice } from '../../ui/notice.ts'
import type {
  AppContext,
  CommandModule,
  ComponentModule,
  MessageMenuModule,
  ModalModule,
} from '../router.ts'

// 要点ボードを触るインタラクションに共通する部分だけを型にしておく（テストで差し替えやすくするため）
type ChannelInteraction = {
  channelId: string | null
  channel: {
    messages: {
      edit: (id: string, message: ReturnType<typeof buildKeyPointBoard>) => Promise<unknown>
      delete: (id: string) => Promise<unknown>
    }
  } | null
}

async function loadPoints(ctx: AppContext, channelId: string) {
  const [points, total] = await Promise.all([
    listKeyPoints(ctx.db, channelId, BOARD_LIMIT),
    countKeyPoints(ctx.db, channelId),
  ])
  return { points, total }
}

/**
 * 共有済みのボードがあれば最新の内容に書き換える
 * ボードが消されていたら覚えていた ID を忘れ、次に共有したときに新しく作る
 */
async function refreshBoard(interaction: ChannelInteraction, ctx: AppContext) {
  const channelId = interaction.channelId
  if (!channelId || !interaction.channel) return
  const board = await findBoard(ctx.db, channelId)
  if (!board) return
  const { points, total } = await loadPoints(ctx, channelId)
  try {
    await interaction.channel.messages.edit(
      board.messageId,
      buildKeyPointBoard(ctx.tPublic, points, total),
    )
  } catch {
    await forgetBoard(ctx.db, channelId)
  }
}

export const keyPointMenu: MessageMenuModule = {
  feature: 'key-points',
  data: new ContextMenuCommandBuilder()
    .setName('Add to key points')
    .setNameLocalizations(localized((t) => t('keyPoints:command.add')))
    .setType(ApplicationCommandType.Message)
    .setContexts(InteractionContextType.Guild)
    .toJSON(),

  async execute(interaction, ctx) {
    const message = interaction.targetMessage
    await interaction.showModal(
      buildKeyPointModal(ctx.t, message.id, message.author.id, message.content),
    )
  },
}

export const keyPointSaveModal: ModalModule = {
  key: customIdKeys.keyPointSave,
  async execute(interaction, [messageId = '', authorId = ''], ctx) {
    const channelId = interaction.channelId
    if (!channelId) throw new Error('チャンネルの外で要点が追加されました')

    const note = interaction.fields.getTextInputValue(fieldIds.note).trim()
    await addKeyPoint(
      ctx.db,
      {
        guildId: interaction.guildId,
        channelId,
        messageId,
        // 元の発言へのリンク。サーバー外（DM）なら @me になる
        messageUrl: `https://discord.com/channels/${interaction.guildId ?? '@me'}/${channelId}/${messageId}`,
        authorId,
        addedBy: interaction.user.id,
        note,
      },
      ctx.now(),
    )
    await interaction.reply(buildKeyPointAdded(ctx.t, await countKeyPoints(ctx.db, channelId)))
    await refreshBoard(interaction, ctx)
  },
}

async function replyList(
  interaction: {
    channelId: string | null
    reply: (message: ReturnType<typeof buildKeyPointList>) => Promise<unknown>
  },
  ctx: AppContext,
) {
  if (!interaction.channelId) throw new Error('チャンネルの外で要点一覧が開かれました')
  const { points, total } = await loadPoints(ctx, interaction.channelId)
  await interaction.reply(buildKeyPointList(ctx.t, points, total))
}

export const keyPointsCommand: CommandModule = {
  feature: 'key-points',
  data: new SlashCommandBuilder()
    .setName('keypoints')
    .setNameLocalizations(localized((t) => t('keyPoints:command.list.name')))
    .setDescription('Show key points of this channel')
    .setDescriptionLocalizations(localized((t) => t('keyPoints:command.list.description')))
    .setContexts(InteractionContextType.Guild)
    .toJSON(),
  async execute(interaction, ctx) {
    await replyList(interaction, ctx)
  },
}

export const keyPointListButton: ComponentModule = {
  key: customIdKeys.keyPointList,
  async execute(interaction, _args, ctx) {
    await replyList(interaction, ctx)
  },
}

/**
 * チャンネルに要点ボードを出す
 * 前のボードは消して、いちばん下に新しく出し直す。共有したいのは「いまみんなに見てほしい」ときなので
 */
export const keyPointShareButton: ComponentModule = {
  key: customIdKeys.keyPointShare,
  async execute(interaction, _args, ctx) {
    const channelId = interaction.channelId
    if (!channelId) throw new Error('チャンネルの外で共有されました')

    const { points, total } = await loadPoints(ctx, channelId)
    const response = await interaction.reply({
      ...buildKeyPointBoard(ctx.tPublic, points, total),
      withResponse: true,
    })
    const messageId = response.resource?.message?.id
    if (!messageId) return

    const previous = await findBoard(ctx.db, channelId)
    if (previous && previous.messageId !== messageId) {
      // 消せなくても（権限が無い・既に消えている）新しいボードは出ているので気にしない
      await interaction.channel?.messages.delete(previous.messageId).catch(() => {})
    }
    await saveBoard(ctx.db, channelId, messageId, ctx.now())
  },
}

/** 要点から外す。追加した本人か、メッセージの管理権限がある人だけ */
export const keyPointRemoveSelect: ComponentModule = {
  key: customIdKeys.keyPointRemove,
  async execute(interaction, _args, ctx) {
    if (!interaction.isStringSelectMenu() || !interaction.channelId) return
    const point = await findKeyPoint(ctx.db, Number(interaction.values[0]))
    if (!point || point.channelId !== interaction.channelId) {
      await interaction.reply(buildTextNotice(ctx.t('keyPoints:gone')))
      return
    }
    const canRemove =
      point.addedBy === interaction.user.id ||
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)
    if (!canRemove) {
      await interaction.reply(buildTextNotice(ctx.t('keyPoints:cannotRemove')))
      return
    }

    await removeKeyPoint(ctx.db, point.id, interaction.channelId)
    const { points, total } = await loadPoints(ctx, interaction.channelId)
    await interaction.update(asUpdate(buildKeyPointList(ctx.t, points, total)))
    await refreshBoard(interaction, ctx)
  },
}
