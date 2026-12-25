import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import {
  addKeyPoint,
  countKeyPoints,
  findBoard,
  forgetBoard,
  listKeyPoints,
  type NewKeyPoint,
  removeKeyPoint,
  saveBoard,
} from '../../src/db/key-points.ts'
import { memoryDatabase } from '../helpers/db.ts'

const now = new Date('2026-11-30T03:00:00Z')
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000)

const point = (messageId: string, note = `note ${messageId}`): NewKeyPoint => ({
  guildId: 'g',
  channelId: 'c1',
  messageId,
  messageUrl: `https://discord.com/channels/g/c1/${messageId}`,
  authorId: 'author',
  addedBy: 'adder',
  note,
})

let db: Database
beforeEach(async () => {
  db = await memoryDatabase()
})

describe('要点', () => {
  it('新しい順に並び、チャンネルごとに分かれる', async () => {
    await addKeyPoint(db, point('m1'), now)
    await addKeyPoint(db, point('m2'), later(1))
    await addKeyPoint(db, { ...point('m3'), channelId: 'c2' }, later(2))

    expect((await listKeyPoints(db, 'c1')).map((row) => row.messageId)).toEqual(['m2', 'm1'])
    expect(await countKeyPoints(db, 'c1')).toBe(2)
  })

  it('同じ発言を追加し直すとメモだけ更新され、重複しない', async () => {
    await addKeyPoint(db, point('m1', '最初'), now)
    await addKeyPoint(db, point('m1', '言い直し'), later(1))
    const rows = await listKeyPoints(db, 'c1')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.note).toBe('言い直し')
  })

  it('別のチャンネルの要点は外せない', async () => {
    const row = await addKeyPoint(db, point('m1'), now)
    expect(await removeKeyPoint(db, row.id, 'c2')).toBeUndefined()
    expect(await removeKeyPoint(db, row.id, 'c1')).toBeDefined()
    expect(await countKeyPoints(db, 'c1')).toBe(0)
  })
})

describe('要点ボード', () => {
  it('チャンネルごとに1つだけ覚えておく', async () => {
    await saveBoard(db, 'c1', 'board-1', now)
    await saveBoard(db, 'c1', 'board-2', later(1))
    expect((await findBoard(db, 'c1'))?.messageId).toBe('board-2')
    await forgetBoard(db, 'c1')
    expect(await findBoard(db, 'c1')).toBeUndefined()
  })
})
