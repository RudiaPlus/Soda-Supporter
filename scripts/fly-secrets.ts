// Fly.io に渡す秘密の値を書くファイルを作るスクリプト（docs/deploy.md の「Fly.io」）
//   npm run fly-secrets -- <アプリの名前>
// 値はここでは聞かず、できたファイルに本人が書く。コマンドに書くと、ターミナルの履歴に残るため

import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const app = process.argv[2]
if (!app || !/^[a-z0-9-]+$/.test(app)) {
  console.error('[fly-secrets] アプリの名前を書いてください。例: npm run fly-secrets -- my-soda')
  process.exit(1)
}

const file = join('secrets', `${app}.env`)
const text = `# ${app} に渡す秘密の値。だれにも見せない。git には入らない
# = のすぐ後ろに貼る

# Developer Portal の「Bot」→「Reset Token」
SODA_DISCORD_TOKEN=
# Developer Portal の「OAuth2」→「Client Secret」
SODA_DISCORD_CLIENT_SECRET=
# 使ってよいサーバーの ID。カンマで区切る。どのサーバーでも使えるようにするなら、この行を消す
SODA_ALLOWED_GUILD_IDS=

# ここから下は書き換えなくてよい
SODA_WEB_BASE_URL=https://${app}.fly.dev
SODA_WEB_SESSION_SECRET=${randomBytes(32).toString('base64url')}
`

mkdirSync('secrets', { recursive: true })
try {
  // 書き込んだ値を消さないよう、もうあるファイルには触らない
  writeFileSync(file, text, { flag: 'wx' })
  console.log(`[fly-secrets] ${file} を作りました。メモ帳などで開いて、3つの値を書いてください`)
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  console.log(`[fly-secrets] ${file} はもうあります。そのまま使います`)
}
console.log(
  `[fly-secrets] OAuth2 の Redirects には https://${app}.fly.dev/auth/callback を追加します`,
)
