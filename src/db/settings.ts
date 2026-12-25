import { and, eq, inArray } from 'drizzle-orm'
import { FEATURE_DEFAULT, FEATURE_KEYS, type FeatureKey, isFeatureKey } from '../config/features.ts'
import {
  inherited,
  type Overrides,
  type Resolved,
  resolveSwitch,
  type Scope,
} from '../core/settings.ts'
import type { Database } from './client.ts'
import { featureSettings } from './schema.ts'

// 機能スイッチの読み書き

/** いま操作しているチャンネルの位置。カテゴリに入っていなければ categoryId は null */
export type ChannelScope = { guildId: string; channelId: string; categoryId: string | null }

export function scopeIdOf(scope: ChannelScope, level: Scope): string | null {
  if (level === 'guild') return scope.guildId
  if (level === 'category') return scope.categoryId
  return scope.channelId
}

/** 機能ごとの、各階層の上書き */
export async function loadOverrides(
  db: Database,
  scope: ChannelScope,
): Promise<Record<FeatureKey, Overrides>> {
  const ids = [scope.guildId, scope.categoryId, scope.channelId].filter(
    (id): id is string => id !== null,
  )
  const rows = await db
    .select()
    .from(featureSettings)
    .where(and(eq(featureSettings.guildId, scope.guildId), inArray(featureSettings.scopeId, ids)))

  const result = Object.fromEntries(FEATURE_KEYS.map((key) => [key, {}])) as Record<
    FeatureKey,
    Overrides
  >
  for (const row of rows) {
    // 機能を廃止したあとに残った行は無視する
    if (!isFeatureKey(row.feature)) continue
    // ID が一致した階層だけに入れる（別のカテゴリの設定が混ざらないように）
    if (scopeIdOf(scope, row.scope) === row.scopeId) result[row.feature][row.scope] = row.enabled
  }
  return result
}

export async function effectiveFeatures(
  db: Database,
  scope: ChannelScope,
): Promise<Record<FeatureKey, Resolved>> {
  const overrides = await loadOverrides(db, scope)
  return Object.fromEntries(
    FEATURE_KEYS.map((key) => [key, resolveSwitch(overrides[key], FEATURE_DEFAULT)]),
  ) as Record<FeatureKey, Resolved>
}

export async function isFeatureEnabled(
  db: Database,
  scope: ChannelScope,
  feature: FeatureKey,
): Promise<boolean> {
  return (await effectiveFeatures(db, scope))[feature].enabled
}

/**
 * ある階層で機能をオン・オフする
 * 既定値（受け継ぐ値）と同じになるなら、上書きを残さずに消す
 * 「サーバー全体でオフ → このチャンネルだけオン → やっぱり戻す」で、余計な上書きが残らないようにするため
 */
export async function setFeature(
  db: Database,
  scope: ChannelScope,
  level: Scope,
  feature: FeatureKey,
  enabled: boolean,
  userId: string,
  now: Date,
) {
  const scopeId = scopeIdOf(scope, level)
  if (!scopeId) throw new Error(`${level} の ID がありません`)
  const overrides = (await loadOverrides(db, scope))[feature]
  if (inherited(overrides, level, FEATURE_DEFAULT).enabled === enabled) {
    await db
      .delete(featureSettings)
      .where(and(eq(featureSettings.scopeId, scopeId), eq(featureSettings.feature, feature)))
    return
  }
  await db
    .insert(featureSettings)
    .values({
      guildId: scope.guildId,
      scope: level,
      scopeId,
      feature,
      enabled,
      updatedBy: userId,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [featureSettings.scopeId, featureSettings.feature],
      set: { enabled, updatedBy: userId, updatedAt: now },
    })
}

/** ある階層の上書きをすべて消して、既定値に戻す */
export async function resetScope(db: Database, scope: ChannelScope, level: Scope) {
  const scopeId = scopeIdOf(scope, level)
  if (!scopeId) return
  await db
    .delete(featureSettings)
    .where(and(eq(featureSettings.guildId, scope.guildId), eq(featureSettings.scopeId, scopeId)))
}

/** サーバーの上書きをすべて。Web の一覧画面で、チャンネルごとに引き直さずに済むようにする */
export async function listGuildOverrides(db: Database, guildId: string) {
  return db.select().from(featureSettings).where(eq(featureSettings.guildId, guildId))
}

/**
 * ある階層の値をそのまま書く。null なら上書きを消して既定値に戻す
 * 既定値と同じ値かどうかの判断は呼び出し側（Web の表）で済ませているので、ここでは自動の片付けをしない
 */
export async function writeOverride(
  db: Database,
  input: {
    guildId: string
    scope: Scope
    scopeId: string
    feature: FeatureKey
    enabled: boolean | null
    userId: string
  },
  now: Date,
) {
  const { guildId, scope, scopeId, feature, enabled, userId } = input
  if (enabled === null) {
    await db
      .delete(featureSettings)
      .where(
        and(
          eq(featureSettings.guildId, guildId),
          eq(featureSettings.scopeId, scopeId),
          eq(featureSettings.feature, feature),
        ),
      )
    return
  }
  await db
    .insert(featureSettings)
    .values({ guildId, scope, scopeId, feature, enabled, updatedBy: userId, updatedAt: now })
    .onConflictDoUpdate({
      target: [featureSettings.scopeId, featureSettings.feature],
      set: { enabled, updatedBy: userId, updatedAt: now },
    })
}
