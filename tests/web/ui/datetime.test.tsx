// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import '../../../src/web/client/i18n.ts'
import { DateTimeInput } from '../../../src/web/client/ui/DateTimeInput.tsx'
import { draw } from './render.tsx'

function Host({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <DateTimeInput value={value} onChange={setValue} label="締め切り" />
      <output>{value || '空'}</output>
      <button type="button" onClick={() => setValue('')}>
        空にする
      </button>
    </>
  )
}

const shown = () => screen.getByRole('status').textContent

describe('締め切りの日時の入力', () => {
  it('親の値を年・月・日・時・分に分けて出す', () => {
    draw(<Host initial="2026-12-12T04:21" />)
    const group = screen.getByRole('group', { name: '締め切り' })
    const digits = [...group.querySelectorAll('[role=spinbutton]')].map((e) => e.textContent)
    expect(digits).toEqual(['2026', '12', '12', '04', '21'])
  })

  it('数字を打つと次の欄へ進み、日付から時刻へも続けて打て、そろったら親に届く', async () => {
    const { user } = draw(<Host />)
    await user.click(screen.getAllByRole('spinbutton')[0] as HTMLElement)
    await user.keyboard('20270315')
    // 日付だけでは、まだそろっていない
    expect(shown()).toBe('空')
    // カレンダーのボタンを飛ばして、そのまま時刻を打てる
    await user.keyboard('1830')
    expect(shown()).toBe('2027-03-15T18:30')
  })

  it('日が 1〜3 のときは、もう1桁を待ってから時刻へ進む', async () => {
    const { user } = draw(<Host />)
    await user.click(screen.getAllByRole('spinbutton')[0] as HTMLElement)
    await user.keyboard('202703')
    await user.keyboard('2')
    // 22 日かもしれないので、まだ日の欄にいる
    expect(document.activeElement?.getAttribute('data-type')).toBe('day')
    await user.keyboard('2')
    expect(document.activeElement?.getAttribute('data-type')).toBe('hour')
    await user.keyboard('0905')
    expect(shown()).toBe('2027-03-22T09:05')
  })

  it('日を 0 から打っても（03 など）、打ち終えたら時刻へ進む', async () => {
    const { user } = draw(<Host />)
    await user.click(screen.getAllByRole('spinbutton')[0] as HTMLElement)
    await user.keyboard('20270303')
    expect(document.activeElement?.getAttribute('data-type')).toBe('hour')
    await user.keyboard('1200')
    expect(shown()).toBe('2027-03-03T12:00')
  })

  it('ありえない日は打てない（2月の日は29までしか入らない）', async () => {
    const { user } = draw(<Host initial="2027-02-10T12:00" />)
    const day = screen.getAllByRole('spinbutton')[2] as HTMLElement
    await user.click(day)
    await user.keyboard('{ArrowUp>25/}')
    expect(day.textContent).not.toBe('30')
    expect(day.textContent).not.toBe('31')
  })

  it('親が空に戻すと、欄も空になる', async () => {
    const { user } = draw(<Host initial="2026-12-12T04:21" />)
    await user.click(screen.getByRole('button', { name: '空にする' }))
    const group = screen.getByRole('group', { name: '締め切り' })
    const filled = [...group.querySelectorAll('[role=spinbutton]')].filter(
      (e) => e.getAttribute('aria-valuenow') !== null,
    )
    expect(filled).toEqual([])
  })
})
