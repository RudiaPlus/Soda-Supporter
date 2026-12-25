// Fly.io のデータベースの写しを、この PC に持ってくるスクリプト（docs/deploy.md の「バックアップ」）
//   npm run fly-backup -- <アプリの名前>
//   npm run fly-backup -- <アプリの名前> --days 14     残す日数を変える（書かなければ30日）
//   npm run fly-backup -- <アプリの名前> --dir D:/soda 置き場所を変える

import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { flyBackup } from './fly-backup-steps.ts'

const arg = (name: string) => process.argv.find((_, i, all) => all[i - 1] === `--${name}`)

const app = process.argv[2]
if (!app || !/^[a-z0-9-]+$/.test(app) || app.startsWith('-')) {
  console.error('[fly-backup] アプリの名前を書いてください。例: npm run fly-backup -- my-soda')
  process.exit(1)
}
const days = Number(arg('days') ?? 30)
if (!Number.isInteger(days) || days < 2) {
  console.error('[fly-backup] --days には、残す日数を2以上で書いてください')
  process.exit(1)
}

try {
  const path = flyBackup(
    // つながらないまま待ち続けないよう、時間を切る
    (args) => execFileSync('fly', args, { encoding: 'utf8', timeout: 5 * 60_000 }),
    { app, dir: arg('dir') ?? join('data', 'fly-backups', app), days, now: () => new Date() },
  )
  console.log(`[fly-backup] ${path} に写しました`)
} catch (error) {
  console.error('[fly-backup] 写しを持ってこられませんでした', error)
  process.exitCode = 1
}
