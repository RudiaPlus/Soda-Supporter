import type { DemoBackend } from './backend.ts'
import { eventSourceOver } from './event-source.ts'

// 公開するデモのサイト（npm run demo:build）の入口。画面（src/web/client/main.tsx）より先に動く
// 画面のコードは変えず、サーバーへの通信だけをブラウザの中のサーバー（backend.ts）につなぎ替える

const guideUrl = import.meta.env.SODA_GUIDE_URL as string | undefined

const start = async (): Promise<DemoBackend> => {
  const [{ startBackend }, { default: initSqlJs }, { default: wasm }] = await Promise.all([
    import('./backend.ts'),
    import('sql.js'),
    import('sql.js/dist/sql-wasm-browser.wasm?url'),
  ])
  const sql = await initSqlJs({ locateFile: () => wasm })
  return startBackend(sql, { baseUrl: location.origin, guideUrl })
}

const backend = start()
const call = async (path: string, init?: RequestInit) => (await backend).fetch(path, init)

const realFetch = window.fetch.bind(window)
window.fetch = (input, init) =>
  typeof input === 'string' && /^\/(api|auth)\//.test(input)
    ? call(input, init)
    : realFetch(input, init)
window.EventSource = eventSourceOver(call) as unknown as typeof EventSource
