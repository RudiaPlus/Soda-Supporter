import { describe, expect, it } from 'vitest'
import type { Deadline, Project } from '../../src/db/schema.ts'
import { tJa } from '../../src/i18n/index.ts'
import { buildProjectCalendar, calendarUrl } from '../../src/web/ics.ts'

const now = new Date('2026-11-30T03:00:00Z')
const project = { id: 1, name: 'ハッカソン2027' } as Project
const deadline = (id: number, status: Deadline['status']) =>
  ({ id, title: `締め切り${id}`, dueAt: new Date('2026-12-20T14:59:00Z'), status }) as Deadline

describe('buildProjectCalendar', () => {
  const ics = buildProjectCalendar(
    tJa,
    project,
    [deadline(1, 'open'), deadline(2, 'done')],
    now,
    'https://discord.com/channels/1/2/3',
  )

  it('締め切りを時刻の予定として書き出し、ID を固定する', () => {
    expect(ics).toContain('X-WR-CALNAME:ハッカソン2027（ソーダ）')
    expect(ics).toContain('UID:deadline-1@soda-supporter')
    expect(ics).toContain('DTSTART:20261220T145900Z')
    expect(ics).not.toContain('DTEND')
  })

  it('完了したものは件名に添える', () => {
    expect(ics).toContain('SUMMARY:締め切り2（完了）')
  })

  it('ボードへのリンクを付ける', () => {
    expect(ics).toContain('URL;VALUE=URI:https://discord.com/channels/1/2/3')
  })
})

it('calendarUrl は .ics で終える', () => {
  expect(calendarUrl('https://soda.example.com', 'abc')).toBe(
    'https://soda.example.com/ics/abc.ics',
  )
})
