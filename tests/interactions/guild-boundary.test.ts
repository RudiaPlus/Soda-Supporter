import { expect, it } from 'vitest'
import { createEvent } from '../../src/db/events.ts'
import { createPoll, loadPoll } from '../../src/db/polls.ts'
import { addDeadline, createProject, findDeadline } from '../../src/db/projects.ts'
import { eventParticipants, projectMembers, reminders } from '../../src/db/schema.ts'
import * as events from '../../src/interactions/commands/events.ts'
import * as polls from '../../src/interactions/commands/polls.ts'
import * as projects from '../../src/interactions/commands/projects.ts'
import * as tasks from '../../src/interactions/commands/tasks.ts'
import type { ComponentModule } from '../../src/interactions/router.ts'
import { testContext } from '../helpers/context.ts'
import { asReal, fakeInteraction } from '../helpers/fake-interaction.ts'

// ボタンの ID がほかのサーバーのものを指していても、見せない・変えない
// ふつうは起きないが、起きたときにサーバーをまたいで漏れると取り返しがつかないので、押したときに確かめる

const THEIRS = '100000000000000009'
const OWNER = '300000000000000003'
const HIDDEN = 'よそのサーバー'

it('ほかのサーバーのものを指すボタンは、中身を見せず、何も変えない', async () => {
  const { ctx } = await testContext()
  const make = async (name: string) => {
    const row = await createProject(
      ctx.db,
      { guildId: THEIRS, channelId: '888', name: `${HIDDEN} ${name}`, createdBy: OWNER },
      ctx.now(),
    )
    if (!row) throw new Error('プロジェクトを作れませんでした')
    return row
  }
  const project = await make('制作')
  const jam = await make('ジャム')
  await createEvent(
    ctx.db,
    {
      projectId: jam.id,
      guildId: THEIRS,
      joinMode: 'both',
      maxTeamSize: null,
      organizerRoleId: null,
      createdBy: OWNER,
    },
    ctx.now(),
  )
  const later = new Date(ctx.now().getTime() + 86_400_000)
  const deadline = await addDeadline(
    ctx.db,
    {
      projectId: project.id,
      title: `${HIDDEN} 締め切り`,
      description: null,
      dueAt: later,
      createdBy: OWNER,
    },
    ctx.now(),
  )
  const poll = await createPoll(
    ctx.db,
    {
      guildId: THEIRS,
      channelId: '888',
      title: `${HIDDEN} 予定`,
      createdBy: OWNER,
      candidates: [{ label: `${HIDDEN} 候補`, startsAt: later }],
    },
    ctx.now(),
  )
  const candidate = String(poll.candidates[0]?.id)
  const [p, e, d, q] = [project.id, jam.id, deadline.id, poll.poll.id].map(String) as [
    string,
    string,
    string,
    string,
  ]

  const cases: [string, ComponentModule, string[], string[]?][] = [
    ['締め切りの追加', projects.deadlineAddButton, [p]],
    ['締め切りの管理', projects.deadlineManageButton, [p]],
    ['完了', projects.deadlineDoneButton, [d, 'alert']],
    ['取り消し', projects.deadlineCancelSelect, [p], [d]],
    ['プロジェクトに参加', tasks.projectJoinButton, [p]],
    ['提出', tasks.taskSubmitButton, [d, '0']],
    ['ヘルプ', tasks.helpAskButton, [p, '0']],
    ['イベントに参加', events.eventJoinButton, [e]],
    ['チームを選ぶ', events.eventPickButton, [e]],
    ['チームを作る', events.eventCreateTeamButton, [e]],
    ['予定の回答', polls.pollYesSelect, [q], [candidate]],
    ['予定を締め切る', polls.pollCloseButton, [q]],
    ['予定のお知らせ', polls.pollRemindButton, [q, candidate]],
  ]
  for (const [label, module, args, values] of cases) {
    // 作った本人が押しても、サーバーが違えば止まることを見る
    const interaction = fakeInteraction('component', {
      userId: OWNER,
      ...(values ? { values } : {}),
    })
    await module.execute(asReal(interaction), args, ctx)
    expect(interaction.showModal, label).not.toHaveBeenCalled()
    expect(interaction.update, label).not.toHaveBeenCalled()
    expect(interaction.reply, label).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(interaction.reply.mock.calls), label).not.toContain(HIDDEN)
  }

  expect((await findDeadline(ctx.db, deadline.id))?.status).toBe('open')
  expect((await loadPoll(ctx.db, poll.poll.id))?.poll.status).toBe('open')
  expect(await ctx.db.select().from(projectMembers)).toEqual([])
  expect(await ctx.db.select().from(eventParticipants)).toEqual([])
  expect(await ctx.db.select().from(reminders)).toEqual([])
})
