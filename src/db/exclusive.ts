import type { Database } from './client.ts'

// 書き込みのトランザクションを、プロセスの中で1つずつ流す
// - libSQL のメモリ上の DB（テスト）は接続が1つしかなく、トランザクションを2つ同時に開けない
// - ファイルの SQLite でも、書き込みのトランザクションが重なると片方が「使用中」で失敗する
// Bot は1台で動かす前提（docs/deploy.md）なので、プロセスの中で順番を守れば足りる

let chain: Promise<unknown> = Promise.resolve()

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0]

export function writeTransaction<T>(db: Database, task: (tx: Tx) => Promise<T>): Promise<T> {
  const run = chain.then(
    () => db.transaction(task),
    () => db.transaction(task),
  )
  chain = run.catch(() => {})
  return run
}
