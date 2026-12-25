// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { useRef, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useSwipe } from '../../../src/web/client/ui/index.ts'
import { draw } from './render.tsx'

const KEYS = ['締め切り', 'タスク', 'チーム'] as const

function Host({ onOpen }: { onOpen?: () => void }) {
  const [selected, setSelected] = useState<(typeof KEYS)[number]>('締め切り')
  const root = useRef<HTMLDivElement>(null)
  useSwipe(root, KEYS, selected, setSelected)
  return (
    <div ref={root}>
      <button type="button" onClick={onOpen}>
        行
      </button>
      <input aria-label="名前" />
      <input aria-label="検索" type="search" />
      <output>{selected}</output>
    </div>
  )
}

const shown = () => screen.getByRole('status').textContent

type Point = [x: number, y: number]
function swipe(from: Point, to: Point, { on = 'button', ms = 150, end = 'touchEnd' } = {}) {
  const target = on === 'button' ? screen.getByRole('button') : screen.getByLabelText(on)
  const at = ([clientX, clientY]: Point) => [{ identifier: 1, target, clientX, clientY }]
  const send = (type: 'touchStart' | 'touchEnd' | 'touchCancel', init: object, time: number) => {
    const make = { touchStart: 'touchstart', touchEnd: 'touchend', touchCancel: 'touchcancel' }
    const event = new TouchEvent(make[type], { bubbles: true, cancelable: true, ...init })
    Object.defineProperty(event, 'timeStamp', { value: time })
    fireEvent(target, event)
  }
  // jsdom のクリックと同じ時計にそろえる
  const now = new Event('now').timeStamp
  send('touchStart', { touches: at(from), changedTouches: at(from) }, now - ms)
  send(end as 'touchEnd', { touches: [], changedTouches: at(to) }, now)
}
const LEFT: [Point, Point] = [
  [300, 300],
  [180, 310],
]
const RIGHT: [Point, Point] = [
  [180, 300],
  [300, 310],
]

describe('左右に払って切り替える', () => {
  it('左へ払うと次、右へ払うと前へ移り、端では止まる', () => {
    draw(<Host />)
    swipe(...RIGHT)
    expect(shown()).toBe('締め切り')
    swipe(...LEFT)
    expect(shown()).toBe('タスク')
    swipe(...LEFT)
    swipe(...LEFT)
    expect(shown()).toBe('チーム')
    swipe(...RIGHT)
    expect(shown()).toBe('タスク')
  })

  it.each<[string, [Point, Point], Parameters<typeof swipe>[2]?]>([
    [
      '縦のスクロール',
      [
        [300, 300],
        [230, 420],
      ],
    ],
    [
      '斜めのスクロール',
      [
        [300, 300],
        [220, 360],
      ],
    ],
    [
      '短い動き',
      [
        [300, 300],
        [260, 300],
      ],
    ],
    ['長押しから運ぶ動き', LEFT, { ms: 900 }],
    [
      '画面の端からの動き',
      [
        [10, 300],
        [200, 300],
      ],
    ],
    ['途中で切れた動き', LEFT, { end: 'touchCancel' }],
    ['入力欄の中の動き', LEFT, { on: '名前' }],
  ])('%s では切り替えない', (_name, [from, to], options) => {
    draw(<Host />)
    // 右へも移れる真ん中から試す
    swipe(...LEFT)
    swipe(from, to, options)
    expect(shown()).toBe('タスク')
  })

  it('書いている途中は切り替えない。検索しているときは切り替える', () => {
    draw(<Host />)
    screen.getByLabelText('名前').focus()
    swipe(...LEFT)
    expect(shown()).toBe('締め切り')
    screen.getByLabelText('検索').focus()
    swipe(...LEFT)
    expect(shown()).toBe('タスク')
  })

  it('行の上で払っても、その行は開かない。次に押したときは開く', () => {
    const onOpen = vi.fn()
    draw(<Host onOpen={onOpen} />)
    swipe(...LEFT)
    fireEvent.click(screen.getByRole('button'))
    expect(onOpen).not.toHaveBeenCalled()
    swipe([300, 300], [300, 300])
    fireEvent.click(screen.getByRole('button'))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })
})
