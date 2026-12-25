import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { WebApp } from '../../src/web/app.ts'
import { withStaticFiles } from '../../src/web/server.ts'

// 更新したあとに古い画面が出続けないよう、index.html は毎回確かめさせる
describe('画面のファイルの配信', () => {
  const root = mkdtempSync(join(tmpdir(), 'soda-web-'))
  mkdirSync(join(root, 'assets'))
  writeFileSync(join(root, 'index.html'), '<!doctype html>')
  writeFileSync(join(root, 'assets', 'index-abc.js'), 'console.log(1)')
  const app = withStaticFiles(new Hono() as unknown as WebApp, root)

  it('index.html は毎回確かめさせる', async () => {
    for (const path of ['/', '/index.html', '/guilds/1']) {
      const response = await app.request(path)
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('no-cache')
    }
  })

  it('assets/ は名前に中身の印が入るので、ずっと覚えてよい', async () => {
    const response = await app.request('/assets/index-abc.js')
    expect(response.headers.get('cache-control')).toContain('immutable')
  })
})
