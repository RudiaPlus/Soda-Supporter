// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import '../../../src/web/client/i18n.ts'
import { Sheet, useConfirm } from '../../../src/web/client/ui/index.ts'
import { draw } from './render.tsx'

function Asker({ danger = false }: { danger?: boolean }) {
  const ask = useConfirm()
  const [answer, setAnswer] = useState('まだ')
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          const ok = await ask({
            title: '消しますか？',
            detail: '元に戻せません。',
            action: '削除',
            danger,
          })
          setAnswer(ok ? '進めた' : 'やめた')
        }}
      >
        消す
      </button>
      <output>{answer}</output>
    </>
  )
}

describe('確認の画面', () => {
  it('問いと説明を出し、最初は「やめる」にいる', async () => {
    const { user } = draw(<Asker />)
    await user.click(screen.getByRole('button', { name: '消す' }))
    const dialog = screen.getByRole('alertdialog', { name: '消しますか？' })
    expect(dialog.textContent).toContain('元に戻せません。')
    await waitFor(() => expect(document.activeElement?.textContent).toBe('やめる'))
  })

  it('Enter をそのまま押すと、やめたことになる', async () => {
    const { user } = draw(<Asker />)
    await user.click(screen.getByRole('button', { name: '消す' }))
    await waitFor(() => expect(document.activeElement?.textContent).toBe('やめる'))
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('やめた'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('操作の名前のボタンで進める', async () => {
    const { user } = draw(<Asker danger />)
    await user.click(screen.getByRole('button', { name: '消す' }))
    const go = screen.getByRole('button', { name: '削除' })
    expect(go.className).toContain('danger')
    await user.click(go)
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('進めた'))
  })

  it('Esc でやめ、押したボタンにフォーカスが戻る', async () => {
    const { user } = draw(<Asker />)
    const opener = screen.getByRole('button', { name: '消す' })
    await user.click(opener)
    await waitFor(() => expect(document.activeElement?.textContent).toBe('やめる'))
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('やめた'))
    await waitFor(() => expect(document.activeElement).toBe(opener))
  })
})

function SheetHost() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        選ぶ
      </button>
      <Sheet open={open} head="どこに入れる？" label="場所を選ぶ" onClose={() => setOpen(false)}>
        <button type="button">ここ</button>
        <button type="button">あそこ</button>
      </Sheet>
    </>
  )
}

describe('下から出る画面', () => {
  it('開くと最初の選択肢にいて、Tab では外へ抜けない', async () => {
    const { user } = draw(<SheetHost />)
    await user.click(screen.getByRole('button', { name: '選ぶ' }))
    await waitFor(() => expect(document.activeElement?.textContent).toBe('ここ'))
    // あそこ → 閉じる → ここ と、画面の中だけを回る
    await user.tab()
    await user.tab()
    await user.tab()
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
  })

  it('Esc で閉じ、開いたボタンへ戻る', async () => {
    const { user } = draw(<SheetHost />)
    const opener = screen.getByRole('button', { name: '選ぶ' })
    await user.click(opener)
    await waitFor(() => expect(document.activeElement?.textContent).toBe('ここ'))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(opener))
  })
})
