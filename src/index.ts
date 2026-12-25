import { Client, Events, GatewayIntentBits } from 'discord.js'
import { ENV_KEYS, loadEnvOrExit } from './config/env.ts'
import { isGuildAllowed } from './core/guild-access.ts'
import { openDatabase } from './db/client.ts'
import { markGuildLeft, markGuildReturned } from './db/preferences.ts'
import { recoverAlerts } from './db/projects.ts'
import { recoverReminders } from './db/reminders.ts'
import { purgeSessions } from './db/web-sessions.ts'
import { translatorFor } from './i18n/index.ts'
import { DEFAULT_LOCALE } from './i18n/locales/index.ts'
import { commands, components, menus, modals } from './interactions/index.ts'
import { type AppContext, createRouter } from './interactions/router.ts'
import { channelScopeOf } from './interactions/scope.ts'
import { BOARD_REFRESH_MS, refreshBoards, runDueAlerts, throttle } from './scheduler/deadlines.ts'
import { createDiscordDeliver } from './scheduler/deliver.ts'
import { type DigestDeps, runDueDigests } from './scheduler/digests.ts'
import { runDuePomodoros } from './scheduler/pomodoros.ts'
import { runDueReminders, startScheduler } from './scheduler/reminders.ts'
import { purgeLeftGuilds, RETENTION_CHECK_MS } from './scheduler/retention.ts'
import { runChangeNotices, type ScopeOf } from './services/change-notices.ts'
import { discordGuildGateway } from './services/discord-guild.ts'
import { channelGateway } from './services/gateway.ts'
import { declineGuild } from './services/guild-access.ts'
import { dmGateway, type PomodoroDeps } from './services/pomodoro.ts'
import { createPomodoroEvents } from './services/pomodoro-events.ts'
import { syncTeams } from './services/team-sync.ts'
import { setWebBaseUrl } from './services/web-link.ts'
import { clientDirectory } from './web/directory.ts'
import { startWeb } from './web/start.ts'

const env = loadEnvOrExit()
const db = await openDatabase(env.database)

const ctx: AppContext = {
  db,
  now: () => new Date(),
  // サーバーで決めていないときの時間帯。インタラクションではルーターがサーバーの設定で入れ直す
  timeZone: env.defaultTimeZone,
  // インタラクションの外で使う既定の言葉。インタラクションではルーターが言語ごとに入れ直す
  locale: DEFAULT_LOCALE,
  t: translatorFor(DEFAULT_LOCALE),
  publicLocale: DEFAULT_LOCALE,
  tPublic: translatorFor(DEFAULT_LOCALE),
  pomodoroEvents: createPomodoroEvents(),
  ...(env.web ? { webBaseUrl: env.web.baseUrl } : {}),
  ...(env.guideUrl ? { guideUrl: env.guideUrl } : {}),
}
setWebBaseUrl(env.web?.baseUrl)

// 前回の終了時に送信中だったものを送り直せるようにしておく
await recoverReminders(db, ctx.now())
await recoverAlerts(db, ctx.now())

// いまはスラッシュコマンドとボタンだけなので Guilds インテントで足りる
// メッセージ本文を読む特権インテントは、必要になるまで使わない（docs/constraints.md）
const client = new Client({ intents: [GatewayIntentBits.Guilds] })

const route = createRouter({
  ctx,
  commands,
  menus,
  components,
  modals,
  allowedGuilds: env.allowedGuildIds,
  onError: (error, id) =>
    console.error(`[soda] インタラクションの処理に失敗しました（番号: ${id}）`, error),
})

let stopScheduler: (() => void) | undefined
let stopWeb: (() => Promise<void>) | undefined

const logUnregistered = (guild: { id: string; name: string }) =>
  console.warn(
    `[soda] ${guild.name}（${guild.id}）は ${ENV_KEYS.allowedGuildIds} に無いので、使えなくしています`,
  )

// Bot に登録した絵文字の名前。scripts/upload-emoji.ts で登録する
const TOMATO_EMOJI_NAME = 'soda_tomato'

client.once(Events.ClientReady, (ready) => {
  console.log(
    `[soda] ${ready.user.tag} としてログインしました（${ready.guilds.cache.size} サーバー）`,
  )
  // 書き間違いに気づけるよう、使えなくしているサーバーを起動のたびに出す
  for (const guild of ready.guilds.cache.values()) {
    if (!isGuildAllowed(env.allowedGuildIds, guild.id)) logUnregistered(guild)
  }
  // 登録していなければ絵文字なしで送るので、見つからなくても止めない
  void ready.application.emojis
    .fetch()
    .then((emojis) => {
      const tomato = emojis.find((emoji) => emoji.name === TOMATO_EMOJI_NAME)
      if (tomato) ctx.tomatoEmoji = tomato.toString()
    })
    .catch((error) => console.error('[soda] Bot の絵文字を読めませんでした', error))
  const pomodoro: PomodoroDeps = {
    db,
    dm: dmGateway(ready),
    decor: () => ({
      tomato: ctx.tomatoEmoji,
      ...(env.web ? { webBaseUrl: env.web.baseUrl } : {}),
    }),
    events: ctx.pomodoroEvents,
  }
  // ログインが済むまでは送れないので、スケジューラーはここで始める
  if (env.web) {
    // Web はサーバーの情報（Bot のキャッシュ）を使うので、ログインのあとに立ち上げる
    void startWeb(
      ready,
      db,
      env.web,
      ctx.now,
      pomodoro,
      env.defaultTimeZone,
      env.guideUrl,
      env.policyUrl,
      env.allowedGuildIds,
    )
      .then((stop) => {
        stopWeb = stop
      })
      .catch((error) => console.error('[soda] Web を立ち上げられませんでした', error))
  }
  const deliver = createDiscordDeliver(ready)
  // 毎日のまとめ。DM はポモドーロと同じ道具で送る
  const directory = clientDirectory(ready, env.allowedGuildIds)
  const digests: DigestDeps = {
    db,
    dm: pomodoro.dm,
    guilds: directory.guilds,
    member: directory.member,
    ...(env.web ? { webUrl: env.web.baseUrl } : {}),
  }
  // イベントのチームのロールとチャンネル。作るのに時間がかかるので、見回りが続きから作る
  const guildGateway = discordGuildGateway(ready)
  const gateway = channelGateway(ready)
  // スレッドは親チャンネルの設定に従う。コマンドのスイッチと同じ決まりにする
  const scopeOf: ScopeOf = (guildId, channelId) =>
    channelScopeOf({
      guildId,
      channelId,
      channel: ready.channels.cache.get(channelId) ?? null,
    }) ?? { guildId, channelId, categoryId: null }
  const allowed = env.allowedGuildIds
  const purgeSometimes = throttle(RETENTION_CHECK_MS, async (now) => {
    await purgeSessions(db, now)
    const purged = await purgeLeftGuilds(db, now)
    for (const guildId of purged)
      console.log(`[soda] 外されたサーバー ${guildId} のデータを消しました`)
  })
  const refreshBoardsSometimes = throttle(BOARD_REFRESH_MS, (now) =>
    refreshBoards(
      db,
      now,
      gateway,
      (error) => console.error('[soda] カウントダウンボードを描き直せませんでした', error),
      allowed,
    ),
  )
  stopScheduler = startScheduler({
    tick: async () => {
      const now = ctx.now()
      await runDueReminders(
        db,
        now,
        deliver,
        (error, reminder) =>
          console.error(`[soda] リマインダー ${reminder.id} を送れませんでした`, error),
        allowed,
      )
      await runDueAlerts(
        db,
        now,
        gateway,
        (error) => console.error('[soda] 締め切りのお知らせを送れませんでした', error),
        allowed,
      )
      await runChangeNotices(
        db,
        now,
        gateway,
        scopeOf,
        (error) => console.error('[soda] 変更のお知らせを送れませんでした', error),
        allowed,
      )
      await runDuePomodoros(pomodoro, now, (error, row) =>
        console.error(`[soda] ${row.userId} さんのポモドーロを進められませんでした`, error),
      )
      await runDueDigests(digests, now, (error, row) =>
        console.error(`[soda] ${row.userId} さんに毎日のまとめを送れませんでした`, error),
      )
      await refreshBoardsSometimes(now)
      await syncTeams(db, guildGateway, now, gateway, allowed)
      await purgeSometimes(now)
    },
    onError: (error) => console.error('[soda] スケジューラーでエラーが起きました', error),
  })
})

client.on(Events.InteractionCreate, (interaction) => {
  void route(interaction)
})

// Bot が外されたら、しばらく待ってからそのサーバーのデータを消す（docs/privacy.md）
// Discord の障害で見えなくなっただけのとき（available が false）は外されたとみなさない
client.on(Events.GuildDelete, (guild) => {
  if (!guild.available) return
  void markGuildLeft(db, guild.id, ctx.now()).catch((error) =>
    console.error(`[soda] 外されたサーバー ${guild.id} を記録できませんでした`, error),
  )
})

// 戻ってきたら消す予定を取りやめる。起動したときにも参加中のサーバーごとに届くので、止まっている間に戻ったときも分かる
client.on(Events.GuildCreate, (guild) => {
  if (!isGuildAllowed(env.allowedGuildIds, guild.id)) {
    void declineGuild(db, guild)
      .then((outcome) => {
        if (outcome === 'kept') logUnregistered(guild)
        else console.log(`[soda] 登録していないサーバー ${guild.id} に招待されたので抜けました`)
      })
      .catch((error) =>
        console.error(`[soda] サーバー ${guild.id} から抜けられませんでした`, error),
      )
  }
  void markGuildReturned(db, guild.id, ctx.now()).catch((error) =>
    console.error(`[soda] サーバー ${guild.id} の記録を戻せませんでした`, error),
  )
})

// Ctrl+C やクラウドの停止シグナルで止めたとき、接続をきちんと閉じてから終了する
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    stopScheduler?.()
    void Promise.all([stopWeb?.(), client.destroy()]).finally(() => process.exit(0))
  })
}

await client.login(env.discordToken)
