import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { openDatabase } from '../src/db/client.ts'
import { createWebApp } from '../src/web/app.ts'
import { startWebServer, WEB_DIST, withStaticFiles } from '../src/web/server.ts'
import { createDemo } from './demo/world.ts'

// Web ダッシュボードを、Discord につながずにデモのデータ（scripts/demo/world.ts）で開く
// 画面の見た目や使い勝手を確かめるためのもの。Bot は起動せず、DB もメモリ上だけに作る
// ログインは「デモの利用者として即ログイン」になるので、手元（127.0.0.1）でだけ待ち受ける
//
//   npm run web:build && npm run web:preview

const HOST = '127.0.0.1'
const PORT = Number(process.env.SODA_PREVIEW_PORT ?? 4173)
const BASE_URL = `http://${HOST}:${PORT}`

// 権限ごとの見え方を確かめるため、ログインする人を変えられる。SODA_PREVIEW_AS=leader（または --as=leader）
const as =
  process.env.SODA_PREVIEW_AS ??
  process.argv.find((arg) => arg.startsWith('--as='))?.slice('--as='.length)

// 動きのテストは、自分でビルドした画面を別の場所から出す（tests/motion/demo.ts）
const DIST = process.env.SODA_PREVIEW_DIST ?? WEB_DIST
if (!existsSync(join(DIST, 'index.html'))) {
  console.error('[preview] 画面がビルドされていません。先に npm run web:build を実行してください')
  process.exit(1)
}

const count = (value: string | undefined) => (value === undefined ? undefined : Number(value))

const demo = await createDemo(await openDatabase({ url: ':memory:' }), {
  baseUrl: BASE_URL,
  as: (['leader', 'member'] as const).find((role) => role === as) ?? 'admin',
  log: (text) => console.log(`[preview] ${text}`),
  teams: count(process.env.SODA_PREVIEW_TEAMS),
  tasks: count(process.env.SODA_PREVIEW_TASKS),
  reminders: count(process.env.SODA_PREVIEW_REMINDERS),
  few: Boolean(process.env.SODA_PREVIEW_FEW),
})
setInterval(() => void demo.tick(), 15_000)

const app = withStaticFiles(
  createWebApp({
    ...demo.deps,
    // 開いてもページは無い。リンクの見え方を確かめるための仮の場所
    guideUrl: 'https://example.com/guides',
    policyUrl: 'https://example.com/policies',
  }),
  DIST,
)
startWebServer(app, PORT, HOST)
console.log(
  `[preview] ${BASE_URL} で開きました。${BASE_URL}/auth/login を開くとデモの利用者でログインします`,
)
