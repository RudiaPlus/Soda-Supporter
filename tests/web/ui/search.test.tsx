// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import '../../../src/web/client/i18n.ts'
import { matchesName } from '../../../src/core/search.ts'
import { SearchField, Sheet } from '../../../src/web/client/ui/index.ts'
import { draw } from './render.tsx'

const NAMES = ['はると', 'ハルカ', 'みお']

function Finder() {
  const [query, setQuery] = useState('')
  return (
    <>
      <SearchField value={query} onChange={setQuery} label="名前で検索" />
      <ul>
        {NAMES.filter((name) => matchesName(query, name)).map((name) => (
          <li key={name}>
            <button type="button">{name}</button>
          </li>
        ))}
      </ul>
    </>
  )
}

const shown = () => screen.queryAllByRole('listitem').map((item) => item.textContent)

describe('名前で絞る欄', () => {
  it('打つたびに絞り、Esc で消すと全部に戻る', async () => {
    const { user } = draw(<Finder />)
    const field = screen.getByRole('searchbox', { name: '名前で検索' })
    await user.type(field, 'はる')
    expect(shown()).toEqual(['はると', 'ハルカ'])
    await user.keyboard('{Escape}')
    expect((field as HTMLInputElement).value).toBe('')
    expect(shown()).toEqual(NAMES)
  })

  it('「×」で消せる。Tab では「×」に止まらず、一覧へ進む', async () => {
    const { user } = draw(<Finder />)
    const field = screen.getByRole('searchbox', { name: '名前で検索' })
    await user.type(field, 'みお')
    await user.tab()
    expect(document.activeElement?.textContent).toBe('みお')
    await user.click(screen.getByRole('button', { name: '検索を消す' }))
    expect(shown()).toEqual(NAMES)
  })
})

function SheetWithSearch() {
  const [open, setOpen] = useState(true)
  const [query, setQuery] = useState('')
  return (
    <Sheet open={open} head="どこに入れる？" label="場所を選ぶ" onClose={() => setOpen(false)}>
      <SearchField value={query} onChange={setQuery} label="チーム名で検索" />
      <button type="button">ソーダ</button>
    </Sheet>
  )
}

describe('シートの中の検索欄', () => {
  it('開いても欄ではなく最初の選択肢にいる。Esc は1回目で検索を消し、2回目で閉じる', async () => {
    const { user } = draw(<SheetWithSearch />)
    await waitFor(() => expect(document.activeElement?.textContent).toBe('ソーダ'))
    await user.click(screen.getByRole('searchbox', { name: 'チーム名で検索' }))
    await user.keyboard('そ{Escape}')
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
