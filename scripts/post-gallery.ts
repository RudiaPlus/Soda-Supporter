// Discord のメッセージの見本を、開発用のチャンネルに全種類並べるスクリプト
//   npm run gallery -- --channel <チャンネルID>
// Web の web:preview と同じく、デモのデータで実物の見え方を確かめるためのもの（docs/ui-checklist.md）
// 送り先は SODA_DEV_GUILD_ID のサーバーのチャンネルだけ。違えば何も送らずに止まる

import { type APIChannel, MessageFlags, REST, Routes } from 'discord.js'
import { loadEnvOrExit } from '../src/config/env.ts'
import { translatorFor } from '../src/i18n/index.ts'
import { gallerySamples, galleryTargetProblem } from './gallery-samples.ts'

const channelId = process.argv.find((_, i, all) => all[i - 1] === '--channel')
if (!channelId) {
  console.error('[gallery] 送り先のチャンネルを --channel <ID> で指定してください')
  process.exit(1)
}

const env = loadEnvOrExit()
const rest = new REST().setToken(env.discordToken)
const channel = (await rest.get(Routes.channel(channelId))) as APIChannel & { guild_id?: string }
const problem = galleryTargetProblem(channel, env.devGuildId)
if (problem) {
  console.error(`[gallery] 送りませんでした: ${problem}`)
  process.exit(1)
}

const samples = await gallerySamples(translatorFor(undefined), new Date())
for (const sample of samples) {
  // 区切りの見出し。見本と混ざらないよう、ふつうのメッセージで送る
  await rest.post(Routes.channelMessages(channelId), {
    body: {
      content: `-# gallery: ${sample.label}（${sample.name}）`,
      allowed_mentions: { parse: [] },
    },
  })
  // 本人にだけ見えるメッセージもチャンネルに出して見る。だれにも通知は飛ばさない
  await rest.post(Routes.channelMessages(channelId), {
    body: {
      components: sample.message.components.map((component) => component.toJSON()),
      flags: MessageFlags.IsComponentsV2,
      allowed_mentions: { parse: [] },
    },
  })
  console.log(`[gallery] ${sample.label}`)
}
console.log(`[gallery] ${samples.length}種類を送りました`)
