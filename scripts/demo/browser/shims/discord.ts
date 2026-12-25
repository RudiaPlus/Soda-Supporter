// discord.js の代わり。本体は Node でしか動かないが、サーバーのコードがデモで使うのは、
// メッセージを組み立てる部品と定数だけ。どちらも discord.js が使っている、ブラウザでも動くパッケージにある
export * from '@discordjs/builders'
export * from 'discord-api-types/v10'

// Discord につながらないので、このエラーは起きない。instanceof で見分けるためだけに置く
export class DiscordAPIError extends Error {}
export class HTTPError extends Error {}

/** 招待 URL の権限をまとめる分だけ */
export class PermissionsBitField {
  readonly bitfield: bigint
  constructor(bits: readonly bigint[]) {
    this.bitfield = bits.reduce((all, bit) => all | bit, 0n)
  }
}
