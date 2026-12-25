import { describe, expect, it } from 'vitest'
import { EnvError, parseEnv } from '../../src/config/env.ts'

describe('parseEnv', () => {
  it('トークンだけでも起動できる', () => {
    const env = parseEnv({ SODA_DISCORD_TOKEN: ' abc ' })
    expect(env.discordToken).toBe('abc')
    expect(env).not.toHaveProperty('devGuildId')
  })

  it('トークンが無いと分かりやすいエラーになる', () => {
    expect(() => parseEnv({})).toThrow(EnvError)
    expect(() => parseEnv({ SODA_DISCORD_TOKEN: '   ' })).toThrow(/SODA_DISCORD_TOKEN/)
  })

  it('汎用名の DISCORD_TOKEN は別Botのものかもしれないので使わない', () => {
    expect(() => parseEnv({ DISCORD_TOKEN: 'other-bot' })).toThrow(/意図的に読みません/)
  })

  it('SODA_DEV_GUILD_ID は空なら無視し、形式が違えばエラーにする', () => {
    expect(parseEnv({ SODA_DISCORD_TOKEN: 't', SODA_DEV_GUILD_ID: '' })).not.toHaveProperty(
      'devGuildId',
    )
    expect(
      parseEnv({ SODA_DISCORD_TOKEN: 't', SODA_DEV_GUILD_ID: '123456789012345678' }).devGuildId,
    ).toBe('123456789012345678')
    expect(() => parseEnv({ SODA_DISCORD_TOKEN: 't', SODA_DEV_GUILD_ID: 'my-server' })).toThrow(
      /SODA_DEV_GUILD_ID/,
    )
  })

  it('DB は既定でプロジェクトの data/soda.db、指定があればそちらを使う', () => {
    expect(parseEnv({ SODA_DISCORD_TOKEN: 't' }).database).toEqual({
      url: expect.stringMatching(/^file:.*data[\\/]soda\.db$/),
    })
    expect(
      parseEnv({
        SODA_DISCORD_TOKEN: 't',
        SODA_DATABASE_URL: 'libsql://example.turso.io',
        SODA_DATABASE_AUTH_TOKEN: 'secret',
      }).database,
    ).toEqual({ url: 'libsql://example.turso.io', authToken: 'secret' })
  })
})

describe('接続元のヘッダー', () => {
  const read = (name: string) =>
    parseEnv({
      SODA_DISCORD_TOKEN: 't',
      SODA_WEB_BASE_URL: 'https://soda.example.com',
      SODA_WEB_CLIENT_IP_HEADER: name,
    }).web?.clientIpHeader

  it('空なら使わず、ヘッダーの名前でなければ起動時に知らせる', () => {
    expect(read('')).toBeUndefined()
    expect(read('Fly-Client-IP')).toBe('Fly-Client-IP')
    expect(() => read('a b')).toThrow(/SODA_WEB_CLIENT_IP_HEADER/)
  })
})

describe('使えるサーバー', () => {
  const A = '123456789012345678'
  const B = '223456789012345678'
  const read = (ids: string) =>
    parseEnv({ SODA_DISCORD_TOKEN: 't', SODA_ALLOWED_GUILD_IDS: ids }).allowedGuildIds

  it('空なら限らず、あればカンマで区切った ID を重なりなく読む', () => {
    expect(parseEnv({ SODA_DISCORD_TOKEN: 't' })).not.toHaveProperty('allowedGuildIds')
    expect(read(' ')).toBeUndefined()
    expect(read(`${A}, ${B},${A},`)).toEqual([A, B])
  })

  it('読めないものがあれば起動しない。飛ばすと、制限が外れたことに気づけない', () => {
    for (const ids of [',', 'my-server', `${A},123`]) {
      expect(() => read(ids)).toThrow(/SODA_ALLOWED_GUILD_IDS/)
    }
  })
})

describe('使い方ガイドの場所', () => {
  const read = (url: string) => parseEnv({ SODA_DISCORD_TOKEN: 't', SODA_GUIDE_URL: url }).guideUrl

  it('無ければ持たず、あれば末尾の / を外す。かっこは Discord のリンクが切れない形にする', () => {
    expect(parseEnv({ SODA_DISCORD_TOKEN: 't' })).not.toHaveProperty('guideUrl')
    expect(read(' ')).toBeUndefined()
    expect(read('https://example.com/docs/guides/')).toBe('https://example.com/docs/guides')
    expect(read('https://example.com/a(1)')).toBe('https://example.com/a%281%29')
  })

  it('https でないものと、後ろにページをつなげないものは、起動時に知らせる', () => {
    for (const url of ['http://example.com', 'example.com', 'https://', 'https://a.example/?p=1']) {
      expect(() => read(url)).toThrow(/SODA_GUIDE_URL/)
    }
  })
})

describe('Web の設定', () => {
  const base = { SODA_DISCORD_TOKEN: 't' }

  it('URL が無ければ Web は動かさない', () => {
    expect(parseEnv(base)).not.toHaveProperty('web')
  })

  it('URL だけならカレンダー用に動かし、ログインは無効のまま', () => {
    expect(parseEnv({ ...base, SODA_WEB_BASE_URL: 'http://localhost:3000/' }).web).toEqual({
      baseUrl: 'http://localhost:3000',
      port: 3000,
    })
  })

  it('ログインの設定は2つそろって、署名鍵が十分に長いときだけ受け付ける', () => {
    const web = { ...base, SODA_WEB_BASE_URL: 'https://soda.example.com', SODA_WEB_PORT: '8080' }
    expect(() => parseEnv({ ...web, SODA_DISCORD_CLIENT_SECRET: 's' })).toThrow(/両方が必要/)
    expect(() =>
      parseEnv({ ...web, SODA_DISCORD_CLIENT_SECRET: 's', SODA_WEB_SESSION_SECRET: 'short' }),
    ).toThrow(/32 文字以上/)
    const secret = 'x'.repeat(32)
    expect(
      parseEnv({ ...web, SODA_DISCORD_CLIENT_SECRET: 's', SODA_WEB_SESSION_SECRET: secret }).web,
    ).toEqual({
      baseUrl: 'https://soda.example.com',
      port: 8080,
      login: { clientSecret: 's', sessionSecret: secret },
    })
  })

  it('URL やポートの打ち間違いは起動時に知らせる', () => {
    expect(() => parseEnv({ ...base, SODA_WEB_BASE_URL: 'soda.example.com' })).toThrow(/URL/)
    expect(() => parseEnv({ ...base, SODA_WEB_BASE_URL: 'ftp://x' })).toThrow(/http/)
    expect(() =>
      parseEnv({ ...base, SODA_WEB_BASE_URL: 'http://x', SODA_WEB_PORT: '99999' }),
    ).toThrow(/1〜65535/)
  })
})
