import { Hono } from 'hono'
import { expect, it } from 'vitest'
import { clientOf } from '../../src/web/start.ts'

const ask = async (header: string | undefined, headers: Record<string, string>) => {
  const app = new Hono()
  app.get('/', (c) => c.text(clientOf(c, header)))
  const env = {
    incoming: { socket: { remoteAddress: '10.0.0.1', remotePort: 1, remoteFamily: 'IPv4' } },
  }
  return (await app.request('/', { headers }, env)).text()
}

it('設定していないヘッダーは信じない。送る側が自由に書けるため', async () => {
  expect(await ask(undefined, { 'fly-client-ip': '1.2.3.4' })).toBe('10.0.0.1')
})

it('設定したヘッダーの、いちばん近いサーバーが書いた値を使う。無ければつないできた相手', async () => {
  expect(await ask('Fly-Client-IP', { 'fly-client-ip': '1.2.3.4' })).toBe('1.2.3.4')
  expect(await ask('X-Forwarded-For', { 'x-forwarded-for': '9.9.9.9, 1.2.3.4' })).toBe('1.2.3.4')
  expect(await ask('Fly-Client-IP', {})).toBe('10.0.0.1')
})
