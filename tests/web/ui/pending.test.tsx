// @vitest-environment jsdom
import { act, fireEvent, renderHook, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import '../../../src/web/client/i18n.ts'
import {
  type Draggable,
  DropCue,
  startDrag,
  useDragAssign,
  zoneClass,
} from '../../../src/web/client/drag-assign.tsx'
import { usePending } from '../../../src/web/client/use-pending.ts'
import { draw } from './render.tsx'

/** 好きなときに終わらせられる送信 */
function sending() {
  let finish: (ok: boolean) => void = () => {}
  let fail: (error: Error) => void = () => {}
  const run = vi.fn(
    () =>
      new Promise<boolean>((resolve, reject) => {
        finish = resolve
        fail = reject
      }),
  )
  return { run, finish: (ok: boolean) => finish(ok), fail: () => fail(new Error('失敗')) }
}

describe('返事を待たずに映す変更', () => {
  it('すぐに持ち、前の返事が来てから次を送り、終わったら外す', async () => {
    const { result } = renderHook(() => usePending<string>())
    const first = sending()
    const second = sending()
    await act(async () => {
      void result.current.send('1つ目', first.run)
      void result.current.send('2つ目', second.run)
    })
    expect(result.current.pending).toEqual(['1つ目', '2つ目'])
    expect(second.run).not.toHaveBeenCalled()
    await act(async () => first.finish(true))
    expect(result.current.pending).toEqual(['2つ目'])
    expect(second.run).toHaveBeenCalledOnce()
    await act(async () => second.finish(false))
    expect(result.current.pending).toEqual([])
  })

  it('途中で壊れても、次は送れる', async () => {
    const { result } = renderHook(() => usePending<string>())
    const first = sending()
    const second = sending()
    await act(async () => {
      result.current.send('1つ目', first.run).catch(() => {})
      void result.current.send('2つ目', second.run)
    })
    await act(async () => first.fail())
    expect(second.run).toHaveBeenCalledOnce()
    expect(result.current.pending).toEqual(['2つ目'])
  })
})

const ITEM: Draggable = { key: '1', from: 'はると' }
function Zones({ onMove }: { onMove: (zone: string) => void }) {
  const assign = useDragAssign<Draggable>({
    accepts: () => true,
    onMove: (_, zone) => onMove(zone),
  })
  return (
    <>
      <button
        type="button"
        draggable
        onDragStart={(e) => startDrag(e, '敵の動き', () => assign.dragStart(ITEM))}
        onDragEnd={assign.dragEnd}
      >
        敵の動き
      </button>
      <ul>
        {['はると', 'ゆい'].map((zone) => (
          <li
            key={zone}
            aria-label={zone}
            className={zoneClass('zone', assign, zone)}
            {...assign.zone(zone)}
          >
            <DropCue assign={assign} zone={zone} label={`${zone} さんの担当にする`} />
          </li>
        ))}
      </ul>
    </>
  )
}

describe('ドラッグの入れる先', () => {
  it('入れられる先にだけ案内を出し、上に来たら放すとどうなるかに変わる', () => {
    const onMove = vi.fn()
    draw(<Zones onMove={onMove} />)
    const dataTransfer = {
      setDragImage: () => {},
      setData: vi.fn(),
      effectAllowed: '',
      dropEffect: '',
    }
    const zone = screen.getByRole('listitem', { name: 'ゆい' })
    expect(screen.queryByText('ここにドロップ')).toBeNull()
    fireEvent.dragStart(screen.getByRole('button'), { dataTransfer })
    // いまの担当には出さない
    expect(screen.getAllByText('ここにドロップ')).toHaveLength(1)
    fireEvent.dragOver(zone, { dataTransfer })
    expect(zone.textContent).toBe('ゆい さんの担当にする')
    fireEvent.drop(zone, { dataTransfer })
    expect(onMove).toHaveBeenCalledWith('ゆい')
    // 入った先に印が付き、案内は消える
    expect(zone.className).toBe('zone landed')
    expect(zone.textContent).toBe('')
  })
})
