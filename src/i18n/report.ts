import { FEATURE_KEYS, type FeatureKey } from '../config/features.ts'
import type { T } from './index.ts'

export type ReportInput = {
  version: string
  nodeVersion: string
  // オフの機能。Discord ではそのチャンネル、Web ではサーバー全体の値。サーバーの外なら null
  off: readonly FeatureKey[] | null
  webAvailable: boolean
  timeZone: string
}

export const offFeatures = (enabled: (key: FeatureKey) => boolean) =>
  FEATURE_KEYS.filter((key) => !enabled(key))

/**
 * 不具合の報告に貼る情報。Discord と Web で同じものを出す
 * 公開の Issue に貼られるので、人・サーバー・場所の分かるもの（名前、ID、メッセージ、URL、トークン）は
 * 受け取らない形にしておく
 * 機能はキーのまま書く。読むのは直す人で、コードの中を探せるほうがよいため
 */
export function reportText(t: T, input: ReportInput): string {
  return [
    t('help:report.version', { version: input.version }),
    t('help:report.node', { version: input.nodeVersion }),
    ...(input.off
      ? [
          t('help:report.features', {
            features: input.off.length > 0 ? input.off.join(', ') : t('help:report.none'),
          }),
        ]
      : []),
    t('help:report.web', {
      state: t(input.webAvailable ? 'help:report.available' : 'help:report.unavailable'),
    }),
    t('help:report.timeZone', { timeZone: input.timeZone }),
  ].join('\n')
}
