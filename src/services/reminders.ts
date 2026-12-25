import type { Database } from '../db/client.ts'
import { cancelReminder, completeReminder } from '../db/reminders.ts'
import type { Reminder } from '../db/schema.ts'
import { translatorFor } from '../i18n/index.ts'
import { buildReminderDone } from '../ui/reminders.ts'
import type { ChannelGateway } from './gateway.ts'

// Web からリマインダーを完了・取り消しにする
// DB の操作は Discord のボタンと同じ関数を通す（本人のものだけ・状態の決まりも同じ）

/**
 * 完了にする。届いたお知らせが残っていれば「対応済み」に描き直す
 * Discord のボタンなら押したメッセージを書き換えるが、Web からはそのメッセージを探して書き換える
 */
export async function completeReminderFromWeb(
  db: Database,
  channels: ChannelGateway | undefined,
  id: number,
  userId: string,
  now: Date,
): Promise<Reminder | undefined> {
  const done = await completeReminder(db, id, userId, now)
  if (done?.deliveredChannelId && done.deliveredMessageId && channels) {
    // お知らせは作ったときの言語で送っているので、描き直しも同じ言語にする
    await channels
      .edit(
        done.deliveredChannelId,
        done.deliveredMessageId,
        buildReminderDone(translatorFor(done.locale), done, now),
      )
      // メッセージが消されていても、完了にしたことは変わらない
      .catch(() => {})
  }
  return done
}

/** 取り消す。届く前のものだけ（届いたあとは完了にする） */
export function cancelReminderFromWeb(db: Database, id: number, userId: string, now: Date) {
  return cancelReminder(db, id, userId, now)
}
