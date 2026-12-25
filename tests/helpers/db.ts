import { openDatabase } from '../../src/db/client.ts'

// テストごとに空のDBをメモリ上に作る。ファイルを残さず、テスト同士が影響し合わないようにするため
export function memoryDatabase() {
  return openDatabase({ url: ':memory:' })
}
