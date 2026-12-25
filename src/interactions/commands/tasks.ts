import {
  type ApplicationCommandOptionChoiceData,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  InteractionContextType,
  type MessageComponentInteraction,
  MessageFlags,
  type ModalSubmitInteraction,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type SlashCommandStringOption,
} from 'discord.js'
import { DESCRIPTION_MAX, parseDescription } from '../../core/description.ts'
import { isOrganizer } from '../../core/events.ts'
import { guideForFirstTime } from '../../core/guide.ts'
import { canAskHelp, canResolveHelp, parseHelpContent } from '../../core/help.ts'
import {
  allTasksDone,
  canAssignTask,
  canCompleteTask,
  canCreateTask,
  canEditTask,
  canSubmit,
  parseSubmissionUrl,
  SUBMISSION_URL_MAX,
  TASK_TITLE_MAX,
} from '../../core/tasks.ts'
import { findTeamByChannel, getEvent, listTeams, membershipOf } from '../../db/events.ts'
import { hasSubmitted } from '../../db/first-times.ts'
import { findHelpRequest, findOpenHelpOfTask } from '../../db/help-requests.ts'
import { findDeadline, findProject, listActiveProjects, listDeadlines } from '../../db/projects.ts'
import type { Deadline, Project, Task } from '../../db/schema.ts'
import {
  createTask,
  findProjectMember,
  findTask,
  joinProject,
  listSubmissions,
  listTasks,
  updateTask,
} from '../../db/tasks.ts'
import { localized } from '../../i18n/discord.ts'
import { noteTask, submitWork } from '../../services/change-notices.ts'
import { channelGateway } from '../../services/gateway.ts'
import { askForHelp, resolveHelp, resolveHelpOfTask } from '../../services/help-requests.ts'
import { refreshProjectBoard } from '../../services/project-board.ts'
import { isOrganizerScope, loadTaskScope, type TaskScope } from '../../services/task-scope.ts'
import { customIdKeys, fieldIds } from '../../ui/custom-ids.ts'
import {
  buildHelpAsked,
  buildHelpExists,
  buildHelpGone,
  buildHelpModal,
  buildHelpRequest,
} from '../../ui/help-requests.ts'
import { asUpdate, plain } from '../../ui/message.ts'
import { buildTextNotice } from '../../ui/notice.ts'
import {
  buildBadSubmission,
  buildSubmitModal,
  buildSubmitted,
  buildTaskCompleted,
  buildTaskList,
  taskWebUrl,
} from '../../ui/tasks.ts'
import { type Clicker, displayNameOf, managesGuild, roleIdsOf } from '../members.ts'
import type { AppContext, CommandModule, ComponentModule, ModalModule } from '../router.ts'

// タスク（docs/features/tasks.md）。Web の「タスク」と同じことを Discord からもできるようにする
// どのチーム・プロジェクトのことかは、チームのチャンネルならそのチーム、それ以外は自分が入っているもの
// 迷うときだけ「場所」で選ばせる。毎回選ばせると手間なので

/** タスクを置ける場所。イベントならチームか運営（teamId は null）、ふつうのプロジェクトならプロジェクト */
type Place = { project: Project; teamId: number | null; label: string }

const placeValue = (place: Pick<Place, 'project' | 'teamId'>) =>
  place.teamId === null ? `p${place.project.id}` : `t${place.teamId}`

const permsOf = (clicker: Clicker) => ({
  manageGuild: clicker.memberPermissions?.has(PermissionFlagsBits.ManageGuild) === true,
  roleIds: roleIdsOf(clicker.member),
})

/** その人が見られる場所。運営はイベントの運営のタスクと全チーム */
async function placesFor(ctx: AppContext, guildId: string, clicker: Clicker): Promise<Place[]> {
  const userId = clicker.user.id
  const places: Place[] = []
  for (const project of await listActiveProjects(ctx.db, guildId)) {
    const event = (await getEvent(ctx.db, project.id))?.event
    if (!event) {
      // メンバーに入った人だけ。作った人も入るまでは場所に出さない（Web と同じ）
      if (await findProjectMember(ctx.db, project.id, userId))
        places.push({ project, teamId: null, label: project.name })
      continue
    }
    const teams = await listTeams(ctx.db, project.id)
    const own = (await membershipOf(ctx.db, project.id, userId))?.teamId
    const organizer = isOrganizer(permsOf(clicker), event)
    const visible = organizer ? teams : teams.filter((team) => team.id === own)
    if (organizer) {
      places.push({
        project,
        teamId: null,
        label: ctx.t('tasks:whereTeam', { team: ctx.t('tasks:organizers'), project: project.name }),
      })
    }
    for (const team of visible) {
      places.push({
        project,
        teamId: team.id,
        label: ctx.t('tasks:whereTeam', { team: team.name, project: project.name }),
      })
    }
  }
  return places
}

type Resolved = { ok: true; place: Place } | { ok: false; message: string }

/** どの場所のことか。指定 → チームのチャンネル → 1つしかない場所、の順に決める */
async function resolvePlace(
  ctx: AppContext,
  interaction: ChatInputCommandInteraction,
  guildId: string,
): Promise<Resolved> {
  const places = await placesFor(ctx, guildId, interaction)
  const value = interaction.options.getString('where')
  if (value) {
    const place = places.find((candidate) => placeValue(candidate) === value)
    return place ? { ok: true, place } : { ok: false, message: ctx.t('tasks:manyScopes') }
  }
  const team = interaction.channelId ? await findTeamByChannel(ctx.db, interaction.channelId) : null
  const here = team && places.find((candidate) => candidate.teamId === team.id)
  if (here) return { ok: true, place: here }
  const [only] = places
  if (only && places.length === 1) return { ok: true, place: only }
  return {
    ok: false,
    message: places.length === 0 ? ctx.t('tasks:noScope') : ctx.t('tasks:manyScopes'),
  }
}

async function scopeOf(
  ctx: AppContext,
  clicker: Clicker,
  project: Project,
  teamId: number | null,
): Promise<TaskScope | undefined> {
  const result = await loadTaskScope(ctx.db, project, teamId, clicker.user.id, permsOf(clicker))
  return result.ok ? result.scope : undefined
}

/**
 * 欄で選んだ人を担当にできるか。だめなら、その理由の文のキー
 * 運営のタスクは、運営ならまだ一覧に入っていない人も選べる。選んだら一覧に入れる
 */
async function assignRefusal(
  interaction: ChatInputCommandInteraction,
  ctx: AppContext,
  scope: TaskScope,
  option: 'user' | 'assignee',
): Promise<'tasks:notAssignable' | 'tasks:notOrganizer' | undefined> {
  const user = interaction.options.getUser(option, true)
  if (!scope.event || !isOrganizerScope(scope)) {
    const listed = scope.members.some((member) => member.userId === user.id)
    return listed ? undefined : 'tasks:notAssignable'
  }
  const member = interaction.options.getMember(option)
  const perms =
    user.id === interaction.user.id
      ? permsOf(interaction)
      : { manageGuild: managesGuild(member), roleIds: roleIdsOf(member) }
  if (!isOrganizer(perms, scope.event)) return 'tasks:notOrganizer'
  await joinProject(
    ctx.db,
    {
      projectId: scope.project.id,
      userId: user.id,
      displayName: displayNameOf({ user, member, memberPermissions: null }),
      role: 'member',
    },
    ctx.now(),
  )
  return undefined
}

/** ボードを描き直す。失敗しても変更は済んでいるので、利用者にはエラーを見せない */
async function refreshQuietly(
  interaction: { client: ChatInputCommandInteraction['client'] },
  ctx: AppContext,
  projectId: number,
) {
  const project = await findProject(ctx.db, projectId)
  if (!project) return
  await refreshProjectBoard(ctx.db, channelGateway(interaction.client), project, ctx.now()).catch(
    () => {},
  )
}

// 返事の文（tasks.json の上の段の文）。キーを変数で選ぶので、型の付いた t を文字列のキーで呼べる形にする
type TaskText = Exclude<
  keyof typeof import('../../i18n/locales/ja/tasks.json'),
  'command' | 'board' | 'only' | 'help' | 'default'
>

const notice = (ctx: AppContext, key: `tasks:${TaskText}`, values: Record<string, unknown> = {}) =>
  buildTextNotice((ctx.t as (key: string, values: Record<string, unknown>) => string)(key, values))

function option(
  o: SlashCommandStringOption,
  name: 'where' | 'deadline' | 'task',
  required: boolean,
) {
  const key =
    name === 'where' ? 'whereOption' : name === 'deadline' ? 'deadlineOption' : 'taskOption'
  return o
    .setName(name)
    .setNameLocalizations(localized((t) => t(`tasks:command.${key}.name`)))
    .setDescription(
      name === 'where' ? 'Team or project' : name === 'deadline' ? 'Deadline' : 'Task',
    )
    .setDescriptionLocalizations(localized((t) => t(`tasks:command.${key}.description`)))
    .setRequired(required)
    .setAutocomplete(true)
}

const data = new SlashCommandBuilder()
  .setName('task')
  .setNameLocalizations(localized((t) => t('tasks:command.task.name')))
  .setDescription('Create, complete and assign team tasks')
  .setDescriptionLocalizations(localized((t) => t('tasks:command.task.description')))
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) =>
    sub
      .setName('add')
      .setNameLocalizations(localized((t) => t('tasks:command.add.name')))
      .setDescription('Create a task')
      .setDescriptionLocalizations(localized((t) => t('tasks:command.add.description')))
      .addStringOption((o) =>
        o
          .setName('title')
          .setNameLocalizations(localized((t) => t('tasks:command.titleOption.name')))
          .setDescription('e.g. Make the title screen')
          .setDescriptionLocalizations(localized((t) => t('tasks:command.titleOption.description')))
          .setRequired(true)
          .setMaxLength(TASK_TITLE_MAX),
      )
      .addStringOption((o) =>
        o
          .setName('about')
          .setNameLocalizations(localized((t) => t('tasks:command.aboutOption.name')))
          .setDescription('What counts as done (optional)')
          .setDescriptionLocalizations(localized((t) => t('tasks:command.aboutOption.description')))
          .setMaxLength(DESCRIPTION_MAX),
      )
      .addStringOption((o) => option(o, 'deadline', false))
      .addUserOption((o) =>
        o
          .setName('assignee')
          .setNameLocalizations(localized((t) => t('tasks:command.assigneeOption.name')))
          .setDescription('Who does it (leaders and organizers)')
          .setDescriptionLocalizations(
            localized((t) => t('tasks:command.assigneeOption.description')),
          ),
      )
      .addStringOption((o) => option(o, 'where', false)),
  )
  .addSubcommand((sub) =>
    sub
      .setName('done')
      .setNameLocalizations(localized((t) => t('tasks:command.done.name')))
      .setDescription('Complete a task')
      .setDescriptionLocalizations(localized((t) => t('tasks:command.done.description')))
      .addStringOption((o) => option(o, 'task', true))
      // タスクへの提出物。出すと完了にもなるので、完了の欄に置く
      .addStringOption((o) =>
        o
          .setName('url')
          .setNameLocalizations(localized((t) => t('tasks:command.taskUrlOption.name')))
          .setDescription('A link to what you made (optional)')
          .setDescriptionLocalizations(
            localized((t) => t('tasks:command.taskUrlOption.description')),
          )
          .setRequired(false)
          .setMaxLength(SUBMISSION_URL_MAX),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('assign')
      .setNameLocalizations(localized((t) => t('tasks:command.assign.name')))
      .setDescription('Choose who does a task (leaders and organizers)')
      .setDescriptionLocalizations(localized((t) => t('tasks:command.assign.description')))
      .addStringOption((o) => option(o, 'task', true))
      .addUserOption((o) =>
        o
          .setName('user')
          .setNameLocalizations(localized((t) => t('tasks:command.userOption.name')))
          .setDescription('Who')
          .setDescriptionLocalizations(localized((t) => t('tasks:command.userOption.description')))
          .setRequired(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('cancel')
      .setNameLocalizations(localized((t) => t('tasks:command.cancel.name')))
      .setDescription('Cancel a task')
      .setDescriptionLocalizations(localized((t) => t('tasks:command.cancel.description')))
      .addStringOption((o) => option(o, 'task', true)),
  )
  .addSubcommand((sub) =>
    sub
      .setName('list')
      .setNameLocalizations(localized((t) => t('tasks:command.list.name')))
      .setDescription('Show your tasks and the open tasks of your team')
      .setDescriptionLocalizations(localized((t) => t('tasks:command.list.description')))
      .addStringOption((o) => option(o, 'where', false)),
  )
  .addSubcommand((sub) =>
    sub
      .setName('submit')
      .setNameLocalizations(localized((t) => t('tasks:command.submit.name')))
      .setDescription('Hand in a link to your work for a deadline')
      .setDescriptionLocalizations(localized((t) => t('tasks:command.submit.description')))
      .addStringOption((o) => option(o, 'deadline', true))
      .addStringOption((o) =>
        o
          .setName('url')
          .setNameLocalizations(localized((t) => t('tasks:command.urlOption.name')))
          .setDescription('A link to your work')
          .setDescriptionLocalizations(localized((t) => t('tasks:command.urlOption.description')))
          .setRequired(true)
          .setMaxLength(SUBMISSION_URL_MAX),
      )
      .addStringOption((o) => option(o, 'where', false)),
  )
  // 内容はコマンドの項目にせず、入力の画面で書いてもらう。改行でき、だめなときは書く前に分かるため
  .addSubcommand((sub) =>
    sub
      .setName('help')
      .setNameLocalizations(localized((t) => t('tasks:command.help.name')))
      .setDescription('Ask your team for help')
      .setDescriptionLocalizations(localized((t) => t('tasks:command.help.description')))
      .addStringOption((o) =>
        option(o, 'task', false).setDescriptionLocalizations(
          localized((t) => t('tasks:command.helpTaskOption.description')),
        ),
      )
      .addStringOption((o) => option(o, 'where', false)),
  )
  .addSubcommand((sub) =>
    sub
      .setName('add-member')
      .setNameLocalizations(localized((t) => t('tasks:command.addMember.name')))
      .setDescription('Add someone to a project (leaders and admins)')
      .setDescriptionLocalizations(localized((t) => t('tasks:command.addMember.description')))
      .addUserOption((o) =>
        o
          .setName('user')
          .setNameLocalizations(localized((t) => t('tasks:command.userOption.name')))
          .setDescription('Who')
          .setDescriptionLocalizations(localized((t) => t('tasks:command.userOption.description')))
          .setRequired(true),
      )
      .addStringOption((o) => option(o, 'where', false)),
  )
  .toJSON()

async function autocomplete(interaction: AutocompleteInteraction, ctx: AppContext) {
  if (!interaction.guildId) return interaction.respond([])
  const focused = interaction.options.getFocused(true)
  const query = focused.value.trim().toLowerCase()
  const places = await placesFor(ctx, interaction.guildId, interaction)
  const match = (text: string) => query === '' || text.toLowerCase().includes(query)
  let choices: ApplicationCommandOptionChoiceData<string>[] = []

  if (focused.name === 'where') {
    choices = places
      .filter((place) => match(place.label))
      .map((place) => ({ name: place.label, value: placeValue(place) }))
  } else if (focused.name === 'deadline') {
    // 場所を選んでいればそのプロジェクトの、無ければ見られるプロジェクトすべての締め切り
    const where = interaction.options.getString('where')
    const projects = [
      ...new Map(
        places
          .filter((place) => !where || placeValue(place) === where)
          .map((place) => [place.project.id, place.project]),
      ).values(),
    ]
    for (const project of projects) {
      const { open } = await listDeadlines(ctx.db, project.id)
      for (const deadline of open) {
        const name = ctx.t('tasks:taskChoice', { title: deadline.title, where: project.name })
        if (match(name)) choices.push({ name, value: String(deadline.id) })
      }
    }
  } else {
    for (const place of places) {
      const tasks = await listTasks(ctx.db, place.project.id, place.teamId)
      for (const task of tasks.filter((candidate) => candidate.status === 'open')) {
        const name = ctx.t('tasks:taskChoice', { title: task.title, where: place.label })
        if (match(name)) choices.push({ name, value: String(task.id) })
      }
    }
  }
  // Discord の上限（25件・名前100字）
  await interaction.respond(
    choices.slice(0, 25).map((choice) => ({ ...choice, name: choice.name.slice(0, 100) })),
  )
}

/** タスクの ID から、タスクと見ている人の立場を読む。だめならその理由を返事にして undefined */
async function taskFor(interaction: ChatInputCommandInteraction, ctx: AppContext) {
  const task = await findTask(ctx.db, Number(interaction.options.getString('task', true)))
  const project = task && (await findProject(ctx.db, task.projectId))
  if (!task || !project || project.guildId !== interaction.guildId) {
    await interaction.reply(notice(ctx, 'tasks:notFound'))
    return undefined
  }
  if (project.status !== 'active') {
    await interaction.reply(notice(ctx, 'tasks:ended'))
    return undefined
  }
  const scope = await scopeOf(ctx, interaction, project, task.teamId)
  if (!scope) {
    await interaction.reply(notice(ctx, 'tasks:notFound'))
    return undefined
  }
  return { task, project, scope }
}

async function execute(interaction: ChatInputCommandInteraction, ctx: AppContext) {
  if (!interaction.guildId) throw new Error('サーバーの外でタスクの操作が呼ばれました')
  const guildId = interaction.guildId
  const sub = interaction.options.getSubcommand()
  const now = ctx.now()

  if (sub === 'done' || sub === 'assign' || sub === 'cancel') {
    const found = await taskFor(interaction, ctx)
    if (!found) return
    const { task, project, scope } = found
    if (sub === 'done') {
      if (!canCompleteTask(scope.actor, task)) {
        await interaction.reply(buildTextNotice(ctx.t('tasks:only.complete')))
        return
      }
      const value = interaction.options.getString('url')
      const submissionUrl = value === null ? undefined : parseSubmissionUrl(value)
      if (value !== null && !submissionUrl) {
        await interaction.reply(notice(ctx, 'tasks:badUrl'))
        return
      }
      const updated = await updateTask(
        ctx.db,
        task.id,
        { status: 'done', ...(submissionUrl ? { submissionUrl } : {}) },
        scope.actor.userId,
        task.version,
        now,
      )
      if (!updated) {
        await interaction.reply(notice(ctx, 'tasks:conflict'))
        return
      }
      // 締め切りに付いたタスクが全部終わったら、完了（ふつうのプロジェクト）か提出（イベント）を勧める
      let finished: Awaited<ReturnType<typeof findDeadline>>
      // 運営のタスクでは勧めない。イベントの締め切りに出すのはチームなので
      if (updated.deadlineId !== null && !isOrganizerScope(scope)) {
        const deadline = await findDeadline(ctx.db, updated.deadlineId)
        const siblings = (await listTasks(ctx.db, project.id, task.teamId)).filter(
          (candidate) => candidate.deadlineId === updated.deadlineId,
        )
        if (deadline?.status === 'open' && allTasksDone(siblings)) finished = deadline
      }
      await interaction.reply(
        buildTaskCompleted(ctx.t, { task: updated, finished, isEvent: scope.event !== undefined }),
      )
      await resolveHelpOfTask(
        ctx.db,
        channelGateway(interaction.client),
        task.id,
        scope.actor.userId,
        now,
      )
    } else if (sub === 'assign') {
      const user = interaction.options.getUser('user', true)
      if (!canAssignTask(scope.actor)) {
        await interaction.reply(buildTextNotice(ctx.t('tasks:only.assign')))
        return
      }
      const refusal = await assignRefusal(interaction, ctx, scope, 'user')
      if (refusal) {
        await interaction.reply(notice(ctx, refusal))
        return
      }
      const updated = await updateTask(
        ctx.db,
        task.id,
        { assigneeId: user.id },
        scope.actor.userId,
        task.version,
        now,
      )
      if (updated) await noteTask(ctx.db, updated, task, { by: scope.actor.userId, now })
      await interaction.reply(
        updated
          ? notice(ctx, 'tasks:assigned', { title: plain(task.title), userId: user.id })
          : notice(ctx, 'tasks:conflict'),
      )
    } else {
      if (!canEditTask(scope.actor, task)) {
        await interaction.reply(buildTextNotice(ctx.t('tasks:only.cancel')))
        return
      }
      const updated = await updateTask(
        ctx.db,
        task.id,
        { status: 'cancelled' },
        scope.actor.userId,
        task.version,
        now,
      )
      if (updated) await noteTask(ctx.db, updated, task, { by: scope.actor.userId, now })
      await interaction.reply(
        updated
          ? notice(ctx, 'tasks:cancelled', { title: plain(task.title) })
          : notice(ctx, 'tasks:conflict'),
      )
      if (updated) {
        await resolveHelpOfTask(
          ctx.db,
          channelGateway(interaction.client),
          task.id,
          scope.actor.userId,
          now,
        )
      }
    }
    await refreshQuietly(interaction, ctx, project.id)
    return
  }

  // タスクを選んだら、場所はそのタスクのところに決まる
  if (sub === 'help' && interaction.options.getString('task')) {
    const found = await taskFor(interaction, ctx)
    if (found) await openHelpModal(interaction, ctx, found.scope, found.task)
    return
  }

  const resolved = await resolvePlace(ctx, interaction, guildId)
  if (!resolved.ok) {
    await interaction.reply(buildTextNotice(resolved.message))
    return
  }
  const { place } = resolved
  const scope = await scopeOf(ctx, interaction, place.project, place.teamId)
  if (!scope) {
    await interaction.reply(notice(ctx, 'tasks:noScope'))
    return
  }

  if (sub === 'help') {
    await openHelpModal(interaction, ctx, scope, null)
    return
  }

  if (sub === 'list') {
    const { open } = await listDeadlines(ctx.db, place.project.id)
    await interaction.reply(
      buildTaskList(ctx.t, {
        where: place.label,
        tasks: await listTasks(ctx.db, place.project.id, place.teamId),
        deadlines: open,
        userId: interaction.user.id,
      }),
    )
    return
  }

  if (sub === 'add') {
    if (!canCreateTask(scope.actor)) {
      await interaction.reply(notice(ctx, 'tasks:notMember'))
      return
    }
    const deadlineId = interaction.options.getString('deadline')
    const deadline = deadlineId ? await findDeadline(ctx.db, Number(deadlineId)) : undefined
    if (
      deadlineId &&
      (deadline?.projectId !== place.project.id || deadline.status === 'cancelled')
    ) {
      await interaction.reply(notice(ctx, 'tasks:badDeadline'))
      return
    }
    const assignee = interaction.options.getUser('assignee')
    if (assignee) {
      if (assignee.id !== scope.actor.userId && !canAssignTask(scope.actor)) {
        await interaction.reply(buildTextNotice(ctx.t('tasks:only.assign')))
        return
      }
      const refusal = await assignRefusal(interaction, ctx, scope, 'assignee')
      if (refusal) {
        await interaction.reply(notice(ctx, refusal))
        return
      }
    }
    const title = interaction.options.getString('title', true).trim()
    const created = await createTask(
      ctx.db,
      {
        projectId: place.project.id,
        guildId,
        teamId: place.teamId,
        deadlineId: deadline?.id ?? null,
        title,
        description: parseDescription(interaction.options.getString('about')) ?? null,
        assigneeId: assignee?.id ?? null,
        createdBy: interaction.user.id,
      },
      now,
    )
    if (assignee) await noteTask(ctx.db, created, null, { by: interaction.user.id, now })
    await interaction.reply(
      assignee
        ? notice(ctx, 'tasks:createdFor', { title: plain(title), userId: assignee.id })
        : notice(ctx, 'tasks:created', { title: plain(title) }),
    )
    await refreshQuietly(interaction, ctx, place.project.id)
    return
  }

  if (sub === 'submit') {
    if (!canSubmit(scope.actor)) {
      await interaction.reply(notice(ctx, 'tasks:cannotSubmit'))
      return
    }
    const deadline = await findDeadline(
      ctx.db,
      Number(interaction.options.getString('deadline', true)),
    )
    if (deadline?.projectId !== place.project.id || deadline.status === 'cancelled') {
      await interaction.reply(notice(ctx, 'tasks:badDeadline'))
      return
    }
    await submitAndReply(
      interaction,
      ctx,
      { project: place.project, deadline, teamId: place.teamId },
      interaction.options.getString('url', true),
    )
    return
  }

  // add-member: ふつうのプロジェクトと、イベントの運営。チームの人はチームに入れる（/チーム 追加）
  if (scope.team) {
    await interaction.reply(notice(ctx, 'tasks:eventMembers'))
    return
  }
  if (!scope.actor.leader && !scope.actor.organizer) {
    await interaction.reply(buildTextNotice(ctx.t('tasks:only.addMember')))
    return
  }
  const user = interaction.options.getUser('user', true)
  if (isOrganizerScope(scope)) {
    const refusal = await assignRefusal(interaction, ctx, scope, 'user')
    if (refusal) {
      await interaction.reply(notice(ctx, refusal))
      return
    }
  } else {
    await joinProject(
      ctx.db,
      {
        projectId: place.project.id,
        userId: user.id,
        displayName: displayNameOf({
          user,
          member: interaction.options.getMember('user'),
          memberPermissions: null,
        }),
        role: place.project.createdBy === user.id ? 'leader' : 'member',
      },
      now,
    )
  }
  await interaction.reply(
    notice(ctx, 'tasks:memberAdded', { userId: user.id, project: plain(place.label) }),
  )
  await refreshQuietly(interaction, ctx, place.project.id)
}

export const taskCommand: CommandModule = { feature: 'tasks', data, autocomplete, execute }

/** ふつうのプロジェクトのボードの「プロジェクトに参加」 */
export const projectJoinButton: ComponentModule = {
  key: customIdKeys.projectJoin,
  async execute(interaction, [projectId], ctx) {
    const project = await findProject(ctx.db, Number(projectId))
    if (
      project?.guildId !== interaction.guildId ||
      project.status !== 'active' ||
      (await getEvent(ctx.db, project.id))
    ) {
      await interaction.reply(notice(ctx, 'tasks:ended'))
      return
    }
    const already = await findProjectMember(ctx.db, project.id, interaction.user.id)
    await joinProject(
      ctx.db,
      {
        projectId: project.id,
        userId: interaction.user.id,
        displayName: displayNameOf(interaction),
        role: project.createdBy === interaction.user.id ? 'leader' : 'member',
      },
      ctx.now(),
    )
    await interaction.reply(
      notice(ctx, already ? 'tasks:alreadyMember' : 'tasks:joined', {
        project: plain(project.name),
      }),
    )
    if (!already) await refreshQuietly(interaction, ctx, project.id)
  },
}

/** 提出を保存して返事をし、ボードを描き直す。コマンドと、ボードの「提出する」の画面の両方から使う */
async function submitAndReply(
  interaction: ChatInputCommandInteraction | ModalSubmitInteraction,
  ctx: AppContext,
  target: { project: Project; deadline: Deadline; teamId: number | null },
  value: string,
) {
  const url = parseSubmissionUrl(value)
  if (!url) {
    await interaction.reply(
      buildBadSubmission(ctx.t, { deadlineId: target.deadline.id, teamId: target.teamId }),
    )
    return
  }
  const { again } = await submitWork(
    ctx.db,
    {
      project: target.project,
      deadlineId: target.deadline.id,
      teamId: target.teamId,
      url,
      by: interaction.user.id,
    },
    ctx.now(),
  )
  await interaction.reply(
    buildSubmitted(ctx.t, {
      deadline: target.deadline,
      url,
      again,
      webUrl:
        ctx.webBaseUrl &&
        taskWebUrl(ctx.webBaseUrl, {
          guildId: target.project.guildId,
          projectId: target.project.id,
          teamId: target.teamId,
        }),
    }),
  )
  await refreshQuietly(interaction, ctx, target.project.id)
}

type SubmitCheck =
  | { ok: true; project: Project; deadline: Deadline; teamId: number | null }
  | { ok: false; text: string }

/**
 * ボードの「提出する」を押した人が、その締め切りに出せるか
 * ボタンはみんなに見えるので、押したときに確かめる。画面を出したあとにも、送ったときにもう一度確かめる
 */
async function checkSubmit(
  interaction: MessageComponentInteraction | ModalSubmitInteraction,
  ctx: AppContext,
  deadlineId: string | undefined,
  teamArg: string | undefined,
): Promise<SubmitCheck> {
  const deadline = await findDeadline(ctx.db, Number(deadlineId))
  const project = deadline && (await findProject(ctx.db, deadline.projectId))
  if (!deadline || !project || project.guildId !== interaction.guildId) {
    return { ok: false, text: ctx.t('projects:deadlineClosed.deleted') }
  }
  if (project.status !== 'active') return { ok: false, text: ctx.t('tasks:ended') }
  if (deadline.status === 'cancelled') {
    return { ok: false, text: ctx.t('projects:deadlineClosed.cancelled') }
  }
  const teamId = teamArg === undefined || teamArg === '0' ? null : Number(teamArg)
  const scope = await scopeOf(ctx, interaction, project, teamId)
  if (!scope || !canSubmit(scope.actor)) {
    // ふつうのプロジェクトでは、ボードの「プロジェクトに参加」を押せば出せるようになる
    const plainProject = !(await getEvent(ctx.db, project.id))
    return {
      ok: false,
      text: ctx.t(plainProject ? 'tasks:joinToSubmit' : 'tasks:cannotSubmit'),
    }
  }
  return { ok: true, project, deadline, teamId }
}

/** ボードと完了の返事の「提出する」。リンクの欄だけの画面を出す */
export const taskSubmitButton: ComponentModule = {
  key: customIdKeys.taskSubmit,
  async execute(interaction, [deadlineId, teamId], ctx) {
    const check = await checkSubmit(interaction, ctx, deadlineId, teamId)
    if (!check.ok) {
      await interaction.reply(buildTextNotice(check.text))
      return
    }
    const current = (await listSubmissions(ctx.db, check.project.id)).find(
      (row) => row.deadlineId === check.deadline.id && row.teamId === check.teamId,
    )
    await interaction.showModal(
      buildSubmitModal(ctx.t, {
        deadline: check.deadline,
        teamId: check.teamId,
        current: current?.url,
        guideUrl: guideForFirstTime(
          ctx.guideUrl,
          'submitAndReview',
          await hasSubmitted(ctx.db, interaction.user.id),
        ),
      }),
    )
  },
}

export const taskSubmitModal: ModalModule = {
  key: customIdKeys.taskSubmitModal,
  async execute(interaction, [deadlineId, teamId], ctx) {
    const check = await checkSubmit(interaction, ctx, deadlineId, teamId)
    if (!check.ok) {
      await interaction.reply(buildTextNotice(check.text))
      return
    }
    await submitAndReply(
      interaction,
      ctx,
      check,
      interaction.fields.getTextInputValue(fieldIds.url),
    )
  },
}

// --- ヘルプを依頼 ---

type HelpInteraction =
  | ChatInputCommandInteraction
  | MessageComponentInteraction
  | ModalSubmitInteraction

/** 依頼できるか。だめなら理由を返事にして false。書く前と、書いて送ったあとの両方で確かめる */
async function helpAllowed(
  interaction: HelpInteraction,
  ctx: AppContext,
  scope: TaskScope | undefined,
  task: Task | null,
): Promise<boolean> {
  if (!scope || !canAskHelp(scope.actor)) {
    await interaction.reply(buildTextNotice(ctx.t('tasks:help.cannotAsk')))
    return false
  }
  if (task && task.status !== 'open') {
    await interaction.reply(buildTextNotice(ctx.t('tasks:help.taskClosed')))
    return false
  }
  const existing = task && (await findOpenHelpOfTask(ctx.db, task.id))
  if (existing) {
    await interaction.reply(buildHelpExists(ctx.t, existing))
    return false
  }
  return true
}

async function openHelpModal(
  interaction: ChatInputCommandInteraction | MessageComponentInteraction,
  ctx: AppContext,
  scope: TaskScope | undefined,
  task: Task | null,
) {
  if (!(await helpAllowed(interaction, ctx, scope, task)) || !scope) return
  await interaction.showModal(
    buildHelpModal(ctx.t, { projectId: scope.project.id, teamId: scope.team?.id ?? null, task }),
  )
}

/** ボタンや入力の画面の ID から、依頼する場所を読む。終わったプロジェクトなどは返事をして undefined */
async function helpScope(
  interaction: MessageComponentInteraction | ModalSubmitInteraction,
  ctx: AppContext,
  projectId: number,
  teamId: number | null,
): Promise<{ scope: TaskScope | undefined } | undefined> {
  const project = await findProject(ctx.db, projectId)
  if (project?.guildId !== interaction.guildId || project.status !== 'active') {
    await interaction.reply(notice(ctx, 'tasks:ended'))
    return undefined
  }
  return { scope: await scopeOf(ctx, interaction, project, teamId) }
}

const idOrNull = (arg: string | undefined) =>
  arg === undefined || arg === '0' ? null : Number(arg)

/** チームのボードの「ヘルプを依頼」 */
export const helpAskButton: ComponentModule = {
  key: customIdKeys.helpAsk,
  async execute(interaction, [projectId, teamId], ctx) {
    const found = await helpScope(interaction, ctx, Number(projectId), idOrNull(teamId))
    if (found) await openHelpModal(interaction, ctx, found.scope, null)
  },
}

export const helpAskModal: ModalModule = {
  key: customIdKeys.helpAskModal,
  async execute(interaction, [projectId, teamId, taskId], ctx) {
    const found = await helpScope(interaction, ctx, Number(projectId), idOrNull(teamId))
    if (!found) return
    const id = idOrNull(taskId)
    const task = id === null ? null : ((await findTask(ctx.db, id)) ?? null)
    if (!(await helpAllowed(interaction, ctx, found.scope, task)) || !found.scope) return
    const content = parseHelpContent(interaction.fields.getTextInputValue(fieldIds.help))
    // 必須の欄でも、空白だけなら送れてしまう
    if (!content) {
      await interaction.reply(buildTextNotice(ctx.t('tasks:help.empty')))
      return
    }
    // 返事は3秒までに要る。投稿できたかを書くために投稿を待つので、先に受け付けたことだけを返しておく
    await interaction.deferReply({ flags: MessageFlags.Ephemeral })
    const result = await askForHelp(
      ctx.db,
      channelGateway(interaction.client),
      { scope: found.scope, task, content },
      ctx.now(),
    )
    await interaction.editReply(
      asUpdate(
        result.created
          ? buildHelpAsked(ctx.t, result.posting)
          : buildHelpExists(ctx.t, result.request),
      ),
    )
  },
}

/** 投稿した依頼の「解決済みにする」。押したメッセージをそのまま描き直す */
export const helpResolveButton: ComponentModule = {
  key: customIdKeys.helpResolve,
  async execute(interaction, [requestId], ctx) {
    const request = await findHelpRequest(ctx.db, Number(requestId))
    if (!request || request.guildId !== interaction.guildId) {
      // 依頼した人が自分のデータを消すと、投稿だけが残る。押せないボタンを残さない
      await interaction.update(asUpdate(buildHelpGone(ctx.tPublic)))
      return
    }
    const found = await helpScope(interaction, ctx, request.projectId, request.teamId)
    if (!found) return
    if (!found.scope || !canResolveHelp(found.scope.actor)) {
      await interaction.reply(buildTextNotice(ctx.t('tasks:help.cannotResolve')))
      return
    }
    // メッセージは返事として描き直すので、ここでは投稿の描き直しをしない
    await resolveHelp(ctx.db, undefined, request.id, interaction.user.id, ctx.now())
    const latest = (await findHelpRequest(ctx.db, request.id)) ?? request
    const task = request.taskId === null ? null : ((await findTask(ctx.db, request.taskId)) ?? null)
    await interaction.update(asUpdate(buildHelpRequest(ctx.tPublic, { request: latest, task })))
  },
}
