// スラッシュコマンドを Discord に登録するスクリプト
// Bot本体の起動ごとに登録するとレート制限に当たりやすいので、コマンドを変えたときだけ手で実行する
//   npm run register              SODA_DEV_GUILD_ID のサーバーにだけ登録
//   npm run register -- --global  Botが参加している全サーバーに登録
//
// グローバル登録を明示的なフラグ必須にしているのは、PUT が既存のグローバルコマンドを丸ごと置き換えるため
// うっかり実行すると、意図しないサーバーにコマンドが出たり、既存のコマンドが消えたりする

import { type APIApplication, type APIPartialGuild, REST, Routes } from 'discord.js'
import { ENV_KEYS, loadEnvOrExit } from '../src/config/env.ts'
import { inviteUrl } from '../src/config/invite.ts'
import { commandDefinitions } from '../src/interactions/index.ts'

const env = loadEnvOrExit()
const wantsGlobal = process.argv.includes('--global')
const rest = new REST().setToken(env.discordToken)

// アプリケーションIDはトークンから引けるので、利用者に別途入力してもらわずに済む
const application = (await rest.get(Routes.currentApplication())) as APIApplication
const guilds = (await rest.get(Routes.userGuilds())) as APIPartialGuild[]

// 登録より先に「どのBotで、どこに参加しているか」を表示して、トークンの取り違えに気づけるようにする
console.log(`[register] Bot: ${application.name}（${application.id}）`)
console.log(`[register] 参加中のサーバー: ${guilds.length} 件`)
for (const guild of guilds) console.log(`  ${guild.id}  ${guild.name}`)

const body = commandDefinitions()

// 開発用のサーバーを書いていても、--global を付けたらそちらに従う。付けた人は全サーバーに出したいため
if (wantsGlobal) {
  await rest.put(Routes.applicationCommands(application.id), { body })
  console.log(
    `\n[register] ${body.length} 件をグローバルに登録しました（反映まで少しかかることがあります）`,
  )
} else if (env.devGuildId) {
  await rest.put(Routes.applicationGuildCommands(application.id, env.devGuildId), { body })
  console.log(
    `\n[register] ${body.length} 件をサーバー ${env.devGuildId} に登録しました（即時反映）`,
  )
} else {
  console.log(
    `\n[register] 登録していません。上の一覧から開発サーバーのIDを .env の ${ENV_KEYS.devGuildId} に書いてください`,
  )
  console.log('[register] 全サーバーに登録したいときは npm run register -- --global')
  process.exitCode = 1
}

// 権限の理由と、イベントも使うときの URL は npm run invite で見られる
console.log(`
[register] 招待URL（基本）: ${inviteUrl(application.id, 'basic')}
[register] イベントも使うときは npm run invite の URL で招待する`)
