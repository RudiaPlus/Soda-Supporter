import {
  type ContainerBuilder,
  escapeMarkdown,
  MessageFlags,
  type MessageMentionOptions,
  type TextDisplayBuilder,
} from 'discord.js'

// Components V2 で送るメッセージの共通の形
// content や embeds は V2 と併用できないので、型の上でも持たせない（docs/constraints.md）

type Components = (ContainerBuilder | TextDisplayBuilder)[]

/** みんなに見えるメッセージ。チャンネルへの送信や、既存メッセージの更新にも使える */
export type PublicMessage = {
  components: Components
  flags: [MessageFlags.IsComponentsV2]
  // 本文にメンションが含まれても、ここで許した相手にしか通知を飛ばさない
  allowedMentions: MessageMentionOptions
}

/** 押した本人にだけ見えるメッセージ。インタラクションへの返答でだけ使える */
export type PrivateMessage = {
  components: Components
  flags: [MessageFlags.IsComponentsV2, MessageFlags.Ephemeral]
}

export type SodaMessage = PublicMessage | PrivateMessage

/**
 * みんなに見えるメッセージ
 * 既定では誰にも通知しない。利用者が書いた @everyone などで意図せず全員に通知が飛ぶのを防ぐため
 */
export function publicMessage(
  components: Components,
  mentionUsers: readonly string[] = [],
): PublicMessage {
  return {
    components,
    flags: [MessageFlags.IsComponentsV2],
    allowedMentions: { parse: [], users: [...mentionUsers] },
  }
}

/** 押した本人にだけ見えるメッセージ。設定や案内など、チャンネルを埋めたくないもの向け */
export function privateMessage(...components: Components): PrivateMessage {
  return { components, flags: [MessageFlags.IsComponentsV2, MessageFlags.Ephemeral] }
}

/**
 * 既存のメッセージを書き換える（interaction.update）ための形にする
 * 見え方（本人だけか、みんなか）は元のメッセージのまま変えられないので、Ephemeral は外す
 */
export function asUpdate(message: SodaMessage): Omit<PublicMessage, 'allowedMentions'> {
  return { components: message.components, flags: [MessageFlags.IsComponentsV2] }
}

/** 利用者の入力を引用として見せる。各行に > を付けて、Markdown の見出しなどに化けないようにする */
export function quote(text: string): string {
  return text
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')
}

/**
 * 利用者が書いた長めの文（説明やヘルプの内容）を、改行を残した引用として見せる
 * リンクになるのは https だけ。Discord は http なども自動でリンクにするので、「://」を崩して字のままにする
 */
export function quoteText(text: string): string {
  return quote(plainText(text))
}

/** quoteText の、引用にしない形。1行の文に埋め込むときに使う */
export function plainText(text: string): string {
  return plain(text)
    .replace(/^(>|-#)/gm, '\\$1')
    .replace(/(?<!https):\/\//gi, ':\\//')
}

/** 長い文を切り詰める。Discord の文字数上限を超えないようにするため */
export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

/**
 * 利用者が付けた名前やタイトルを、見出しや太字の中に埋め込むときに使う
 * 「**」や「[文字](URL)」がそのまま Markdown として効いて見た目が崩れないよう、discord.js の機能で打ち消す
 */
export function plain(text: string): string {
  return escapeMarkdown(text, {
    heading: true,
    bulletedList: true,
    numberedList: true,
    maskedLink: true,
  })
}
