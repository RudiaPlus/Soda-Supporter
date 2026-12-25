import type { ChannelScope } from '../db/settings.ts'

// インタラクションが起きたチャンネルの位置（サーバー・カテゴリ・チャンネル）
// スレッドの中では親チャンネルの設定に従う。スレッドごとに設定するのは細かすぎるため

type ChannelLike = {
  parentId?: string | null
  isThread?: () => boolean
  parent?: { parentId?: string | null } | null
}

export type ScopedInteraction = {
  guildId: string | null
  channelId: string | null
  channel: unknown
}

export function channelScopeOf(interaction: ScopedInteraction): ChannelScope | undefined {
  const { guildId, channelId } = interaction
  if (!guildId || !channelId) return undefined
  const channel = interaction.channel as ChannelLike | null
  if (channel?.isThread?.()) {
    return {
      guildId,
      channelId: channel.parentId ?? channelId,
      categoryId: channel.parent?.parentId ?? null,
    }
  }
  return { guildId, channelId, categoryId: channel?.parentId ?? null }
}
