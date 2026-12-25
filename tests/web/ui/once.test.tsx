// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import '../../../src/web/client/i18n.ts'
import { useOnce } from '../../../src/web/client/manage.tsx'
import { draw } from './render.tsx'

function Form({ send }: { send: () => Promise<unknown> }) {
  const { busy, once } = useOnce()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void once(send)
      }}
    >
      <input aria-label="名前" />
      <button type="submit" disabled={busy}>
        追加
      </button>
    </form>
  )
}

/** 返事を好きなときに返せる送信。Discord のボードを描き直すあいだの待ちの代わり */
function slow() {
  const finish: (() => void)[] = []
  const send = vi.fn(() => new Promise<void>((resolve) => finish.push(resolve)))
  return { send, answer: () => finish.shift()?.() }
}

describe('送り終わるまで、もう一度送らせない', () => {
  it('返事を待つあいだに押しても Enter でも、送るのは1回だけ', async () => {
    const { send, answer } = slow()
    const { user } = draw(<Form send={send} />)
    const add = screen.getByRole<HTMLButtonElement>('button', { name: '追加' })
    await user.dblClick(add)
    await user.type(screen.getByRole('textbox'), '{Enter}')
    expect(send).toHaveBeenCalledTimes(1)
    expect(add.disabled).toBe(true)

    answer()
    await waitFor(() => expect(add.disabled).toBe(false))
    await user.click(add)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('描き直される前に続けて送っても、1回だけ', () => {
    const { send } = slow()
    draw(<Form send={send} />)
    const form = screen.getByRole('textbox').closest('form')
    form?.requestSubmit()
    form?.requestSubmit()
    expect(send).toHaveBeenCalledTimes(1)
  })
})
