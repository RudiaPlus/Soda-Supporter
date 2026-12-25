import type { Guild } from 'discord.js'
import type { Database } from '../db/client.ts'
import { hasGuildData } from '../db/guild-data.ts'
import { translatorFor } from '../i18n/index.ts'
import { resolveLocale } from '../i18n/locale.ts'

/** 抜けるときに使うものだけ。テストで偽物を渡せるように */
export type JoinedGuild = Pick<Guild, 'id' | 'preferredLocale' | 'leave'> & {
  systemChannel: { send: (message: string) => Promise<unknown> } | null
}

/**
 * 登録していないサーバーに招待されたとき、理由を伝えて抜ける
 * データが残っているサーバーからは抜けない。抜けると30日後にデータが消えるので、登録の書き間違いで失わないため
 */
export async function declineGuild(db: Database, guild: JoinedGuild): Promise<'left' | 'kept'> {
  if (await hasGuildData(db, guild.id)) return 'kept'
  const t = translatorFor(resolveLocale([guild.preferredLocale]))
  // 書き込めないサーバーもある。伝えられなくても抜ける
  await guild.systemChannel?.send(t('guildDeclined')).catch(() => {})
  await guild.leave()
  return 'left'
}
