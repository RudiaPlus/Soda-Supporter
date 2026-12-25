// ボタン等の customId は「機能:動作:引数...」の形にそろえる（docs/architecture.md の 4章）
// UI とインタラクションの両方から参照するので、文字列の打ち間違いが起きないよう定数にしている
// 引数には DB の ID などの短い値だけを入れる（customId は100文字まで）
import type { PomodoroAction } from '../core/pomodoro.ts'

/** ルーターが振り分けに使う「機能:動作」 */
export const customIdKeys = {
  help: 'soda:help',
  report: 'soda:report',
  poke: 'soda:poke',
  reminderDone: 'remind:done',
  reminderSnooze: 'remind:snooze',
  reminderCancel: 'remind:cancel',
  laterAt: 'later:at',
  laterCustom: 'later:custom',
  laterWhen: 'later:when',
  keyPointSave: 'kp:save',
  keyPointList: 'kp:list',
  keyPointShare: 'kp:share',
  keyPointRemove: 'kp:remove',
  deadlineAdd: 'dl:add',
  deadlineAddSubmit: 'dl:addm',
  deadlineManage: 'dl:manage',
  deadlineDone: 'dl:done',
  deadlineCancel: 'dl:cancel',
  deadlineReopen: 'dl:reopen',
  projectReopen: 'proj:reopen',
  pollCreate: 'poll:create',
  pollYes: 'poll:yes',
  pollMaybe: 'poll:maybe',
  pollClear: 'poll:clear',
  pollClose: 'poll:close',
  pollRemind: 'poll:remind',
  settingsScope: 'set:scope',
  settingsToggle: 'set:toggle',
  settingsReset: 'set:reset',
  settingsTimeZone: 'set:tz',
  forgetConfirm: 'soda:forget',
  forgetCancel: 'soda:keep',
  eventJoin: 'event:join',
  eventLeave: 'event:leave',
  eventPick: 'event:pick',
  eventPage: 'event:page',
  eventPageInfo: 'event:pageinfo',
  eventChoose: 'event:choose',
  eventRecruit: 'event:recruit',
  eventCreateTeam: 'event:create',
  eventCreateTeamSubmit: 'event:createm',
  projectJoin: 'task:join',
  taskSubmit: 'task:submit',
  taskSubmitModal: 'task:submitm',
  helpAsk: 'task:help',
  helpAskModal: 'task:helpm',
  helpResolve: 'task:helped',
  pomodoro: 'pomo:act',
  digestToggle: 'digest:toggle',
  digestHour: 'digest:hour',
  digestTimeZone: 'digest:tz',
  digestPanel: 'digest:panel',
  digestOff: 'digest:off',
} as const

const join = (...parts: (string | number)[]) => parts.join(':')

export const customIds = {
  help: customIdKeys.help,
  report: customIdKeys.report,
  poke: customIdKeys.poke,
  reminderDone: (id: number) => join(customIdKeys.reminderDone, id),
  reminderSnooze: (id: number, minutes: number) => join(customIdKeys.reminderSnooze, id, minutes),
  // from: どの画面から取り消したか。一覧からなら一覧を描き直す
  reminderCancel: (id: number, from: 'created' | 'list') =>
    join(customIdKeys.reminderCancel, id, from),
  laterAt: (id: number, label: string) => join(customIdKeys.laterAt, id, label),
  laterCustom: (id: number) => join(customIdKeys.laterCustom, id),
  laterWhen: (id: number) => join(customIdKeys.laterWhen, id),
  keyPointSave: (messageId: string, authorId: string) =>
    join(customIdKeys.keyPointSave, messageId, authorId),
  keyPointList: customIdKeys.keyPointList,
  keyPointShare: customIdKeys.keyPointShare,
  keyPointRemove: customIdKeys.keyPointRemove,
  deadlineAdd: (projectId: number) => join(customIdKeys.deadlineAdd, projectId),
  deadlineAddSubmit: (projectId: number) => join(customIdKeys.deadlineAddSubmit, projectId),
  deadlineManage: (projectId: number) => join(customIdKeys.deadlineManage, projectId),
  // from: お知らせ・管理画面・タスクの完了の返事のどこから押したか。押した画面の描き直し方が違う
  deadlineDone: (deadlineId: number, from: 'alert' | 'manage' | 'task') =>
    join(customIdKeys.deadlineDone, deadlineId, from),
  deadlineCancel: (projectId: number) => join(customIdKeys.deadlineCancel, projectId),
  // from: お知らせ（みんなに見える）か、タスクの完了の返事（本人だけ）か。書き換える文の言葉が違う
  deadlineReopen: (deadlineId: number, from: 'alert' | 'task') =>
    join(customIdKeys.deadlineReopen, deadlineId, from),
  projectReopen: (projectId: number) => join(customIdKeys.projectReopen, projectId),
  pollCreate: customIdKeys.pollCreate,
  pollYes: (pollId: number) => join(customIdKeys.pollYes, pollId),
  pollMaybe: (pollId: number) => join(customIdKeys.pollMaybe, pollId),
  pollClear: (pollId: number) => join(customIdKeys.pollClear, pollId),
  pollClose: (pollId: number) => join(customIdKeys.pollClose, pollId),
  pollRemind: (pollId: number, candidateId: number) =>
    join(customIdKeys.pollRemind, pollId, candidateId),
  settingsScope: customIdKeys.settingsScope,
  // 範囲（channel / category / guild）を載せるのは、パネルを開き直さずに同じ範囲を操作し続けるため
  settingsToggle: (scope: string, feature: string) =>
    join(customIdKeys.settingsToggle, scope, feature),
  settingsReset: (scope: string) => join(customIdKeys.settingsReset, scope),
  settingsTimeZone: customIdKeys.settingsTimeZone,
  forgetConfirm: customIdKeys.forgetConfirm,
  forgetCancel: customIdKeys.forgetCancel,
  eventJoin: (projectId: number) => join(customIdKeys.eventJoin, projectId),
  eventLeave: (projectId: number) => join(customIdKeys.eventLeave, projectId),
  eventPick: (projectId: number) => join(customIdKeys.eventPick, projectId),
  eventPage: (projectId: number, page: number) => join(customIdKeys.eventPage, projectId, page),
  // ページ番号を見せるだけの押せないボタン。customId は重ならないようにする必要があるので別にする
  eventPageInfo: (projectId: number) => join(customIdKeys.eventPageInfo, projectId),
  eventChoose: (projectId: number) => join(customIdKeys.eventChoose, projectId),
  eventRecruit: (projectId: number, open: boolean) =>
    join(customIdKeys.eventRecruit, projectId, open ? 'on' : 'off'),
  eventCreateTeam: (projectId: number) => join(customIdKeys.eventCreateTeam, projectId),
  eventCreateTeamSubmit: (projectId: number) => join(customIdKeys.eventCreateTeamSubmit, projectId),
  // ふつうのプロジェクトのボードの「プロジェクトに参加」
  projectJoin: (projectId: number) => join(customIdKeys.projectJoin, projectId),
  // ふつうのプロジェクトはチームが無いので 0 を入れる
  taskSubmit: (deadlineId: number, teamId: number | null) =>
    join(customIdKeys.taskSubmit, deadlineId, teamId ?? 0),
  taskSubmitModal: (deadlineId: number, teamId: number | null) =>
    join(customIdKeys.taskSubmitModal, deadlineId, teamId ?? 0),
  // チームが無いときと、タスクを選ばないときは 0
  helpAsk: (projectId: number, teamId: number | null) =>
    join(customIdKeys.helpAsk, projectId, teamId ?? 0),
  helpAskModal: (projectId: number, teamId: number | null, taskId: number | null) =>
    join(customIdKeys.helpAskModal, projectId, teamId ?? 0, taskId ?? 0),
  helpResolve: (requestId: number) => join(customIdKeys.helpResolve, requestId),
  // タイマーは1人1つなので、押した人のタイマーを操作する。ID は入れない
  pomodoro: (action: PomodoroAction) => join(customIdKeys.pomodoro, action),
  // 毎日のまとめは1人1つなので、押した人の設定を変える。ID は入れない
  digestToggle: customIdKeys.digestToggle,
  digestHour: customIdKeys.digestHour,
  digestTimeZone: customIdKeys.digestTimeZone,
  digestPanel: customIdKeys.digestPanel,
  digestOff: customIdKeys.digestOff,
} as const

// モーダルの入力欄のID
export const fieldIds = {
  when: 'when',
  note: 'note',
  title: 'title',
  about: 'about',
  candidates: 'candidates',
  url: 'url',
  help: 'help',
} as const
