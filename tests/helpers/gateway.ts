import { vi } from 'vitest'
import type { DmRef } from '../../src/db/pomodoros.ts'
import type { ChannelGateway } from '../../src/services/gateway.ts'
import type { DmGateway } from '../../src/services/pomodoro.ts'
import type { PublicMessage } from '../../src/ui/message.ts'

/** 送った・編集したメッセージを記録するだけの偽ゲートウェイ */
export function fakeGateway() {
  let count = 0
  const gateway = {
    send: vi.fn(async (channelId: string, _message: PublicMessage) => {
      count += 1
      return { channelId, messageId: `posted-${count}` }
    }),
    edit: vi.fn(async (_channelId: string, _messageId: string, _message: PublicMessage) => {}),
    remove: vi.fn(async (_channelId: string, _messageId: string) => {}),
    pin: vi.fn(async (_channelId: string, _messageId: string) => {}),
  } satisfies ChannelGateway
  return gateway
}

/** メッセージの中身を文字列にする。文言の確認用 */
export function messageText(message: PublicMessage | undefined): string {
  return JSON.stringify(message?.components.map((component) => component.toJSON()))
}

/** DM を送った・書き換えた・消したことを記録するだけの偽物。fail を true にすると送れなくなる */
export function fakeDm() {
  let count = 0
  const state = { fail: false }
  const dm = {
    state,
    send: vi.fn(async (_userId: string, _message: PublicMessage) => {
      if (state.fail) throw new Error('DM を閉じています')
      count += 1
      return { channelId: 'dm-1', messageId: `dm-msg-${count}` }
    }),
    edit: vi.fn(async (_ref: DmRef, _message: PublicMessage) => {}),
    remove: vi.fn(async (_ref: DmRef) => {}),
  } satisfies DmGateway & { state: { fail: boolean } }
  return dm
}
