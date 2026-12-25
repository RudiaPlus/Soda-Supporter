import {
  type ApplicationCommandOptionChoiceData,
  type ChatInputCommandInteraction,
  InteractionContextType,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type SlashCommandStringOption,
} from 'discord.js'
import { DESCRIPTION_MAX, parseDescription } from '../../core/description.ts'
import { DEADLINE_PRESETS, parseWhen } from '../../core/when.ts'
import { canSeeProject, visibleTo } from '../../db/project-access.ts'
import {
  addDeadline,
  closeDeadline,
  createProject,
  DEADLINE_TITLE_MAX,
  endProject,
  ensureIcsToken,
  findDeadline,
  findProject,
  findProjectByName,
  listActiveProjects,
  listDeadlines,
  PROJECT_NAME_MAX,
  reopenDeadline,
  reopenProject,
  saveProjectBoard,
  setProjectVisibility,
} from '../../db/projects.ts'
import {
  type Deadline,
  type Project,
  type ProjectVisibility,
  projectVisibilities,
} from '../../db/schema.ts'
import { joinProject } from '../../db/tasks.ts'
import { localized } from '../../i18n/discord.ts'
import { noteDeadline, noteProject } from '../../services/change-notices.ts'
import { channelGateway } from '../../services/gateway.ts'
import { boardSignature, refreshProjectBoard, renderBoard } from '../../services/project-board.ts'
import { customIdKeys, fieldIds } from '../../ui/custom-ids.ts'
import { asUpdate, plain } from '../../ui/message.ts'
import { buildTextNotice } from '../../ui/notice.ts'
import {
  buildCalendarNotice,
  buildDeadlineAdded,
  buildDeadlineAlertDone,
  buildDeadlineManager,
  buildDeadlineModal,
  buildUndoableNotice,
  reopenDeadlineButton,
  reopenProjectButton,
} from '../../ui/projects.ts'
import { buildWhenError } from '../../ui/reminders.ts'
import { calendarUrl } from '../../web/ics.ts'
import { type Clicker, displayNameOf, projectViewerOf } from '../members.ts'
import type { AppContext, CommandModule, ComponentModule, ModalModule } from '../router.ts'
import { whenChoices } from './remind.ts'

// プロジェクトと締め切り。数か月のハッカソンのように、締め切りが複数ある長い制作を支える

// 締め切りの「いつ」は、日付だけならその日いっぱい（23:59）と読む
const DEADLINE_WHEN = { dateOnly: 'endOfDay' } as const

function projectOption(option: SlashCommandStringOption, required: boolean) {
  return option
    .setName('project')
    .setNameLocalizations(localized((t) => t('projects:command.projectOption.name')))
    .setDescription('Project (default: the one shown in this channel)')
    .setDescriptionLocalizations(localized((t) => t('projects:command.projectOption.description')))
    .setRequired(required)
    .setAutocomplete(true)
    .setMaxLength(100)
}

/** 入力中の名前に合う、進行中のプロジェクト。値には ID を入れて、同じ名前の打ち間違いを防ぐ */
async function projectChoices(
  ctx: AppContext,
  interaction: Clicker & { guildId: string; channelId: string | null },
  focused: string,
): Promise<ApplicationCommandOptionChoiceData<string>[]> {
  const { guildId, channelId } = interaction
  const projects = await listActiveProjects(ctx.db, guildId, {
    query: focused.trim(),
    visible: visibleTo(ctx.db, projectViewerOf(interaction), channelId ?? undefined),
  })
  return projects.map((project) => ({ name: project.name, value: String(project.id) }))
}

type Resolved = { ok: true; project: Project } | { ok: false; message: string }

/**
 * どのプロジェクトのことかを決める
 * 指定が無ければ「このチャンネルにボードがあるもの」→「サーバーに1つしかないもの」の順に推測する
 * 毎回選ばせると手間なので、迷いようがないときは省略できるようにしている
 */
async function resolveProject(
  ctx: AppContext,
  clicker: Clicker,
  guildId: string,
  channelId: string,
  value: string | null,
): Promise<Resolved> {
  const viewer = projectViewerOf(clicker)
  if (value) {
    const byId = /^\d+$/.test(value) ? await findProject(ctx.db, Number(value)) : undefined
    const project =
      byId?.guildId === guildId ? byId : await findProjectByName(ctx.db, guildId, value)
    // 見られないものは、無いものと同じ返事にする
    if (
      project?.status === 'active' &&
      (await canSeeProject(ctx.db, project.id, viewer, channelId))
    ) {
      return { ok: true, project }
    }
    return {
      ok: false,
      message: ctx.t('projects:notFound', { name: value }),
    }
  }

  const active = await listActiveProjects(ctx.db, guildId, {
    visible: visibleTo(ctx.db, viewer, channelId),
  })
  const here = active.find((project) => project.channelId === channelId)
  if (here) return { ok: true, project: here }
  const [only] = active
  if (only && active.length === 1) return { ok: true, project: only }
  return {
    ok: false,
    message: active.length === 0 ? ctx.t('projects:none') : ctx.t('projects:many'),
  }
}

/** 終了や取り消しができる人。作った本人か、サーバーの管理権限がある人 */
function canManage(
  interaction: {
    user: { id: string }
    memberPermissions: { has: (flag: bigint) => boolean } | null
  },
  project: Project,
  deadline?: Deadline,
): boolean {
  return (
    interaction.user.id === project.createdBy ||
    interaction.user.id === deadline?.createdBy ||
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) === true
  )
}

/**
 * ボードを描き直す。失敗しても締め切りの追加などは済んでいるので、利用者にはエラーを見せない
 * 描き直せなかったときは指紋が古いままなので、スケジューラーの定期確認でもう一度試される
 */
async function refreshBoardQuietly(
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

/**
 * いまのチャンネルにボードを出す。前のボードは消して、いちばん下に出し直す
 * お知らせもボードと同じチャンネルに届くようになる
 */
export async function postBoardHere(
  interaction: ChatInputCommandInteraction,
  ctx: AppContext,
  project: Project,
) {
  const now = ctx.now()
  const message = await renderBoard(ctx.db, project, now)
  const response = await interaction.reply({ ...message, withResponse: true })
  const messageId = response.resource?.message?.id
  if (!messageId) return

  if (project.boardMessageId && project.boardMessageId !== messageId) {
    // 消せなくても（権限が無い・既に消えている）新しいボードは出ているので気にしない
    await channelGateway(interaction.client)
      .remove(project.channelId, project.boardMessageId)
      .catch(() => {})
  }
  await saveProjectBoard(
    ctx.db,
    project.id,
    { channelId: interaction.channelId, messageId, signature: boardSignature(message) },
    now,
  )
  // 作ったばかりのときはチャンネルが変わらないので、お知らせにはならない
  await noteProject(ctx.db, project, { by: interaction.user.id, now })
}

/** 締め切りを追加して本人に確認を返す。コマンドとボードのモーダルの両方から使う */
async function addDeadlineAndReply(
  interaction: ChatInputCommandInteraction | ModalSubmitInteraction,
  ctx: AppContext,
  project: Project,
  input: { title: string; when: string; description: string | null },
) {
  const { title, when: whenText } = input
  const now = ctx.now()
  const result = parseWhen(whenText, now, ctx.timeZone, DEADLINE_WHEN)
  if (!result.ok) {
    await interaction.reply(buildWhenError(ctx.t, whenText, result.reason))
    return
  }
  const deadline = await addDeadline(
    ctx.db,
    {
      projectId: project.id,
      title: title.trim(),
      // 上限は Discord の欄が止める
      description: parseDescription(input.description) ?? null,
      dueAt: result.at,
      createdBy: interaction.user.id,
    },
    now,
  )
  await noteDeadline(ctx.db, project, deadline.id, null, { by: interaction.user.id, now })
  await interaction.reply(buildDeadlineAdded(ctx.t, deadline, project))
  await refreshBoardQuietly(interaction, ctx, project.id)
}

/**
 * カレンダー購読の URL を本人にだけ見せる
 * URL を知っている人は誰でも締め切りを読めるので、チャンネルには貼らない
 */
async function replyCalendar(
  interaction: ChatInputCommandInteraction,
  ctx: AppContext,
  project: Project,
) {
  if (!ctx.webBaseUrl) {
    await interaction.reply(buildTextNotice(ctx.t('projects:calendarNeedsWeb')))
    return
  }
  const renew = interaction.options.getBoolean('renew') === true
  if (renew && !canManage(interaction, project)) {
    await interaction.reply(buildTextNotice(ctx.t('projects:cannotRenew')))
    return
  }
  const token = await ensureIcsToken(ctx.db, project.id, renew)
  if (!token) throw new Error(`プロジェクトが見つかりません: ${project.id}`)
  await interaction.reply(
    buildCalendarNotice(ctx.t, project, calendarUrl(ctx.webBaseUrl, token), renew),
  )
}

function requireGuild(interaction: { guildId: string | null; channelId: string | null }) {
  // コマンドはサーバー内だけに出しているので、ここに来るのはおかしな状態のとき
  if (!interaction.guildId || !interaction.channelId) {
    throw new Error('サーバーの外でプロジェクトの操作が呼ばれました')
  }
  return { guildId: interaction.guildId, channelId: interaction.channelId }
}

export const projectCommand: CommandModule = {
  feature: 'deadlines',
  data: new SlashCommandBuilder()
    .setName('project')
    .setNameLocalizations(localized((t) => t('projects:command.project.name')))
    .setDescription('Manage projects and their countdown boards')
    .setDescriptionLocalizations(localized((t) => t('projects:command.project.description')))
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub
        .setName('create')
        .setNameLocalizations(localized((t) => t('projects:command.create.name')))
        .setDescription('Create a project and post its countdown board here')
        .setDescriptionLocalizations(localized((t) => t('projects:command.create.description')))
        .addStringOption((option) =>
          option
            .setName('name')
            .setNameLocalizations(localized((t) => t('projects:command.nameOption.name')))
            .setDescription('e.g. Game Jam 2027')
            .setDescriptionLocalizations(
              localized((t) => t('projects:command.nameOption.description')),
            )
            .setRequired(true)
            .setMaxLength(PROJECT_NAME_MAX),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('board')
        .setNameLocalizations(localized((t) => t('projects:command.board.name')))
        .setDescription('Post the countdown board again in this channel')
        .setDescriptionLocalizations(localized((t) => t('projects:command.board.description')))
        .addStringOption((option) => projectOption(option, false)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('visibility')
        .setNameLocalizations(localized((t) => t('projects:command.visibility.name')))
        .setDescription('Choose who can see a project')
        .setDescriptionLocalizations(localized((t) => t('projects:command.visibility.description')))
        .addStringOption((option) =>
          option
            .setName('who')
            .setNameLocalizations(localized((t) => t('projects:command.who.name')))
            .setDescription('Who can see it')
            .setDescriptionLocalizations(localized((t) => t('projects:command.who.description')))
            .setRequired(true)
            .addChoices(
              ...projectVisibilities.map((value) => ({
                name: value === 'members' ? 'Members only' : 'Everyone in the server',
                name_localizations: localized((t) => t(`projects:visibility.${value}`)),
                value,
              })),
            ),
        )
        .addStringOption((option) => projectOption(option, false)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('end')
        .setNameLocalizations(localized((t) => t('projects:command.end.name')))
        .setDescription('End a project and stop its notifications')
        .setDescriptionLocalizations(localized((t) => t('projects:command.end.description')))
        .addStringOption((option) => projectOption(option, true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('calendar')
        .setNameLocalizations(localized((t) => t('projects:command.calendar.name')))
        .setDescription('Get a URL to subscribe to deadlines in your calendar app')
        .setDescriptionLocalizations(localized((t) => t('projects:command.calendar.description')))
        .addStringOption((option) => projectOption(option, false))
        .addBooleanOption((option) =>
          option
            .setName('renew')
            .setNameLocalizations(localized((t) => t('projects:command.renew.name')))
            .setDescription('Make a new URL and disable the old one')
            .setDescriptionLocalizations(localized((t) => t('projects:command.renew.description'))),
        ),
    )
    .toJSON(),

  async autocomplete(interaction, ctx) {
    if (!interaction.inGuild()) return interaction.respond([])
    await interaction.respond(
      await projectChoices(ctx, interaction, interaction.options.getFocused()),
    )
  },

  async execute(interaction, ctx) {
    const { guildId, channelId } = requireGuild(interaction)
    const subcommand = interaction.options.getSubcommand()

    if (subcommand === 'create') {
      const name = interaction.options.getString('name', true).trim()
      const project = await createProject(
        ctx.db,
        { guildId, channelId, name, createdBy: interaction.user.id },
        ctx.now(),
      )
      if (!project) {
        await interaction.reply(buildTextNotice(ctx.t('projects:duplicate', { name })))
        return
      }
      // 作った人は最初からリーダー。タスクを割り当てられるように
      await joinProject(
        ctx.db,
        {
          projectId: project.id,
          userId: interaction.user.id,
          displayName: displayNameOf(interaction),
          role: 'leader',
        },
        ctx.now(),
      )
      await postBoardHere(interaction, ctx, project)
      await interaction.followUp(
        buildTextNotice(ctx.t('projects:created', { name: plain(project.name) })),
      )
      return
    }

    const resolved = await resolveProject(
      ctx,
      interaction,
      guildId,
      channelId,
      interaction.options.getString('project'),
    )
    if (!resolved.ok) {
      await interaction.reply(buildTextNotice(resolved.message))
      return
    }
    const { project } = resolved

    if (subcommand === 'board') {
      await postBoardHere(interaction, ctx, project)
      return
    }

    if (subcommand === 'calendar') {
      await replyCalendar(interaction, ctx, project)
      return
    }

    if (subcommand === 'visibility') {
      if (!canManage(interaction, project)) {
        await interaction.reply(buildTextNotice(ctx.t('projects:cannotSetVisibility')))
        return
      }
      const visibility = interaction.options.getString('who', true) as ProjectVisibility
      await setProjectVisibility(ctx.db, project.id, visibility, ctx.now())
      await interaction.reply(
        buildTextNotice(
          ctx.t(`projects:visibilitySet.${visibility}`, { name: plain(project.name) }),
        ),
      )
      return
    }

    if (subcommand === 'end') {
      if (!canManage(interaction, project)) {
        await interaction.reply(buildTextNotice(ctx.t('projects:cannotEnd')))
        return
      }
      await endProject(ctx.db, project.id, ctx.now())
      await noteProject(ctx.db, project, { by: interaction.user.id, now: ctx.now() })
      await refreshBoardQuietly(interaction, ctx, project.id)
      // 押し間違えたときのために、その場で再開できるようにする
      await interaction.reply(
        buildUndoableNotice(
          ctx.t('projects:ended', { name: project.name }),
          reopenProjectButton(ctx.t, project.id),
        ),
      )
    }
  },
}

export const deadlineCommand: CommandModule = {
  feature: 'deadlines',
  data: new SlashCommandBuilder()
    .setName('deadline')
    .setNameLocalizations(localized((t) => t('projects:command.deadline.name')))
    .setDescription('Add or manage deadlines')
    .setDescriptionLocalizations(localized((t) => t('projects:command.deadline.description')))
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setNameLocalizations(localized((t) => t('projects:command.add.name')))
        .setDescription('Add a deadline')
        .setDescriptionLocalizations(localized((t) => t('projects:command.add.description')))
        .addStringOption((option) =>
          option
            .setName('what')
            .setNameLocalizations(localized((t) => t('projects:command.what.name')))
            .setDescription('e.g. Alpha build')
            .setDescriptionLocalizations(localized((t) => t('projects:command.what.description')))
            .setRequired(true)
            .setMaxLength(DEADLINE_TITLE_MAX),
        )
        .addStringOption((option) =>
          option
            .setName('when')
            .setNameLocalizations(localized((t) => t('projects:command.when.name')))
            // いまは日本語の日時だけを読めるので、英語の説明にもそう書く
            .setDescription('When (written in Japanese for now; no time = 23:59)')
            .setDescriptionLocalizations(localized((t) => t('projects:command.when.description')))
            .setRequired(true)
            .setAutocomplete(true)
            .setMaxLength(100),
        )
        .addStringOption((option) =>
          option
            .setName('about')
            .setNameLocalizations(localized((t) => t('projects:command.about.name')))
            .setDescription('What to hand in (optional)')
            .setDescriptionLocalizations(localized((t) => t('projects:command.about.description')))
            .setMaxLength(DESCRIPTION_MAX),
        )
        .addStringOption((option) => projectOption(option, false)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('list')
        .setNameLocalizations(localized((t) => t('projects:command.list.name')))
        .setDescription('Show deadlines to complete or cancel')
        .setDescriptionLocalizations(localized((t) => t('projects:command.list.description')))
        .addStringOption((option) => projectOption(option, false)),
    )
    .toJSON(),

  async autocomplete(interaction, ctx) {
    const focused = interaction.options.getFocused(true)
    if (focused.name === 'when') {
      await interaction.respond(
        whenChoices(focused.value, ctx, { presets: DEADLINE_PRESETS, ...DEADLINE_WHEN }),
      )
      return
    }
    if (!interaction.inGuild()) return interaction.respond([])
    await interaction.respond(await projectChoices(ctx, interaction, focused.value))
  },

  async execute(interaction, ctx) {
    const { guildId, channelId } = requireGuild(interaction)
    const resolved = await resolveProject(
      ctx,
      interaction,
      guildId,
      channelId,
      interaction.options.getString('project'),
    )
    if (!resolved.ok) {
      await interaction.reply(buildTextNotice(resolved.message))
      return
    }

    if (interaction.options.getSubcommand() === 'add') {
      await addDeadlineAndReply(interaction, ctx, resolved.project, {
        title: interaction.options.getString('what', true),
        when: interaction.options.getString('when', true),
        description: interaction.options.getString('about'),
      })
      return
    }
    const { open } = await listDeadlines(ctx.db, resolved.project.id)
    await interaction.reply(buildDeadlineManager(ctx.t, resolved.project, open))
  },
}

/** ボタンから来た ID のプロジェクトを、押した人のサーバーのもので進行中のときだけ返す */
async function activeProject(
  interaction: { guildId: string | null },
  ctx: AppContext,
  id: string | undefined,
) {
  const project = await findProject(ctx.db, Number(id))
  return project?.guildId === interaction.guildId && project.status === 'active'
    ? project
    : undefined
}

const endedNotice = (ctx: AppContext) => buildTextNotice(ctx.t('projects:endedNotice'))

export const deadlineAddButton: ComponentModule = {
  key: customIdKeys.deadlineAdd,
  async execute(interaction, [projectId], ctx) {
    const project = await activeProject(interaction, ctx, projectId)
    if (!project) {
      await interaction.reply(endedNotice(ctx))
      return
    }
    await interaction.showModal(buildDeadlineModal(ctx.t, project))
  },
}

export const deadlineAddModal: ModalModule = {
  key: customIdKeys.deadlineAddSubmit,
  async execute(interaction, [projectId], ctx) {
    const project = await activeProject(interaction, ctx, projectId)
    if (!project) {
      await interaction.reply(endedNotice(ctx))
      return
    }
    await addDeadlineAndReply(interaction, ctx, project, {
      title: interaction.fields.getTextInputValue(fieldIds.title),
      when: interaction.fields.getTextInputValue(fieldIds.when),
      description: interaction.fields.getTextInputValue(fieldIds.about),
    })
  },
}

export const deadlineManageButton: ComponentModule = {
  key: customIdKeys.deadlineManage,
  async execute(interaction, [projectId], ctx) {
    const project = await activeProject(interaction, ctx, projectId)
    if (!project) {
      await interaction.reply(endedNotice(ctx))
      return
    }
    const { open } = await listDeadlines(ctx.db, project.id)
    await interaction.reply(buildDeadlineManager(ctx.t, project, open))
  },
}

/** 管理画面を最新の状態に描き直す（押した本人の画面だけが変わる） */
async function updateManager(
  interaction: MessageComponentInteraction,
  ctx: AppContext,
  project: Project,
) {
  const { open } = await listDeadlines(ctx.db, project.id)
  await interaction.update(asUpdate(buildDeadlineManager(ctx.t, project, open)))
}

/** もう操作できない締め切りの、いまの状態を伝える */
function closedNotice(ctx: AppContext, deadline: Deadline | undefined) {
  const status = deadline?.status
  const state = status === 'done' || status === 'cancelled' ? status : 'deleted'
  return buildTextNotice(ctx.t(`projects:deadlineClosed.${state}`))
}

/** 完了にする。チームの誰が押してもよい（片付けた人が押せばいいので） */
export const deadlineDoneButton: ComponentModule = {
  key: customIdKeys.deadlineDone,
  async execute(interaction, [deadlineId, from], ctx) {
    const found = await findDeadline(ctx.db, Number(deadlineId))
    const project = found && (await findProject(ctx.db, found.projectId))
    if (!found || project?.guildId !== interaction.guildId) {
      await interaction.reply(closedNotice(ctx, undefined))
      return
    }
    const deadline = await closeDeadline(ctx.db, found.id, 'done', interaction.user.id, ctx.now())
    if (!deadline) {
      await interaction.reply(closedNotice(ctx, await findDeadline(ctx.db, found.id)))
      return
    }

    // お知らせのボタンは、みんなが見ているメッセージが「完了」に変わるので、重ねて知らせない
    if (from !== 'alert') {
      await noteDeadline(
        ctx.db,
        project,
        deadline.id,
        { ...deadline, status: 'open' },
        { by: interaction.user.id, now: ctx.now() },
      )
    }

    if (from === 'alert') {
      await interaction.update(asUpdate(buildDeadlineAlertDone(ctx.tPublic, deadline, project)))
    } else if (from === 'task') {
      // タスクを全部終えたときの勧めから押した。勧めの返事を、完了にしたことに置き換える
      await interaction.update(
        asUpdate(
          buildUndoableNotice(
            ctx.t('tasks:deadlineClosed', { deadline: plain(deadline.title) }),
            reopenDeadlineButton(ctx.t, deadline.id, 'task'),
          ),
        ),
      )
    } else {
      await updateManager(interaction, ctx, project)
    }
    await refreshBoardQuietly(interaction, ctx, project.id)
  },
}

/** 取り消す。誤操作で消えると困るので、追加した人・プロジェクトを作った人・管理者だけ */
export const deadlineCancelSelect: ComponentModule = {
  key: customIdKeys.deadlineCancel,
  async execute(interaction, [projectId], ctx) {
    if (!interaction.isStringSelectMenu()) return
    const project = await findProject(ctx.db, Number(projectId))
    const deadline = await findDeadline(ctx.db, Number(interaction.values[0]))
    if (
      !deadline ||
      project?.guildId !== interaction.guildId ||
      deadline.projectId !== project.id
    ) {
      await interaction.reply(closedNotice(ctx, undefined))
      return
    }
    if (deadline.status !== 'open') {
      await interaction.reply(closedNotice(ctx, deadline))
      return
    }
    if (!canManage(interaction, project, deadline)) {
      await interaction.reply(buildTextNotice(ctx.t('projects:cannotCancel')))
      return
    }
    await closeDeadline(ctx.db, deadline.id, 'cancelled', interaction.user.id, ctx.now())
    await noteDeadline(ctx.db, project, deadline.id, deadline, {
      by: interaction.user.id,
      now: ctx.now(),
    })
    await updateManager(interaction, ctx, project)
    await refreshBoardQuietly(interaction, ctx, project.id)
  },
}

/** 完了にした締め切りを、未完了に戻す。完了と同じく、だれが押してもよい */
export const deadlineReopenButton: ComponentModule = {
  key: customIdKeys.deadlineReopen,
  async execute(interaction, [deadlineId, from], ctx) {
    const found = await findDeadline(ctx.db, Number(deadlineId))
    const project = found && (await findProject(ctx.db, found.projectId))
    if (!found || project?.guildId !== interaction.guildId) {
      await interaction.reply(buildTextNotice(ctx.t('projects:notDone')))
      return
    }
    if (project.status !== 'active') {
      await interaction.reply(endedNotice(ctx))
      return
    }
    const deadline = await reopenDeadline(ctx.db, found.id, ctx.now())
    if (!deadline) {
      await interaction.reply(buildTextNotice(ctx.t('projects:notDone')))
      return
    }
    if (from !== 'alert') {
      await noteDeadline(ctx.db, project, deadline.id, found, {
        by: interaction.user.id,
        now: ctx.now(),
      })
    }
    // お知らせはみんなに見えるので、サーバーの言葉で、だれが戻したかを残す
    const t = from === 'alert' ? ctx.tPublic : ctx.t
    await interaction.update(
      asUpdate(
        buildTextNotice(
          t('projects:deadlineReopened', {
            title: plain(deadline.title),
            userId: interaction.user.id,
          }),
        ),
      ),
    )
    await refreshBoardQuietly(interaction, ctx, project.id)
  },
}

/** 終了したプロジェクトを再開する。終了と同じく、作った人と管理者だけ */
export const projectReopenButton: ComponentModule = {
  key: customIdKeys.projectReopen,
  async execute(interaction, [projectId], ctx) {
    const project = await findProject(ctx.db, Number(projectId))
    if (!project || project.guildId !== interaction.guildId || project.status !== 'ended') {
      await interaction.reply(buildTextNotice(ctx.t('projects:notEnded')))
      return
    }
    if (!canManage(interaction, project)) {
      await interaction.reply(buildTextNotice(ctx.t('projects:cannotReopen')))
      return
    }
    await reopenProject(ctx.db, project.id, ctx.now())
    await noteProject(ctx.db, project, { by: interaction.user.id, now: ctx.now() })
    await interaction.update(
      asUpdate(buildTextNotice(ctx.t('projects:reopened', { name: plain(project.name) }))),
    )
    await refreshBoardQuietly(interaction, ctx, project.id)
  },
}
