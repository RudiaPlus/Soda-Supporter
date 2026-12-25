// 利用状況の集計を Markdown の表で出すスクリプト（docs/deploy.md）
//   npm run pilot-report -- --guild <サーバーID> --from 2027-01-01 --to 2027-02-01
// いまの DB を読むだけで、何も書き換えない。内容（文字）や名前は出さない
// 日付は UTC の 0 時。--to の日は含まない

import { loadEnvOrExit } from '../src/config/env.ts'
import { openDatabase } from '../src/db/client.ts'
import { buildPilotReport } from '../src/db/pilot-report.ts'
import { formatPilotReport } from './pilot-report-format.ts'

const arg = (name: string) => process.argv.find((_, i, all) => all[i - 1] === `--${name}`)
const guildId = arg('guild')
const from = new Date(`${arg('from')}T00:00:00Z`)
const to = new Date(`${arg('to')}T00:00:00Z`)
if (!guildId || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
  console.error(
    '[pilot-report] --guild <サーバーID> --from YYYY-MM-DD --to YYYY-MM-DD を指定してください',
  )
  process.exit(1)
}

const db = await openDatabase(loadEnvOrExit().database)
const period = { guildId, from, to }
console.log(formatPilotReport(period, await buildPilotReport(db, period, new Date())))
db.$client.close()
