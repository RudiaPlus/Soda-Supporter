import { TextDisplayBuilder } from 'discord.js'
import type { T } from '../i18n/index.ts'
import { type LineKey, type Random, say } from '../voice/lines.ts'
import { type PrivateMessage, privateMessage } from './message.ts'

/**
 * 短い一言だけを本人に返す（つつかれたときなど）
 * Container で囲まないのは、ちょっとした反応を大げさに見せないため
 */
export function buildNoticeMessage(
  t: T,
  key: Extract<LineKey, 'poke'>,
  random?: Random,
): PrivateMessage {
  return buildTextNotice(`🫧 ${say(t, key, random)}`)
}

/** 決まった文を本人にだけ返す。入力ミスの案内など */
export function buildTextNotice(text: string): PrivateMessage {
  return privateMessage(new TextDisplayBuilder().setContent(text))
}
