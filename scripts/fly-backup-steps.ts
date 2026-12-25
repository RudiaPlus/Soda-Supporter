import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { removeBackupsBefore } from '../src/db/backup.ts'

// Fly.io のデータベースの写しを、クラウドの外（この PC）に持ってくる手順（docs/deploy.md の「バックアップ」）
// flyctl を呼ぶところだけを引数で受け取り、テストでは偽物に差し替える

const DAY_MS = 24 * 60 * 60_000

// 渡すための写しだけを置く所。人が data/backups に取った写しを、片付けで消さないよう分ける
const REMOTE_DIR = '/app/data/outgoing'
const REMOTE_PATH = /\/app\/data\/outgoing\/(soda-\d{8}T\d{6}Z\.db)/

/** flyctl に引数を渡して動かし、出力を返す。失敗したら例外を投げる */
export type RunFly = (args: readonly string[]) => string

export type FlyBackupOptions = {
  app: string
  dir: string
  // 写しを残す日数
  days: number
  now: () => Date
}

export function flyBackup(fly: RunFly, { app, dir, days, now }: FlyBackupOptions) {
  mkdirSync(dir, { recursive: true })
  const remote = (command: string) => fly(['ssh', 'console', '-a', app, '-q', '-C', command])

  try {
    // --keep 1 で、前に途中で止まったときの残りも片付く
    const made = remote(`node src/backup.ts --dir ${REMOTE_DIR} --keep 1`)
    const found = REMOTE_PATH.exec(made)
    const [remotePath, name] = found ?? []
    if (!remotePath || !name) throw new Error(`クラウドで写しを取れませんでした: ${made}`)
    const expected = /\b[0-9a-f]{64}\b/.exec(remote(`sha256sum ${remotePath}`))?.[0]
    if (!expected) throw new Error('クラウドの写しを確かめられませんでした')

    const path = join(dir, name)
    // 途中で切れた写しを、使える写しと間違えないよう、中身を比べてから名前を付ける
    const partial = `${path}.partial`
    rmSync(partial, { force: true })
    fly(['ssh', 'sftp', 'get', remotePath, partial, '-a', app, '-q'])
    const actual = existsSync(partial)
      ? createHash('sha256').update(readFileSync(partial)).digest('hex')
      : undefined
    if (actual !== expected) {
      rmSync(partial, { force: true })
      throw new Error('持ってきた写しが、クラウドのものと違います')
    }
    renameSync(partial, path)
    remote(`rm ${remotePath}`)
    return path
  } finally {
    // 新しい写しを取れなかった日も、古い写しは消す。消すと約束した日数を守るため
    // 次に動くのは1日後なので、それまでに日数を超えるものを先に消す
    removeBackupsBefore(dir, new Date(now().getTime() - (days - 1) * DAY_MS))
  }
}
