import { describe, expect, it } from 'vitest'
import { calendarLinks, isLocalHost } from '../../src/web/calendar-links.ts'

describe('calendarLinks', () => {
  const links = calendarLinks('https://soda.example.com/ics/abc.ics')

  it('カレンダーアプリ用に webcal:// へ置き換える', () => {
    expect(links.webcal).toBe('webcal://soda.example.com/ics/abc.ics')
  })

  it('Google カレンダーの追加画面へのリンクに URL を入れる', () => {
    expect(links.google).toBe(
      'https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fsoda.example.com%2Fics%2Fabc.ics',
    )
    expect(links.local).toBe(false)
  })

  it.each([
    ['localhost', true],
    ['127.0.0.1', true],
    ['192.168.1.20', true],
    ['172.20.0.5', true],
    ['[::1]', true],
    ['my-pc.local', true],
    ['172.40.0.5', false],
    ['soda.example.com', false],
  ])('%s は手元だけの URL か: %s', (host, expected) => {
    expect(isLocalHost(host)).toBe(expected)
  })
})
