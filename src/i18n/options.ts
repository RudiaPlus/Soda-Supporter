import type { InitOptions } from 'i18next'
import { DEFAULT_LOCALE, NAMESPACES, resources, SUPPORTED_LOCALES } from './locales/index.ts'

// Bot と Web で同じ設定を使う。片方だけ差し込みの書き方などが違うと、同じ文がずれて見えるため
export const i18nOptions = {
  resources,
  lng: DEFAULT_LOCALE,
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: SUPPORTED_LOCALES,
  ns: NAMESPACES,
  defaultNS: 'common',
  // 翻訳ファイルは手元に全部あるので、読み込みを待たずに使えるようにする
  initAsync: false,
  // Discord の文字も React も自分でエスケープするので、i18next では HTML のエスケープをしない
  interpolation: { escapeValue: false },
  returnNull: false,
} satisfies InitOptions
