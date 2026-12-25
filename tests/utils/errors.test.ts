import { DiscordAPIError, HTTPError } from 'discord.js'
import { describe, expect, it } from 'vitest'
import { tJa } from '../../src/i18n/index.ts'
import { buildErrorNotice } from '../../src/ui/errors.ts'
import { causeOf, newErrorId } from '../../src/utils/errors.ts'

const API = 'https://discord.com/api/v10'
const CHANNEL = `${API}/channels/200000000000000002`

const apiError = (code: number, method: string, url: string, status = 403) =>
  new DiscordAPIError({ code, message: 'x' }, code, status, method, url, {})

const textOf = (error: unknown) =>
  JSON.stringify(buildErrorNotice(tJa, causeOf(error), 'E-7K3Q').components)

describe('causeOf と、その案内', () => {
  it('権限が足りないときは、権限とチャンネルの名前を出す', () => {
    const text = textOf(apiError(50013, 'POST', `${CHANNEL}/messages`))
    expect(text).toContain('<#200000000000000002> の「メッセージを送信」')
    expect(textOf(apiError(50001, 'GET', `${CHANNEL}/messages/1`))).toContain('チャンネルを見る')
    expect(textOf(apiError(50013, 'POST', `${API}/guilds/1/roles`))).toContain(
      'Bot に「ロールの管理」',
    )
    expect(textOf(apiError(50013, 'POST', `${API}/guilds/1/channels`))).toContain(
      'Bot に「チャンネルの管理」',
    )
  })

  it('どの権限か分からないときは、名前を出さない', () => {
    const text = textOf(apiError(50013, 'PATCH', `${API}/guilds/1/members/2`))
    expect(text).toContain('Bot の権限が足りない')
    expect(text).not.toContain('「')
  })

  it('DM を送れないときは、DM の設定のことを伝える', () => {
    expect(textOf(apiError(50007, 'POST', `${CHANNEL}/messages`))).toContain('DM が拒否されている')
  })

  it('消されたメッセージとチャンネルを分けて伝える', () => {
    expect(textOf(apiError(10008, 'PATCH', `${CHANNEL}/messages/1`, 404))).toContain(
      'メッセージが削除されている',
    )
    expect(textOf(apiError(10003, 'GET', CHANNEL, 404))).toContain('チャンネルが削除されている')
  })

  it('5xx・時間切れ・つながらないときは、Discord の側の問題と伝える', () => {
    const timeout = Object.assign(new Error('aborted'), { name: 'AbortError' })
    const refused = new TypeError('fetch failed', {
      cause: Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }),
    })
    for (const error of [
      new HTTPError(503, 'Service Unavailable', 'GET', CHANNEL, {}),
      apiError(0, 'GET', CHANNEL, 500),
      timeout,
      refused,
    ]) {
      expect(causeOf(error)).toEqual({ kind: 'discord' })
    }
    expect(textOf(timeout)).toContain('1分ほど待って')
  })

  it('ほかは、ソーダの中のエラーとして番号を出す', () => {
    expect(textOf(new Error('boom'))).toContain('番号: E-7K3Q')
    expect(causeOf('文字列')).toEqual({ kind: 'internal' })
  })
})

describe('newErrorId', () => {
  it('E- と、読み違えにくい4文字', () => {
    expect(newErrorId(() => 0)).toBe('E-2222')
    expect(newErrorId(() => 0.999)).toBe('E-ZZZZ')
    for (let i = 0; i < 50; i++) expect(newErrorId()).toMatch(/^E-[2-9A-HJKMNP-Z]{4}$/)
  })
})
