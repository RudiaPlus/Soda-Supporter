import { dirname, join } from 'node:path'
import { loadEnvOrExit } from './config/env.ts'
import { backupDatabase } from './db/backup.ts'

// 動かしたまま、データベースの写しを取る
//   npm run backup                      data/backups/ に1つ作る
//   npm run backup -- --keep 14         新しい14個だけを残す
//   npm run backup -- --dir D:/backup   置き場所を変える
// 本番のコンテナの中からも動かせるよう、scripts/ ではなくここに置く（node src/backup.ts）

const arg = (name: string) => process.argv.find((_, i, all) => all[i - 1] === `--${name}`)

const keepText = arg('keep')
const keep = keepText === undefined ? undefined : Number(keepText)
if (keep !== undefined && (!Number.isInteger(keep) || keep < 1)) {
  console.error('[backup] --keep には、残す数を1以上で書いてください')
  process.exit(1)
}

const { url } = loadEnvOrExit().database
const dir = arg('dir') ?? join(dirname(url.replace(/^file:/, '')), 'backups')
try {
  const { path, removed } = await backupDatabase(url, dir, new Date(), keep)
  console.log(`[backup] ${path} に写しました`)
  if (removed.length > 0) console.log(`[backup] 古い写しを ${removed.length} 個消しました`)
} catch (error) {
  console.error('[backup] 写しを取れませんでした', error)
  process.exitCode = 1
}
