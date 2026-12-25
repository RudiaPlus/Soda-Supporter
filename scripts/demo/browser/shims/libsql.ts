// @libsql/client の代わり。デモの DB は sqljs-client.ts が作るので、接続は作らない
export const createClient = () => {
  throw new Error('デモでは使えません')
}
