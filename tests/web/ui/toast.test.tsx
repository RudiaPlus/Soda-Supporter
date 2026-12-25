// @vitest-environment jsdom
import { act, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import '../../../src/web/client/i18n.ts'
import { closeErrorToasts, closeToasts, showToast } from '../../../src/web/client/ui/index.ts'
import { draw } from './render.tsx'

describe('画面の端のお知らせ', () => {
  it('ボタンを押すと動きを呼んで閉じる', async () => {
    const onAction = vi.fn()
    const { user } = draw(<p>ホーム</p>)
    act(() => {
      showToast({
        text: '「足音を録る」を完了にしました。',
        action: { label: '元に戻す', onAction },
      })
    })
    await user.click(await screen.findByRole('button', { name: '元に戻す' }))
    expect(onAction).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.queryByText(/完了にしました/)).toBeNull())
  })

  it('続けて出すと前のお知らせと置き換わる', async () => {
    draw(<p>ホーム</p>)
    act(() => {
      showToast({ text: 'ひとつめ' })
      showToast({ text: 'ふたつめ' })
    })
    expect(await screen.findByText('ふたつめ')).toBeTruthy()
    await waitFor(() => expect(screen.queryByText('ひとつめ')).toBeNull())
    act(() => closeToasts())
    await waitFor(() => expect(screen.queryByText('ふたつめ')).toBeNull())
  })

  it('直して送れたときは、前のエラーだけを閉じる', async () => {
    draw(<p>ホーム</p>)
    act(() => {
      showToast({ tone: 'error', text: 'まちがい' })
    })
    expect(await screen.findByText('まちがい')).toBeTruthy()
    act(() => closeErrorToasts())
    await waitFor(() => expect(screen.queryByText('まちがい')).toBeNull())
    act(() => {
      showToast({ text: '完了にしました' })
    })
    act(() => closeErrorToasts())
    expect(await screen.findByText('完了にしました')).toBeTruthy()
  })
})
