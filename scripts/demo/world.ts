import type { Database } from '../../src/db/client.ts'
import {
  createEvent,
  createTeam,
  joinTeam,
  listTeams,
  registerParticipant,
  saveTeamDiscord,
  setTeamSync,
} from '../../src/db/events.ts'
import { createHelpRequest, saveHelpPost } from '../../src/db/help-requests.ts'
import { addKeyPoint } from '../../src/db/key-points.ts'
import { setFavorite } from '../../src/db/project-list.ts'
import {
  addDeadline,
  closeDeadline,
  createProject,
  endProject,
  saveProjectBoard,
  setProjectVisibility,
} from '../../src/db/projects.ts'
import { createReminder, markSent } from '../../src/db/reminders.ts'
import { writeOverride } from '../../src/db/settings.ts'
import {
  createTask,
  joinProject,
  listTasks,
  reviewSubmission,
  saveSubmission,
  updateTask,
} from '../../src/db/tasks.ts'
import { runDueDigests } from '../../src/scheduler/digests.ts'
import { runDuePomodoros } from '../../src/scheduler/pomodoros.ts'
import { missingPermissionsError } from '../../src/services/discord-guild.ts'
import type { ChannelGateway } from '../../src/services/gateway.ts'
import { changePomodoro, type DmGateway, type PomodoroDeps } from '../../src/services/pomodoro.ts'
import { createPomodoroEvents } from '../../src/services/pomodoro-events.ts'
import type { WebAuth, WebDeps } from '../../src/web/app.ts'
import type {
  ChannelSummary,
  DiscordDirectory,
  TeamChannelOption,
} from '../../src/web/directory.ts'

// デモの中身。架空のサーバーと、そこで進んでいるプロジェクトを、渡された DB に作る
// 手元のデモ（scripts/preview-web.ts）・使い方のガイドの画像・公開するデモのサイト（scripts/demo/browser/）で同じものを使う
// ブラウザの中でも動かすので、Node の機能と環境変数は使わない

const GUILD = '900000000000000001'
const ids = {
  dev: '900000000000000010',
  general: '900000000000000011',
  programming: '900000000000000012',
  design: '900000000000000013',
  notice: '900000000000000020',
  announcements: '900000000000000021',
  random: '900000000000000030',
  teams: '900000000000000050',
  teamRole: '900000000000000204',
  art: '900000000000000040',
}
// 表が縦にスクロールするくらいチャンネルを増やす。スクロールしたときの見出しの重なりを確かめるため
const ART_CHANNELS = [
  'キャラクター',
  '背景',
  'UI',
  'エフェクト',
  'アニメーション',
  '3D',
  'ロゴ',
  '資料',
]
const USER = '900000000000000099'

/** ログインする人。権限ごとの見え方を確かめるために変える */
export type DemoRole = 'admin' | 'leader' | 'member'

export type DemoOptions = {
  baseUrl: string
  // leader … チームソーダのリーダー（あおい）、member … チームソーダのメンバー（はると）。どちらもサーバーの管理者ではない
  as?: DemoRole
  /** DM やボードを送る代わりに、送ったことを知らせる先 */
  log?: (text: string) => void
  // 境目の見た目を確かめるための数。SODA_PREVIEW_ で始まる環境変数から渡す
  teams?: number
  tasks?: number
  reminders?: number
  few?: boolean
}

export type Demo = {
  deps: WebDeps
  auth: Extract<WebAuth, { kind: 'preview' }>
  /** 時刻が来たものを進める。15秒ごとに呼ぶ */
  tick: () => Promise<void>
}

export async function createDemo(db: Database, options: DemoOptions): Promise<Demo> {
  const AS = options.as ?? 'admin'
  const LOGIN =
    AS === 'leader' ? '900000000000001000' : AS === 'member' ? '900000000000001001' : USER
  const log = options.log ?? (() => {})
  const now = new Date()
  const days = (n: number) => new Date(now.getTime() + n * 24 * 60 * 60_000)

  const channels: ChannelSummary[] = [
    { id: ids.dev, name: '開発', kind: 'category', parentId: null, position: 0 },
    { id: ids.general, name: 'general', kind: 'text', parentId: ids.dev, position: 1 },
    { id: ids.programming, name: 'プログラム', kind: 'text', parentId: ids.dev, position: 2 },
    { id: ids.design, name: 'デザイン', kind: 'text', parentId: ids.dev, position: 3 },
    { id: ids.notice, name: '告知', kind: 'category', parentId: null, position: 4 },
    { id: ids.announcements, name: 'お知らせ', kind: 'text', parentId: ids.notice, position: 5 },
    { id: ids.random, name: '雑談', kind: 'text', parentId: null, position: 6 },
    { id: ids.art, name: 'アート', kind: 'category', parentId: null, position: 7 },
    { id: ids.teams, name: '班', kind: 'category', parentId: null, position: 20 },
    ...ART_CHANNELS.map((name, i) => ({
      id: `9000000000000004${i + 1}`,
      name,
      kind: 'text' as const,
      parentId: ids.art,
      position: 8 + i,
    })),
  ]

  // 既存のチャンネルを使うチームのため。選べない理由（使用中・Bot に権限が無い）も一通り出るようにする
  const teamChannels: TeamChannelOption[] = [
    ...channels
      .filter((ch) => ch.kind === 'text')
      .map((ch) => ({ ...ch, kind: 'text' as const, usable: ch.id !== ids.announcements })),
    ...['1班', '2班', '3班'].flatMap((name, i) => [
      {
        id: `90000000000000006${i}`,
        name,
        kind: 'text' as const,
        parentId: ids.teams,
        position: 21 + i,
        usable: i !== 2,
      },
      {
        id: `90000000000000007${i}`,
        name: `${name} 通話`,
        kind: 'voice' as const,
        parentId: ids.teams,
        position: 31 + i,
        usable: i !== 2,
      },
    ]),
  ]

  const directory: DiscordDirectory = {
    guilds: () => [{ id: GUILD, name: 'ゲーム制作チーム（デモ）', iconUrl: null }],
    channels: () => channels,
    // 「お知らせ」だけは管理の権限が無い、という設定にして、変えられない欄の見え方も確かめられるようにする
    member: async (_guildId, userId) => ({
      // イベントにするとき、担当が運営かを1人ずつ見るので、ログインしている人以外も見分ける
      manageGuild: userId === USER,
      roleIds: [],
      // リーダーとメンバーは何も変えられない。サーバーの設定に機能のオン・オフの表が出ないことを確かめるため
      manageChannel: (id) => LOGIN === USER && id !== ids.announcements && id !== ids.notice,
      // 「お知らせ」には書き込めない、という設定にして、ボードを出す先の選択肢から外れることを確かめる
      canPost: (id) =>
        id !== ids.announcements && channels.some((c) => c.id === id && c.kind === 'text'),
      // メンター（はると）は general の過去の発言を読めない、という設定にして、要点が出ないことを確かめる
      canView: (id) =>
        !(AS === 'member' && id === ids.general) &&
        (channels.some((c) => c.id === id && c.kind === 'text') ||
          teamChannels.some((c) => c.id === id)),
    }),
    teamRoles: () => [
      { id: '900000000000000200', name: '管理者', blocked: 'powerful' },
      { id: '900000000000000201', name: '運営', blocked: 'above-bot' },
      { id: ids.teamRole, name: '1班', blocked: null },
      { id: '900000000000000205', name: '2班', blocked: null },
      { id: '900000000000000206', name: '3班', blocked: null },
    ],
    teamChannels: () => teamChannels,
    roles: () => [
      { id: '900000000000000201', name: '運営' },
      { id: '900000000000000202', name: 'メンター' },
      { id: '900000000000000203', name: '参加者' },
    ],
  }

  // --- デモのデータ ---

  const settings: [
    scope: 'guild' | 'category' | 'channel',
    scopeId: string,
    feature: 'remind' | 'later-reply' | 'key-points' | 'deadlines' | 'polls',
    enabled: boolean,
  ][] = [
    ['category', ids.notice, 'later-reply', false],
    ['category', ids.notice, 'polls', false],
    ['channel', ids.random, 'deadlines', false],
    ['channel', ids.design, 'polls', true],
    ['guild', GUILD, 'polls', false],
  ]
  for (const [scope, scopeId, feature, enabled] of settings) {
    await writeOverride(db, { guildId: GUILD, scope, scopeId, feature, enabled, userId: USER }, now)
  }

  const jam = await createProject(
    db,
    { guildId: GUILD, channelId: ids.general, name: 'ゲームジャム2027', createdBy: USER },
    days(-24),
  )
  if (!jam) throw new Error('デモのプロジェクトを作れませんでした')
  // ボードが出ている状態。「…」の「ボードを開く」を確かめるため（リンクの先は無い）
  await saveProjectBoard(
    db,
    jam.id,
    { channelId: ids.general, messageId: '900000000000000301', signature: null },
    now,
  )

  // 締め切りまでまだ余裕がある（残り 98%）プロジェクト。ゲージの満タンに近い見た目を確かめる
  const docs = await createProject(
    db,
    { guildId: GUILD, channelId: ids.general, name: 'ドキュメント整備', createdBy: USER },
    days(-0.2),
  )
  if (!docs) throw new Error('デモのプロジェクトを作れませんでした')
  await addDeadline(
    db,
    { projectId: docs.id, title: '遊び方ページ', dueAt: days(9.8), createdBy: USER },
    days(-0.2),
  )
  // 作った当日のプロジェクト。メンバーとタスクが少しだけ（グラフの点が1つの境目）
  await joinProject(
    db,
    { projectId: docs.id, userId: USER, displayName: 'デモの利用者', role: 'leader' },
    days(-0.2),
  )
  await joinProject(
    db,
    { projectId: docs.id, userId: '900000000000000098', displayName: 'みなと', role: 'member' },
    days(-0.1),
  )
  for (const [title, assignee] of [
    ['遊び方の文章を書く', USER],
    ['スクリーンショットを撮る', null],
    // 運営でない人の担当。イベントにするときの確認に「未割り当てに戻ります」が出る
    ['誤字を直す', '900000000000000098'],
  ] as const) {
    await createTask(
      db,
      {
        projectId: docs.id,
        guildId: GUILD,
        teamId: null,
        deadlineId: null,
        title,
        assigneeId: assignee,
        createdBy: USER,
      },
      days(-0.1),
    )
  }

  const add = (title: string, due: number, created: number, description?: string) =>
    addDeadline(
      db,
      {
        projectId: jam.id,
        title,
        dueAt: days(due),
        createdBy: USER,
        ...(description ? { description } : {}),
      },
      days(created),
    )

  const plan = await add('企画書の提出', -17, -24)
  await closeDeadline(db, plan.id, 'done', USER, days(-18))
  const proto = await add('プロトタイプ', -8, -20)
  await closeDeadline(db, proto.id, 'done', USER, days(-9))
  const art = await add('キービジュアル', -2, -15)
  const cut = await add('BGM 3曲', 6, -12)
  await closeDeadline(db, cut.id, 'cancelled', USER, days(-5))
  const alpha = await add(
    'アルファ版',
    0.5,
    -14,
    // 説明の境目。長いもの（畳む）・1行・リンク入りを混ぜる
    '最初から最後まで遊べる実行ファイル\n操作の説明を書いたテキスト\nスクリーンショット3枚\n\n1つのフォルダーに入れて、共有リンクを提出してください。書き方の見本: https://example.com/soda/sample-submission',
  )
  await add('ベータ版', 9, -10, '審査員が遊ぶ版。Windows で動くもの')
  await add('提出（本番）', 21, -24)

  // ゲームジャムはイベントにする。チームの数や状態は SODA_PREVIEW_TEAMS で変えられる（境目を確かめるため）
  await createEvent(
    db,
    {
      projectId: jam.id,
      guildId: GUILD,
      joinMode: 'both',
      maxTeamSize: 4,
      organizerRoleId: null,
      createdBy: USER,
    },
    days(-24),
  )
  // 運営のタスク。担当のあるもの・無いもの・締め切りの付いたもの
  await joinProject(
    db,
    { projectId: jam.id, userId: USER, displayName: 'デモの利用者', role: 'member' },
    days(-24),
  )
  for (const [title, assigneeId, deadlineId] of [
    ['審査員に連絡する', USER, alpha.id],
    ['配信の台本を書く', null, alpha.id],
    ['賞品を決める', null, null],
  ] as const) {
    await createTask(
      db,
      {
        projectId: jam.id,
        guildId: GUILD,
        teamId: null,
        deadlineId,
        title,
        assigneeId,
        createdBy: USER,
      },
      days(-6),
    )
  }
  const TEAM_COUNT = options.teams ?? 4
  const PLAYERS = [
    'あおい',
    'はると',
    'ゆい',
    'そうた',
    'めい',
    'りく',
    'こはる',
    'ゆうと',
    'さくら',
  ]
  const playerId = (i: number) => `9000000000000010${String(i).padStart(2, '0')}`
  for (const [i, name] of PLAYERS.entries()) {
    await registerParticipant(db, jam.id, playerId(i), name, days(-20 + i))
  }
  const teamNames = ['チームソーダ', 'レモネード', 'ラムネ', 'クリームソーダ']
  for (let i = 0; i < TEAM_COUNT; i++) {
    const team = await createTeam(
      db,
      {
        projectId: jam.id,
        name: teamNames[i] ?? `チーム${i + 1}`,
        capacity: null,
        recruiting: i % 2 === 0,
        createdBy: USER,
        // 4つ目は既存のロールとチャンネルを使い、ボイスチャンネルは使わない
        ...(i === 3
          ? { places: { role: ids.teamRole, text: '900000000000000060', voice: 'none' } }
          : {}),
      },
      days(-19),
    )
    if (!team) continue
    // 1つ目のチームは定員ちょうど（4人）、2つ目は2人、残りは空
    const members = i === 0 ? [0, 1, 2, 3] : i === 1 ? [4, 5] : []
    for (const [m, player] of members.entries()) {
      await joinTeam(
        db,
        {
          teamId: team.id,
          userId: playerId(player),
          role: m === 0 ? 'leader' : 'member',
          addedBy: USER,
          by: 'assign',
          event: {
            joinMode: 'both',
            maxTeamSize: 4,
            registrationOpen: true,
            formationLocked: false,
            organizerRoleId: null,
          },
        },
        days(-18),
      )
    }
    // 作り終えたチーム・作っている途中（2つ目）・失敗したチーム（3つ目）を混ぜる
    if (i !== 1) {
      await setTeamSync(
        db,
        team.id,
        i === 2
          ? { ok: false, error: missingPermissionsError(['ManageRoles', 'ManageChannels']) }
          : { ok: true },
        days(-18),
      )
    }
  }

  // 1つ目のチームのタスク。日をまたいで作って終えて、残りの推移が上下するようにする
  // 数は SODA_PREVIEW_TASKS で変えられる（多いときのスクロール、0件の境目を確かめるため）
  const soda = (await listTeams(db, jam.id))[0]
  const TASK_COUNT = options.tasks ?? 12
  if (soda) {
    const deadlineFor = [proto.id, art.id, art.id, null]
    const titles = [
      'タイトル画面',
      '主人公の歩き',
      'ジャンプの手触り',
      'キービジュアルのラフ',
      '色を決める',
      'BGM を探す',
      '効果音',
      'ステージ1',
      'ステージ2',
      'ボス',
      '遊び方の画面',
      '提出用の動画',
    ]
    for (let i = 0; i < TASK_COUNT; i++) {
      const task = await createTask(
        db,
        {
          projectId: jam.id,
          guildId: GUILD,
          teamId: soda.id,
          deadlineId: deadlineFor[i % deadlineFor.length] ?? null,
          title: titles[i % titles.length] ?? `タスク${i + 1}`,
          assigneeId: i % 3 === 2 ? null : playerId(i % 4),
          createdBy: playerId(0),
        },
        days(-18 + i),
      )
      // プロトタイプのタスクは全部、ほかは半分くらい終える
      if (task.deadlineId === proto.id || i % 2 === 0) {
        await updateTask(db, task.id, { status: 'done' }, playerId(0), task.version, days(-15 + i))
      }
    }
    // はると（--as=member）のホームに、1週間以内の締め切りのタスクと締め切りの無いタスクも出す
    for (const [title, deadlineId, description] of [
      [
        'タイトルのロゴ',
        alpha.id,
        '横長と正方形の2つ\n背景は透明にする\n参考: https://example.com/logo（色はあとで決める）',
      ],
      ['クレジット', null, '全員の名前と、使った素材の配布元'],
    ] as const) {
      await createTask(
        db,
        {
          projectId: jam.id,
          guildId: GUILD,
          teamId: soda.id,
          deadlineId,
          title,
          description,
          assigneeId: playerId(1),
          createdBy: playerId(0),
        },
        days(-3),
      )
    }
    await saveTeamDiscord(db, soda.id, { textChannelId: ids.general })
    // ヘルプの依頼。タスクに付いたもの（投稿あり）と、タスクの無いもの（投稿できていない）
    const logo = (await listTasks(db, jam.id, soda.id)).find(
      (task) => task.title === 'タイトルのロゴ',
    )
    const help = (taskId: number | null, content: string, by: string, at: Date) =>
      createHelpRequest(
        db,
        { projectId: jam.id, guildId: GUILD, teamId: soda.id, taskId, content, createdBy: by },
        at,
      )
    const asked = await help(
      logo?.id ?? null,
      '透過 PNG で書き出すと、ふちが白く残ります\n使っているのは https://example.com/tool です',
      playerId(1),
      days(-0.4),
    )
    await saveHelpPost(db, asked.request.id, {
      channelId: ids.general,
      messageId: '900000000000009901',
    })
    await help(null, 'Unity のプロジェクトが開けません', playerId(3), days(-0.1))
    // 提出の確認の3つの状態を並べる
    // プロトタイプは締め切りのあとに出し直して確認済み、キービジュアルは修正依頼、アルファ版は確認待ち
    const submit = (deadlineId: number, url: string, by: string, at: Date) =>
      saveSubmission(db, { projectId: jam.id, deadlineId, teamId: soda.id, url, by }, at)
    await submit(
      proto.id,
      'https://drive.google.com/drive/folders/demo-prototype',
      playerId(1),
      days(-7.5),
    )
    await reviewSubmission(
      db,
      { deadlineId: proto.id, teamId: soda.id, review: { status: 'approved' }, by: playerId(0) },
      days(-7),
    )
    await submit(art.id, 'https://drive.google.com/file/d/demo-key-visual', playerId(2), days(-2.5))
    await reviewSubmission(
      db,
      {
        deadlineId: art.id,
        teamId: soda.id,
        review: {
          status: 'changes',
          note: 'ロゴが小さくてスマホで読めないので、1.5倍くらいにしてください。背景の青ももう少し明るく',
        },
        by: playerId(0),
      },
      days(-2),
    )
    await submit(
      alpha.id,
      'https://drive.google.com/drive/folders/demo-alpha',
      playerId(1),
      days(-0.2),
    )
  }

  // デモの利用者のホームに出すもの。過ぎたのに完了にしていない締め切りと、3日後の締め切り
  const sound = await createProject(
    db,
    { guildId: GUILD, channelId: ids.general, name: 'サウンド', createdBy: USER },
    days(-5),
  )
  if (sound) {
    await joinProject(
      db,
      { projectId: sound.id, userId: USER, displayName: 'デモの利用者', role: 'leader' },
      days(-5),
    )
    const effects = await addDeadline(
      db,
      { projectId: sound.id, title: '効果音の差し替え', dueAt: days(3), createdBy: USER },
      days(-5),
    )
    const mix = await addDeadline(
      db,
      { projectId: sound.id, title: 'ミックスの確認', dueAt: days(-1), createdBy: USER },
      days(-5),
    )
    for (const [title, deadlineId] of [
      ['足音を録る', effects.id],
      ['ミックスを聞き比べる', mix.id],
      ['音量をそろえる', null],
    ] as const) {
      await createTask(
        db,
        {
          projectId: sound.id,
          guildId: GUILD,
          teamId: null,
          deadlineId,
          title,
          assigneeId: USER,
          createdBy: USER,
        },
        days(-4),
      )
    }
  }

  // 人とチームの多いイベント。名前の検索欄（人10人・チーム8つを超えたら出る）を確かめるため
  // 表示名はひらがな・カタカナ・英字を混ぜる（そろえて比べるか確かめるため）
  const autumn = await createProject(
    db,
    { guildId: GUILD, channelId: ids.general, name: '秋のゲームジャム', createdBy: USER },
    days(-3),
  )
  if (autumn) {
    const event = {
      joinMode: 'assign' as const,
      maxTeamSize: 4,
      registrationOpen: true,
      formationLocked: false,
      organizerRoleId: null,
    }
    await createEvent(
      db,
      { projectId: autumn.id, guildId: GUILD, ...event, createdBy: USER },
      days(-3),
    )
    const crowd = [
      'あかり',
      'いつき',
      'うみ',
      'えま',
      'おうすけ',
      'かなで',
      'きょうか',
      'くるみ',
      'けんた',
      'こうき',
      'さな',
      'しおん',
      'すず',
      'せな',
      'そら',
      'たいが',
      'ちひろ',
      'つばさ',
      'てつや',
      'ともや',
      'ナオ',
      'ニコ',
      'ヌイ',
      'ネネ',
      'ノア',
      'ハルカ',
      'ヒナタ',
      'フウカ',
      'ヘイジ',
      'ホノカ',
      'Ken',
      'Mia',
      'Leo',
      'Rin_dev',
      'yuzu',
      'まる',
      'みのり',
      'むつき',
      'めぐ',
      'もも',
    ]
    const crowdId = (i: number) => `9000000000000020${String(i).padStart(2, '0')}`
    for (const [i, name] of crowd.entries()) {
      await registerParticipant(db, autumn.id, crowdId(i), name, days(-2.9 + i * 0.01))
    }
    const crowdTeams = [
      'サイダー',
      'ジンジャーエール',
      'トニック',
      'コーラ',
      'メロンソーダ',
      'ゆずソーダ',
      'ピーチ',
      'ブルーハワイ',
      'グレープ',
      'ライチ',
      'マスカット',
      'ミント',
    ]
    // 前の8チームに2〜3人ずつ入れ、残りの人はチームが決まっていない
    let next = 0
    for (const [i, name] of crowdTeams.entries()) {
      const team = await createTeam(
        db,
        { projectId: autumn.id, name, capacity: null, recruiting: false, createdBy: USER },
        days(-2.5),
      )
      if (!team) continue
      const size = i < 8 ? 2 + (i % 2) : 0
      for (let m = 0; m < size; m++) {
        await joinTeam(
          db,
          {
            teamId: team.id,
            userId: crowdId(next),
            role: m === 0 ? 'leader' : 'member',
            addedBy: USER,
            by: 'assign',
            event,
          },
          days(-2),
        )
        next += 1
      }
      // メンバーを入れると「反映しています」に戻るので、入れ終えてから作り終えたことにする
      await setTeamSync(db, team.id, { ok: true }, days(-2))
    }
  }

  // メンバーの多いプロジェクト。タスクのメンバーの欄の検索欄を確かめるため
  const localize = await createProject(
    db,
    { guildId: GUILD, channelId: ids.general, name: 'ローカライズ', createdBy: USER },
    days(-1),
  )
  if (localize) {
    await joinProject(
      db,
      { projectId: localize.id, userId: USER, displayName: 'デモの利用者', role: 'leader' },
      days(-1),
    )
    const translators = [
      'あんな',
      'いろは',
      'エリック',
      'おと',
      'カイ',
      'きらら',
      'Sam',
      'Lina',
      'ちさと',
      'てる',
      'なぎ',
      'ひかる',
    ]
    for (const [i, name] of translators.entries()) {
      await joinProject(
        db,
        {
          projectId: localize.id,
          userId: `9000000000000030${String(i).padStart(2, '0')}`,
          displayName: name,
          role: 'member',
        },
        days(-1),
      )
    }
    await createTask(
      db,
      {
        projectId: localize.id,
        guildId: GUILD,
        teamId: null,
        deadlineId: null,
        title: '英語のメニューを訳す',
        assigneeId: null,
        createdBy: USER,
      },
      days(-1),
    )
  }

  const spring = await createProject(
    db,
    { guildId: GUILD, channelId: ids.programming, name: '春のハッカソン', createdBy: USER },
    days(-120),
  )
  if (spring) {
    const first = await addDeadline(
      db,
      { projectId: spring.id, title: '中間発表', dueAt: days(-100), createdBy: USER },
      days(-118),
    )
    await closeDeadline(db, first.id, 'done', USER, days(-101))
    const last = await addDeadline(
      db,
      { projectId: spring.id, title: '最終発表', dueAt: days(-90), createdBy: USER },
      days(-115),
    )
    await closeDeadline(db, last.id, 'done', USER, days(-90))
    await endProject(db, spring.id, days(-89))
  }

  // 一覧のスクロール・検索・条件を確かめるための、数をそろえる分（上のものと合わせて15件以上）
  // 急ぎ・1週間の境目・締め切り無し・過ぎた締め切りだけ・終了・長い名前を混ぜる
  const MORE: {
    name: string
    due?: number
    ended?: boolean
    event?: boolean
    joined?: boolean
    favorite?: boolean
    /** サーバーの全員が見られる */
    open?: boolean
  }[] = [
    { name: '冬のゲームジャム', due: 20, event: true },
    { name: '新人歓迎ハッカソン', event: true },
    { name: '夏のゲームジャム', due: -120, ended: true, event: true, favorite: true },
    { name: '体験版の公開', due: 0.2, joined: true },
    { name: '公式サイト', due: 6.9, open: true },
    { name: 'ストアページの文章とスクリーンショットの用意（日本語・英語・中国語）', due: 7.2 },
    { name: 'トレーラー', due: 30, joined: true, favorite: true },
    { name: 'バグ修正', joined: true },
    { name: '過ぎた締め切りだけ', due: -3 },
    { name: 'ＵＩの作り直し', open: true },
    { name: '前作のアップデート', due: -200, ended: true, joined: true },
  ]
  for (const [i, item] of (options.few ? [] : MORE).entries()) {
    const created = item.ended ? days(-220 + i) : days(-30 + i)
    const row = await createProject(
      db,
      { guildId: GUILD, channelId: ids.general, name: item.name, createdBy: playerId(2) },
      created,
    )
    if (!row) throw new Error('デモのプロジェクトを作れませんでした')
    if (item.open) await setProjectVisibility(db, row.id, 'public', created)
    if (item.event) {
      await createEvent(
        db,
        {
          projectId: row.id,
          guildId: GUILD,
          joinMode: 'both',
          maxTeamSize: 4,
          organizerRoleId: null,
          createdBy: playerId(2),
        },
        created,
      )
    }
    if (item.due !== undefined) {
      await addDeadline(
        db,
        { projectId: row.id, title: '提出', dueAt: days(item.due), createdBy: playerId(2) },
        created,
      )
    }
    if (item.joined) {
      await joinProject(
        db,
        { projectId: row.id, userId: LOGIN, displayName: 'デモの利用者', role: 'member' },
        created,
      )
    }
    if (item.favorite) await setFavorite(db, { userId: LOGIN, projectId: row.id }, true, created)
    if (item.ended) await endProject(db, row.id, days(-100))
  }

  // general の要点。カードに出す3件を超えるようにして「すべて見る」を確かめる
  const KEY_POINT_NOTES = [
    'ジャムのテーマは「つながり」',
    '中間提出は動画1分以内',
    'BGM はフリー素材のみ（クレジット必須）',
    '金曜21時に定例',
    '解像度は 1280×720 に固定',
  ]
  for (const [i, note] of KEY_POINT_NOTES.entries()) {
    await addKeyPoint(
      db,
      {
        guildId: GUILD,
        channelId: ids.general,
        messageId: `90000000000000800${i}`,
        messageUrl: `https://discord.com/channels/${GUILD}/${ids.general}/90000000000000800${i}`,
        authorId: USER,
        addedBy: USER,
        note,
      },
      days(-10 + i),
    )
  }

  // ログインする人のリマインダーとあとで返信。届いたもの・もうすぐ・先のもの・下書き（出ない）を混ぜる
  // 数は SODA_PREVIEW_REMINDERS で変えられる（0件の文言と、多いときの長さを確かめるため）
  const REMINDER_SAMPLES = [
    {
      kind: 'later-reply',
      content: 'はるとさんの質問（当たり判定の大きさ）に返事する',
      at: -0.1,
      sent: true,
    },
    { kind: 'remind', content: 'BGM の候補を3つ聞き比べる', at: -1.5, sent: true },
    { kind: 'remind', content: '中間提出の動画を撮る', at: 0.25, sent: false },
    { kind: 'later-reply', content: 'めいさんのキャラ案にコメントする', at: 1, sent: false },
    { kind: 'remind', content: 'ふりかえりの日程を決める', at: 6, sent: false },
  ] as const
  const reminderCount = options.reminders ?? REMINDER_SAMPLES.length
  for (let i = 0; i < reminderCount; i += 1) {
    const sample = REMINDER_SAMPLES[i % REMINDER_SAMPLES.length]
    if (!sample) break
    const row = await createReminder(
      db,
      {
        kind: sample.kind,
        guildId: GUILD,
        channelId: ids.general,
        userId: LOGIN,
        deliver: 'channel',
        content: sample.content,
        dueAt: days(sample.at + Math.floor(i / REMINDER_SAMPLES.length) * 7),
        ...(sample.kind === 'later-reply'
          ? {
              sourceUrl: `https://discord.com/channels/${GUILD}/${ids.general}/9000000000000099${i}`,
            }
          : {}),
      },
      days(-3),
    )
    if (sample.sent) {
      await markSent(
        db,
        row.id,
        { channelId: ids.general, messageId: `preview-reminder-${i}` },
        now,
      )
    }
  }

  // DM は送らず、送ったことだけを表示する
  let dmCount = 0
  const dm: DmGateway = {
    send: async (userId) => {
      dmCount += 1
      log(`${userId} さんに DM を送った（ポモドーロ）`)
      return { channelId: 'preview-dm', messageId: `preview-${dmCount}` }
    },
    edit: async () => {},
    remove: async () => {},
  }
  const pomodoro: PomodoroDeps = { db, dm, events: createPomodoroEvents() }
  // 作業を始めて7分たったところ
  await changePomodoro(pomodoro, USER, 'start', new Date(now.getTime() - 7 * 60_000))
  // Bot の見回りと同じく、区切りを進めて DM を送る。毎日のまとめも送り、送った中身の文字数だけを表示する
  const tick = async () => {
    await runDuePomodoros(pomodoro, new Date())
    await runDueDigests(
      {
        db,
        dm: {
          send: async (userId, message) => {
            const text = JSON.stringify(message.components.map((c) => c.toJSON()))
            log(`${userId} さんに毎日のまとめを送った（${text.length}字）`)
            return { channelId: 'preview-dm', messageId: 'preview-digest' }
          },
        },
        guilds: () => directory.guilds(),
        webUrl: options.baseUrl,
      },
      new Date(),
    )
  }

  // ボードは Discord に送らず、送ったことだけを表示する
  let posted = 0
  const boards: ChannelGateway = {
    send: async (channelId) => {
      posted += 1
      log(`${channelId} にボードを出した`)
      return { channelId, messageId: `preview-board-${posted}` }
    },
    edit: async () => {},
    remove: async () => {},
    pin: async () => {},
  }

  const auth: Demo['auth'] = {
    kind: 'preview',
    // デモの間だけの鍵。止めれば消える
    sessionSecret: crypto.randomUUID() + crypto.randomUUID(),
    user: {
      userId: LOGIN,
      username: AS === 'leader' ? 'あおい' : AS === 'member' ? 'はると' : 'デモの利用者',
      avatarUrl: null,
      guildIds: [GUILD],
    },
  }
  return {
    auth,
    tick,
    deps: {
      db,
      now: () => new Date(),
      baseUrl: options.baseUrl,
      directory,
      auth,
      pomodoro,
      channels: boards,
      // 招待 URL の形を見るためのデモの ID。開いても Discord では使えない
      applicationId: '900000000000000999',
    },
  }
}
