import type { Database } from '../db/client.ts'
import {
  closeHelpRequest,
  createHelpRequest,
  findOpenHelpOfTask,
  saveHelpPost,
} from '../db/help-requests.ts'
import type { HelpRequest, Task } from '../db/schema.ts'
import { findTask } from '../db/tasks.ts'
import { buildHelpRequest } from '../ui/help-requests.ts'
import { causeOf } from '../utils/errors.ts'
import type { ChannelGateway } from './gateway.ts'
import { guildTranslator } from './locale.ts'
import type { TaskScope } from './task-scope.ts'

// ヘルプの依頼を保存し、チームのチャンネルに投稿する。Web と Discord の両方から使う
// 投稿できなくても依頼は残す。書いた内容を失わせず、Web の「タスク」からは見えるようにするため

/** 投稿できたか。できなかったときは、本人が次にすることを選べるように理由で分ける */
export type HelpPosting = 'posted' | 'no-permission' | 'no-channel' | 'failed'

export type AskResult =
  | { created: true; request: HelpRequest; posting: HelpPosting }
  | { created: false; request: HelpRequest }

export async function askForHelp(
  db: Database,
  // Bot につながっていないとき（Web だけを動かしたとき）は無い
  gateway: ChannelGateway | undefined,
  input: { scope: TaskScope; task: Task | null; content: string },
  now: Date,
): Promise<AskResult> {
  const { scope, task, content } = input
  const { created, request } = await createHelpRequest(
    db,
    {
      projectId: scope.project.id,
      guildId: scope.project.guildId,
      teamId: scope.team?.id ?? null,
      taskId: task?.id ?? null,
      content,
      createdBy: scope.actor.userId,
    },
    now,
  )
  if (!created) return { created, request }

  // チームのチャンネルがまだ無いときに、プロジェクトのチャンネルへは出さない。ほかのチームにも見えてしまうため
  const channelId = scope.team ? scope.team.textChannelId : scope.project.channelId
  if (!channelId) return { created, request, posting: 'no-channel' }
  if (!gateway) return { created, request, posting: 'failed' }
  try {
    const t = await guildTranslator(db, request.guildId)
    const post = await gateway.send(channelId, buildHelpRequest(t, { request, task }))
    const saved = await saveHelpPost(db, request.id, post)
    // 投稿している間に、Web から解決済みにされていることがある
    if (saved?.status === 'resolved') await redraw(db, gateway, saved, task)
    return { created, request: saved ?? request, posting: 'posted' }
  } catch (error) {
    console.error('[soda] ヘルプの依頼を投稿できませんでした', error)
    const cause = causeOf(error)
    const posting =
      cause.kind === 'permission'
        ? 'no-permission'
        : cause.kind === 'gone'
          ? 'no-channel'
          : 'failed'
    return { created, request, posting }
  }
}

/** 解決済みにして、投稿したメッセージも描き直す。もう解決済みなら undefined */
export async function resolveHelp(
  db: Database,
  gateway: ChannelGateway | undefined,
  id: number,
  by: string,
  now: Date,
): Promise<HelpRequest | undefined> {
  const request = await closeHelpRequest(db, id, by, now)
  if (!request) return undefined
  const task = request.taskId === null ? undefined : await findTask(db, request.taskId)
  if (gateway) await redraw(db, gateway, request, task ?? null)
  return request
}

/** タスクを完了・取り消しにしたとき、そのタスクの依頼も解決済みにする */
export async function resolveHelpOfTask(
  db: Database,
  gateway: ChannelGateway | undefined,
  taskId: number,
  by: string,
  now: Date,
): Promise<void> {
  const request = await findOpenHelpOfTask(db, taskId)
  if (request) await resolveHelp(db, gateway, request.id, by, now)
}

/** 元のメッセージが消えていても、解決済みにすることはできている。描き直せなくても失敗にしない */
async function redraw(
  db: Database,
  gateway: ChannelGateway,
  request: HelpRequest,
  task: Task | null,
) {
  if (!request.channelId || !request.messageId) return
  const t = await guildTranslator(db, request.guildId)
  await gateway
    .edit(request.channelId, request.messageId, buildHelpRequest(t, { request, task }))
    .catch((error) => {
      console.error('[soda] ヘルプの依頼を描き直せませんでした', error)
    })
}
