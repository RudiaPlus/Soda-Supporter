import { sql } from 'drizzle-orm'
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import type { DeadlineSnapshot, ProjectSnapshot, TaskSnapshot } from '../core/change-notices.ts'
import { pomodoroPhases, pomodoroStatuses } from '../core/pomodoro.ts'
import { placeSources } from '../core/team-places.ts'

// Discord の ID は 64bit 整数で JavaScript の number に収まらないため、すべて text で持つ
// 日時は UTC のミリ秒（timestamp_ms）で保存し、表示するときにタイムゾーンへ変換する

export const reminderStatuses = [
  // 「あとで返信する」で時刻を選ぶ前の下書き
  'draft',
  'scheduled',
  // 送信中。二重送信を防ぐため、送る直前にこの状態へ切り替えてから送る
  'sending',
  'sent',
  'done',
  'cancelled',
  'failed',
] as const
export type ReminderStatus = (typeof reminderStatuses)[number]

export const reminderKinds = ['remind', 'later-reply'] as const
export type ReminderKind = (typeof reminderKinds)[number]

export const deliveryTargets = ['channel', 'dm'] as const
export type DeliveryTarget = (typeof deliveryTargets)[number]

export const reminders = sqliteTable(
  'reminders',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind', { enum: reminderKinds }).notNull(),
    status: text('status', { enum: reminderStatuses }).notNull(),
    guildId: text('guild_id'),
    channelId: text('channel_id').notNull(),
    // 知らせる相手（= 作った人）
    userId: text('user_id').notNull(),
    deliver: text('deliver', { enum: deliveryTargets }).notNull(),
    content: text('content').notNull(),
    // 「あとで返信する」の元メッセージへのリンク
    sourceUrl: text('source_url'),
    dueAt: integer('due_at', { mode: 'timestamp_ms' }),
    attempts: integer('attempts').notNull().default(0),
    // 送ったメッセージ。完了にしたときに編集するため
    deliveredChannelId: text('delivered_channel_id'),
    deliveredMessageId: text('delivered_message_id'),
    // 作った人の言語。時間が来て送るお知らせを、この言語で作る（古い行は null で既定の言語）
    locale: text('locale'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    // スケジューラーが毎回引く条件
    index('reminders_due_idx').on(table.status, table.dueAt),
    index('reminders_user_idx').on(table.userId, table.status),
  ],
)

export const keyPoints = sqliteTable(
  'key_points',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    guildId: text('guild_id'),
    channelId: text('channel_id').notNull(),
    messageId: text('message_id').notNull(),
    messageUrl: text('message_url').notNull(),
    // 元の発言をした人
    authorId: text('author_id').notNull(),
    // 要点に追加した人
    addedBy: text('added_by').notNull(),
    note: text('note').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('key_points_channel_idx').on(table.channelId, table.createdAt),
    // 同じ発言を何度も追加しないように
    uniqueIndex('key_points_message_uq').on(table.channelId, table.messageId),
  ],
)

// チャンネルに共有した要点ボードのメッセージ。要点が増えたら同じメッセージを編集して更新する
export const keyPointBoards = sqliteTable('key_point_boards', {
  channelId: text('channel_id').primaryKey(),
  messageId: text('message_id').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export type Reminder = typeof reminders.$inferSelect
export type KeyPoint = typeof keyPoints.$inferSelect

// プロジェクト：締め切りをまとめる単位。数か月のハッカソンなら「ハッカソン2027」のように1つ作る
export const projectStatuses = ['active', 'ended'] as const

// members: メンバーだけが見られる / public: サーバーの全員が見られる
export const projectVisibilities = ['members', 'public'] as const
export type ProjectVisibility = (typeof projectVisibilities)[number]

export const projects = sqliteTable(
  'projects',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    guildId: text('guild_id').notNull(),
    // カウントダウンボードとお知らせを出すチャンネル
    channelId: text('channel_id').notNull(),
    name: text('name').notNull(),
    createdBy: text('created_by').notNull(),
    status: text('status', { enum: projectStatuses }).notNull(),
    // Web とコマンドで見られる人。Discord に投稿したボードは、チャンネルを見られる人の全員に見える
    visibility: text('visibility', { enum: projectVisibilities }).notNull().default('members'),
    // カウントダウンボードのメッセージ。新しく投稿せず、これを編集し続ける
    boardMessageId: text('board_message_id'),
    // 最後に描いたボードの指紋。中身が変わらないときに編集を飛ばし、API の呼び出しを減らすため
    boardSignature: text('board_signature'),
    // カレンダー購読 URL の秘密の部分。知っている人だけが締め切りを購読できる。作り直すと古い URL は使えなくなる
    icsToken: text('ics_token'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('projects_guild_idx').on(table.guildId, table.status),
    // 名前で選べるよう、同じサーバーで同じ名前は作れないようにする
    uniqueIndex('projects_name_uq').on(table.guildId, table.name),
    uniqueIndex('projects_ics_uq').on(table.icsToken),
  ],
)

export const deadlineStatuses = ['open', 'done', 'cancelled'] as const

export const deadlines = sqliteTable(
  'deadlines',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    // 提出物の説明。何を提出すれば完了か（書いていなければ空）
    description: text('description'),
    dueAt: integer('due_at', { mode: 'timestamp_ms' }).notNull(),
    status: text('status', { enum: deadlineStatuses }).notNull(),
    createdBy: text('created_by').notNull(),
    // 完了にした人と日時。ボードで「誰が片付けたか」を見せるため
    closedBy: text('closed_by'),
    closedAt: integer('closed_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('deadlines_project_idx').on(table.projectId, table.status, table.dueAt)],
)

export const alertStatuses = ['scheduled', 'sending', 'sent', 'failed'] as const

// 締め切りのお知らせ（1週間前・3日前…）。リマインダーと同じく DB に置いて、再起動しても送れるようにする
export const deadlineAlerts = sqliteTable(
  'deadline_alerts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    deadlineId: integer('deadline_id')
      .notNull()
      .references(() => deadlines.id, { onDelete: 'cascade' }),
    offsetMinutes: integer('offset_minutes').notNull(),
    dueAt: integer('due_at', { mode: 'timestamp_ms' }).notNull(),
    status: text('status', { enum: alertStatuses }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('deadline_alerts_due_idx').on(table.status, table.dueAt)],
)

export type Project = typeof projects.$inferSelect
export type Deadline = typeof deadlines.$inferSelect
export type DeadlineAlert = typeof deadlineAlerts.$inferSelect

// 予定合わせ：候補の日時ごとに「参加できる（○）」「たぶん（△）」を集める
export const pollStatuses = ['open', 'closed'] as const

export const polls = sqliteTable('polls', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  guildId: text('guild_id'),
  channelId: text('channel_id').notNull(),
  // 投票を集めるメッセージ。投稿してから決まるので、最初は空
  messageId: text('message_id'),
  title: text('title').notNull(),
  createdBy: text('created_by').notNull(),
  status: text('status', { enum: pollStatuses }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  closedAt: integer('closed_at', { mode: 'timestamp_ms' }),
})

export const pollCandidates = sqliteTable(
  'poll_candidates',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    pollId: integer('poll_id')
      .notNull()
      .references(() => polls.id, { onDelete: 'cascade' }),
    // 入力された順。日時順に並べ替えないのは、作った人の意図した並びを崩さないため
    position: integer('position').notNull(),
    // 入力されたままの文字
    label: text('label').notNull(),
    // 時刻まで読み取れたときだけ入れる。見る人のタイムゾーンでの表示と、開始前のお知らせに使う
    startsAt: integer('starts_at', { mode: 'timestamp_ms' }),
  },
  (table) => [index('poll_candidates_poll_idx').on(table.pollId, table.position)],
)

export const pollAnswerKinds = ['yes', 'maybe'] as const
export type PollAnswerKind = (typeof pollAnswerKinds)[number]

export const pollAnswers = sqliteTable(
  'poll_answers',
  {
    pollId: integer('poll_id')
      .notNull()
      .references(() => polls.id, { onDelete: 'cascade' }),
    candidateId: integer('candidate_id')
      .notNull()
      .references(() => pollCandidates.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    kind: text('kind', { enum: pollAnswerKinds }).notNull(),
    answeredAt: integer('answered_at', { mode: 'timestamp_ms' }).notNull(),
  },
  // 1人が1つの候補に持てる答えは1つ（○ と △ は両立しない）
  (table) => [uniqueIndex('poll_answers_uq').on(table.candidateId, table.userId)],
)

export type Poll = typeof polls.$inferSelect
export type PollCandidate = typeof pollCandidates.$inferSelect
export type PollAnswer = typeof pollAnswers.$inferSelect

// 機能スイッチの上書き。何も無ければ既定値（src/config/features.ts）を使う
// サーバー全体・カテゴリ・チャンネルを同じ表に置き、scope で見分ける
export const featureScopes = ['guild', 'category', 'channel'] as const

export const featureSettings = sqliteTable(
  'feature_settings',
  {
    guildId: text('guild_id').notNull(),
    scope: text('scope', { enum: featureScopes }).notNull(),
    // scope に応じてサーバー・カテゴリ・チャンネルの ID
    scopeId: text('scope_id').notNull(),
    feature: text('feature').notNull(),
    enabled: integer('enabled', { mode: 'boolean' }).notNull(),
    updatedBy: text('updated_by').notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [uniqueIndex('feature_settings_uq').on(table.scopeId, table.feature)],
)

export type FeatureSetting = typeof featureSettings.$inferSelect

// Web ダッシュボードのログイン状態。Cookie には推測できない ID だけを入れ、中身はここに置く
// Discord のアクセストークンは保存しない。ログイン時に参加サーバーを確かめたら、もう使わないため
export const webSessions = sqliteTable(
  'web_sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    username: text('username').notNull(),
    avatarUrl: text('avatar_url'),
    // ログインした時点で参加していたサーバーの ID（JSON の配列）
    guildIds: text('guild_ids', { mode: 'json' }).$type<string[]>().notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('web_sessions_expires_idx').on(table.expiresAt)],
)

export type WebSession = typeof webSessions.$inferSelect

// ポモドーロタイマー。1人1行で、サーバーをまたいでも同じ人なら同じタイマー
// 止めても行は残す。次に始めるとき、前回の長さを使うため
export const pomodoros = sqliteTable(
  'pomodoros',
  {
    userId: text('user_id').primaryKey(),
    workMinutes: integer('work_minutes').notNull(),
    breakMinutes: integer('break_minutes').notNull(),
    phase: text('phase', { enum: pomodoroPhases }).notNull(),
    round: integer('round').notNull(),
    status: text('status', { enum: pomodoroStatuses }).notNull(),
    phaseEndsAt: integer('phase_ends_at', { mode: 'timestamp_ms' }),
    pausedRemainingMs: integer('paused_remaining_ms'),
    // 書き換えるたびに1つ増やす。Discord・Web・スケジューラーが同時に書いても、片方の変更を消さないため
    version: integer('version').notNull().default(0),
    // いま DM に出している通知。次の区切りで消して、新しい通知と混ざらないようにする
    dmChannelId: text('dm_channel_id'),
    dmMessageId: text('dm_message_id'),
    // DM を送れなかった。Web で知らせるため
    dmFailed: integer('dm_failed', { mode: 'boolean' }).notNull().default(false),
    // 始めた人の言語。区切りの DM をこの言語で作る
    locale: text('locale'),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('pomodoros_due_idx').on(table.status, table.phaseEndsAt)],
)

export type Pomodoro = typeof pomodoros.$inferSelect

// サーバーごとの設定（言語・タイムゾーン）と、Bot が外されたときの記録
// 機能スイッチ（feature_settings）とは分ける。こちらはサーバーに1行で、範囲（カテゴリ・チャンネル）を持たないため
export const guildPreferences = sqliteTable('guild_preferences', {
  guildId: text('guild_id').primaryKey(),
  // 決めていなければ null。言語は押した人・サーバーの Discord の言語、タイムゾーンは既定値を使う
  locale: text('locale'),
  timeZone: text('time_zone'),
  // Bot が外された日時。しばらく戻らなければ、このサーバーのデータを消す（docs/privacy.md）
  leftAt: integer('left_at', { mode: 'timestamp_ms' }),
  updatedBy: text('updated_by'),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export type GuildPreferences = typeof guildPreferences.$inferSelect

// --- ハッカソン・ゲームジャムの運営（docs/features/events.md） ---
// イベントはプロジェクトに付け足す形で持つ。名前・終わったかどうか・締め切り・ボード・カレンダーは
// プロジェクトのものをそのまま使い、状態を2か所に持ってずれないようにするため

// チームの決め方。運営が割り振る・参加者が自分で入る・その両方
export const eventJoinModes = ['assign', 'self', 'both'] as const
export type EventJoinMode = (typeof eventJoinModes)[number]

export const events = sqliteTable('events', {
  projectId: integer('project_id')
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  // 消すときと、サーバーごとに探すときのために、プロジェクトと同じサーバーを持っておく
  guildId: text('guild_id').notNull(),
  // 運営のロール。サーバーの管理権限が無くても、このロールの人は運営として操作できる
  organizerRoleId: text('organizer_role_id'),
  joinMode: text('join_mode', { enum: eventJoinModes }).notNull(),
  // チームの定員の既定。チームごとに変えられる。null なら決めない
  maxTeamSize: integer('max_team_size'),
  // 「参加の受け付け」と「チームの確定」は別々に切り替える
  // 受け付けを続けたままチームを確定したり、その逆をしたりするため、1本の状態の流れにはしない
  registrationOpen: integer('registration_open', { mode: 'boolean' }).notNull().default(true),
  formationLocked: integer('formation_locked', { mode: 'boolean' }).notNull().default(false),
  // チームのチャンネルを入れるカテゴリー。1つに50チャンネルまでなので、あふれたら足していく
  categoryIds: text('category_ids', { mode: 'json' }).$type<string[]>().notNull().default([]),
  version: integer('version').notNull().default(0),
  createdBy: text('created_by').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export type EventRow = typeof events.$inferSelect

// 参加の受け付け。「参加する」を押した人がここに入り、運営はこの中からチームに割り振る
// Server Members の特権インテントを使わずに、参加者の一覧を作るため
export const eventParticipants = sqliteTable(
  'event_participants',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => events.projectId, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    // 表示名の控え。Web で一覧にするときに、毎回 Discord に問い合わせなくて済むように。操作のたびに新しくする
    displayName: text('display_name').notNull(),
    joinedAt: integer('joined_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [uniqueIndex('event_participants_uq').on(table.projectId, table.userId)],
)

export type EventParticipant = typeof eventParticipants.$inferSelect

// Discord のロールとチャンネルを作り終えたか。作るのは時間がかかるので、見回りが続きから作る
export const teamSyncStates = ['pending', 'synced', 'error'] as const

export const teams = sqliteTable(
  'teams',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => events.projectId, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // 定員。null ならイベントの既定（maxTeamSize）
    capacity: integer('capacity'),
    // リーダーが募集を出しているか。自分で入れるイベントのときだけ意味がある
    recruiting: integer('recruiting', { mode: 'boolean' }).notNull().default(false),
    // 使うロールとチャンネル。作ったものは返ってきたらすぐ保存し、途中で失敗しても続きから作れるようにする
    // 既存のもの（existing）は運営の持ち物なので、名前を変えたり消したりしない
    roleSource: text('role_source', { enum: placeSources }).notNull().default('created'),
    roleId: text('role_id'),
    textSource: text('text_source', { enum: placeSources }).notNull().default('created'),
    textChannelId: text('text_channel_id'),
    voiceSource: text('voice_source', { enum: placeSources }).notNull().default('created'),
    voiceChannelId: text('voice_channel_id'),
    // 既存のチャンネルのうち、ソーダがチームのロールに許可を足したもの。ロールやチャンネルを選び直したら外す
    grantedChannelIds: text('granted_channel_ids', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .default([]),
    // チームのボード（テキストチャンネルにピン留めする）
    boardMessageId: text('board_message_id'),
    boardSignature: text('board_signature'),
    syncState: text('sync_state', { enum: teamSyncStates }).notNull().default('pending'),
    // 失敗の理由（missing-permissions など）。画面で言葉にするので、文ではなく決まった値で持つ
    syncError: text('sync_error'),
    syncAttempts: integer('sync_attempts').notNull().default(0),
    version: integer('version').notNull().default(0),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    uniqueIndex('teams_name_uq').on(table.projectId, table.name),
    index('teams_sync_idx').on(table.syncState),
  ],
)

export type Team = typeof teams.$inferSelect

export const teamRoles = ['leader', 'member'] as const
export type TeamRole = (typeof teamRoles)[number]

// leaving: チームを抜けたが、まだ Discord のロールを外していない。外し終えたら行を消す
// 特権インテントを使わないので、ロールを持っている人を Discord から一覧できない。外す相手はここで覚えておく
export const teamMemberStatuses = ['active', 'leaving'] as const

export const teamMembers = sqliteTable(
  'team_members',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    teamId: integer('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    // 1つのイベントで1人1チームにするため、チームの親（イベント）も持つ
    projectId: integer('project_id').notNull(),
    userId: text('user_id').notNull(),
    // リーダーは何人いてもよい（共同のリーダーがよくいるため）
    role: text('role', { enum: teamRoles }).notNull(),
    status: text('status', { enum: teamMemberStatuses }).notNull().default('active'),
    // Discord のロールを付け終えたか
    roleSynced: integer('role_synced', { mode: 'boolean' }).notNull().default(false),
    addedBy: text('added_by').notNull(),
    joinedAt: integer('joined_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    uniqueIndex('team_members_active_uq')
      .on(table.projectId, table.userId)
      .where(sql`${table.status} = 'active'`),
    index('team_members_team_idx').on(table.teamId),
  ],
)

export type TeamMember = typeof teamMembers.$inferSelect

// --- タスクと納品（docs/features/tasks.md） ---

// ふつうのプロジェクト（イベントでないもの）のメンバー。タスクを割り当てる相手の一覧にする
// イベントでは参加者とチーム（event_participants・team_members）を使うので、ここには入れない
// 特権インテントを使わずにメンバーを一覧するため、「参加する」を押した人と、リーダーが入れた人を覚えておく
export const projectMembers = sqliteTable(
  'project_members',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    // 表示名の控え。操作のたびに新しくする
    displayName: text('display_name').notNull(),
    // リーダーはタスクを割り当てられる。作った人は最初からリーダー
    role: text('role', { enum: teamRoles }).notNull(),
    joinedAt: integer('joined_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [uniqueIndex('project_members_uq').on(table.projectId, table.userId)],
)

export type ProjectMember = typeof projectMembers.$inferSelect

// Web の一覧で「お気に入り」にしたプロジェクトとイベント。本人にだけ見える
// PC で付けたものがスマホにも出るよう、ブラウザではなくここに置く
export const projectFavorites = sqliteTable(
  'project_favorites',
  {
    userId: text('user_id').notNull(),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.projectId] }),
    index('project_favorites_project_idx').on(table.projectId),
  ],
)

// 消さずに「取り消す」にする。残りの推移のグラフで、過去の数が変わらないようにするため
export const taskStatuses = ['open', 'done', 'cancelled'] as const
export type TaskStatus = (typeof taskStatuses)[number]

export const tasks = sqliteTable(
  'tasks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    // サーバーごとに消すときのために、プロジェクトと同じサーバーを持っておく
    guildId: text('guild_id').notNull(),
    // イベントではチームごとのタスク。ふつうのプロジェクトのタスクと、イベントの運営のタスクは null
    teamId: integer('team_id').references(() => teams.id, { onDelete: 'cascade' }),
    // 付けるのは任意。付けたタスクが全部終わったら、締め切りの完了（イベントでは提出）を勧める
    deadlineId: integer('deadline_id').references(() => deadlines.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description'),
    // 担当は1人。複数にすると、誰が終わらせるかがぼやけるため
    assigneeId: text('assignee_id'),
    status: text('status', { enum: taskStatuses }).notNull(),
    createdBy: text('created_by').notNull(),
    closedBy: text('closed_by'),
    closedAt: integer('closed_at', { mode: 'timestamp_ms' }),
    // タスクへの提出物のリンク（任意）。出すと完了にもなる。完了を戻しても、次に出し直すまで残す
    submissionUrl: text('submission_url'),
    version: integer('version').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('tasks_project_idx').on(table.projectId, table.teamId, table.status),
    index('tasks_assignee_idx').on(table.assigneeId, table.status),
  ],
)

export type Task = typeof tasks.$inferSelect

// 提出の確認。確認待ち → 確認済み / 直してほしい。確認できるのはチームのリーダー
export const reviewStatuses = ['pending', 'approved', 'changes'] as const
export type ReviewStatus = (typeof reviewStatuses)[number]

// 納品。チームが締め切りごとに成果物のリンク（Drive の共有リンクなど）を出す。出し直すと上書きする
export const submissions = sqliteTable(
  'submissions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    deadlineId: integer('deadline_id')
      .notNull()
      .references(() => deadlines.id, { onDelete: 'cascade' }),
    // ふつうのプロジェクトでは null（プロジェクトで1つ）
    teamId: integer('team_id').references(() => teams.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    submittedBy: text('submitted_by').notNull(),
    submittedAt: integer('submitted_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    // 確認（docs/features/tasks.md）。出し直すと確認待ちに戻る
    reviewStatus: text('review_status', { enum: reviewStatuses }).notNull().default('pending'),
    reviewedBy: text('reviewed_by'),
    reviewedAt: integer('reviewed_at', { mode: 'timestamp_ms' }),
    // 「直してほしい」ときのひとこと
    reviewNote: text('review_note'),
  },
  (table) => [
    // SQLite の unique は null どうしを別のものとして扱うので、null のときと分けて2つ作る
    uniqueIndex('submissions_team_uq')
      .on(table.deadlineId, table.teamId)
      .where(sql`${table.teamId} is not null`),
    uniqueIndex('submissions_project_uq').on(table.deadlineId).where(sql`${table.teamId} is null`),
  ],
)

export type Submission = typeof submissions.$inferSelect

// ヘルプの依頼（docs/features/tasks.md）
export const helpStatuses = ['open', 'resolved'] as const
export type HelpStatus = (typeof helpStatuses)[number]

export const helpRequests = sqliteTable(
  'help_requests',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    guildId: text('guild_id').notNull(),
    // ふつうのプロジェクトでは null
    teamId: integer('team_id').references(() => teams.id, { onDelete: 'cascade' }),
    // 環境の準備のように、タスクになっていない困りごとでは null
    taskId: integer('task_id').references(() => tasks.id, { onDelete: 'cascade' }),
    content: text('content').notNull(),
    status: text('status', { enum: helpStatuses }).notNull().default('open'),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    resolvedBy: text('resolved_by'),
    resolvedAt: integer('resolved_at', { mode: 'timestamp_ms' }),
    // Discord に投稿したメッセージ。投稿できなかったときは null のまま
    channelId: text('channel_id'),
    messageId: text('message_id'),
  },
  (table) => [
    index('help_requests_project_idx').on(table.projectId, table.teamId, table.status),
    // 同じタスクの未解決の依頼は1つまで。2人が同時に押しても増えないよう、DB でも止める
    uniqueIndex('help_requests_open_task_uq')
      .on(table.taskId)
      .where(sql`${table.status} = 'open' and ${table.taskId} is not null`),
  ],
)

export type HelpRequest = typeof helpRequests.$inferSelect

// 変更のお知らせ（docs/features/change-notices.md）で、まだ送っていない変更
// 変えたものごとに1行。最初に変える前の状態だけを持ち、送るときにいまの状態と比べる
export const changeSubjects = ['project', 'deadline', 'task', 'submission'] as const
export type ChangeSubject = (typeof changeSubjects)[number]

// 提出は、前にも出していたかだけを持つ
export type ChangeSnapshot = ProjectSnapshot | DeadlineSnapshot | TaskSnapshot | { submitted: true }

export const changeNotices = sqliteTable(
  'change_notices',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    guildId: text('guild_id').notNull(),
    // 送り先を分ける。プロジェクトと締め切り、ふつうのプロジェクトのタスクと提出では null
    teamId: integer('team_id').references(() => teams.id, { onDelete: 'cascade' }),
    subject: text('subject', { enum: changeSubjects }).notNull(),
    subjectId: integer('subject_id').notNull(),
    // 変える前の状態。新しく作ったものは null
    before: text('before', { mode: 'json' }).$type<ChangeSnapshot>(),
    // 最後に変えた人
    changedBy: text('changed_by').notNull(),
    attempts: integer('attempts').notNull().default(0),
    // 最初の変更と最後の変更の日時。いつ送るかを決める
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [uniqueIndex('change_notices_subject_uq').on(table.subject, table.subjectId)],
)

export type ChangeNotice = typeof changeNotices.$inferSelect

// --- 毎日のまとめの DM（docs/features/digest.md） ---

// 1人1行。入っている全サーバーの分を1通にまとめるので、サーバーごとには持たない
export const memberDigests = sqliteTable(
  'member_digests',
  {
    userId: text('user_id').primaryKey(),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
    // 本人の時間帯での時（0〜23）。分は持たない（毎時0分に送る）
    hour: integer('hour').notNull(),
    timeZone: text('time_zone').notNull(),
    // オンにした人の言語。DM はこの言語で作る
    locale: text('locale'),
    // 次に送る時刻。オフなら null。送る前に次の日へ進めてから送るので、見回りが重なっても二度送らない
    nextAt: integer('next_at', { mode: 'timestamp_ms' }),
    // DM を送れなかった。Web で直し方を出すため。次に送れたら戻す
    dmFailed: integer('dm_failed', { mode: 'boolean' }).notNull().default(false),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('member_digests_due_idx').on(table.enabled, table.nextAt)],
)

export type MemberDigest = typeof memberDigests.$inferSelect
