import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { flyBackup } from '../../scripts/fly-backup-steps.ts'

const NOW = new Date('2027-01-31T12:00:00Z')
const NAME = 'soda-20270131T120000Z.db'
const REMOTE = `/app/data/outgoing/${NAME}`

let dir: string
let calls: string[]
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'soda-fly-backup-'))
  calls = []
})

/** sent: 実際に届く中身。途中で切れたときを作れるよう、クラウドの中身と分ける */
function cloud({ data = '中身', sent = '中身', made = `[backup] ${REMOTE} に写しました` } = {}) {
  return (args: readonly string[]) => {
    calls.push(args.join(' '))
    if (args[1] === 'sftp') {
      writeFileSync(String(args[4]), sent)
      return ''
    }
    const command = String(args.at(-1))
    if (command.startsWith('node ')) return made
    if (command.startsWith('sha256sum '))
      return `${createHash('sha256').update(data).digest('hex')}  ${REMOTE}\n`
    return ''
  }
}
const options = () => ({ app: 'my-soda', dir, days: 30, now: () => NOW })

describe('Fly.io の写しを持ってくる', () => {
  it('同じ中身なら名前を付けて残し、クラウドに置いた分は消す', () => {
    const path = flyBackup(cloud(), options())
    expect(readFileSync(path, 'utf8')).toBe('中身')
    expect(readdirSync(dir)).toEqual([NAME])
    expect(calls.at(-1)).toContain(`rm ${REMOTE}`)
    expect(calls.every((call) => call.includes('-a my-soda'))).toBe(true)
  })

  it('途中で切れたものは残さず、失敗にする', () => {
    expect(() => flyBackup(cloud({ sent: '中' }), options())).toThrow(/違います/)
    expect(readdirSync(dir)).toEqual([])
  })

  it('30日を超える前に消す。新しい写しを取れなかった日も消し、ほかのファイルには触らない', () => {
    for (const name of [
      'soda-20270102T115900Z.db',
      'soda-20270102T120100Z.db',
      'soda-20270130T120000Z.db',
      'soda-大事.db',
    ])
      writeFileSync(join(dir, name), '')
    expect(() => flyBackup(cloud({ made: 'Error: つながりません' }), options())).toThrow()
    expect(readdirSync(dir).sort()).toEqual([
      'soda-20270102T120100Z.db',
      'soda-20270130T120000Z.db',
      'soda-大事.db',
    ])
  })
})
