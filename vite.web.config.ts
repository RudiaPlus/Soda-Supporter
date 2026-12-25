import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { defineConfig, type Plugin } from 'vite'
import { licensePagePlugin } from './scripts/license-page.ts'

// Web ダッシュボードの画面のビルド設定。出力は dist/web で、Bot と同じサーバー（src/web/server.ts）が配信する
// React の JSX は Vite に入っている esbuild で変換する。@vitejs/plugin-react の新しい版は Vite 8 と Node 20.19 以上が要るため

const LOGO = fileURLToPath(new URL('./src/web/client/public/logo.svg', import.meta.url))

// 端末が角を切り抜く画像は、地を塗ってロゴを小さくする
// Android はどの形に切るか分からないので、必ず残る中央の円（直径の8割）にしっぽまで収める。iPhone は角だけなので大きめでよい
const ICONS = [
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
  { file: 'maskable-512.png', size: 512, logo: 0.68 },
  { file: 'apple-touch-icon.png', size: 180, logo: 0.78 },
]
// styles.css の --soda-wash。画像は CSS を読めないので値を書く
const GROUND = '#e6f6fb'

/** ホーム画面に追加したときの画像。ロゴを変えたときに古い画像が残らないよう、ビルドのたびに作る */
function homeIcons(): Plugin {
  return {
    name: 'soda-home-icons',
    apply: 'build',
    async generateBundle() {
      const svg = await readFile(LOGO)
      for (const { file, size, logo = 1 } of ICONS) {
        const inner = Math.round(size * logo)
        // SVG は 64px なので、拡大してぼけないよう、使う大きさで描かせる
        const image = await sharp(svg, { density: (72 * inner) / 64 })
          .resize(inner, inner)
          .toBuffer()
        const before = Math.floor((size - inner) / 2)
        const after = size - inner - before
        const background = logo === 1 ? '#00000000' : GROUND
        const source = await sharp(image)
          .extend({ top: before, left: before, bottom: after, right: after, background })
          .flatten(logo === 1 ? false : { background })
          .png()
          .toBuffer()
        this.emitFile({ type: 'asset', fileName: `icons/${file}`, source })
      }
    },
  }
}

export default defineConfig({
  root: fileURLToPath(new URL('./src/web/client', import.meta.url)),
  build: {
    outDir: fileURLToPath(new URL('./dist/web', import.meta.url)),
    emptyOutDir: true,
  },
  esbuild: { jsx: 'automatic' },
  plugins: [homeIcons(), licensePagePlugin()],
})
