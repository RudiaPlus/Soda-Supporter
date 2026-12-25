// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  DropdownMenu,
  Menu,
  MenuChoices,
  MenuEntry,
  MenuSeparator,
  TitleMenu,
} from '../../../src/web/client/ui/index.ts'
import { draw } from './render.tsx'

describe('「…」のメニュー', () => {
  const items = () => [
    { label: '編集', onSelect: vi.fn() },
    { label: '削除', onSelect: vi.fn(), danger: true },
  ]

  it('操作が無ければボタンも出さない', () => {
    draw(<Menu label="操作" items={[]} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('キーボードで開き、矢印で動き、Enter で選ぶ', async () => {
    const list = items()
    const { user } = draw(<Menu label="操作" items={list} />)
    await user.tab()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('menu')).toBeTruthy()
    // 開いたら最初の操作にいる
    expect(document.activeElement?.textContent).toBe('編集')
    await user.keyboard('{ArrowDown}{Enter}')
    expect(list[1]?.onSelect).toHaveBeenCalledOnce()
    expect(list[0]?.onSelect).not.toHaveBeenCalled()
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('Esc で閉じ、ボタンにフォーカスが戻る', async () => {
    const { user } = draw(<Menu label="操作" items={items()} />)
    const button = screen.getByRole('button', { name: '操作' })
    await user.click(button)
    expect(screen.getByRole('menu')).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    // 戻すのは次の描画のあと
    await waitFor(() => expect(document.activeElement).toBe(button))
  })

  it('外のページを開くものは、新しいタブで開くリンクになる', async () => {
    const list = [
      { label: 'Discordボードを開く', href: 'https://discord.com/channels/1/2/3' },
      ...items(),
    ]
    const { user } = draw(<Menu label="操作" items={list} />)
    await user.click(screen.getByRole('button', { name: '操作' }))
    const link = screen.getByRole('menuitem', { name: 'Discordボードを開く' })
    expect(link.tagName).toBe('A')
    expect(link.getAttribute('href')).toBe('https://discord.com/channels/1/2/3')
    expect(link.getAttribute('target')).toBe('_blank')
  })

  it('重い操作には印のクラスが付く', async () => {
    const { user } = draw(<Menu label="操作" items={items()} />)
    await user.click(screen.getByRole('button', { name: '操作' }))
    expect(screen.getByRole('menuitem', { name: '削除' }).className).toContain('danger')
  })
})

// サーバーの切り替えと同じ組み方
function Switcher(props: { onAction: (id: string) => void }) {
  return (
    <DropdownMenu
      button="ソーダ部"
      buttonClassName="switcher-button"
      label="サーバー"
      className="switcher-list"
      onAction={props.onAction}
    >
      <MenuChoices label="サーバー" selected="a">
        <MenuEntry id="a" className="switcher-item" textValue="ソーダ部">
          {({ selected }) => `ソーダ部${selected ? ' ✓' : ''}`}
        </MenuEntry>
        <MenuEntry id="b" className="switcher-item" textValue="レモン部">
          {({ selected }) => `レモン部${selected ? ' ✓' : ''}`}
        </MenuEntry>
      </MenuChoices>
      <MenuSeparator className="switcher-sep" />
      <MenuEntry id="settings" className="switcher-item" textValue="サーバーの設定">
        {() => 'サーバーの設定'}
      </MenuEntry>
    </DropdownMenu>
  )
}

describe('選ぶ一覧（サーバーの切り替え）', () => {
  it('今のサーバーに印が付き、ほかを選ぶとそのサーバーが届く', async () => {
    const onAction = vi.fn()
    const { user } = draw(<Switcher onAction={onAction} />)
    await user.click(screen.getByRole('button', { name: 'ソーダ部' }))
    const current = screen.getByRole('menuitemradio', { name: 'ソーダ部 ✓' })
    expect(current.getAttribute('aria-checked')).toBe('true')
    await user.click(screen.getByRole('menuitemradio', { name: 'レモン部' }))
    expect(onAction).toHaveBeenCalledWith('b')
  })

  it('選ぶものと設定は、同じ1つの一覧の中を矢印で行き来できる', async () => {
    const onAction = vi.fn()
    const { user } = draw(<Switcher onAction={onAction} />)
    await user.tab()
    await user.keyboard('{Enter}')
    // 開いたら、今のサーバーにいる
    expect(document.activeElement?.textContent).toBe('ソーダ部 ✓')
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    expect(onAction).toHaveBeenCalledWith('settings')
  })
})

describe('名前を押して開くメニュー', () => {
  it('ボタンは名前で読まれ、押すと操作の一覧が開く。Esc で名前に戻る', async () => {
    const onSelect = vi.fn()
    const { user } = draw(
      <h2>
        <TitleMenu title="ゲームジャム" label="操作" items={[{ label: '終了', onSelect }]} />
      </h2>,
    )
    const button = screen.getByRole('button', { name: 'ゲームジャム' })
    await user.click(button)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(document.activeElement).toBe(button))
    await user.click(button)
    await user.click(screen.getByRole('menuitem', { name: '終了' }))
    expect(onSelect).toHaveBeenCalledOnce()
  })

  it('できる操作が無い人には、ただの名前を出す', () => {
    draw(
      <h2>
        <TitleMenu title="ゲームジャム" label="操作" items={[]} />
      </h2>,
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByRole('heading', { name: 'ゲームジャム' })).toBeTruthy()
  })
})
