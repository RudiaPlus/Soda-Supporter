import { existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import type { WebApp } from './app.ts'

// 画面（ビルド済みの React）を配信し、HTTP サーバーを立てる

// npm run web:build の出力先
export const WEB_DIST = fileURLToPath(new URL('../../dist/web', import.meta.url))

// 画面ではなくサーバーが答える道。ここに無いものは画面の index.html を返す（画面側で表示を切り替えるため）
const SERVER_PATHS = /^\/(api|auth|ics|healthz)(\/|$)/

export function withStaticFiles(app: WebApp, root: string = WEB_DIST) {
  // serveStatic は起動したフォルダからの相対パスで探すので、どこから起動しても同じ場所を指すよう変換する
  const relativeRoot = relative(process.cwd(), root).replaceAll('\\', '/') || '.'
  const index = join(root, 'index.html')
  // ブラウザに覚えさせる長さ。assets/ は中身が変わると名前も変わるのでずっと覚えてよい
  // 画面の index.html は毎回確かめさせる。覚えたままだと、更新したあとも古い画面が出続けるため
  // （serveStatic の onFound は返事を作ったあとに呼ばれ、そこで足した見出しが返事に載らないので、ここで足す）
  app.use('/*', async (c, next) => {
    await next()
    if (SERVER_PATHS.test(c.req.path) || !c.res.ok) return
    c.res.headers.set(
      'Cache-Control',
      c.req.path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    )
  })
  app.use('/*', serveStatic({ root: relativeRoot }))
  app.get('*', async (c, next) => {
    if (SERVER_PATHS.test(c.req.path)) return next()
    if (!existsSync(index)) {
      return c.text('画面がまだビルドされていません。npm run web:build を実行してください。', 503)
    }
    return serveStatic({ path: `${relativeRoot}/index.html` })(c, next)
  })
  return app
}

/** 戻り値の関数を呼ぶと止まる */
export function startWebServer(app: WebApp, port: number, hostname?: string) {
  const server = serve({ fetch: app.fetch, port, ...(hostname ? { hostname } : {}) })
  return () => new Promise<void>((resolve) => server.close(() => resolve()))
}
