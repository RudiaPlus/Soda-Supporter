// Bot の招待 URL を出すスクリプト
//   npm run invite
// 権限を足したあとは、この URL でもう一度招待すると、すでに参加しているサーバーでも権限が増える

import { type APIApplication, REST, Routes } from 'discord.js'
import { loadEnvOrExit } from '../src/config/env.ts'
import {
  BASIC_PERMISSIONS,
  EVENT_PERMISSIONS,
  type InvitePermission,
  inviteUrl,
} from '../src/config/invite.ts'

const env = loadEnvOrExit()
const rest = new REST().setToken(env.discordToken)
// アプリケーション ID はトークンから引けるので、利用者に別途入力してもらわずに済む
const application = (await rest.get(Routes.currentApplication())) as APIApplication

const list = (permissions: readonly InvitePermission[]) => {
  for (const permission of permissions) console.log(`  ${permission.label}: ${permission.reason}`)
}

console.log(`[invite] Bot: ${application.name}（${application.id}）\n`)
console.log('[invite] 基本（リマインダー・締め切り・ボードなど。イベントのチームは作れない）')
list(BASIC_PERMISSIONS)
console.log(`  URL: ${inviteUrl(application.id, 'basic')}\n`)
console.log('[invite] イベントも使う（基本に加えて、チームのロールとチャンネルを作る）')
list(EVENT_PERMISSIONS)
console.log(`  URL: ${inviteUrl(application.id, 'events')}`)
console.log('\n[invite] 基本で入れたあとでも、「イベントも使う」の URL で招待し直せば権限が増える')
