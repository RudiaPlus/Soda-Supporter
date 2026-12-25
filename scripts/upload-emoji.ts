// 青いトマトの絵文字を作り、Bot の絵文字（アプリケーション絵文字）として登録するスクリプト
// Bot の絵文字は、Bot が入っているどのサーバーでも DM でも使える。ポモドーロの DM で、Web と同じトマトを出すため
//   npm run emoji                画像（dist/emoji/soda-tomato.png）を作るだけ。Discord には何も送らない
//   npm run emoji -- --upload    作った画像を登録する
//   npm run emoji -- --upload --replace  同じ名前の絵文字があれば消してから登録し直す（形を変えたとき）
//
// 形は src/web/client/tomato-shape.ts から作る。Web の絵と絵文字が別々の形にならないようにするため

import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { type APIApplication, type APIEmoji, REST, Routes } from 'discord.js'
import sharp from 'sharp'
import { loadEnvOrExit } from '../src/config/env.ts'
import { TOMATO_BODY, TOMATO_CALYX, TOMATO_STEM } from '../src/web/client/tomato-shape.ts'

const NAME = 'soda_tomato'
// Discord の絵文字は 128px で表示される
const SIZE = 128
const OUT = fileURLToPath(new URL('../dist/emoji/soda-tomato.png', import.meta.url))

// 色は src/web/client/styles.css の --soda と --soda-deep。絵文字は CSS を読めないので値を書く
const SODA = '#2fb5de'
const SODA_DEEP = '#16799c'

// 絵文字は小さいので、輪を外して実を大きく描く（実とへたが入る範囲 24〜96 × 30〜100 を切り出す）
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="20 28 80 76" width="${SIZE}" height="${SIZE}">
  <path d="${TOMATO_BODY}" fill="${SODA}"/>
  <path d="${TOMATO_STEM}" fill="none" stroke="${SODA_DEEP}" stroke-width="4" stroke-linecap="round"/>
  <path d="${TOMATO_CALYX}" fill="${SODA_DEEP}"/>
  <circle cx="44" cy="80" r="3.4" fill="#ffffff" opacity="0.9"/>
  <circle cx="58" cy="88" r="2.4" fill="#ffffff" opacity="0.9"/>
  <circle cx="71" cy="76" r="3" fill="#ffffff" opacity="0.9"/>
</svg>`

const png = await sharp(Buffer.from(svg)).resize(SIZE, SIZE).png().toBuffer()
await mkdir(fileURLToPath(new URL('../dist/emoji/', import.meta.url)), { recursive: true })
await writeFile(OUT, png)
console.log(`[emoji] 画像を作りました: ${OUT}`)

if (!process.argv.includes('--upload')) {
  console.log('[emoji] 登録するときは npm run emoji -- --upload を実行してください')
  process.exit(0)
}

const env = loadEnvOrExit()
const rest = new REST().setToken(env.discordToken)
const application = (await rest.get(Routes.currentApplication())) as APIApplication
// トークンの取り違えに気づけるよう、どの Bot に登録するかを先に出す
console.log(`[emoji] Bot: ${application.name}（${application.id}）`)

const { items } = (await rest.get(Routes.applicationEmojis(application.id))) as {
  items: APIEmoji[]
}
const existing = items.find((emoji) => emoji.name === NAME)
if (existing?.id) {
  if (!process.argv.includes('--replace')) {
    console.log(
      `[emoji] ${NAME} はもう登録されています。形を変えたときは --replace を付けてください`,
    )
    process.exit(0)
  }
  await rest.delete(Routes.applicationEmoji(application.id, existing.id))
  console.log(`[emoji] 前の ${NAME} を消しました`)
}

const created = (await rest.post(Routes.applicationEmojis(application.id), {
  body: { name: NAME, image: `data:image/png;base64,${png.toString('base64')}` },
})) as APIEmoji
console.log(`[emoji] ${NAME} を登録しました（${created.id}）。Bot を起動し直すと DM に出ます`)
