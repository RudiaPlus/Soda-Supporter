import { MessageFlags } from 'discord.js'
import { describe, expect, it } from 'vitest'
import { gallerySamples, galleryTargetProblem } from '../../scripts/gallery-samples.ts'
import { tJa } from '../../src/i18n/index.ts'
import { isWithinLimits, measureMessage } from '../../src/ui/limits.ts'

// Discord のメッセージの見本（npm run gallery で開発用のチャンネルに並べるものと同じ）
// 見た目が意図せず変わっていないかをスナップショットで確かめる。変えたときは gallery で実物も見る

const NOW = new Date('2026-11-30T00:00:00Z')
const samples = await gallerySamples(tJa, NOW)

describe('メッセージの見本', () => {
  it('種類ごとに名前が重ならない', () => {
    const names = samples.map((sample) => sample.name)
    expect(new Set(names).size).toBe(names.length)
  })

  describe.each(samples.map((sample) => [sample.name, sample] as const))('%s', (_name, sample) => {
    it('Components V2 で、Discord の上限に収まる', () => {
      expect(sample.message.flags).toContain(MessageFlags.IsComponentsV2)
      expect(isWithinLimits(measureMessage(sample.message))).toBe(true)
    })

    it('見た目が意図せず変わっていない', () => {
      expect(sample.message.components.map((component) => component.toJSON())).toMatchSnapshot()
    })
  })
})

describe('見本の送り先', () => {
  const DEV = '100000000000000001'
  it('開発用のサーバーのチャンネルにだけ送る', () => {
    expect(galleryTargetProblem({ guild_id: DEV }, DEV)).toBeUndefined()
    expect(galleryTargetProblem({ guild_id: '100000000000000002' }, DEV)).toContain('開発用')
    // DM など、サーバーの無いチャンネルにも送らない
    expect(galleryTargetProblem({}, DEV)).toBeDefined()
  })

  it('開発用のサーバーを決めていなければ送らない', () => {
    expect(galleryTargetProblem({ guild_id: DEV }, undefined)).toContain('SODA_DEV_GUILD_ID')
  })
})
