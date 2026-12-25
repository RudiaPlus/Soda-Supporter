// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import '../../../src/web/client/i18n.ts'
import { InfoPopover, Switch, Tooltip } from '../../../src/web/client/ui/index.ts'
import { draw } from './render.tsx'

function Host({ disabled = false, hint }: { disabled?: boolean; hint?: string }) {
  const [on, setOn] = useState(false)
  return (
    <Switch on={on} disabled={disabled} hint={hint} onToggle={() => setOn(!on)}>
      参加の受け付け
    </Switch>
  )
}

describe('スイッチ', () => {
  it('名前を押すと切り替わり、状態が読み上げに出る', async () => {
    const { user } = draw(<Host />)
    const input = screen.getByRole('switch', { name: '参加の受け付け' })
    expect((input as HTMLInputElement).checked).toBe(false)
    await user.click(screen.getByText('参加の受け付け'))
    expect((input as HTMLInputElement).checked).toBe(true)
  })

  it('Space で切り替わる', async () => {
    const { user } = draw(<Host />)
    await user.tab()
    await user.keyboard(' ')
    expect((screen.getByRole('switch') as HTMLInputElement).checked).toBe(true)
  })

  it('変えられないときは切り替わらない', async () => {
    const onToggle = vi.fn()
    const { user } = draw(<Switch on={false} disabled onToggle={onToggle} label="通知" />)
    await user.click(screen.getByRole('switch', { name: '通知' }))
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('マウスを乗せると説明が出る。変えられないときも出る', async () => {
    const { user } = draw(<Host disabled hint="管理の権限が無いため変えられません" />)
    await user.hover(screen.getByText('参加の受け付け'))
    await waitFor(() =>
      expect(screen.getByRole('tooltip').textContent).toBe('管理の権限が無いため変えられません'),
    )
  })

  it('キーボードで移ると、待たずに説明が出る', async () => {
    const { user } = draw(<Host hint="サーバー全体の設定に従っています" />)
    await user.tab()
    await waitFor(() =>
      expect(screen.getByRole('tooltip').textContent).toBe('サーバー全体の設定に従っています'),
    )
  })
})

describe('説明', () => {
  it('ボタンにフォーカスすると吹き出しが出る', async () => {
    const { user } = draw(
      <Tooltip text="ログアウト">
        <button type="button" aria-label="ログアウト">
          ×
        </button>
      </Tooltip>,
    )
    await user.tab()
    await waitFor(() => expect(screen.getByRole('tooltip').textContent).toBe('ログアウト'))
  })

  it('押すと開く説明は、押せば読める（タッチでも同じ）', async () => {
    const { user } = draw(
      <InfoPopover className="glass" label="残り時間 40%" trigger="グラス">
        締め切りまでの時間のうち、残っている割合
      </InfoPopover>,
    )
    await user.click(screen.getByRole('button', { name: '残り時間 40%' }))
    expect(screen.getByRole('dialog').textContent).toBe('締め切りまでの時間のうち、残っている割合')
  })
})
