// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import '../../../src/web/client/i18n.ts'
import { matchesName } from '../../../src/core/search.ts'
import { LazyMenu, PickList, RowToggle, Segments } from '../../../src/web/client/ui/index.ts'
import { draw } from './render.tsx'

const item = (id: number, name: string) => ({ id, name, content: name })
const ITEMS = [item(1, '冬のジャム'), item(2, 'ソーダ'), item(3, 'ラムネ')]
const ENDED = [item(4, '夏のジャム')]

function Host() {
  const [selected, setSelected] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const hit = (items: typeof ITEMS) => items.filter((row) => matchesName(query, row.name))
  return (
    <>
      <PickList
        label="一覧"
        items={hit(ITEMS)}
        others={{ label: 'ほか', items: query ? hit(ENDED) : [] }}
        selected={selected}
        onSelect={setSelected}
        search={{ label: '名前で検索', value: query, onChange: setQuery }}
        tools={null}
        options={null}
        empty="ありません"
      />
      <output>{selected}</output>
    </>
  )
}

const names = () => screen.queryAllByRole('gridcell').map((cell) => cell.textContent)
const opened = () => screen.getByRole('status').textContent

describe('一覧から選ぶ', () => {
  it('検索欄から ↓ で行へ移り、Enter で選べる。移っただけでは開かず、↑ で欄へ戻る', async () => {
    const { user } = draw(<Host />)
    await user.click(screen.getByRole('searchbox'))
    await user.keyboard('らむね')
    expect(names()).toEqual(['ラムネ'])
    await user.keyboard('{ArrowDown}')
    expect(opened()).toBe('')
    await user.keyboard('{Enter}')
    expect(opened()).toBe('3')
    await user.keyboard('{ArrowUp}')
    expect(document.activeElement).toBe(screen.getByRole('searchbox'))
  })

  it('下に続く見出しの中へも、上下で移って選べる', async () => {
    const { user } = draw(<Host />)
    await user.click(screen.getByRole('searchbox'))
    await user.keyboard('じゃむ')
    expect(names()).toEqual(['冬のジャム', '夏のジャム'])
    expect(screen.getByRole('rowheader', { name: 'ほか' })).toBeTruthy()
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    expect(opened()).toBe('4')
  })

  it('当たらなければ知らせ、Esc で消すと全部に戻る', async () => {
    const { user } = draw(<Host />)
    await user.click(screen.getByRole('searchbox'))
    await user.keyboard('コーラ')
    expect(screen.getByText('ありません')).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(names()).toHaveLength(3)
  })
})

function Rows({ load }: { load: () => Promise<{ label: string; onSelect: () => void }[]> }) {
  const [selected, setSelected] = useState<number | null>(null)
  const [on, setOn] = useState(false)
  return (
    <>
      <PickList
        label="一覧"
        items={[
          {
            ...item(1, 'ソーダ'),
            actions: (
              <>
                <RowToggle label="お気に入り" on={on} onToggle={() => setOn(!on)}>
                  星
                </RowToggle>
                <LazyMenu
                  label="ソーダの操作"
                  load={load}
                  loading="読み込み中"
                  failed="失敗"
                  empty="なし"
                />
              </>
            ),
          },
        ]}
        others={{ label: 'ほか', items: [] }}
        selected={selected}
        onSelect={setSelected}
        search={{ label: '名前で検索', value: '', onChange: () => {} }}
        tools={null}
        options={null}
        empty=""
      />
      <output>{selected}</output>
    </>
  )
}

describe('行の中のボタン', () => {
  it('押しても行は開かない。メニューは開くたびに中身を読む', async () => {
    const onSelect = vi.fn()
    const load = vi.fn(async () => [{ label: '終了', onSelect }])
    const { user } = draw(<Rows load={load} />)
    const star = screen.getByRole('button', { name: 'お気に入り' })
    await user.click(star)
    expect(star.getAttribute('aria-pressed')).toBe('true')
    await user.click(screen.getByRole('button', { name: 'ソーダの操作' }))
    await user.click(await screen.findByRole('menuitem', { name: '終了' }))
    expect(onSelect).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'ソーダの操作' }))
    await screen.findByRole('menuitem', { name: '終了' })
    expect(load).toHaveBeenCalledTimes(2)
    expect(document.querySelector('output')?.textContent).toBe('')
  })

  it('読めなければ、メニューの中で知らせる', async () => {
    const { user } = draw(<Rows load={() => Promise.reject(new Error('x'))} />)
    await user.click(screen.getByRole('button', { name: 'ソーダの操作' }))
    expect(await screen.findByRole('menuitem', { name: '失敗' })).toBeTruthy()
  })

  it('一覧の中では、右の矢印で行のボタンへ移れる', async () => {
    const { user } = draw(<Rows load={async () => []} />)
    await user.tab()
    await user.tab()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement?.getAttribute('aria-label')).toBe('お気に入り')
  })
})

function Pins() {
  const [pinned, setPinned] = useState<number[]>([])
  const rows = ITEMS.map((row) => ({
    ...row,
    actions: (
      <RowToggle
        label={`${row.name}をお気に入り`}
        on={pinned.includes(row.id)}
        onToggle={() =>
          setPinned((ids) =>
            ids.includes(row.id) ? ids.filter((id) => id !== row.id) : [...ids, row.id],
          )
        }
      >
        <span aria-hidden="true" />
      </RowToggle>
    ),
  }))
  return (
    <PickList
      label="一覧"
      pinned={{
        label: 'お気に入り',
        icon: null,
        items: rows.filter((row) => pinned.includes(row.id)),
      }}
      items={rows.filter((row) => !pinned.includes(row.id))}
      others={{ label: 'ほか', items: [] }}
      selected={null}
      onSelect={() => {}}
      search={{ label: '名前で検索', value: '', onChange: () => {} }}
      tools={null}
      options={null}
      empty=""
    />
  )
}

describe('いちばん上にまとめる行', () => {
  it('印を付けると見出しの下へ移り、外すと戻る。無ければ見出しも出さない', async () => {
    const { user } = draw(<Pins />)
    const heading = () => screen.queryByRole('rowheader', { name: 'お気に入り' })
    expect(heading()).toBeNull()
    await user.click(screen.getByRole('button', { name: 'ラムネをお気に入り' }))
    expect(heading()).toBeTruthy()
    expect(names()).toEqual(['ラムネ', '冬のジャム', 'ソーダ'])
    await user.click(screen.getByRole('button', { name: 'ラムネをお気に入り' }))
    expect(heading()).toBeNull()
    expect(names()).toEqual(['冬のジャム', 'ソーダ', 'ラムネ'])
  })

  it('キーボードで印を付けて行が移っても、その行に居続ける', async () => {
    const { user } = draw(<Pins />)
    await user.click(screen.getByRole('searchbox'))
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowRight}')
    expect(document.activeElement?.getAttribute('aria-label')).toBe('ソーダをお気に入り')
    await user.keyboard('{Enter}')
    expect(names()).toEqual(['ソーダ', '冬のジャム', 'ラムネ'])
    expect(document.activeElement?.closest('[data-key]')?.getAttribute('data-key')).toBe('2')
  })
})

function Scopes() {
  const [selected, setSelected] = useState<'a' | 'b'>('a')
  return (
    <>
      <Segments
        label="見るもの"
        options={[
          { key: 'a', label: '実行中', count: '12' },
          { key: 'b', label: '終了', count: '0' },
        ]}
        selected={selected}
        onChange={setSelected}
      />
      <button type="button">次</button>
    </>
  )
}

describe('1つだけ選ぶ切り替え', () => {
  it('矢印だけで選べ、もう一度押しても外れず、Tab 1回で抜ける', async () => {
    const { user } = draw(<Scopes />)
    const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name })
    await user.tab()
    await user.keyboard('{ArrowRight}')
    expect(radio('終了 0').checked).toBe(true)
    await user.click(radio('終了 0'))
    expect(radio('終了 0').checked).toBe(true)
    await user.tab()
    expect(document.activeElement?.textContent).toBe('次')
  })
})
