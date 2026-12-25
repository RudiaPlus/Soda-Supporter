import { describe, expect, it } from 'vitest'
import { DEFAULT_LOCALE, resources, SUPPORTED_LOCALES } from '../../src/i18n/locales/index.ts'

// 翻訳ファイルの形がそろっているかを確かめる。いまは日本語だけだが、言語を足したときに
// 抜けたキー・違う差し込み・台詞の候補数の違いを、翻訳した人がすぐ気づけるようにする

type Tree = { [key: string]: Tree | string | readonly string[] }

function leaves(tree: Tree, prefix = ''): Map<string, string | readonly string[]> {
  const result = new Map<string, string | readonly string[]>()
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string' || Array.isArray(value)) result.set(path, value)
    else for (const [k, v] of leaves(value as Tree, path)) result.set(k, v)
  }
  return result
}

const placeholders = (text: string) => [...text.matchAll(/\{\{\s*(\w+)/g)].map((m) => m[1]).sort()
const allText = (value: string | readonly string[]) => (typeof value === 'string' ? [value] : value)

const source = leaves(resources[DEFAULT_LOCALE] as unknown as Tree)

describe('翻訳ファイル', () => {
  it('元の言語に空の文が無い', () => {
    for (const [key, value] of source) {
      for (const text of allText(value)) expect(text, key).not.toBe('')
    }
  })

  describe.each(SUPPORTED_LOCALES.filter((locale) => locale !== DEFAULT_LOCALE))('%s', (locale) => {
    const target = leaves(resources[locale] as unknown as Tree)

    it('キーが元の言語とそろっている', () => {
      expect([...target.keys()].sort()).toEqual([...source.keys()].sort())
    })

    it('差し込み（{{name}}）が元の言語と同じ', () => {
      for (const [key, value] of source) {
        const translated = target.get(key)
        if (translated === undefined) continue
        expect(allText(translated).map(placeholders), key).toEqual(allText(value).map(placeholders))
      }
    })

    it('台詞の候補の数が元の言語と同じ', () => {
      for (const [key, value] of source) {
        const translated = target.get(key)
        if (!Array.isArray(value) || translated === undefined) continue
        expect(allText(translated).length, key).toBe(value.length)
      }
    })
  })
})
