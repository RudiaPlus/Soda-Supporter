import i18next from 'i18next'
import { initReactI18next, useTranslation } from 'react-i18next'
import type { T } from '../../i18n/index.ts'
import { resolveLocale } from '../../i18n/locale.ts'
import { NAMESPACES } from '../../i18n/locales/index.ts'
import { i18nOptions } from '../../i18n/options.ts'

// 画面の言葉。Bot と同じ翻訳ファイルを使う
// 言語は、選んだことがあればそれ、無ければブラウザの言語から決める（用意していなければ日本語）

const LOCALE_KEY = 'soda:locale'

function savedLocale(): string | null {
  try {
    return localStorage.getItem(LOCALE_KEY)
  } catch {
    return null
  }
}

export const locale = resolveLocale([savedLocale(), ...navigator.languages])

void i18next.use(initReactI18next).init({ ...i18nOptions, lng: locale })
document.documentElement.lang = locale
document.title = i18next.t('web:pageTitle')

/** 画面の部品で使う t。どの分類のキーも `分類:キー` で書ける（common だけは分類を省ける） */
export function useT(): T {
  // 指定しないと一覧の先頭の分類だけが既定になり、分類を足して並びが変わるだけで common のキーが引けなくなる
  return useTranslation(NAMESPACES, { nsMode: 'fallback' }).t as unknown as T
}
