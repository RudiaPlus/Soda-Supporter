// 設定の上書きの決まり方。Discord にも DB にも依存しない
// チャンネル → カテゴリ → サーバー全体 → 既定値 の順に、最初に見つかった値を使う

export const SCOPES = ['channel', 'category', 'guild'] as const
export type Scope = (typeof SCOPES)[number]

export type Overrides = Partial<Record<Scope, boolean>>

export type Resolved = { enabled: boolean; source: Scope | 'default' }

export function resolveSwitch(overrides: Overrides, fallback: boolean): Resolved {
  for (const scope of SCOPES) {
    const value = overrides[scope]
    if (value !== undefined) return { enabled: value, source: scope }
  }
  return { enabled: fallback, source: 'default' }
}

/** その階層より上から受け継ぐ値（既定値）。設定画面で「既定値と同じなら上書きを消す」判断に使う */
export function inherited(overrides: Overrides, scope: Scope, fallback: boolean): Resolved {
  const parents = SCOPES.slice(SCOPES.indexOf(scope) + 1)
  const only = Object.fromEntries(parents.map((parent) => [parent, overrides[parent]])) as Overrides
  return resolveSwitch(only, fallback)
}

/** その階層から上だけを見た値。設定画面で、選んだ範囲での状態を見せるときに使う */
export function resolveFrom(overrides: Overrides, scope: Scope, fallback: boolean): Resolved {
  const levels = SCOPES.slice(SCOPES.indexOf(scope))
  const only = Object.fromEntries(levels.map((level) => [level, overrides[level]])) as Overrides
  return resolveSwitch(only, fallback)
}
