import { generateSignedCookie } from 'hono/cookie'
import type { SqlJsStatic } from 'sql.js'
import { createSession } from '../../../src/db/web-sessions.ts'
import { createWebApp, SESSION_COOKIE } from '../../../src/web/app.ts'
import { createDemo } from '../world.ts'
import { openDemoDatabase } from './database.ts'

// サーバー（src/web/app.ts）を、画面と同じブラウザの中で動かす。通信はせず、再読み込みすると最初の状態に戻る

const TICK_MS = 15_000

export type DemoBackend = {
  /** サーバーへの要求の代わり。ログインは済んでいる */
  fetch: (path: string, init?: RequestInit) => Promise<Response>
  stop: () => void
}

export async function startBackend(
  sql: SqlJsStatic,
  { baseUrl, guideUrl }: { baseUrl: string; guideUrl?: string | undefined },
): Promise<DemoBackend> {
  const db = openDemoDatabase(sql)
  const { deps, auth, tick } = await createDemo(db, { baseUrl })
  const app = createWebApp({
    ...deps,
    ...(guideUrl ? { guideUrl } : {}),
    // 「自分でソーダを動かす」のガイドを画面に渡すため。サーバーを限定しているときだけ渡る
    allowedGuilds: auth.user.guildIds,
  })
  const session = await createSession(db, auth.user, new Date())
  const signed = await generateSignedCookie(SESSION_COOKIE, session.id, auth.sessionSecret)
  const cookie = signed.split(';')[0] as string

  // DB の接続は1つなので、1つずつ順番に行う。重なると、ほかの要求のトランザクションに混ざって一緒に取り消される
  let last: Promise<unknown> = Promise.resolve()
  const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
    const result = last.then(work)
    last = result.catch(() => {})
    return result
  }

  const timer = setInterval(() => void inOrder(tick), TICK_MS)
  return {
    stop: () => clearInterval(timer),
    fetch: (path, init = {}) =>
      inOrder(async () => {
        const headers = new Headers(init.headers)
        headers.set('cookie', cookie)
        headers.set('origin', new URL(baseUrl).origin)
        // 長さが無いと、Hono が大きさを調べるために要求を作り直し、下で足したヘッダーが失われる
        if (typeof init.body === 'string') {
          headers.set('content-length', String(new TextEncoder().encode(init.body).length))
        }
        const request = new Request(new URL(path, baseUrl), init)
        // ブラウザは Request に Cookie と Origin を書かせないので、ヘッダーごと差し替える
        Object.defineProperty(request, 'headers', { value: headers })
        return app.fetch(request)
      }),
  }
}
