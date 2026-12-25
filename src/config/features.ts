import type { T } from '../i18n/index.ts'

// 機能スイッチで切り替えられる機能の一覧と既定値
// /soda（あいさつ・使い方・設定）は切れないようにしている。切ると設定を戻す入口も無くなるため
// 画面に出す名前と説明は翻訳ファイル（settings.features）にある

export const FEATURE_KEYS = [
  'remind',
  'later-reply',
  'key-points',
  'deadlines',
  'polls',
  'pomodoro',
  'events',
  'tasks',
  'change-notices',
] as const

export type FeatureKey = (typeof FEATURE_KEYS)[number]

// 入れてすぐ全部試せるよう、既定ではすべてオン
export const FEATURE_DEFAULT = true

export function isFeatureKey(value: string): value is FeatureKey {
  return (FEATURE_KEYS as readonly string[]).includes(value)
}

export function featureLabel(t: T, key: FeatureKey): string {
  return t(`settings:features.${key}.label`)
}

export function featureDetail(t: T, key: FeatureKey): string {
  return t(`settings:features.${key}.detail`)
}
