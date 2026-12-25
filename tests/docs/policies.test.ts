import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

// 作者が動かしているソーダの規約とポリシー（docs/hosted/）は、ひな形を埋めたもの
// 保存するものを足したとき、ひな形だけ直して、使う人が読むほうが古いまま残るのを防ぐ

const read = (path: string) =>
  readFileSync(join(import.meta.dirname, '../../docs', path), 'utf8').replaceAll('\r\n', '\n')

/** 見出しから次の見出しまで */
const section = (text: string, title: string) => {
  const part = text.split(/^## /m).find((body) => body.startsWith(`${title}\n`))
  if (!part) throw new Error(`「${title}」がありません`)
  return part.replaceAll(/[ -]+/g, ' ')
}

it('「保存するもの」は、ひな形と同じ', () => {
  expect(section(read('hosted/privacy.md'), '保存するもの')).toBe(
    section(read('privacy.md'), '保存するもの'),
  )
})

it('埋め忘れた所が無い', () => {
  for (const file of ['hosted/privacy.md', 'hosted/terms.md']) {
    expect(read(file)).not.toMatch(/〔|ひな形/)
  }
})
