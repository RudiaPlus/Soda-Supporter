import type { Client, InStatement, InValue, ResultSet, Row, Transaction } from '@libsql/client'
import type { Database as SqlJs, SqlValue } from 'sql.js'

// ブラウザで動く SQLite（sql.js）を、libSQL の Client と同じ形で使う。src/db をそのまま動かすため
// libSQL のブラウザ版（@libsql/client-wasm）は使わない。トランザクションのたびに DB を開き直すので、メモリ上のデータが消える

const toSql = (value: InValue): SqlValue => {
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'bigint') return Number(value)
  if (value instanceof Date) return value.valueOf()
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  return value
}

/** 接続は1つだけ。トランザクションの間に、ほかの処理を呼ばないこと（backend.ts が順番に並べる） */
export function sqlJsClient(raw: SqlJs): Client {
  const run = (statement: InStatement | string): ResultSet => {
    const { sql, args = [] } = typeof statement === 'string' ? { sql: statement } : statement
    if (!Array.isArray(args)) throw new TypeError('名前付きの引数には対応していません')
    const prepared = raw.prepare(sql)
    try {
      prepared.bind(args.map(toSql))
      const columns = prepared.getColumnNames()
      const rows: Row[] = []
      while (prepared.step()) {
        const values = prepared.get()
        // libSQL の行と同じく、番号でも列の名前でも読めるようにする。名前が重なった列は先のものを残す
        const row = Object.defineProperty({}, 'length', { value: values.length }) as Row
        values.forEach((value, index) => {
          Object.defineProperty(row, index, { value })
          const name = columns[index]
          if (name !== undefined && !Object.hasOwn(row, name)) Object.assign(row, { [name]: value })
        })
        rows.push(row)
      }
      return {
        columns,
        columnTypes: [],
        rows,
        rowsAffected: columns.length > 0 ? 0 : raw.getRowsModified(),
        lastInsertRowid: undefined,
        toJSON: () => ({ columns, rows }),
      }
    } finally {
      prepared.free()
    }
  }

  const begin = (): Transaction => {
    run('BEGIN IMMEDIATE')
    let open = true
    const finish = (how: 'COMMIT' | 'ROLLBACK') => {
      if (open) run(how)
      open = false
    }
    return {
      execute: async (statement: InStatement) => run(statement),
      batch: async (statements) => statements.map((statement) => run(statement)),
      executeMultiple: async (sql) => void raw.exec(sql),
      commit: async () => finish('COMMIT'),
      rollback: async () => finish('ROLLBACK'),
      close: () => finish('ROLLBACK'),
      get closed() {
        return !open
      },
    }
  }

  const unsupported = async (): Promise<never> => {
    throw new Error('デモの DB では使えません')
  }
  let closed = false
  return {
    protocol: 'file',
    execute: async (statement: InStatement | string) => run(statement),
    batch: async (statements) => {
      const tx = begin()
      try {
        const results = statements.map((statement) =>
          run(
            Array.isArray(statement) ? { sql: statement[0], args: statement[1] ?? [] } : statement,
          ),
        )
        await tx.commit()
        return results
      } finally {
        tx.close()
      }
    },
    transaction: async () => begin(),
    executeMultiple: async (sql) => void raw.exec(sql),
    migrate: unsupported,
    sync: unsupported,
    reconnect: () => {},
    close: () => {
      closed = true
      raw.close()
    },
    get closed() {
      return closed
    },
  }
}
