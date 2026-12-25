import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@libsql/client'
import { LOCK_WAIT_MS } from './client.ts'

// 動かしたまま、データベースの写しを取る（docs/deploy.md の「バックアップ」）
// ファイルをそのままコピーすると書きかけの状態を写すことがあるので、SQLite に1つの時点の写しを作らせる

const NAME = /^soda-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.db$/

const fileName = (now: Date) => `soda-${now.toISOString().replace(/[-:]|\.\d+/g, '')}.db`

async function check(path: string) {
  const copy = createClient({ url: `file:${path}` })
  try {
    const { rows } = await copy.execute('PRAGMA integrity_check')
    const result = String(rows[0]?.[0])
    if (result !== 'ok')
      throw new Error(`写しが壊れています。${path} は使わないでください: ${result}`)
  } finally {
    copy.close()
  }
}

export type BackupResult = { path: string; removed: string[] }

/** keep を渡すと、新しいものからその数だけ残し、古い写しを消す */
export async function backupDatabase(
  url: string,
  dir: string,
  now: Date,
  keep?: number,
): Promise<BackupResult> {
  if (!url.startsWith('file:')) {
    throw new Error('写しを取れるのはファイルのデータベースだけです。Turso は管理画面から取ります')
  }
  mkdirSync(dir, { recursive: true })
  const path = join(dir, fileName(now))
  // 途中で止まった写しを、使える写しと間違えないよう、写し終えてから名前を付ける
  const partial = `${path}.partial`
  rmSync(partial, { force: true })
  // openDatabase は使わない。更新の途中で走らせたときに、データの形を先に変えてしまうため
  const source = createClient({ url, timeout: LOCK_WAIT_MS })
  try {
    await source.execute({ sql: 'VACUUM INTO ?', args: [partial] })
  } finally {
    source.close()
  }
  // 名前を付けてから中を確かめる。Windows では、一度開いたファイルの名前をすぐには変えられないため
  renameSync(partial, path)
  await check(path)

  // 同じフォルダに人が置いたものを消さないよう、自分が付けた名前のものだけを数える
  const old =
    keep === undefined
      ? []
      : readdirSync(dir)
          .filter((name) => NAME.test(name))
          .sort()
          .reverse()
          .slice(keep)
  for (const name of old) rmSync(join(dir, name))
  return { path, removed: old }
}

/** 名前に入っている、写しを取った日時。自分が付けた名前でなければ undefined */
function takenAt(name: string): Date | undefined {
  const parts = NAME.exec(name)
  if (!parts) return undefined
  const [, y, mo, d, h, mi, s] = parts
  return new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`)
}

/** その日時より前に取った写しを消す。ファイルの更新日時は、コピーで変わることがあるので使わない */
export function removeBackupsBefore(dir: string, cutoff: Date): string[] {
  const old = readdirSync(dir).filter((name) => {
    const at = takenAt(name)
    return at !== undefined && at.getTime() < cutoff.getTime()
  })
  for (const name of old) rmSync(join(dir, name))
  return old
}
