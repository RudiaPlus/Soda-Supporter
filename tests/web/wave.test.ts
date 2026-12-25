import { describe, expect, it } from 'vitest'
import { waveBody, waveLine } from '../../src/web/client/wave.ts'

/** 線がどこまで右に届くか。「t」1つで波の半分だけ進む */
const reach = (path: string, length: number) =>
  ((path.match(/ t/g)?.length ?? 0) + 1) * (length / 2)

describe('waveLine（水面の線）', () => {
  it('波1つぶん左へ動かしても、絵の右端まで届く', () => {
    for (const length of [25, 38, 44, 62]) {
      const line = waveLine({ length, height: 2 }, 44)
      expect(reach(line, length) - length).toBeGreaterThanOrEqual(44)
    }
  })

  it('高さを0にすると平らになる', () => {
    expect(waveLine({ length: 40, height: 0 }, 40)).toMatch(/^M0 0 q10 0 20 0( t20 0)+$/)
  })
})

describe('waveBody（水の塗り）', () => {
  it('水面の線から底までを閉じる', () => {
    const wave = { length: 40, height: 2 }
    expect(waveBody(wave, 44, 60)).toBe(`${waveLine(wave, 44)} V60 H0 Z`)
  })
})
