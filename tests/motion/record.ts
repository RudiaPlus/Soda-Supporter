import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { ACTIONS, type Action, viewportOf } from './actions.ts'
import { buildWeb, startDemo } from './demo.ts'
import { openBrowser, openDemo } from './page.ts'

// 画面の動きを GIF に録る。動きを変える前と後で録って見比べ、PR に付ける
//
//   npm run record -- complete          data/motion/complete.gif に保存する
//   npm run record -- complete before   complete-before.gif にする
//
// Playwright の録画は専用の ffmpeg のダウンロードが要るので、画面の写しを受け取って sharp でつなぐ

const OUT = 'data/motion'
// 動き終わりが分かるよう、最後のコマを長めに残す
const LAST_MS = 1200

const [name = '', suffix] = process.argv.slice(2)
const action = Object.entries<Action>(ACTIONS).find(([key]) => key === name)?.[1]
if (!action) {
  console.error(`操作の名前を付けてください: ${Object.keys(ACTIONS).join(' / ')}`)
  process.exit(1)
}

await buildWeb()
const stop = await startDemo()
const browser = await openBrowser()
try {
  const { page } = await openDemo(browser, action.search, viewportOf(action))
  await action.prepare?.(page)
  // 変化が無いあいだは写しが来ないので、始まりのコマを先に撮っておく
  const frames = [{ at: Date.now() / 1000, image: await page.screenshot({ type: 'png' }) }]
  const session = await page.context().newCDPSession(page)
  session.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    frames.push({
      at: metadata.timestamp ?? Date.now() / 1000,
      image: Buffer.from(data, 'base64'),
    })
    void session.send('Page.screencastFrameAck', { sessionId })
  })
  await session.send('Page.startScreencast', { format: 'png' })
  await action.run(page)
  await page.waitForTimeout(800)
  await session.send('Page.stopScreencast')

  const size = page.viewportSize()
  const images = await Promise.all(
    frames.map(({ image }) =>
      sharp(image).resize(size?.width, size?.height, { fit: 'fill' }).png().toBuffer(),
    ),
  )
  await mkdir(OUT, { recursive: true })
  const file = join(OUT, `${[name, suffix].filter(Boolean).join('-')}.gif`)
  await sharp(images, { join: { animated: true } })
    .gif({
      delay: frames.map(({ at }, i) =>
        Math.max(20, Math.round(((frames[i + 1]?.at ?? at + LAST_MS / 1000) - at) * 1000)),
      ),
    })
    .toFile(file)
  console.log(`${file} に保存しました（${frames.length}コマ）`)
} finally {
  await browser.close()
  stop()
}
