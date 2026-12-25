import type { FeatureKey } from '../../config/features.ts'
import type { OverrideMap, SettingsResponse } from '../api-types.ts'

// 機能のオン・オフの表の決まり。DOM に触らない関数だけを置いてテストする

/**
 * スイッチを1回押したときに、その範囲へ書く値
 * 押した結果が既定値（カテゴリ・サーバー全体・ソーダの初期値のうち、受け継ぐ値）と同じなら null（上書きを消して既定値に戻す）
 * 「既定値に戻す」をわざわざ選ばなくても、元に戻せば既定値のままの状態に戻るようにするため
 */
export function toggledOverride(own: boolean | undefined, inherited: boolean): boolean | null {
  const next = !(own ?? inherited)
  return next === inherited ? null : next
}

/**
 * 既定値と違う印を付けるか。上書きがあるかではなく、値が既定値と実際に違うかで決める
 * 既定値をあとから切り替えると、上書きが既定値と同じ値になったまま残ることがあるため
 */
export function differsFromDefault(own: boolean | undefined, inherited: boolean): boolean {
  return own !== undefined && own !== inherited
}

export type Scope = 'guild' | 'category' | 'channel'

/** 画面の表示を先に変えるため、手元のデータに上書きを書き込んだ写しを作る（保存に失敗したら元に戻す） */
export function withOverride(
  data: SettingsResponse,
  scope: Scope,
  scopeId: string,
  feature: FeatureKey,
  enabled: boolean | null,
): SettingsResponse {
  const apply = (overrides: OverrideMap): OverrideMap => {
    const next = { ...overrides }
    if (enabled === null) delete next[feature]
    else next[feature] = enabled
    return next
  }
  if (scope === 'guild')
    return { ...data, guild: { ...data.guild, overrides: apply(data.guild.overrides) } }
  const channel = <T extends { id: string; overrides: OverrideMap }>(row: T): T =>
    scope === 'channel' && row.id === scopeId ? { ...row, overrides: apply(row.overrides) } : row
  return {
    ...data,
    channels: data.channels.map(channel),
    categories: data.categories.map((category) => ({
      ...(scope === 'category' && category.id === scopeId
        ? { ...category, overrides: apply(category.overrides) }
        : category),
      channels: category.channels.map(channel),
    })),
  }
}
