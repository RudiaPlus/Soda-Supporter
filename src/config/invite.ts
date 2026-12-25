import {
  OAuth2Scopes,
  PermissionFlagsBits,
  PermissionsBitField,
  type PermissionsString,
} from 'discord.js'

// Bot を招待するときに求める権限。サーバーの管理者が「なぜ要るのか」を確かめられるよう、理由と一緒に持つ
// 権限を足したら README の「Bot の権限」も直す

export type InvitePermission = { name: PermissionsString; label: string; reason: string }

// どのサーバーでも要る権限。リマインダー・締め切り・ボードなど、イベント以外の機能はこれだけで動く
export const BASIC_PERMISSIONS: readonly InvitePermission[] = [
  {
    name: 'ViewChannel',
    label: 'チャンネルを見る',
    reason: 'コマンドを使ったチャンネルにお知らせやボードを出すため',
  },
  {
    name: 'SendMessages',
    label: 'メッセージを送信',
    reason: 'リマインダー・締め切り・ボードを投稿するため',
  },
  {
    name: 'ReadMessageHistory',
    label: 'メッセージ履歴を読む',
    reason: '前に出したボードを編集し直すため',
  },
]

// イベントのチームを作るときだけ要る権限。サーバーの形を変える強い権限なので、使わないサーバーには求めない
export const EVENT_PERMISSIONS: readonly InvitePermission[] = [
  {
    name: 'ManageRoles',
    label: 'ロールの管理',
    reason: 'イベントのチームごとにロールを作り、メンバーに付けるため',
  },
  {
    name: 'ManageChannels',
    label: 'チャンネルの管理',
    reason: 'チーム専用のチャンネルを作り、イベントの終わりに読むだけにするため',
  },
  {
    name: 'PinMessages',
    label: 'メッセージをピン留め',
    reason: 'チームのボードをチームのチャンネルに留めておくため',
  },
  // チャンネルの権限で人に許可を渡せるのは、Bot 自身が持っている権限だけ。チームのボイスチャンネルのために要る
  {
    name: 'Connect',
    label: '接続',
    reason: 'チームのボイスチャンネルに入れるよう、チームのロールに許可を渡すため',
  },
  { name: 'Speak', label: '発言', reason: '同上' },
]

export type InviteKind = 'basic' | 'events'

export function invitePermissions(kind: InviteKind): readonly InvitePermission[] {
  return kind === 'basic' ? BASIC_PERMISSIONS : [...BASIC_PERMISSIONS, ...EVENT_PERMISSIONS]
}

export function botPermissions(kind: InviteKind): PermissionsBitField {
  return new PermissionsBitField(
    invitePermissions(kind).map(({ name }) => PermissionFlagsBits[name]),
  )
}

export function inviteUrl(applicationId: string, kind: InviteKind): string {
  const invite = new URL('https://discord.com/oauth2/authorize')
  invite.searchParams.set('client_id', applicationId)
  invite.searchParams.set('scope', [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands].join(' '))
  invite.searchParams.set('permissions', botPermissions(kind).bitfield.toString())
  return invite.toString()
}
