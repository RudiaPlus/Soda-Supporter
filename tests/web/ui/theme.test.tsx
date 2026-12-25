// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeRow } from '../../../src/web/client/Menu.tsx'
import SCRIPT from '../../../src/web/client/public/theme.js?raw'
import { draw } from './render.tsx'

// 端末の設定の代わり。jsdom には matchMedia が無い
let device: { matches: boolean; change: () => void }

/** ページを開き直したのと同じ。index.html は本体より先にこのファイルを読む */
const open = () => new Function(SCRIPT)()
const shown = () => document.documentElement.dataset.theme

beforeEach(() => {
  localStorage.clear()
  document.head.innerHTML = '<meta name="theme-color" content="#ffffff" />'
  device = { matches: false, change: () => {} }
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return device.matches
    },
    addEventListener: (_: string, listener: () => void) => {
      device.change = listener
    },
  }))
})

describe('テーマ', () => {
  it('選んでいなければ、端末の設定に合わせ、端末の設定が変わればついていく', () => {
    device.matches = true
    open()
    expect(shown()).toBe('dark')
    device.matches = false
    device.change()
    expect(shown()).toBe('light')
  })

  it('選ぶとすぐ変わり、開き直しても残る。端末の設定が変わっても動かない', async () => {
    open()
    const { user } = draw(<ThemeRow />)
    await user.click(screen.getByRole('button', { name: /端末と同じ/ }))
    await user.click(screen.getByRole('menuitemradio', { name: 'ダーク' }))
    expect(shown()).toBe('dark')
    expect(screen.getByRole('button', { name: /ダーク/ })).toBeTruthy()
    device.change()
    expect(shown()).toBe('dark')
    delete document.documentElement.dataset.theme
    open()
    expect(shown()).toBe('dark')
  })

  it('知らない値が保存されていても、端末の設定に合わせる', () => {
    localStorage.setItem('soda:theme', 'sepia')
    open()
    expect(shown()).toBe('light')
  })
})
