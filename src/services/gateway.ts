import type { Client } from 'discord.js'
import type { PublicMessage } from '../ui/message.ts'

// チャンネルへの投稿・編集・削除の入口
// インタラクションとスケジューラーの両方から使い、テストでは偽物に差し替える

export type PostedRef = { channelId: string; messageId: string }

export type ChannelGateway = {
  send: (channelId: string, message: PublicMessage) => Promise<PostedRef>
  edit: (channelId: string, messageId: string, message: PublicMessage) => Promise<void>
  remove: (channelId: string, messageId: string) => Promise<void>
  // チームのボードのように、チャンネルの上に残しておきたいもの
  pin: (channelId: string, messageId: string) => Promise<void>
}

// discord.js の Client のうち使う部分だけ。インタラクションの client もこの形を満たす
export type GatewayClient = { channels: Pick<Client['channels'], 'fetch'> }

export function channelGateway(client: GatewayClient): ChannelGateway {
  const textChannel = async (channelId: string) => {
    const channel = await client.channels.fetch(channelId)
    if (!channel?.isSendable()) throw new Error(`送信できないチャンネル: ${channelId}`)
    return channel
  }
  return {
    async send(channelId, message) {
      const sent = await (await textChannel(channelId)).send(message)
      return { channelId: sent.channelId, messageId: sent.id }
    },
    async edit(channelId, messageId, message) {
      await (await textChannel(channelId)).messages.edit(messageId, message)
    },
    async remove(channelId, messageId) {
      await (await textChannel(channelId)).messages.delete(messageId)
    },
    async pin(channelId, messageId) {
      await (await textChannel(channelId)).messages.pin(messageId)
    },
  }
}

// Discord の「もう無い」エラー。メッセージやチャンネルが消されたときに返る
const GONE_CODES = new Set([10003, 10008])

/** 相手が消えている（直しようがない）エラーか。一時的な失敗と分けて扱うため */
export function isGone(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    GONE_CODES.has((error as { code: unknown }).code as number)
  )
}
