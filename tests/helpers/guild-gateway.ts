import type {
  ChannelSpec,
  GuildGateway,
  Overwrite,
  Permission,
} from '../../src/services/discord-guild.ts'

// テスト用の偽のサーバー。作ったロールとチャンネル、だれにどのロールを付けたかを覚える

export type FakeGuild = GuildGateway & {
  roles: Map<string, { name: string; members: Set<string> }>
  channels: Map<string, ChannelSpec & { overwrites: readonly Overwrite[] }>
  // サーバーにいない人。ロールを付けようとすると gone になる
  gone: Set<string>
  missing: Permission[]
  counts: { channels: number; roles: number }
  // 次に呼ばれたときだけ失敗させる操作
  failNext: Set<keyof GuildGateway>
  calls: string[]
}

export function fakeGuildGateway(): FakeGuild {
  let next = 1
  const id = () => `9000000000000${String(next++).padStart(5, '0')}`
  const fake: FakeGuild = {
    roles: new Map(),
    channels: new Map(),
    gone: new Set(),
    missing: [],
    counts: { channels: 0, roles: 0 },
    failNext: new Set(),
    calls: [],
    async capabilities() {
      fail('capabilities')
      return {
        missing: [...fake.missing],
        channels: fake.counts.channels + fake.channels.size,
        roles: fake.counts.roles + fake.roles.size,
        topRolePosition: 10,
        everyoneRoleId: 'everyone',
        botUserId: 'bot',
      }
    },
    async rolePosition(_guildId, roleId) {
      return fake.roles.has(roleId) ? 1 : null
    },
    async createRole(_guildId, name) {
      fail('createRole')
      const roleId = id()
      fake.roles.set(roleId, { name, members: new Set() })
      return roleId
    },
    async renameRole(_guildId, roleId, name) {
      const role = fake.roles.get(roleId)
      if (role) role.name = name
    },
    async deleteRole(_guildId, roleId) {
      fake.roles.delete(roleId)
    },
    async createChannel(_guildId, spec) {
      fail('createChannel')
      const channelId = id()
      fake.channels.set(channelId, { ...spec })
      return channelId
    },
    async renameChannel(_guildId, channelId, name) {
      const channel = fake.channels.get(channelId)
      if (channel) channel.name = name
    },
    async setOverwrites(_guildId, channelId, overwrites) {
      const channel = fake.channels.get(channelId)
      if (channel) channel.overwrites = overwrites
    },
    async deleteChannel(_guildId, channelId) {
      fake.channels.delete(channelId)
    },
    async exists(_guildId, kind, target) {
      return kind === 'role' ? fake.roles.has(target) : fake.channels.has(target)
    },
    async grantRole(_guildId, channelId, roleId, allow) {
      fail('grantRole')
      const channel = fake.channels.get(channelId)
      if (!channel || channel.overwrites.some((o) => o.id === roleId)) return false
      channel.overwrites = [...channel.overwrites, { id: roleId, type: 'role', allow }]
      return true
    },
    async revokeRole(_guildId, channelId, roleId) {
      const channel = fake.channels.get(channelId)
      if (channel) channel.overwrites = channel.overwrites.filter((o) => o.id !== roleId)
    },
    async addRole(_guildId, userId, roleId) {
      fail('addRole')
      if (fake.gone.has(userId)) return 'gone'
      fake.roles.get(roleId)?.members.add(userId)
      return 'ok'
    },
    async removeRole(_guildId, userId, roleId) {
      if (fake.gone.has(userId)) return 'gone'
      fake.roles.get(roleId)?.members.delete(userId)
      return 'ok'
    },
  }

  function fail(name: keyof GuildGateway) {
    fake.calls.push(name)
    if (fake.failNext.delete(name)) throw new Error(`偽の失敗: ${name}`)
  }

  return fake
}
