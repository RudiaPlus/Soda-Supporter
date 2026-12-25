import { vi } from 'vitest'

// Discord に接続せずに各機能を試すための偽インタラクション
// 本物の型に全部合わせるのは大変なので、使うものだけ用意して as unknown as で渡す

export type FakeKind = 'command' | 'autocomplete' | 'message-menu' | 'component' | 'modal' | 'other'

export type FakeFields = {
  commandName?: string
  customId?: string
  replied?: boolean
  userId?: string
  guildId?: string | null
  channelId?: string
  // チャンネルが入っているカテゴリ。機能スイッチの確認用
  categoryId?: string | null
  // コマンドのオプション（getString などで返す値）
  options?: Record<string, string | number | boolean | undefined>
  focused?: string
  // オプションが複数あるコマンドで、いま入力中の欄の名前
  focusedName?: string
  subcommand?: string
  // 右クリックされたメッセージ
  targetMessage?: { id: string; content: string; authorId: string; url: string }
  // モーダルの入力欄
  fields?: Record<string, string>
  // 権限チェック用（メッセージの管理・サーバーの管理をまとめて表す）
  canManageMessages?: boolean
  // セレクトメニューで選ばれた値
  values?: string[]
  // 押した人のロール（イベントの運営ロールの確認用）
  roleIds?: string[]
  // ユーザーの欄で選んだ人のロール。ID ごと
  memberRoles?: Record<string, string[]>
}

export function fakeInteraction(kind: FakeKind, fields: FakeFields = {}) {
  const channelId = fields.channelId ?? '200000000000000002'
  const guildId = fields.guildId === undefined ? '100000000000000001' : fields.guildId
  const sent: unknown[] = []
  const channel = {
    id: channelId,
    parentId: fields.categoryId ?? null,
    isThread: () => false,
    isSendable: () => true,
    send: vi.fn(async (message: unknown) => {
      sent.push(message)
      return { id: `sent-${sent.length}`, channelId }
    }),
    messages: {
      edit: vi.fn(async () => ({})),
      delete: vi.fn(async () => {}),
    },
  }
  const fake = {
    commandName: fields.commandName,
    customId: fields.customId,
    deferred: false,
    replied: fields.replied ?? false,
    user: { id: fields.userId ?? '300000000000000003', username: 'tester', globalName: null },
    member: { roles: fields.roleIds ?? [], nick: null },
    guildId,
    channelId,
    channel,
    client: {
      channels: { fetch: vi.fn(async () => channel) },
      // DM はチャンネルと同じ偽物に送る。送った中身は sent で確かめる
      users: { fetch: vi.fn(async () => ({ send: channel.send })) },
    },
    // ボタンが付いていたメッセージ
    message: { id: 'clicked-1' },
    memberPermissions: { has: () => fields.canManageMessages ?? false },
    targetMessage: fields.targetMessage
      ? {
          id: fields.targetMessage.id,
          content: fields.targetMessage.content,
          author: { id: fields.targetMessage.authorId },
          url: fields.targetMessage.url,
        }
      : undefined,
    options: {
      getString: (name: string) => {
        const value = fields.options?.[name]
        return typeof value === 'string' ? value : null
      },
      getInteger: (name: string) => {
        const value = fields.options?.[name]
        return typeof value === 'number' ? value : null
      },
      getBoolean: (name: string) => {
        const value = fields.options?.[name]
        return typeof value === 'boolean' ? value : null
      },
      getFocused: (full?: boolean) =>
        full
          ? { name: fields.focusedName ?? '', value: fields.focused ?? '' }
          : (fields.focused ?? ''),
      getSubcommand: () => fields.subcommand ?? '',
      // ユーザーとロールの欄は、ID の文字列で渡す
      getUser: (name: string) => {
        const value = fields.options?.[name]
        return typeof value === 'string' ? { id: value, username: value, globalName: null } : null
      },
      getMember: (name: string) => {
        const roles = fields.memberRoles?.[String(fields.options?.[name])]
        return roles ? { roles, nick: null, permissions: '0' } : null
      },
      getRole: (name: string) => {
        const value = fields.options?.[name]
        return typeof value === 'string' ? { id: value } : null
      },
    },
    fields: {
      getTextInputValue: (id: string) => fields.fields?.[id] ?? '',
    },
    isAutocomplete: () => kind === 'autocomplete',
    isChatInputCommand: () => kind === 'command',
    isMessageContextMenuCommand: () => kind === 'message-menu',
    isMessageComponent: () => kind === 'component',
    isStringSelectMenu: () => kind === 'component' && fields.values !== undefined,
    values: fields.values ?? [],
    isModalSubmit: () => kind === 'modal',
    isRepliable: () => kind !== 'other' && kind !== 'autocomplete',
    inGuild: () => guildId !== null,
    // モーダルがボタンから開かれたか（元のメッセージを update できるか）
    isFromMessage: () => kind === 'modal',
    reply: vi.fn(async (_message: unknown) => ({
      id: 'reply-1',
      // 公開の返信をボードとして覚えるときに使う
      resource: { message: { id: 'reply-1', channelId } },
    })),
    update: vi.fn(async (_message: unknown) => ({})),
    followUp: vi.fn(async (_message: unknown) => ({})),
    respond: vi.fn(async (_choices: unknown) => {}),
    showModal: vi.fn(async (_modal: unknown) => {}),
    deferUpdate: vi.fn(async () => {}),
    deferReply: vi.fn(async (_options: unknown) => {}),
    editReply: vi.fn(async (_message: unknown) => ({})),
    sent,
  }
  return fake
}

export type FakeInteraction = ReturnType<typeof fakeInteraction>

/** 偽物を本物の型として渡す。テストでだけ使う */
export function asReal<T>(fake: FakeInteraction): T {
  return fake as unknown as T
}

/** 最後に返した（reply / update / followUp / editReply）メッセージの JSON 文字列。中身の確認用 */
export function lastResponseText(fake: FakeInteraction): string {
  const calls = [
    ...fake.reply.mock.calls,
    ...fake.update.mock.calls,
    ...fake.followUp.mock.calls,
    ...fake.editReply.mock.calls,
  ] as unknown[][]
  const message = calls.at(-1)?.[0] as { components?: { toJSON?: () => unknown }[] } | undefined
  return JSON.stringify(
    message?.components?.map((component) => component.toJSON?.() ?? component) ?? message,
  )
}
