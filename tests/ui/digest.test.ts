import { MessageFlags } from 'discord.js'
import { describe, expect, it } from 'vitest'
import type { DigestSection } from '../../src/core/digest.ts'
import type { SummaryPlace } from '../../src/core/member-summary.ts'
import { tJa } from '../../src/i18n/index.ts'
import {
  buildDigestMessage,
  buildDigestPanel,
  DIGEST_DEADLINES,
  DIGEST_GUILDS,
  DIGEST_TASKS,
} from '../../src/ui/digest.ts'
import { isWithinLimits, measureMessage } from '../../src/ui/limits.ts'
import type { SodaMessage } from '../../src/ui/message.ts'

// 毎日のまとめの DM と設定のパネルが、多いときも長い名前のときも Discord の上限に収まるか

const now = new Date('2026-12-01T00:00:00Z')
const json = (message: SodaMessage) =>
  JSON.stringify(message.components.map((component) => component.toJSON()))

const place = (guildId: string): SummaryPlace => ({
  guildId,
  projectId: 1,
  projectName: 'プ'.repeat(100),
  isEvent: true,
  teamId: 1,
  teamName: 'チ'.repeat(100),
  leader: false,
  organizer: false,
})

function section(guildId: string, count: number): DigestSection {
  return {
    guildId,
    tasks: Array.from({ length: count }, (_, i) => ({
      id: i,
      version: 0,
      title: `${i}${'タ'.repeat(200)}`,
      place: place(guildId),
      deadline:
        i % 2 === 0 ? { id: i, title: '締', dueAt: new Date(now.getTime() + i * 3_600_000) } : null,
      overdue: i === 0,
    })),
    deadlines: Array.from({ length: count }, (_, i) => ({
      id: i,
      title: `${i}${'締'.repeat(200)}`,
      dueAt: new Date(now.getTime() + i * 3_600_000),
      place: place(guildId),
      urgency: i === 0 ? 'overdue' : 'calm',
      fizz: { bubbles: 5, cells: 10, ratio: 0.5, percent: 50 },
      submitted: i % 2 === 0,
      review: null,
    })),
  }
}

const many = Array.from({ length: 6 }, (_, i) => section(`g${i}`, 20))
const message = buildDigestMessage(tJa, {
  sections: many,
  guildName: () => 'サ'.repeat(100),
  now,
  timeZone: 'Asia/Tokyo',
  webUrl: 'https://soda.example.com/',
  random: () => 0,
})

describe('毎日のまとめの DM', () => {
  it('サーバー・タスク・締め切りが多くても上限に収まる', () => {
    expect(message.flags).toContain(MessageFlags.IsComponentsV2)
    expect(isWithinLimits(measureMessage(message))).toBe(true)
  })

  it('載せきれない分は「ほか○件」にまとめる', () => {
    const text = json(message)
    expect(text).toContain(`ほか${20 - DIGEST_TASKS}件`)
    expect(text).toContain(`ほか${20 - DIGEST_DEADLINES}件`)
    expect(text).toContain(String(many.length - DIGEST_GUILDS))
  })

  it('Web を立てていなければ「Web で開く」を付けない', () => {
    const plain = buildDigestMessage(tJa, {
      sections: [section('g1', 1)],
      guildName: () => 'ソーダ部',
      now,
      timeZone: 'Asia/Tokyo',
      random: () => 0,
    })
    expect(json(plain)).not.toContain('soda.example.com')
    expect(json(plain)).toContain('digest:off')
  })
})

describe('毎日のまとめのパネル', () => {
  it.each([
    ['オン', true, 'Asia/Tokyo'],
    ['オフ', false, 'Asia/Tokyo'],
    ['一覧に無いタイムゾーン', true, 'America/Anchorage'],
  ])('%s でも上限に収まる', (_name, enabled, timeZone) => {
    const panel = buildDigestPanel(tJa, { enabled, hour: 9, timeZone, dmFailed: true, now })
    expect(isWithinLimits(measureMessage(panel))).toBe(true)
    expect(json(panel)).toContain(timeZone === 'America/Anchorage' ? 'America/Anchorage' : '9:00')
  })
})
