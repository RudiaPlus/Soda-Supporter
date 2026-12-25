import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

// 動きのテストと録画で使うデモ（scripts/preview-web.ts）を、そのあいだだけ立てる

// 開発中の自動ビルド（npm run web:watch）が dist/web を作り直しても、測っている画面が途中で消えないよう分ける
// import.meta.dirname は、対応している Node.js 20.10 にまだ無い
const DIST = fileURLToPath(new URL('../../dist/web-motion', import.meta.url))

export const demoUrl = () => `http://127.0.0.1:${process.env.SODA_PREVIEW_PORT}`

/** 空いているポート。手元で開いているデモにつながって、古い画面を測ってしまわないように */
const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => resolve(typeof address === 'object' && address ? address.port : 0))
    })
  })

/** いまのコードで画面をビルドする */
export async function buildWeb(): Promise<void> {
  // vitest は NODE_ENV を test にする。そのままだと React の開発用の重いビルドになり、測る速さが変わる
  const before = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  await build({ configFile: 'vite.web.config.ts', logLevel: 'error', build: { outDir: DIST } })
  process.env.NODE_ENV = before
}

/** ビルドした画面でデモを立てる。返すのは止める関数 */
export async function startDemo(): Promise<() => void> {
  process.env.SODA_PREVIEW_PORT = String(await freePort())
  const demo = spawn(process.execPath, ['--import', 'tsx', 'scripts/preview-web.ts'], {
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, SODA_PREVIEW_DIST: DIST },
  })
  for (let i = 0; i < 200 && demo.exitCode === null; i += 1) {
    try {
      await fetch(demoUrl())
      return () => void demo.kill()
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  demo.kill()
  throw new Error('デモが始まりませんでした')
}
