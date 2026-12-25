import { ComponentType } from 'discord.js'
import type { SodaMessage } from './message.ts'

// Discord 側の上限。超えると送信時にエラーになるので、テストで先に気づけるようにする
export const MESSAGE_LIMITS = {
  components: 40,
  textLength: 4000,
} as const

export type MessageSize = {
  components: number
  textLength: number
}

/** メッセージに含まれる部品数（入れ子を含む）と TextDisplay の合計文字数を数える */
export function measureMessage(message: SodaMessage): MessageSize {
  const size: MessageSize = { components: 0, textLength: 0 }
  for (const component of message.components) walk(component.toJSON(), size)
  return size
}

function walk(node: unknown, size: MessageSize): void {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, size)
    return
  }
  if (typeof node !== 'object' || node === null) return

  const record = node as Record<string, unknown>
  // 部品は必ず数値の type を持つ。絵文字やメディアの中身は type を持たないので数えずに済む
  if (typeof record.type === 'number') {
    size.components += 1
    if (record.type === ComponentType.TextDisplay && typeof record.content === 'string') {
      size.textLength += record.content.length
    }
  }
  for (const value of Object.values(record)) walk(value, size)
}

export function isWithinLimits(size: MessageSize): boolean {
  return (
    size.components <= MESSAGE_LIMITS.components && size.textLength <= MESSAGE_LIMITS.textLength
  )
}
