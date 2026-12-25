import type { Client } from 'discord.js'
import { Collection, PermissionsBitField } from 'discord.js'
import { expect, it } from 'vitest'
import { discordGuildGateway } from '../../src/services/discord-guild.ts'

it('チャンネルの数は、Bot が見られないものを含め、スレッドを除いて数える', async () => {
  const channel = (thread: boolean) => ({ isThread: () => thread })
  const guild = {
    members: {
      me: {
        id: 'soda',
        permissions: new PermissionsBitField(),
        roles: { highest: { position: 1 } },
      },
    },
    channels: {
      cache: new Collection([
        ['open', channel(false)],
        ['hidden', channel(false)],
        ['thread', channel(true)],
      ]),
      // Discord の API は、見られないチャンネルを省いて返す
      fetch: async () => new Collection([['open', channel(false)]]),
    },
    roles: { fetch: async () => new Collection([['g', {}]]), everyone: { id: 'g' } },
  }
  const guilds = { cache: new Collection([['g', guild]]), fetch: async () => guild }
  const gateway = discordGuildGateway({ guilds } as unknown as Client<true>)
  expect((await gateway.capabilities('g')).channels).toBe(2)
})
