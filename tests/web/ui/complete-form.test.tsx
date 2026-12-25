// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../src/web/client/i18n.ts'
import { CompleteForm } from '../../../src/web/client/projects/CompleteForm.tsx'
import { draw } from './render.tsx'

let coarse = false
beforeEach(() => {
  coarse = false
  vi.stubGlobal('matchMedia', () => ({ matches: coarse }))
})

const form = (link: string | null = null) => {
  const onComplete = vi.fn(async () => {})
  const onClose = vi.fn()
  return {
    onComplete,
    onClose,
    ...draw(<CompleteForm title="ボス" link={link} onComplete={onComplete} onClose={onClose} />),
  }
}
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })

describe('完了にする欄', () => {
  it('リンクを書いて完了にも、書かずに完了にもできる', async () => {
    const { user, onComplete } = form()
    expect(button('リンクを追加して完了').disabled).toBe(true)
    await user.click(button('追加せずに完了'))
    expect(onComplete).toHaveBeenLastCalledWith()
    await user.type(screen.getByLabelText('成果物のリンク'), 'https://example.com/a{Enter}')
    expect(onComplete).toHaveBeenLastCalledWith('https://example.com/a')
  })

  it('もうリンクがあれば、変えずに完了にできる', async () => {
    const { user, onComplete } = form('https://example.com/a')
    expect(button('リンクを変更して完了').disabled).toBe(true)
    await user.click(button('変更せずに完了'))
    expect(onComplete).toHaveBeenCalledWith()
  })

  it('開いたら欄へ移る。指で使う画面では、キーボードを出さないようボタンへ移る', () => {
    const { unmount } = form()
    expect(document.activeElement).toBe(screen.getByLabelText('成果物のリンク'))
    unmount()
    coarse = true
    form()
    expect(document.activeElement).toBe(button('追加せずに完了'))
  })

  it('Esc でやめられる', async () => {
    const { user, onClose } = form()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledOnce()
  })
})
