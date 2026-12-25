import { drizzle } from 'drizzle-orm/libsql'
import type { SqlJsStatic } from 'sql.js'
import type { Database } from '../../../src/db/client.ts'
import * as schema from '../../../src/db/schema.ts'
import { sqlJsClient } from './sqljs-client.ts'

// ブラウザにはファイルが無いので、マイグレーションの SQL はビルドのときに埋め込む
const migrations = import.meta.glob<string>('../../../src/db/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** 空の DB をメモリ上に作る（src/db/client.ts の openDatabase のデモ版） */
export function openDemoDatabase({ Database: SqlJs }: SqlJsStatic): Database {
  const raw = new SqlJs()
  // 名前の頭の番号が、当てる順番。途中の版から上げることは無いので、当てた記録は残さない
  for (const path of Object.keys(migrations).sort()) raw.exec(migrations[path] as string)
  raw.exec('PRAGMA foreign_keys = ON')
  return drizzle(sqlJsClient(raw), { schema })
}
