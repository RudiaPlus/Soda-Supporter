import type { Database } from '../db/client.ts'
import { getGuildPreferences } from '../db/preferences.ts'
import { type T, translatorFor } from '../i18n/index.ts'

// インタラクションの外（見回り・ボードの描き直し）でチャンネルに出すメッセージの言葉
// チャンネルのみんなが読むので、押した人ではなくサーバーの言語で作る

/** サーバーの言語の t。サーバーで言語を決めていなければ既定の言語 */
export async function guildTranslator(db: Database, guildId: string | null): Promise<T> {
  if (!guildId) return translatorFor(undefined)
  const prefs = await getGuildPreferences(db, guildId)
  return translatorFor(prefs?.locale)
}
