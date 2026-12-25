import { describe, expect, it } from 'vitest'
import {
  DESCRIPTION_MAX,
  descriptionExcerpt,
  descriptionParts,
  parseDescription,
} from '../../src/core/description.ts'

describe('説明の入力', () => {
  it('空は説明なし。改行は残し、書き方をそろえる', () => {
    expect(parseDescription(null)).toBeNull()
    expect(parseDescription(' \r\n ')).toBeNull()
    expect(parseDescription(' 実行ファイル\r\n操作説明 ')).toBe('実行ファイル\n操作説明')
  })

  it('上限ちょうどは通り、1文字超えると断る', () => {
    expect(parseDescription('あ'.repeat(DESCRIPTION_MAX))).toHaveLength(DESCRIPTION_MAX)
    expect(parseDescription('あ'.repeat(DESCRIPTION_MAX + 1))).toBeUndefined()
    expect(parseDescription(3)).toBeUndefined()
  })
})

describe('リンクにするもの', () => {
  const links = (text: string) => descriptionParts(text).flatMap((part) => part.href ?? [])

  it('https だけ。つなげると元の文に戻る', () => {
    const text =
      '手順は https://example.com/a_b を見る。http://example.com と javascript:alert(1) は字のまま'
    expect(links(text)).toEqual(['https://example.com/a_b'])
    expect(
      descriptionParts(text)
        .map((part) => part.text)
        .join(''),
    ).toBe(text)
  })

  it('すぐ後ろの記号は含めない。対になった括弧は URL の一部', () => {
    expect(links('（https://example.com/a）')).toEqual(['https://example.com/a'])
    expect(links('(https://example.com/a).')).toEqual(['https://example.com/a'])
    expect(links('https://example.com/Soda_(drink)')).toEqual(['https://example.com/Soda_(drink)'])
  })
})

describe('ボードに出す短い形', () => {
  it('収まればそのまま、長ければ切る。改行は空白にする', () => {
    expect(descriptionExcerpt('実行ファイル\n操作説明', 20)).toBe('実行ファイル 操作説明')
    expect(descriptionExcerpt('あいうえお', 3)).toBe('あいう…')
    expect(descriptionExcerpt('🫧🫧🫧', 2)).toBe('🫧🫧…')
  })

  it('URL の途中では切らない', () => {
    expect(descriptionExcerpt('見本 https://example.com/long', 10)).toBe('見本…')
    expect(descriptionExcerpt('https://example.com/long 見本', 10)).toBe('https://example.com/long')
  })
})
