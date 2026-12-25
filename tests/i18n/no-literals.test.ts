import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// 画面の文字をコードに直接書いていないかを確かめる。翻訳ファイル（src/i18n/locales）に書けば、
// 他の言語を足すときにコードを触らずに済む。コメントは日本語で書くので、コメントを除いてから探す

const ROOT = join(import.meta.dirname, '../..')
const SRC = join(ROOT, 'src')

/**
 * 直書きを許しているファイルと理由。翻訳ファイルに移したら消す
 * 移し終えたのに残っていると、下のテストが知らせる
 */
const OPERATOR = '運用する人向けのログ・設定の誤り・起きないはずのエラー。画面には出さない'
const PARSING = '利用者が書いた日本語を読み取るための言葉'

const ALLOWED: Record<string, string> = {
  'src/config/env.ts': OPERATOR,
  'src/config/invite.ts': OPERATOR,
  'src/index.ts': OPERATOR,
  'src/web/server.ts': OPERATOR,
  'src/web/start.ts': OPERATOR,
  'src/core/polls.ts': PARSING,
  'src/core/when.ts': PARSING,
}

// ひらがな・カタカナ・漢字・全角の記号
const JAPANESE = /[぀-ヿ㐀-鿿！-｠]/

/** コメントを消す。文字列やテンプレートの中の // は消さない */
function stripComments(code: string): string {
  let out = ''
  let i = 0
  let quote: string | null = null
  while (i < code.length) {
    const c = code[i]
    const next = code[i + 1]
    if (quote) {
      out += c
      if (c === '\\') {
        out += next ?? ''
        i += 2
        continue
      }
      if (c === quote) quote = null
      i++
      continue
    }
    if (c === '/' && next === '/') {
      while (i < code.length && code[i] !== '\n') i++
      continue
    }
    if (c === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2)
      i = end === -1 ? code.length : end + 2
      continue
    }
    if (c === '"' || c === "'" || c === '`') quote = c
    out += c
    i++
  }
  return out
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory())
      return entry.name === 'locales' || entry.name === 'migrations' ? [] : sourceFiles(path)
    return /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : []
  })
}

// 例外とログの行は画面に出さないので数えない（運用する人が読む）
const OPERATOR_LINE = /new \w*Error\(|console\.\w+\(/

function screenText(code: string): string {
  return stripComments(code)
    .split('\n')
    .filter((line) => !OPERATOR_LINE.test(line))
    .join('\n')
}

function filesWithLiterals(): string[] {
  return sourceFiles(SRC)
    .filter((path) => JAPANESE.test(screenText(readFileSync(path, 'utf8'))))
    .map((path) => relative(ROOT, path).replaceAll('\\', '/'))
    .sort()
}

describe('画面の文字の直書き', () => {
  const found = filesWithLiterals()

  it('翻訳ファイル以外に日本語の文字列が無い（許したファイルを除く）', () => {
    expect(found.filter((path) => !(path in ALLOWED))).toEqual([])
  })

  it('移し終えたファイルが許可の一覧に残っていない', () => {
    expect(Object.keys(ALLOWED).filter((path) => !found.includes(path))).toEqual([])
  })
})

describe('stripComments', () => {
  it('行コメントとブロックコメントを消し、文字列の中は残す', () => {
    expect(stripComments("const a = 'x // y' // コメント\n/* ブロック */const b = `z`")).toBe(
      "const a = 'x // y' \nconst b = `z`",
    )
  })
})
