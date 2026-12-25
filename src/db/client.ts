import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'
import * as schema from './schema.ts'

const MIGRATIONS = fileURLToPath(new URL('./migrations', import.meta.url))

// ほかのプログラム（写しを取る src/backup.ts など）がファイルをつかんでいるときに待つ長さ
// 既定では待たずに失敗するので、写している間のボタンの操作が失敗してしまう
export const LOCK_WAIT_MS = 5000

export type DatabaseOptions = {
  url: string
  authToken?: string
}

/**
 * DB を開き、未適用のマイグレーションを当ててから返す
 * 起動時に自動で当てるのは、利用者が別コマンドを覚えなくても更新後にそのまま動くようにするため
 */
export async function openDatabase({ url, authToken }: DatabaseOptions) {
  // ローカルファイルの場合だけ、置き場所のフォルダが無ければ作る
  if (url.startsWith('file:')) mkdirSync(dirname(url.slice('file:'.length)), { recursive: true })

  const client = createClient({ url, timeout: LOCK_WAIT_MS, ...(authToken ? { authToken } : {}) })
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder: MIGRATIONS })
  return db
}

export type Database = Awaited<ReturnType<typeof openDatabase>>
