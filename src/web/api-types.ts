// Web の API が返す形。サーバーと画面（src/web/client）の両方から型として読む
// 日時は ISO 8601 の文字列で渡す（JSON に Date が無いため）

import type { FeatureKey } from '../config/features.ts'
import type { Resolved, Scope } from '../core/settings.ts'
import type { TeamPlaces } from '../core/team-places.ts'
import type { ReportInput } from '../i18n/report.ts'

export type ApiUser = { id: string; username: string; avatarUrl: string | null }

export type ApiGuild = { id: string; name: string; iconUrl: string | null }

export type MeResponse = {
  user: ApiUser
  guilds: ApiGuild[]
  /** 使えるサーバーを限っているか。サーバーが1つも無い人への案内を出し分ける */
  limited: boolean
  /** 限っているときの「自分でソーダを動かす」のガイド。公開していなければ null */
  hostGuideUrl: string | null
}

export type Policies = { terms: string; privacy: string }

/** ログインが使えない理由。画面で設定の案内を出し分ける */
export type ApiError = {
  error:
    | 'unauthorized'
    | 'login-disabled'
    | 'forbidden'
    | 'not-found'
    | 'bad-request'
    // 同じ名前のチームがある、またはほかの人が先に変えた
    | 'conflict'
    // Discord を操作する道具が無い（プレビューなど）
    | 'unavailable'
    // ボードを出すチャンネルに Bot が書き込めない
    | 'cannot-post'
    // 予期しないエラー。番号は Bot のログにも書いてある
    | 'internal'
  id?: string
  /** ログインしていないとき。規約とプライバシーポリシーを、ログインの前に読めるように */
  policies?: Policies
}

// 機能の名前と説明は、画面が翻訳ファイルから作る（見る人の言語で出すため）
export type FeatureMeta = { key: FeatureKey }

// 各階層に書かれている値。書かれていなければその機能は入らない（既定値のままにする）
export type OverrideMap = Partial<Record<FeatureKey, boolean>>

export type ChannelRow = {
  id: string
  name: string
  canEdit: boolean
  overrides: OverrideMap
  effective: Record<FeatureKey, Resolved>
}

export type CategoryRow = {
  id: string
  name: string
  canEdit: boolean
  overrides: OverrideMap
  channels: ChannelRow[]
}

export type SettingsResponse = {
  // 1つでも変えられるものがあるか。無い人には、機能の表もメニューの項目も出さない
  canConfigure: boolean
  features: FeatureMeta[]
  // サーバー全体のタイムゾーン（決めていなければ既定値）。変えられるのはサーバーの管理者だけ
  timeZone: { current: string; canEdit: boolean }
  guild: { canEdit: boolean; overrides: OverrideMap }
  // カテゴリに入っていないチャンネル
  channels: ChannelRow[]
  categories: CategoryRow[]
}

export type FeatureUpdate = {
  scope: Scope
  scopeId: string
  feature: FeatureKey
  // null は「既定値に戻す」
  enabled: boolean | null
}

export type ApiDeadline = {
  id: number
  title: string
  // 提出物の説明。書いていなければ null
  description: string | null
  dueAt: string
  status: 'open' | 'done'
  closedAt: string | null
  urgency: 'calm' | 'soon' | 'overdue' | 'done'
  // 残っている泡の数（0〜10）と、残り時間の割合（0〜100）。終わったものはどちらも 0
  bubbles: number
  percent: number
  // 見ている人が、名前や日時を変えたり取り消したりできるか。完了は誰でもできる
  canEdit: boolean
}

export type ApiProject = {
  id: number
  name: string
  status: 'active' | 'ended'
  isEvent: boolean
  // 見ている人が、名前を変える・終える・消すことができるか（作った人とサーバーの管理者）
  canManage: boolean
  // members: メンバーだけが見られる / public: サーバーの全員が見られる
  visibility: 'members' | 'public'
  channelId: string
  channelName: string | null
  boardUrl: string | null
  hasCalendar: boolean
  deadlines: ApiDeadline[]
  // プロジェクトのチャンネルの要点（新しい順に数件と全部の件数）。チャンネルを見られない人・終わったプロジェクトは null
  keyPoints: { total: number; latest: ApiKeyPoint[] } | null
}

/** 「プロジェクト」のタブの一覧の1行。中身は選んだときに読む */
export type ApiListedProject = {
  id: number
  name: string
  isEvent: boolean
  status: 'active' | 'ended'
  createdAt: string
  // 次の締め切り。先のものが無く、過ぎたものだけが残っていれば、いちばん新しい過ぎた締め切り
  // 終了したものと締め切りの無いものは null
  next: { dueAt: string; urgency: 'calm' | 'soon' | 'overdue' } | null
  joined: boolean
  // 本人のお気に入り
  favorite: boolean
  // 見ている人が確認する、確認待ちの提出の数（リーダーは自分のチームの分、運営は全チームの分）
  toReview: number
}

// 並びと絞り込みは画面で決める（src/core/project-list.ts）
export type ProjectListResponse = {
  projects: ApiListedProject[]
  // どこかでリーダーか運営をしている。「確認待ちが多い順」を出すか
  canReview: boolean
}

/** チャンネルの要点（docs/features/key-points.md）。元の発言の本文は保存していないので、メモとリンクだけ */
export type ApiKeyPoint = {
  id: number
  note: string
  messageUrl: string
  createdAt: string
}

export type FavoriteResponse = { favorite: boolean }

export type KeyPointsResponse = { keyPoints: ApiKeyPoint[] }

export type CalendarResponse = { url: string }

// ポモドーロタイマー。サーバーに関係なく、ログインした本人のタイマー
export type ApiPomodoro = {
  workMinutes: number
  breakMinutes: number
  phase: 'work' | 'break'
  round: number
  status: 'running' | 'paused' | 'stopped'
  // 返した時点での区切りまでの残り（ミリ秒）。画面はここから数える
  // 終わりの時刻ではなく残りで渡すのは、利用者の PC の時計がずれていても同じ残りになるようにするため
  remainingMs: number
  // DM を送れなかった。Discord の設定を案内する
  dmFailed: boolean
}

export type PomodoroResponse = { pomodoro: ApiPomodoro | null }

export type PomodoroUpdate = {
  action: 'start' | 'pause' | 'resume' | 'skip' | 'stop'
  workMinutes?: number
  breakMinutes?: number
  // 画面の言語。始めたときの言語で区切りの DM を作る
  locale?: string
}

export type PreferencesUpdate = { timeZone: string }

// イベント（ハッカソン・ゲームジャム）。docs/features/events.md

export type ApiTeamMember = { userId: string; name: string; leader: boolean }

export type ApiTeam = {
  id: number
  name: string
  // null はイベントの定員のまま。effectiveCapacity が実際の定員（どちらも無ければ null）
  capacity: number | null
  effectiveCapacity: number | null
  recruiting: boolean
  members: ApiTeamMember[]
  // Discord にロールとチャンネルを作り終えたか。error のときは理由
  sync: 'pending' | 'synced' | 'error'
  syncError: 'missing-permissions' | 'limit' | 'place-missing' | 'no-access' | 'unknown' | null
  // 権限が足りないときの、足りない権限（discord.js の名前）
  missingPermissions: string[]
  textChannelId: string | null
  // 使うロールとチャンネル。運営でなければ null
  places: TeamPlaces | null
}

export type ApiParticipant = { userId: string; name: string; teamId: number | null }

export type ApiEvent = {
  id: number
  name: string
  status: 'active' | 'ended'
  channelName: string | null
  boardUrl: string | null
  joinMode: 'assign' | 'self' | 'both'
  maxTeamSize: number | null
  registrationOpen: boolean
  formationLocked: boolean
  // 見ている人が運営か。運営でなければ participants は null（参加者の一覧は運営だけが見る）
  canManage: boolean
  // 運営ロールと、チームが使うロールとチャンネルを変えられるか（サーバーの管理者だけ）、イベントを消せるか（作った人とサーバーの管理者）
  canEditRole: boolean
  canDelete: boolean
  // 「イベントも使う」の招待 URL。Bot の権限が足りないとき、運営に入れ直してもらうため（運営だけに渡す）
  eventsInviteUrl: string | null
  organizerRoleId: string | null
  channelId: string
  teams: ApiTeam[]
  participants: ApiParticipant[] | null
}

/** 一覧で選んだものの中身。event はイベントのときだけ。tasks が null なら、見られるタスクが無い（チームが決まっていない参加者） */
export type ProjectDetailResponse = {
  project: ApiProject
  event: ApiEvent | null
  tasks: ApiTaskPlaces | null
}

export type EventSettings = {
  joinMode: 'assign' | 'self' | 'both'
  maxTeamSize: number | null
  organizerRoleId: string | null
}

export type EventUpdate = Partial<EventSettings> & {
  registrationOpen?: boolean
  formationLocked?: boolean
}

// プロジェクトを作る。event があればイベントとして作る
export type ProjectCreate = { name: string; channelId: string; event?: EventSettings }

// posted でなければ、プロジェクトはできたがボードを出せなかった。forbidden は Bot の書き込み権限が無いとき
export type BoardResult = 'posted' | 'forbidden' | 'failed'
export type CreatedResponse = { id: number; board: BoardResult }

/** イベントにしたときに変わるタスクの数。変える前の確認に出す */
export type EventPreviewResponse = {
  // 運営のタスクになる未完了のタスク
  tasks: number
  // そのうち、担当が運営でないので未割り当てに戻るもの
  unassigned: number
}

export type ProjectUpdate = { name: string } | { visibility: 'members' | 'public' }

export type BoardMove = { channelId: string }

// 締め切りを足す・変える。status は完了か取り消し
// status: 'open' は完了にしたものを未完了に戻す
export type DeadlineInput = {
  title?: string
  // null は説明を消す
  description?: string | null
  dueAt?: string
  status?: 'done' | 'cancelled' | 'open'
}

export type ApiPlace = { id: string; name: string; categoryName: string | null }

export type ApiRole = { id: string; name: string }

// 作る画面の選択肢。ボードを出せるのは、本人が書き込めるチャンネルだけ
export type GuildOptionsResponse = {
  channels: ApiPlace[]
  roles: ApiRole[]
  // イベントを作れるのはサーバーの管理者だけ（Discord と同じ）
  canCreateEvent: boolean
}

export type TeamInput = {
  name?: string
  capacity?: number | null
  recruiting?: boolean
  places?: TeamPlaces
}

/** チームに使う既存のロールとチャンネルの候補。選べないものは理由（blocked）を付ける */
export type TeamPlacesResponse = {
  roles: ApiTeamRole[]
  text: ApiTeamChannel[]
  voice: ApiTeamChannel[]
}
// organizer: このイベントの運営ロール。チームの全員が運営になってしまうため
export type ApiTeamRole = ApiRole & {
  blocked: 'above-bot' | 'powerful' | 'organizer' | 'used' | null
  // blocked が used のときの、使っているチーム
  usedBy: string | null
}
export type ApiTeamChannel = ApiPlace & {
  blocked: 'no-access' | 'used' | null
  usedBy: string | null
}

// teamId が null ならチームから外す
export type AssignInput = { teamId: number | null; leader?: boolean }

// --- タスク（docs/features/tasks.md） ---

/** タスクで選べる場所。ふつうのプロジェクトは1つだけなので、どれも空 */
export type ApiTaskPlaces = {
  // イベントで見られるチーム。運営は全チーム、参加者は自分のチームだけ
  teams: { id: number; name: string }[]
  // 自分のチーム。最初に開く
  own: number | null
  // 運営は全チームの一覧（残り数と提出）と運営のタスクを見られる
  canOverview: boolean
}

export type ApiTask = {
  id: number
  title: string
  description: string | null
  deadlineId: number | null
  assigneeId: string | null
  // もうメンバーでない人が担当した完了済みのタスクも、名前で出せるように
  assigneeName: string | null
  status: 'open' | 'done' | 'cancelled'
  closedAt: string | null
  // タスクへの提出物のリンク。出していなければ null
  submissionUrl: string | null
  // 書き換えるときに送り返す。読んだあとに誰かが変えていたら 409 になる
  version: number
  canComplete: boolean
  canEdit: boolean
}

export type ApiTaskMember = { userId: string; name: string; leader: boolean }

export type ApiSubmission = {
  url: string
  submittedAt: string
  updatedAt: string
  // 締め切りを過ぎてから出した（出し直した）か
  late: boolean
  by: string
  // リーダーの確認。出し直すと pending に戻る
  review: {
    status: 'pending' | 'approved' | 'changes'
    note: string | null
    by: string | null
    at: string | null
  }
}

export type ApiTaskDeadline = {
  id: number
  title: string
  // 提出物の説明
  description: string | null
  dueAt: string
  status: 'open' | 'done'
  // 付いたタスクが全部終わった（締め切りの完了・提出を勧める）
  allDone: boolean
  submission: ApiSubmission | null
}

/** 未解決のヘルプの依頼 */
export type ApiHelpRequest = {
  id: number
  // タスクを選ばずに依頼したものは null
  taskId: number | null
  content: string
  by: string
  at: string
  // Discord に投稿したメッセージ。投稿できていなければ null
  url: string | null
}

/** 依頼したあとの返事。依頼は保存できていて、投稿だけできないことがある */
export type HelpAsked = {
  board: ApiTaskBoard
  posting: 'posted' | 'no-permission' | 'no-channel' | 'failed'
}

export type ApiTaskBoard = {
  projectId: number
  projectName: string
  status: 'active' | 'ended'
  isEvent: boolean
  teamId: number | null
  teamName: string | null
  tasks: ApiTask[]
  members: ApiTaskMember[]
  deadlines: ApiTaskDeadline[]
  help: ApiHelpRequest[]
  // 提出のガイド。提出したことの無い人にだけ入れる
  submitGuideUrl: string | null
  // 日ごとの未完了の数（サーバーのタイムゾーンの暦）
  remaining: { day: string; remaining: number }[]
  me: {
    userId: string
    member: boolean
    leader: boolean
    organizer: boolean
    canCreate: boolean
    canAssign: boolean
    canSubmit: boolean
    canReview: boolean
    canAskHelp: boolean
    canResolveHelp: boolean
    // ふつうのプロジェクトのメンバーと、イベントの運営に入る・抜ける・外す
    // リーダーを決めるのは、ふつうのプロジェクトだけ
    canJoin: boolean
    canLeave: boolean
    canManageMembers: boolean
    // 締め切りを完了にできるか（ふつうのプロジェクトで、勧めのボタンを出すため）
    canCloseDeadlines: boolean
  }
}

export type ApiTaskOverview = {
  deadlines: { id: number; title: string; dueAt: string }[]
  teams: {
    id: number
    name: string
    open: number
    done: number
    // 未解決のヘルプの依頼の数
    help: number
    // 締め切りの順に、出したもの（出していなければ null）
    submissions: (ApiSubmission | null)[]
  }[]
}

export type TaskCreate = {
  title: string
  description?: string | null
  deadlineId: number | null
  assigneeId: string | null
}

export type TaskUpdate = {
  version: number
  title?: string
  // null は説明を消す
  description?: string | null
  deadlineId?: number | null
  assigneeId?: string | null
  status?: 'open' | 'done' | 'cancelled'
  // タスクへの提出。status: 'done' と一緒に送る（出すと完了にもなる）
  submissionUrl?: string
}

// --- ホーム（docs/features/home.md） ---

/** 自分が入っている場所。イベントでチームが決まっていない人と、運営（organizer）は teamId・teamName が null */
export type ApiHomePlace = {
  projectId: number
  projectName: string
  isEvent: boolean
  teamId: number | null
  teamName: string | null
  leader: boolean
  organizer: boolean
}

export type ApiHomeTask = {
  id: number
  version: number
  title: string
  place: ApiHomePlace
  deadline: { id: number; title: string; dueAt: string } | null
  overdue: boolean
}

export type ApiHomeDeadline = {
  id: number
  title: string
  dueAt: string
  place: ApiHomePlace
  urgency: 'calm' | 'soon' | 'overdue'
  // 残っている泡の数（0〜10）と、残り時間の割合（0〜100）
  bubbles: number
  percent: number
  // イベントでチームがあるときだけ。ふつうのプロジェクトとチームの無い参加者は null
  submitted: boolean | null
  review: 'pending' | 'approved' | 'changes' | null
}

/** リーダーが確認していない提出 */
export type ApiHomeReview = {
  deadlineId: number
  title: string
  place: ApiHomePlace
  submittedAt: string
}

export type HomeResponse = {
  tasks: ApiHomeTask[]
  deadlines: ApiHomeDeadline[]
  // deadlines の中で、いちばん上に大きく出すもの。することの残っているものが無ければ null
  nextDeadlineId: number | null
  places: ApiHomePlace[]
  reviews: ApiHomeReview[]
}

/** 自分のリマインダー（docs/features/reminders.md）。サーバーをまたいで本人のものをすべて出す */
export type ApiReminder = {
  id: number
  kind: 'remind' | 'later-reply'
  content: string
  dueAt: string
  // 届いたがまだ完了にしていない。届いたものは取り消せず、完了にだけできる
  delivered: boolean
  // あとで返信の元のメッセージ
  sourceUrl: string | null
}

export type RemindersResponse = { reminders: ApiReminder[] }

/** 毎日のまとめの DM（docs/features/digest.md）。1人1つで、サーバーをまたいで同じ */
export type ApiDigest = {
  enabled: boolean
  hour: number
  timeZone: string
  // 前回 DM を送れなかった。オンのときだけ直し方を出す
  dmFailed: boolean
}

export type DigestUpdate = Pick<ApiDigest, 'enabled' | 'hour' | 'timeZone'>

/** メニューの項目に出す値 */
export type MenuResponse = {
  digest: ApiDigest
  // サーバーの設定で変えられるものがあるか。無い人には項目を出さない
  canConfigure: boolean
  // 使い方のガイド。公開した場所を設定していなければ null
  guideUrl: string | null
  report: ReportInput
}
