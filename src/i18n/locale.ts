import { type AppLocale, DEFAULT_LOCALE, SUPPORTED_LOCALES } from './locales/index.ts'

/**
 * 用意してある言語に合わせる。無ければ undefined
 * Discord の言語コード（en-US、zh-TW など）は、まず完全に同じもの、次に言語の部分（en）で探す
 */
export function supportedLocale(value: string | null | undefined): AppLocale | undefined {
  if (!value) return undefined
  const exact = SUPPORTED_LOCALES.find((locale) => locale.toLowerCase() === value.toLowerCase())
  if (exact) return exact
  const base = value.split('-')[0]?.toLowerCase()
  return SUPPORTED_LOCALES.find((locale) => locale.toLowerCase() === base)
}

/** 候補を前から見て、最初に用意してある言語を返す。どれも無ければ既定の言語 */
export function resolveLocale(candidates: readonly (string | null | undefined)[]): AppLocale {
  for (const candidate of candidates) {
    const locale = supportedLocale(candidate)
    if (locale) return locale
  }
  return DEFAULT_LOCALE
}
