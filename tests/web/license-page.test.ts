import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { licensePage, packageFolders, readNotice } from '../../scripts/license-page.ts'
import { tJa } from '../../src/i18n/index.ts'

describe('「ライセンス」のページ', () => {
  it('読み込んだファイルから、パッケージのフォルダを重複なく取り出す', () => {
    expect(
      packageFolders([
        'C:\\soda\\src\\web\\client\\main.tsx',
        'C:\\soda\\node_modules\\react\\index.js',
        '\0/soda/node_modules/react/cjs/react.js?commonjs-module',
        '/soda/node_modules/react/index.js',
        '/soda/node_modules/@scope/a/node_modules/b/index.js',
      ]),
    ).toEqual([
      'C:/soda/node_modules/react',
      '/soda/node_modules/react',
      '/soda/node_modules/@scope/a/node_modules/b',
    ])
  })

  it('ライセンスのファイルが無いパッケージは、決めた読み取り元の文を使う', () => {
    expect(readNotice('node_modules/client-only').text).toContain('Meta Platforms')
    const drizzle = readNotice('node_modules/drizzle-orm')
    expect(drizzle.text).toMatch(/^Copyright Drizzle Team[\s\S]+Apache License/)
  })

  it('文が見つからないパッケージが増えたら、ビルドを止める', () => {
    const folder = mkdtempSync(join(tmpdir(), 'soda-license-'))
    writeFileSync(join(folder, 'package.json'), '{"name":"unknown","license":"MIT"}')
    expect(() => readNotice(folder)).toThrow(/unknown のライセンス/)
  })

  it('名前の順に並べ、メールアドレスの < > を文字のまま出す', () => {
    const page = licensePage(
      tJa,
      'MIT',
      [
        { name: 'b', license: 'MIT', text: 'B <b@example.com>' },
        { name: 'a', license: 'ISC', text: 'A' },
        { name: 'a', license: 'ISC', text: 'A' },
      ],
      ['assets/index.css'],
    )
    expect(page).toContain('B &lt;b@example.com&gt;')
    expect(page.match(/<summary>a</g)).toHaveLength(1)
    expect(page.indexOf('<summary>a<')).toBeLessThan(page.indexOf('<summary>b<'))
    expect(page).toContain('href="/assets/index.css"')
  })

  it('このページからもアプリとしてインストールできるよう、画面と同じアイコンとマニフェストを指定する', () => {
    const links = (html: string) =>
      html.match(/<link rel="(?:icon|apple-touch-icon|manifest)"[^>]*>/g)
    const app = links(readFileSync('src/web/client/index.html', 'utf8'))
    expect(app).toHaveLength(3)
    expect(links(licensePage(tJa, 'MIT', [], []))).toEqual(app)
  })
})
