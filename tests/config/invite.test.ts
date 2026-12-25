import { PermissionFlagsBits } from 'discord.js'
import { describe, expect, it } from 'vitest'
import {
  BASIC_PERMISSIONS,
  botPermissions,
  EVENT_PERMISSIONS,
  inviteUrl,
} from '../../src/config/invite.ts'
import { TEAM_PERMISSIONS } from '../../src/services/discord-guild.ts'

const names = (list: readonly { name: string }[]) => list.map(({ name }) => name)

describe('招待の権限', () => {
  it('基本の権限は、サーバーの形を変える権限を求めない', () => {
    expect(names(BASIC_PERMISSIONS)).toEqual(['ViewChannel', 'SendMessages', 'ReadMessageHistory'])
    const basic = botPermissions('basic')
    expect(basic.has(PermissionFlagsBits.ManageRoles)).toBe(false)
    expect(basic.has(PermissionFlagsBits.ManageChannels)).toBe(false)
  })

  it('基本とイベント用は重ならず、合わせるとチームを作るのに要る権限がそろう', () => {
    const basic = names(BASIC_PERMISSIONS)
    expect(names(EVENT_PERMISSIONS).filter((name) => basic.includes(name))).toEqual([])
    const events = botPermissions('events')
    for (const name of TEAM_PERMISSIONS) expect(events.has(PermissionFlagsBits[name])).toBe(true)
    // イベント用の権限は、どれもチームを作るときに確かめている（要らない権限を求めていない）
    for (const name of names(EVENT_PERMISSIONS)) expect(TEAM_PERMISSIONS).toContain(name)
  })

  it('URL は種類ごとの権限を持つ', () => {
    const basic = new URL(inviteUrl('1', 'basic'))
    const events = new URL(inviteUrl('1', 'events'))
    expect(basic.searchParams.get('permissions')).toBe(botPermissions('basic').bitfield.toString())
    expect(events.searchParams.get('permissions')).toBe(
      botPermissions('events').bitfield.toString(),
    )
    expect(basic.searchParams.get('scope')).toBe('bot applications.commands')
  })
})
