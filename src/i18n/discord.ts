import type { LocalizationMap } from 'discord.js'
import { type T, translatorFor } from './index.ts'
import { SUPPORTED_LOCALES } from './locales/index.ts'

/**
 * コマンド名や説明の翻訳（name_localizations など）
 * コマンドの元の名前は英語にしてあり、用意してある言語ごとの名前をここで作る
 * 言語のフォルダ名を Discord の言語コード（ja、zh-TW など）にそろえているので、そのまま使える
 */
export function localized(pick: (t: T) => string): LocalizationMap {
  return Object.fromEntries(
    SUPPORTED_LOCALES.map((locale) => [locale, pick(translatorFor(locale))]),
  ) as LocalizationMap
}
