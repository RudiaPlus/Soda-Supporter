// CSS では書けない動き（前の位置から始めるもの）にも、styles.css のトークンの時間と緩急を使う

const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** トークンの時間。動きを減らす設定の人では 0 になる */
export function tokenMs(name: `--motion-${string}`): number {
  const value = token(name)
  return Number.parseFloat(value) * (value.endsWith('ms') ? 1 : 1000) || 0
}

export const easeOut = () => token('--ease-out')
