import { fileURLToPath } from 'node:url'
import { defineConfig, mergeConfig } from 'vite'
import { REPOSITORY_URL } from './src/config/project.ts'
import web from './vite.web.config.ts'

// 公開するデモのサイトのビルド設定。出力は dist/demo で、ファイルを置くだけの場所で配信できる
// 画面に加えて、サーバーと DB もブラウザの中で動かす（scripts/demo/browser/）

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const shim = (name: string) => file(`./scripts/demo/browser/shims/${name}.ts`)

export default mergeConfig(
  web,
  defineConfig({
    build: { outDir: file('./dist/demo'), target: 'es2022' },
    preview: { host: '127.0.0.1', port: 4174, strictPort: true },
    define: {
      'process.versions.node': JSON.stringify(process.versions.node),
      'import.meta.env.SODA_GUIDE_URL': JSON.stringify(
        process.env.SODA_GUIDE_URL || `${REPOSITORY_URL}/blob/main/docs/guides`,
      ),
    },
    resolve: {
      alias: [
        { find: /^discord\.js$/, replacement: shim('discord') },
        { find: /^node:crypto$/, replacement: shim('crypto') },
        { find: /^@libsql\/client$/, replacement: shim('libsql') },
      ],
    },
    plugins: [
      {
        name: 'soda-demo-entry',
        transformIndexHtml: {
          order: 'pre',
          handler: (html) =>
            html
              .replace('<html lang="ja">', '<html lang="ja" data-demo>')
              .replace(
                '<script type="module"',
                '<script type="module" src="../../../scripts/demo/browser/main.ts"></script>\n    $&',
              ),
        },
      },
    ],
  }),
)
