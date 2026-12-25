import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GUIDE_PAGES, type GuidePage } from '../../src/core/guide.ts'
import { resources } from '../../src/i18n/locales/index.ts'

// 使い方のガイド（docs/guides/）の太字・コマンド・引用が、画面の文字と同じかを確かめる
// 画面の言葉を直したときに、ガイドだけ古い言葉のまま残るため

const DIR = join(import.meta.dirname, '../../docs/guides')
const guides = readdirSync(DIR)
  .filter((name) => name.endsWith('.md'))
  .map((name) => [name, readFileSync(join(DIR, name), 'utf8')] as const)

/** 画面の文字ではない太字。理由を書く */
const NOT_ON_SCREEN: Record<string, string> = {
  イベントも使う: 'README と起動のログに出る、招待 URL の名前',
}

function flatten(value: unknown): string[] {
  return typeof value === 'string' ? [value] : Object.values(value as object).flatMap(flatten)
}
const texts = flatten(resources.ja)
// 差し込みと、あとに続く件数は、ガイドには書かない
const labels = new Set(texts.flatMap((text) => [text, text.replace(/\s*\{\{.*$/, '')]))
const commandNames = new Set(texts)

/** 画面の文字として書いた太字。文（。で終わる）と、見出しの代わり（: で終わる）は除く */
const boldOf = (text: string) =>
  [...text.matchAll(/\*\*(.+?)\*\*/g)]
    .map((match) => match[1] as string)
    .filter((label) => !/[。:]$/.test(label) && !label.includes('、'))

/** コードの形で書いたコマンド。`/プロジェクト 作成` のように、名前と中の操作 */
const commandsOf = (text: string) =>
  [...text.matchAll(/`\/([^`]+)`/g)].flatMap((match) => (match[1] as string).split(' '))

/** 「症状」の列に引用した、画面に出る文 */
const quotesOf = (text: string) =>
  [...text.matchAll(/「(.+?。)」と表示される/g)].map((match) =>
    (match[1] as string).replace(/^.*と表示される.*「/, ''),
  )

it('太字・コマンド・引用を読めている', () => {
  const all = guides.map(([, text]) => text).join('\n')
  expect(boldOf(all).length).toBeGreaterThan(40)
  expect(commandsOf(all).length).toBeGreaterThan(10)
  expect(quotesOf(all).length).toBeGreaterThanOrEqual(3)
  expect(boldOf('**戻す** を押します。**準備します。**')).toEqual(['戻す'])
})

it('画面からリンクするガイドが実際にあり、リンクの名前が見出しと同じ', () => {
  for (const [page, file] of Object.entries(GUIDE_PAGES)) {
    const text = guides.find(([name]) => name === file)?.[1]
    expect(text?.split(/\r?\n/)[0]).toBe(`# ${resources.ja.help.guide.pages[page as GuidePage]}`)
  }
})

it.each(guides)('%s: 注意書きは、行の先頭から書く', (_name, text) => {
  // 箇条書きの中に書くと、GitHub が枠にせず、[!NOTE] の文字のまま表示する
  const alerts = text.split(/\r?\n/).filter((line) => line.includes('[!'))
  for (const line of alerts) {
    if (line.includes('](')) continue
    expect(line).toMatch(/^> \[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/)
  }
})

it('画像は、ガイドで使っているものだけがあり、足りないものも無い', () => {
  const used = guides.flatMap(([, text]) =>
    [...text.matchAll(/images\/[\w/-]+\.png/g)].map((match) => match[0]),
  )
  const found = readdirSync(join(DIR, 'images'), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.png'))
    .map((name) => `images/${name.replaceAll('\\', '/')}`)
  expect(used.sort()).toEqual(found.sort())
})

it('README のコマンドも、登録している名前と同じ', () => {
  const readme = readFileSync(join(import.meta.dirname, '../../README.md'), 'utf8')
  expect(commandsOf(readme).filter((word) => word !== 'soda' && !commandNames.has(word))).toEqual(
    [],
  )
})

describe.each(guides)('%s', (_name, text) => {
  it('太字は、画面にある文字と同じ', () => {
    expect(boldOf(text).filter((label) => !labels.has(label) && !(label in NOT_ON_SCREEN))).toEqual(
      [],
    )
  })

  it('コマンドは、登録している名前と同じ', () => {
    expect(commandsOf(text).filter((word) => word !== 'soda' && !commandNames.has(word))).toEqual(
      [],
    )
  })

  it('引用した文は、画面に出る文と同じ', () => {
    expect(quotesOf(text).filter((quote) => !texts.some((t) => t.includes(quote)))).toEqual([])
  })
})
