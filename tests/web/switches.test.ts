import { describe, expect, it } from 'vitest'
import type { SettingsResponse } from '../../src/web/api-types.ts'
import { differsFromDefault, toggledOverride, withOverride } from '../../src/web/client/switches.ts'

describe('differsFromDefault', () => {
  it('上書きが無ければ印は付けない', () => {
    expect(differsFromDefault(undefined, true)).toBe(false)
    expect(differsFromDefault(undefined, false)).toBe(false)
  })

  it('上書きがあっても、既定値をあとから切り替えて同じ値になったら印は付けない', () => {
    expect(differsFromDefault(false, false)).toBe(false)
    expect(differsFromDefault(true, true)).toBe(false)
  })

  it('既定値と値が違うときだけ印を付ける', () => {
    expect(differsFromDefault(false, true)).toBe(true)
    expect(differsFromDefault(true, false)).toBe(true)
  })
})

describe('toggledOverride', () => {
  it('既定値のままのスイッチを押すと、既定値と逆の値を書く', () => {
    expect(toggledOverride(undefined, true)).toBe(false)
    expect(toggledOverride(undefined, false)).toBe(true)
  })

  it('もう一度押して既定値と同じに戻ったら、上書きを消す', () => {
    expect(toggledOverride(false, true)).toBeNull()
    expect(toggledOverride(true, false)).toBeNull()
  })
})

describe('withOverride', () => {
  const data = {
    features: [],
    guild: { canEdit: true, overrides: {} },
    channels: [{ id: 'c2', name: 'b', canEdit: true, overrides: {}, effective: {} }],
    categories: [
      {
        id: 'cat',
        name: '開発',
        canEdit: true,
        overrides: { polls: false },
        channels: [{ id: 'c1', name: 'a', canEdit: true, overrides: {}, effective: {} }],
      },
    ],
  } as unknown as SettingsResponse

  it('指定した範囲だけを書き換え、元のデータは変えない', () => {
    const next = withOverride(data, 'channel', 'c1', 'polls', true)
    expect(next.categories[0]?.channels[0]?.overrides).toEqual({ polls: true })
    expect(next.channels[0]?.overrides).toEqual({})
    expect(data.categories[0]?.channels[0]?.overrides).toEqual({})
  })

  it('null なら上書きを消す', () => {
    expect(withOverride(data, 'category', 'cat', 'polls', null).categories[0]?.overrides).toEqual(
      {},
    )
  })
})
