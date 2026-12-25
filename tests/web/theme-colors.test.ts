import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// ライトとダークの色。片方だけを直して、もう片方で字が読めなくなるのを防ぐ

const CSS = readFileSync('src/web/client/styles.css', 'utf8')
const SCRIPT = readFileSync('src/web/client/public/theme.js', 'utf8')

const block = (selector: string) => {
  const from = CSS.indexOf(`${selector} {`)
  return CSS.slice(from, CSS.indexOf('\n}', from))
}
const colors = (text: string) =>
  Object.fromEntries([...text.matchAll(/(--[\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]))

const light = colors(block(':root'))
const dark = { ...light, ...colors(block(':root[data-theme="dark"]')) }

const luminance = (hex: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

// 字の色と、その後ろの面
const TEXT = [
  ['--ink', '--surface'],
  ['--ink', '--surface-2'],
  ['--ink', '--pane'],
  ['--ink-2', '--surface'],
  ['--ink-2', '--soda-wash'],
  ['--ink-2', '--off'],
  ['--muted', '--surface'],
  ['--muted', '--surface-2'],
  ['--pane-muted', '--pane'],
  ['--pane-muted', '--surface'],
  ['--soda-deep', '--surface'],
  ['--soda-deep', '--surface-2'],
  ['--on-soda', '--fill'],
  ['--on-soda', '--fill-hover'],
  ['--on-soda', '--danger-fill'],
  ['--on-soda', '--danger-fill-hover'],
  ['--on-soda', '--tooltip'],
  ['--badge-ink', '--badge-wash'],
  ['--badge-ink', '--surface'],
  ['--badge-ink', '--pane'],
  ['--lemon-ink', '--lemon-wash'],
  ['--lemon-ink', '--surface'],
  ['--danger', '--surface'],
] as const

describe.each([
  ['ライト', light],
  ['ダーク', dark],
])('%sの色', (_name, theme) => {
  it.each(TEXT)('%s の字は、%s の上で読める', (text, ground) => {
    expect(contrast(theme[text] ?? '', theme[ground] ?? '')).toBeGreaterThanOrEqual(4.5)
  })

  it('グラフの線は、面の上で見える', () => {
    expect(contrast(theme['--series'] ?? '', theme['--surface'] ?? '')).toBeGreaterThanOrEqual(3)
  })
})

it('theme.js のブラウザの枠の色は、--surface と同じ', () => {
  expect(SCRIPT).toContain(`light: '${light['--surface']}', dark: '${dark['--surface']}'`)
})
