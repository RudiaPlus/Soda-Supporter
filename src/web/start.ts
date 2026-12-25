import { getConnInfo } from '@hono/node-server/conninfo'
import type { Client } from 'discord.js'
import type { Context } from 'hono'
import type { WebEnv } from '../config/env.ts'
import type { AllowedGuilds } from '../core/guild-access.ts'
import type { Database } from '../db/client.ts'
import { discordGuildGateway } from '../services/discord-guild.ts'
import { channelGateway } from '../services/gateway.ts'
import type { PomodoroDeps } from '../services/pomodoro.ts'
import { createWebApp, type WebAuth } from './app.ts'
import { clientDirectory } from './directory.ts'
import { startWebServer, withStaticFiles } from './server.ts'

/** 接続元の IP アドレス。前に立つサーバーがあると、つないできた相手はいつもそのサーバーなので、教えてもらう */
export function clientOf(c: Context, header: string | undefined): string {
  // いくつも並ぶときは、いちばん近いサーバーが書いた最後のものを使う。先頭のほうは、送る側が自由に書ける
  const told = header && c.req.header(header)?.split(',').at(-1)?.trim()
  return told || (getConnInfo(c).remote.address ?? '')
}

/**
 * Bot 本体から Web を立ち上げる。Bot と同じプロセスで動かすのは、DB とサーバーの情報（キャッシュ）を共有できるため
 * ログインの設定が無ければ、カレンダーの配信だけを動かす
 */
export async function startWeb(
  client: Client<true>,
  db: Database,
  env: WebEnv,
  now: () => Date,
  pomodoro: Omit<PomodoroDeps, 'db'>,
  defaultTimeZone: string,
  guideUrl: string | undefined,
  policyUrl: string | undefined,
  allowedGuilds: AllowedGuilds,
) {
  const auth: WebAuth = env.login
    ? { kind: 'discord', clientId: client.application.id, ...env.login }
    : { kind: 'none' }
  const app = withStaticFiles(
    createWebApp({
      db,
      now,
      baseUrl: env.baseUrl,
      directory: clientDirectory(client, allowedGuilds),
      allowedGuilds,
      auth,
      clientOf: (c) => clientOf(c, env.clientIpHeader),
      pomodoro,
      defaultTimeZone,
      ...(guideUrl ? { guideUrl } : {}),
      ...(policyUrl ? { policyUrl } : {}),
      guild: discordGuildGateway(client),
      channels: channelGateway(client),
      applicationId: client.application.id,
    }),
  )
  const stop = startWebServer(app, env.port)
  console.log(
    `[soda] Web を ${env.baseUrl} で開きました（ポート ${env.port}${env.login ? '' : '・ログインの設定が無いのでカレンダーの配信だけ'}）`,
  )
  return stop
}
