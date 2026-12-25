import type { Client } from 'discord.js'
import type { Reminder } from '../db/schema.ts'
import { translatorFor } from '../i18n/index.ts'
import { buildReminderDelivery } from '../ui/reminders.ts'
import type { Deliver, DeliveredRef } from './reminders.ts'

// Discord への実際の送信。discord.js の Client のうち、使う部分だけを型にしてテストで差し替えられるようにする
export type DeliveryClient = {
  channels: Pick<Client['channels'], 'fetch'>
  users: Pick<Client['users'], 'fetch'>
}

/**
 * 指定の送り先に送り、だめならもう一方に送る
 * 例: DM を閉じている人にはチャンネルで、チャンネルに書き込めないときは DM で知らせる
 */
export function createDiscordDeliver(client: DeliveryClient): Deliver {
  const toChannel = async (reminder: Reminder): Promise<DeliveredRef> => {
    const channel = await client.channels.fetch(reminder.channelId)
    if (!channel?.isSendable()) throw new Error(`送信できないチャンネル: ${reminder.channelId}`)
    const sent = await channel.send(
      buildReminderDelivery(translatorFor(reminder.locale), reminder, { mention: true }),
    )
    return { channelId: sent.channelId, messageId: sent.id }
  }

  const toDm = async (reminder: Reminder): Promise<DeliveredRef> => {
    const user = await client.users.fetch(reminder.userId)
    const sent = await user.send(
      buildReminderDelivery(translatorFor(reminder.locale), reminder, { mention: false }),
    )
    return { channelId: sent.channelId, messageId: sent.id }
  }

  return async (reminder) => {
    const [first, second] = reminder.deliver === 'dm' ? [toDm, toChannel] : [toChannel, toDm]
    try {
      return await first(reminder)
    } catch (firstError) {
      try {
        return await second(reminder)
      } catch {
        // 利用者が直すべきなのは最初の送り先なので、そちらのエラーを伝える
        throw firstError
      }
    }
  }
}
