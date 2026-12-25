import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { backupDatabase } from '../../src/db/backup.ts'
import { type Database, openDatabase } from '../../src/db/client.ts'
import { createProject, findProject } from '../../src/db/projects.ts'
import { TEST_NOW } from '../helpers/context.ts'

let root: string
let url: string
let db: Database
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'soda-backup-'))
  url = `file:${join(root, 'soda.db')}`
  db = await openDatabase({ url })
})
const add = (name: string) =>
  createProject(db, { guildId: 'g', channelId: 'c', name, createdBy: 'u' }, TEST_NOW)

describe('データベースの写し', () => {
  it('動かしたまま写し、その写しから起動すると、写したときのデータが読める', async () => {
    await add('写す前')
    const { path } = await backupDatabase(url, join(root, 'backups'), TEST_NOW)
    await add('写した後')

    const restored = await openDatabase({ url: `file:${path}` })
    expect((await findProject(restored, 1))?.name).toBe('写す前')
    expect(await findProject(restored, 2)).toBeUndefined()
    restored.$client.close()
    // 元のほうも、そのまま使い続けられる
    expect((await findProject(db, 2))?.name).toBe('写した後')
  })

  it('写しと書き込みが重なっても、どちらも失敗しない', async () => {
    const work = [
      backupDatabase(url, join(root, 'backups'), TEST_NOW),
      ...Array.from({ length: 30 }, (_, i) => add(`p${i}`)),
    ]
    await Promise.all(work)
    expect((await findProject(db, 30))?.id).toBe(30)
  })

  it('ほかのプログラムがつかんでいても、離すまで待って書き込む', async () => {
    // 待つ間はこのプロセスが止まるので、つかんで離すほうは別のプロセスにする
    const script = `
      const { createClient } = require('@libsql/client')
      createClient({ url: ${JSON.stringify(url)} }).transaction('write').then((tx) => {
        console.log('held')
        setTimeout(() => tx.rollback().then(() => process.exit()), 300)
      })`
    const other = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'inherit'] })
    await once(other.stdout, 'data')
    expect(await add('待った')).toBeDefined()
  })

  it('決めた数だけ残して古い写しを消し、ほかのファイルには触らない', async () => {
    const dir = join(root, 'backups')
    mkdirSync(dir)
    for (const day of ['27', '28', '29'])
      writeFileSync(join(dir, `soda-202611${day}T030000Z.db`), '')
    writeFileSync(join(dir, 'soda-大事.db'), '')
    const { path, removed } = await backupDatabase(url, dir, TEST_NOW, 2)
    expect(removed.sort()).toEqual(['soda-20261127T030000Z.db', 'soda-20261128T030000Z.db'])
    const left = readdirSync(dir)
    expect(left).toHaveLength(3)
    expect(left).toContain('soda-大事.db')
    expect(left.some((name) => path.endsWith(name))).toBe(true)
  })

  it('ファイルでないデータベースは、理由を伝えて断る', async () => {
    await expect(backupDatabase('libsql://x.turso.io', root, TEST_NOW)).rejects.toThrow(/Turso/)
  })
})
