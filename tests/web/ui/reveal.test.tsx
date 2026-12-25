// @vitest-environment jsdom
import { act, screen } from '@testing-library/react'
import { useRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../src/web/client/i18n.ts'
import { FoldRows, Reveal } from '../../../src/web/client/ui/index.ts'
import { draw } from './render.tsx'

// jsdom には動きが無いので、好きなときに終わらせられる動きを1つ置く
let finish: (() => void) | null = null
beforeEach(() => {
  Element.prototype.getAnimations = vi.fn(() => {
    const finished = new Promise<void>((resolve) => {
      finish = resolve
    })
    return [{ finished } as unknown as Animation]
  })
})
afterEach(() => {
  finish = null
  // @ts-expect-error jsdom には無いものを足したので消す
  delete Element.prototype.getAnimations
})
const finishMotion = () => act(async () => finish?.())

function Panel() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(!open)}>
        編集
      </button>
      <Reveal open={open}>
        <input aria-label="名前" defaultValue="はじめ" />
      </Reveal>
    </>
  )
}

describe('その場に開く欄', () => {
  it('畳み終わるまで残し、その間は操作できない。次に開くと最初から始まる', async () => {
    const { user } = draw(<Panel />)
    const button = screen.getByRole('button', { name: '編集' })
    await user.click(button)
    await finishMotion()
    const input = screen.getByLabelText<HTMLInputElement>('名前')
    await user.type(input, 'の案')
    await user.click(button)
    expect(input.isConnected).toBe(true)
    expect(input.closest('[inert]')).not.toBeNull()
    await finishMotion()
    expect(input.isConnected).toBe(false)
    await user.click(button)
    expect(screen.getByLabelText<HTMLInputElement>('名前').value).toBe('はじめ')
  })

  it('畳んでいる途中で開き直すと、書いた内容のまま開く', async () => {
    const { user } = draw(<Panel />)
    const button = screen.getByRole('button', { name: '編集' })
    await user.click(button)
    await finishMotion()
    const input = screen.getByLabelText<HTMLInputElement>('名前')
    await user.type(input, 'の案')
    await user.click(button)
    const closing = finish
    await user.click(button)
    // 前の「畳む」が終わったことになっても、外さない
    await act(async () => closing?.())
    await finishMotion()
    expect(input.isConnected).toBe(true)
    expect(input.closest('[inert]')).toBeNull()
    expect(input.value).toBe('はじめの案')
  })
})

function Rows() {
  const [names, setNames] = useState(['企画', '背景', '音'])
  const added = useRef(0)
  return (
    <>
      <button type="button" onClick={() => setNames(names.filter((name) => name !== '背景'))}>
        減らす
      </button>
      <button
        type="button"
        onClick={() => {
          added.current += 1
          setNames([...names, `追加${added.current}`])
        }}
      >
        増やす
      </button>
      <button type="button" onClick={() => setNames([])}>
        空にする
      </button>
      <FoldRows className="rows" items={names} keyOf={(name) => name} empty={<p>ありません</p>}>
        {(name) => <span>{name}</span>}
      </FoldRows>
    </>
  )
}
const rows = () =>
  [...document.querySelectorAll('.rows > li')].map((li) => [
    li.textContent,
    li.querySelector('.reveal')?.getAttribute('data-phase'),
  ])

describe('増える・減る行', () => {
  it('最初の行は動かさず、減った行は元の位置で畳み、畳み終わったら外す', async () => {
    const { user } = draw(<Rows />)
    expect(rows().map(([, phase]) => phase)).toEqual(['open', 'open', 'open'])
    await user.click(screen.getByRole('button', { name: '減らす' }))
    expect(rows()).toEqual([
      ['企画', 'open'],
      ['背景', 'closing'],
      ['音', 'open'],
    ])
    await finishMotion()
    expect(rows().map(([name]) => name)).toEqual(['企画', '音'])
  })

  it('増えた行は開き、全部無くなったら空の文を出す', async () => {
    const { user } = draw(<Rows />)
    await user.click(screen.getByRole('button', { name: '増やす' }))
    expect(rows().at(-1)).toEqual(['追加1', 'opening'])
    expect(screen.queryByText('ありません')).toBeNull()
    await user.click(screen.getByRole('button', { name: '空にする' }))
    expect(screen.getByText('ありません')).toBeTruthy()
  })
})
