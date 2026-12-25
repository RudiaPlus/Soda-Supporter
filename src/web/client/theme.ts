import { useState } from 'react'

// 画面の明るさの選択。色を切り替える処理は、画面の本体より先に動く public/theme.js にある

export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]

declare global {
  interface Window {
    sodaTheme?: { get: () => Theme; set: (theme: Theme) => void }
  }
}

/** いまの選択と、選び直す関数 */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => window.sodaTheme?.get() ?? 'system')
  return [
    theme,
    (next) => {
      window.sodaTheme?.set(next)
      setTheme(next)
    },
  ]
}
