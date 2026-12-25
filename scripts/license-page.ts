import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { REPOSITORY_URL } from '../src/config/project.ts'
import { type T, tJa } from '../src/i18n/index.ts'

// 「ライセンス」のページ（licenses.html）を、画面のビルドのときに作る
// 画面のファイルにはライブラリのコードとフォントが入っていて、配るには著作権とライセンスの文が要るため
// 一覧を手で書くと漏れるので、実際に読み込まれたものから集める

const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const LICENSE_PAGE = 'licenses.html'

export type Notice = { name: string; license: string; text: string }

// パッケージにライセンスのファイルが入っていないもの。同じ文が入っている別のパッケージから読む
const MISSING: Record<string, { from: string; holder?: string }> = {
  // React と同じリポジトリのもの
  'client-only': { from: 'react' },
  // Apache-2.0 の全文
  'drizzle-orm': { from: 'typescript', holder: 'Copyright Drizzle Team' },
}

const LICENSE_FILE = /^(licen[cs]e|copying|notice)/i

const licenseText = (folder: string) =>
  readdirSync(folder)
    .filter((name) => LICENSE_FILE.test(name))
    .sort()
    .map((name) => readFileSync(join(folder, name), 'utf8'))
    // 1行目の字下げは中央ぞろえのためのものなので、空の行だけを取る
    .map((text) => text.replace(/^(\s*\n)+/, '').trimEnd())
    .join('\n\n')

/** パッケージのフォルダから、名前とライセンスの文を読む。文が見つからなければビルドを止める */
export function readNotice(folder: string): Notice {
  const { name, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as {
    name: string
    license?: string
  }
  const missing = MISSING[name]
  const text =
    licenseText(folder) ||
    (missing &&
      [missing.holder, licenseText(join(ROOT, 'node_modules', missing.from))]
        .filter(Boolean)
        .join('\n\n'))
  if (!text || !license) {
    throw new Error(
      `${name} のライセンスの文が見つかりません。scripts/license-page.ts の MISSING に、文の読み取り元を書いてください`,
    )
  }
  return { name, license, text }
}

/** 読み込まれたファイルの場所から、パッケージのフォルダを重複なく取り出す */
export function packageFolders(ids: Iterable<string>): string[] {
  const folders = new Set<string>()
  for (const id of ids) {
    // 先頭の \0 は、Vite が作った仮のファイルの印
    const path = id.replaceAll('\\', '/').replace(/^\0/, '')
    const folder = /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(path)?.[0]
    if (folder) folders.add(folder)
  }
  return [...folders]
}

const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

const entry = ({ name, license, text }: Omit<Notice, 'license'> & { license?: string }) =>
  `<details><summary>${escapeHtml(name)}${license ? `<span class="note">${escapeHtml(license)}</span>` : ''}</summary><pre>${escapeHtml(text)}</pre></details>`

export function licensePage(t: T, soda: string, notices: Notice[], styles: string[]): string {
  // 同じパッケージの別の版が入っていても、文が同じなら1つにする
  const unique = new Map(notices.map((notice) => [`${notice.name}\n${notice.text}`, notice]))
  const sorted = [...unique.values()].sort((a, b) => (a.name < b.name ? -1 : 1))
  return `<!doctype html>
<html lang="ja">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light dark" />
    <meta name="theme-color" content="#ffffff" />
    <title>${escapeHtml(t('web:credit.pageTitle'))}</title>
    <link rel="icon" type="image/svg+xml" href="/logo.svg" />
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <script src="/theme.js"></script>
${styles.map((file) => `    <link rel="stylesheet" href="/${file}" />`).join('\n')}
  </head>
  <body>
    <header class="header">
      <a class="brand" href="/"><img class="soda-mark" src="/logo.svg" width="28" height="28" alt="" />${escapeHtml(t('web:brand'))}</a>
    </header>
    <main class="main licenses">
      <h1>${escapeHtml(t('web:credit.licenses'))}</h1>
      <section>
        <h2>${escapeHtml(t('web:brand'))}</h2>
        <p>${escapeHtml(t('web:credit.copyright'))}</p>
        <p>${escapeHtml(t('web:credit.soda'))} <a href="${REPOSITORY_URL}" target="_blank" rel="noreferrer noopener">GitHub</a></p>
        ${entry({ name: 'MIT License', text: soda })}
      </section>
      <section>
        <h2>${escapeHtml(t('web:credit.used'))}</h2>
        ${sorted.map(entry).join('\n        ')}
      </section>
    </main>
  </body>
</html>
`
}

export function licensePagePlugin(): Plugin {
  return {
    name: 'soda-license-page',
    apply: 'build',
    generateBundle: {
      // 画面の CSS を読み込むので、CSS のファイル名が決まったあとに動かす
      order: 'post',
      handler(_options, bundle) {
        this.emitFile({
          type: 'asset',
          fileName: LICENSE_PAGE,
          source: licensePage(
            tJa,
            readFileSync(join(ROOT, 'LICENSE'), 'utf8').trim(),
            packageFolders(this.getModuleIds()).map(readNotice),
            Object.keys(bundle).filter((file) => file.endsWith('.css')),
          ),
        })
      },
    },
  }
}
