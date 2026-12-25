import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type DemoBackend, startBackend } from '../../scripts/demo/browser/backend.ts'
import { eventSourceOver } from '../../scripts/demo/browser/event-source.ts'
import { createDemo } from '../../scripts/demo/world.ts'
import { openDatabase } from '../../src/db/client.ts'
import { createWebApp } from '../../src/web/app.ts'

// デモのサイトの、ブラウザの中で動くサーバー。手元のデモと同じ返事をするか

const BASE = 'http://127.0.0.1:4173'
const GUILD = '/api/guilds/900000000000000001'
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

let sql: SqlJsStatic
let demo: DemoBackend
beforeAll(async () => {
  sql = await initSqlJs()
  demo = await startBackend(sql, { baseUrl: BASE })
})
afterAll(() => demo.stop())

/** 手元のデモ（libSQL の DB と、Cookie でのログイン） */
async function localDemo() {
  const { deps, auth } = await createDemo(await openDatabase({ url: ':memory:' }), {
    baseUrl: BASE,
  })
  const app = createWebApp({ ...deps, allowedGuilds: auth.user.guildIds })
  const login = await app.request('/auth/login')
  const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] as string
  return (path: string, init: RequestInit = {}) =>
    app.request(path, { ...init, headers: { ...init.headers, cookie, origin: BASE } })
}

/** 作った時刻と乱数は、比べる前にそろえる */
const read = async (response: Response) => [
  response.status,
  (await response.text())
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '時刻')
    .replace(/"remainingMs":\d+/g, '"remainingMs":0')
    .replace(/[\w-]{32,}/g, '乱数'),
]

describe('手元のデモと同じ返事をする', () => {
  it('読み取りと書き換え', async () => {
    const local = await localDemo()
    const reads = [
      '/api/me',
      '/api/me/reminders',
      '/api/me/pomodoro',
      ...['home', 'menu', 'settings', 'project-list', 'options'].map((name) => `${GUILD}/${name}`),
      ...[1, 2, 3, 4, 5].flatMap((id) =>
        ['', '/tasks', '/overview', '/key-points', '/tasks?team=1'].map(
          (rest) => `${GUILD}/projects/${id}${rest}`,
        ),
      ),
    ]
    const writes: [string, RequestInit, status: number][] = [
      [`${GUILD}/projects/2`, json('PATCH', { name: '名前を変えた' }), 200],
      [`${GUILD}/projects/2/favorite`, json('PUT', { favorite: true }), 200],
      [`${GUILD}/projects/2/tasks`, json('POST', { title: '新しいタスク' }), 200],
      [`${GUILD}/events/1/teams`, json('POST', { name: '新しいチーム' }), 200],
      [`${GUILD}/projects/3/end`, json('POST', {}), 200],
      ['/api/me/pomodoro', json('POST', { action: 'pause' }), 200],
      [`${GUILD}/projects/2`, json('PATCH', { name: '' }), 400],
    ]
    const compareReads = async () => {
      for (const path of reads) {
        expect(await read(await demo.fetch(path)), path).toEqual(await read(await local(path)))
      }
    }
    await compareReads()
    for (const [path, init, status] of writes) {
      const [mine, theirs] = [await demo.fetch(path, init), await local(path, init)]
      expect(mine.status, path).toBe(status)
      expect(await read(mine), path).toEqual(await read(theirs))
    }
    await compareReads()
  })
})

it('同時に送った書き換えが、互いに混ざらずに全部残る', async () => {
  const fresh = await startBackend(sql, { baseUrl: BASE })
  const titles = Array.from({ length: 10 }, (_, i) => `同時に作った${i}`)
  const results = await Promise.all(
    titles.map((title) => fresh.fetch(`${GUILD}/projects/2/tasks`, json('POST', { title }))),
  )
  expect(results.map((result) => result.status)).toEqual(titles.map(() => 200))
  const tasks = await (await fresh.fetch(`${GUILD}/projects/2/tasks`)).text()
  expect(titles.filter((title) => !tasks.includes(title))).toEqual([])
  fresh.stop()
})

it('ガイドの場所を決めると、「自分でソーダを動かす」のリンクを渡す', async () => {
  const fresh = await startBackend(sql, { baseUrl: BASE, guideUrl: 'https://example.com/guides' })
  expect(await (await fresh.fetch('/api/me')).json()).toMatchObject({
    hostGuideUrl: 'https://example.com/guides/host-your-own.md',
  })
  fresh.stop()
})

it('ポモドーロの変化が、画面の EventSource に届く', async () => {
  const source = new (eventSourceOver(demo.fetch))('/api/me/pomodoro/events')
  const heard = new Promise((resolve) => {
    source.addEventListener('change', (event) => resolve((event as MessageEvent).data))
  })
  // つながったことを確かめてから操作する
  await new Promise((resolve) => source.addEventListener('ping', resolve, { once: true }))
  await demo.fetch('/api/me/pomodoro', json('POST', { action: 'start' }))
  expect(await heard).toBe('action')
  source.close()
})
