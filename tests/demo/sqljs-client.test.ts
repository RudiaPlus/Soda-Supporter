import initSqlJs from 'sql.js'
import { beforeEach, expect, it } from 'vitest'
import { sqlJsClient } from '../../scripts/demo/browser/sqljs-client.ts'

// sql.js を libSQL の Client に見せる層

let client: ReturnType<typeof sqlJsClient>
beforeEach(async () => {
  client = sqlJsClient(new (await initSqlJs()).Database())
  await client.execute('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT UNIQUE)')
})
const names = async () => (await client.execute('SELECT name FROM t')).rows.map((row) => row.name)

it('行は、番号でも列の名前でも読める', async () => {
  await client.execute({ sql: 'INSERT INTO t (name) VALUES (?)', args: ['あ'] })
  const { rows, columns } = await client.execute('SELECT id, name FROM t')
  expect(columns).toEqual(['id', 'name'])
  expect([rows[0]?.[1], rows[0]?.name, rows[0]?.length]).toEqual(['あ', 'あ', 2])
})

it('変えた行の数を返す', async () => {
  await client.execute("INSERT INTO t (name) VALUES ('あ'), ('い')")
  expect((await client.execute("UPDATE t SET name = name || '2'")).rowsAffected).toBe(2)
  expect((await client.execute('UPDATE t SET name = name WHERE id = 9')).rowsAffected).toBe(0)
})

it('トランザクションは、確定すれば残り、取り消すか閉じれば残らない', async () => {
  for (const [name, end] of [
    ['確定', 'commit'],
    ['取り消し', 'rollback'],
    ['閉じる', 'close'],
  ] as const) {
    const tx = await client.transaction('write')
    await tx.execute({ sql: 'INSERT INTO t (name) VALUES (?)', args: [name] })
    await tx[end]()
    expect(tx.closed).toBe(true)
  }
  expect(await names()).toEqual(['確定'])
})

it('まとめて実行した途中で失敗したら、全部取り消す', async () => {
  const insert = "INSERT INTO t (name) VALUES ('あ')"
  await expect(client.batch([insert, insert])).rejects.toThrow('UNIQUE')
  expect(await names()).toEqual([])
})
