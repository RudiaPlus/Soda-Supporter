import {
  type ApplicationCommandOptionChoiceData,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type SlashCommandStringOption,
} from 'discord.js'
import {
  canSelfJoin,
  capacityOf,
  hasRoom,
  isOrganizer,
  TEAM_CAPACITY_MAX,
  TEAM_NAME_MAX,
} from '../../core/events.ts'
import { guideForFirstTime } from '../../core/guide.ts'
import {
  createEvent,
  createTeam,
  type EventView,
  getEvent,
  joinTeam,
  leaveTeam,
  listGuildEvents,
  listTeams,
  membershipOf,
  registerParticipant,
  updateTeam,
  withdrawParticipant,
} from '../../db/events.ts'
import { hasCreatedOtherEvent, hasJoinedOtherEvent } from '../../db/first-times.ts'
import { visibleTo } from '../../db/project-access.ts'
import { createProject, PROJECT_NAME_MAX } from '../../db/projects.ts'
import { type EventJoinMode, eventJoinModes } from '../../db/schema.ts'
import { localized } from '../../i18n/discord.ts'
import type { T } from '../../i18n/index.ts'
import { TEAM_PERMISSIONS } from '../../services/discord-guild.ts'
import { channelGateway } from '../../services/gateway.ts'
import { refreshProjectBoard } from '../../services/project-board.ts'
import { customIdKeys, fieldIds } from '../../ui/custom-ids.ts'
import { buildCreateTeamModal, buildRecruitNotice, buildTeamPicker } from '../../ui/events.ts'
import { guideLine } from '../../ui/help.ts'
import { asUpdate, type PrivateMessage, plain } from '../../ui/message.ts'
import { buildTextNotice } from '../../ui/notice.ts'
import { type Clicker, displayNameOf, projectViewerOf, roleIdsOf } from '../members.ts'
import type { AppContext, CommandModule, ComponentModule, ModalModule } from '../router.ts'
import { postBoardHere } from './projects.ts'

// イベント（ハッカソン・ゲームジャム）の参加とチーム。docs/features/events.md
// 参加者の操作はボードのボタン、運営の細かい操作は Web とコマンドで行う

// --- 押した人 ---

function organizer(clicker: Clicker, view: EventView): boolean {
  return isOrganizer(
    {
      manageGuild: clicker.memberPermissions?.has(PermissionFlagsBits.ManageGuild) === true,
      roleIds: roleIdsOf(clicker.member),
    },
    view.event,
  )
}

const notice = (text: string): PrivateMessage => buildTextNotice(text)

/** ボードを描き直す。失敗しても操作は済んでいるので、利用者にはエラーを見せない */
async function refreshBoard(
  client: Parameters<typeof channelGateway>[0],
  ctx: AppContext,
  view: EventView,
) {
  const latest = await getEvent(ctx.db, view.project.id)
  if (!latest) return
  await refreshProjectBoard(ctx.db, channelGateway(client), latest.project, ctx.now()).catch(
    () => {},
  )
}

/** ボタンから来た ID の、押した人のサーバーで進行中のイベント */
async function activeEvent(
  interaction: { guildId: string | null },
  ctx: AppContext,
  id: string | undefined,
) {
  const view = await getEvent(ctx.db, Number(id))
  return view?.project.guildId === interaction.guildId && view.project.status === 'active'
    ? view
    : undefined
}

// --- どのイベントかを決める ---

type Resolved = { ok: true; view: EventView } | { ok: false; message: string }

/**
 * 指定が無ければ「このチャンネルにボードがあるもの」→「サーバーに1つしかないもの」の順に推測する
 * プロジェクトの /締め切り と同じ決め方
 */
async function resolveEvent(
  ctx: AppContext,
  clicker: Clicker,
  guildId: string,
  channelId: string,
  value: string | null,
): Promise<Resolved> {
  const visible = visibleTo(ctx.db, projectViewerOf(clicker), channelId)
  const active = (await listGuildEvents(ctx.db, guildId, visible)).filter(
    (view) => view.project.status === 'active',
  )
  if (value) {
    const found = active.find(
      (view) => String(view.project.id) === value || view.project.name === value,
    )
    return found
      ? { ok: true, view: found }
      : { ok: false, message: ctx.t('events:notFound', { name: value }) }
  }
  const here = active.find((view) => view.project.channelId === channelId)
  if (here) return { ok: true, view: here }
  const [only] = active
  if (only && active.length === 1) return { ok: true, view: only }
  return {
    ok: false,
    message: active.length === 0 ? ctx.t('events:none') : ctx.t('events:many'),
  }
}

async function eventChoices(
  ctx: AppContext,
  interaction: Clicker & { guildId: string; channelId: string | null },
  focused: string,
): Promise<ApplicationCommandOptionChoiceData<string>[]> {
  const query = focused.trim()
  const visible = visibleTo(
    ctx.db,
    projectViewerOf(interaction),
    interaction.channelId ?? undefined,
  )
  return (await listGuildEvents(ctx.db, interaction.guildId, visible))
    .filter((view) => view.project.status === 'active' && view.project.name.includes(query))
    .slice(0, 25)
    .map((view) => ({ name: view.project.name, value: String(view.project.id) }))
}

function requireGuild(interaction: { guildId: string | null; channelId: string | null }) {
  if (!interaction.guildId || !interaction.channelId) {
    throw new Error('サーバーの外でイベントの操作が呼ばれました')
  }
  return { guildId: interaction.guildId, channelId: interaction.channelId }
}

const eventOption = (option: SlashCommandStringOption) =>
  option
    .setName('event')
    .setNameLocalizations(localized((t) => t('events:command.eventOption.name')))
    .setDescription('Event (default: the one shown in this channel)')
    .setDescriptionLocalizations(localized((t) => t('events:command.eventOption.description')))
    .setAutocomplete(true)
    .setMaxLength(100)

// --- /event ---

export const eventCommand: CommandModule = {
  feature: 'events',
  data: new SlashCommandBuilder()
    .setName('event')
    .setNameLocalizations(localized((t) => t('events:command.event.name')))
    .setDescription('Hackathon and game jam sign-ups and teams')
    .setDescriptionLocalizations(localized((t) => t('events:command.event.description')))
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub
        .setName('create')
        .setNameLocalizations(localized((t) => t('events:command.create.name')))
        .setDescription('Create an event and post its board here')
        .setDescriptionLocalizations(localized((t) => t('events:command.create.description')))
        .addStringOption((option) =>
          option
            .setName('name')
            .setNameLocalizations(localized((t) => t('events:command.nameOption.name')))
            .setDescription('e.g. Game Jam 2027')
            .setDescriptionLocalizations(
              localized((t) => t('events:command.nameOption.description')),
            )
            .setRequired(true)
            .setMaxLength(PROJECT_NAME_MAX),
        )
        .addStringOption((option) =>
          option
            .setName('join-mode')
            .setNameLocalizations(localized((t) => t('events:command.joinMode.name')))
            .setDescription('How teams are formed (default: both)')
            .setDescriptionLocalizations(localized((t) => t('events:command.joinMode.description')))
            .addChoices(
              ...eventJoinModes.map((mode) => ({
                name: { assign: 'Organizers assign', self: 'Participants join', both: 'Both' }[
                  mode
                ],
                name_localizations: localized((t) => t(`events:command.joinMode.${mode}`)),
                value: mode,
              })),
            ),
        )
        .addIntegerOption((option) =>
          option
            .setName('team-size')
            .setNameLocalizations(localized((t) => t('events:command.teamSize.name')))
            .setDescription('Maximum members per team')
            .setDescriptionLocalizations(localized((t) => t('events:command.teamSize.description')))
            .setMinValue(1)
            .setMaxValue(TEAM_CAPACITY_MAX),
        )
        .addRoleOption((option) =>
          option
            .setName('organizer-role')
            .setNameLocalizations(localized((t) => t('events:command.organizerRole.name')))
            .setDescription('People with this role can also manage the event')
            .setDescriptionLocalizations(
              localized((t) => t('events:command.organizerRole.description')),
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('board')
        .setNameLocalizations(localized((t) => t('events:command.board.name')))
        .setDescription('Post the event board again in this channel')
        .setDescriptionLocalizations(localized((t) => t('events:command.board.description')))
        .addStringOption(eventOption),
    )
    .toJSON(),

  async autocomplete(interaction, ctx) {
    if (!interaction.inGuild()) return interaction.respond([])
    await interaction.respond(
      await eventChoices(ctx, interaction, interaction.options.getFocused()),
    )
  },

  async execute(interaction, ctx) {
    const { guildId, channelId } = requireGuild(interaction)
    if (interaction.options.getSubcommand() === 'create') {
      // イベントを作れるのは、サーバーの管理者だけ（運営ロールはイベントを作ったときに決まるため）
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply(notice(ctx.t('events:createForbidden')))
        return
      }
      const name = interaction.options.getString('name', true).trim()
      const now = ctx.now()
      const project = await createProject(
        ctx.db,
        { guildId, channelId, name, createdBy: interaction.user.id },
        now,
      )
      if (!project) {
        await interaction.reply(notice(ctx.t('events:duplicate', { name })))
        return
      }
      await createEvent(
        ctx.db,
        {
          projectId: project.id,
          guildId,
          joinMode: (interaction.options.getString('join-mode') ?? 'both') as EventJoinMode,
          maxTeamSize: interaction.options.getInteger('team-size'),
          organizerRoleId: interaction.options.getRole('organizer-role')?.id ?? null,
          createdBy: interaction.user.id,
        },
        now,
      )
      await postBoardHere(interaction, ctx, project)
      // 足りない権限は、いま無いと分かっているときだけ知らせる。足りているのに毎回出すと読まれなくなるため
      const mine = interaction.guild?.members.me?.permissions
      const missing = mine ? TEAM_PERMISSIONS.filter((name) => !mine.has(name)) : []
      const names = missing
        .map((name) =>
          ctx.t('events:permissionName', {
            name: ctx.t(`events:permission.${name}`, { defaultValue: name }),
          }),
        )
        .join('')
      const guide = guideForFirstTime(
        ctx.guideUrl,
        'startAJam',
        await hasCreatedOtherEvent(ctx.db, interaction.user.id, project.id),
      )
      await interaction.followUp(
        notice(
          [
            ctx.t('events:created'),
            ...(guide ? [guideLine(ctx.t, 'startAJam', guide)] : []),
            ...(names ? [ctx.t('events:createdMissing', { names })] : []),
          ].join('\n'),
        ),
      )
      return
    }

    const resolved = await resolveEvent(
      ctx,
      interaction,
      guildId,
      channelId,
      interaction.options.getString('event'),
    )
    if (!resolved.ok) {
      await interaction.reply(notice(resolved.message))
      return
    }
    if (!organizer(interaction, resolved.view)) {
      await interaction.reply(notice(ctx.t('events:organizersOnly')))
      return
    }
    await postBoardHere(interaction, ctx, resolved.view.project)
  },
}

// --- /team ---

async function teamChoices(ctx: AppContext, view: EventView, focused: string) {
  return (await listTeams(ctx.db, view.project.id))
    .filter((team) => team.name.includes(focused.trim()))
    .slice(0, 25)
    .map((team) => ({ name: team.name, value: String(team.id) }))
}

export const teamCommand: CommandModule = {
  feature: 'events',
  data: new SlashCommandBuilder()
    .setName('team')
    .setNameLocalizations(localized((t) => t('events:command.team.name')))
    .setDescription('Event teams')
    .setDescriptionLocalizations(localized((t) => t('events:command.team.description')))
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setNameLocalizations(localized((t) => t('events:command.add.name')))
        .setDescription('Put a member in a team (organizers)')
        .setDescriptionLocalizations(localized((t) => t('events:command.add.description')))
        .addUserOption((option) =>
          option
            .setName('user')
            .setNameLocalizations(localized((t) => t('events:command.userOption.name')))
            .setDescription('Member to add or remove')
            .setDescriptionLocalizations(
              localized((t) => t('events:command.userOption.description')),
            )
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName('team')
            .setNameLocalizations(localized((t) => t('events:command.teamOption.name')))
            .setDescription('Team to put them in')
            .setDescriptionLocalizations(
              localized((t) => t('events:command.teamOption.description')),
            )
            .setRequired(true)
            .setAutocomplete(true)
            .setMaxLength(100),
        )
        .addBooleanOption((option) =>
          option
            .setName('leader')
            .setNameLocalizations(localized((t) => t('events:command.leaderOption.name')))
            .setDescription('Make them a leader')
            .setDescriptionLocalizations(
              localized((t) => t('events:command.leaderOption.description')),
            ),
        )
        .addStringOption(eventOption),
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setNameLocalizations(localized((t) => t('events:command.remove.name')))
        .setDescription('Take a member out of their team (organizers)')
        .setDescriptionLocalizations(localized((t) => t('events:command.remove.description')))
        .addUserOption((option) =>
          option
            .setName('user')
            .setNameLocalizations(localized((t) => t('events:command.userOption.name')))
            .setDescription('Member to add or remove')
            .setDescriptionLocalizations(
              localized((t) => t('events:command.userOption.description')),
            )
            .setRequired(true),
        )
        .addStringOption(eventOption),
    )
    .addSubcommand((sub) =>
      sub
        .setName('recruit')
        .setNameLocalizations(localized((t) => t('events:command.recruit.name')))
        .setDescription('Open or close recruiting for your team (leaders)')
        .setDescriptionLocalizations(localized((t) => t('events:command.recruit.description')))
        .addBooleanOption((option) =>
          option
            .setName('open')
            .setNameLocalizations(localized((t) => t('events:command.openOption.name')))
            .setDescription('True to open, False to close')
            .setDescriptionLocalizations(
              localized((t) => t('events:command.openOption.description')),
            )
            .setRequired(true),
        )
        .addStringOption(eventOption),
    )
    .addSubcommand((sub) =>
      sub
        .setName('show')
        .setNameLocalizations(localized((t) => t('events:command.show.name')))
        .setDescription('Show your team')
        .setDescriptionLocalizations(localized((t) => t('events:command.show.description')))
        .addStringOption(eventOption),
    )
    .toJSON(),

  async autocomplete(interaction, ctx) {
    if (!interaction.inGuild() || !interaction.channelId) return interaction.respond([])
    const focused = interaction.options.getFocused(true)
    if (focused.name === 'event') {
      await interaction.respond(await eventChoices(ctx, interaction, focused.value))
      return
    }
    const resolved = await resolveEvent(
      ctx,
      interaction,
      interaction.guildId,
      interaction.channelId,
      interaction.options.getString('event'),
    )
    await interaction.respond(
      resolved.ok ? await teamChoices(ctx, resolved.view, focused.value) : [],
    )
  },

  async execute(interaction, ctx) {
    const { guildId, channelId } = requireGuild(interaction)
    const resolved = await resolveEvent(
      ctx,
      interaction,
      guildId,
      channelId,
      interaction.options.getString('event'),
    )
    if (!resolved.ok) {
      await interaction.reply(notice(resolved.message))
      return
    }
    const { view } = resolved
    const sub = interaction.options.getSubcommand()

    if (sub === 'show') {
      const membership = await membershipOf(ctx.db, view.project.id, interaction.user.id)
      const team =
        membership &&
        (await listTeams(ctx.db, view.project.id)).find((t) => t.id === membership.teamId)
      await interaction.reply(
        notice(
          team
            ? ctx.t('events:showTeam', {
                team: team.name,
                channel: team.textChannelId
                  ? ctx.t('events:teamChannel', { channelId: team.textChannelId })
                  : '',
              })
            : ctx.t('events:youNotInTeam'),
        ),
      )
      return
    }

    if (sub === 'recruit') {
      const open = interaction.options.getBoolean('open', true)
      await interaction.reply(await setRecruiting(ctx, view, interaction.user.id, open))
      await refreshBoard(interaction.client, ctx, view)
      return
    }

    // 入れる・外すは運営だけ
    if (!organizer(interaction, view)) {
      await interaction.reply(notice(ctx.t('events:organizersOnly')))
      return
    }
    const user = interaction.options.getUser('user', true)
    if (sub === 'remove') {
      const left = await leaveTeam(ctx.db, view.project.id, user.id)
      await interaction.reply(
        notice(ctx.t(left.length > 0 ? 'events:removed' : 'events:notInTeam', { userId: user.id })),
      )
      await refreshBoard(interaction.client, ctx, view)
      return
    }

    const teamValue = interaction.options.getString('team', true)
    const team = (await listTeams(ctx.db, view.project.id)).find(
      (candidate) => String(candidate.id) === teamValue || candidate.name === teamValue,
    )
    if (!team) {
      await interaction.reply(notice(ctx.t('events:teamNotFound', { name: plain(teamValue) })))
      return
    }
    const member = interaction.options.getMember('user')
    // 「参加する」を押していない人も、運営が入れたら参加者にする
    await registerParticipant(
      ctx.db,
      view.project.id,
      user.id,
      displayNameOf({ user, member, memberPermissions: null }),
      ctx.now(),
    )
    const result = await joinTeam(
      ctx.db,
      {
        teamId: team.id,
        userId: user.id,
        role: interaction.options.getBoolean('leader') ? 'leader' : 'member',
        addedBy: interaction.user.id,
        by: 'assign',
        event: view.event,
      },
      ctx.now(),
    )
    await interaction.reply(
      notice(
        result.ok
          ? ctx.t('events:assigned', { userId: user.id, team: team.name })
          : ctx.t(`events:refusal.${result.reason}`),
      ),
    )
    await refreshBoard(interaction.client, ctx, view)
  },
}

// --- ボードのボタン ---

export const eventJoinButton: ComponentModule = {
  key: customIdKeys.eventJoin,
  async execute(interaction, [projectId], ctx) {
    const view = await activeEvent(interaction, ctx, projectId)
    if (!view) return void (await interaction.reply(notice(ctx.t('events:ended'))))
    if (!view.event.registrationOpen) {
      return void (await interaction.reply(notice(ctx.t('events:registrationClosed'))))
    }
    await registerParticipant(
      ctx.db,
      view.project.id,
      interaction.user.id,
      displayNameOf(interaction),
      ctx.now(),
    )
    const guide = guideForFirstTime(
      ctx.guideUrl,
      'joinAndWork',
      await hasJoinedOtherEvent(ctx.db, interaction.user.id, view.project.id),
    )
    await interaction.reply(
      notice(
        [
          ctx.t('events:joined', {
            next: canSelfJoin(view.event)
              ? ctx.t('events:joinedSelf')
              : ctx.t('events:joinedAssign'),
          }),
          ...(guide ? [guideLine(ctx.t, 'joinAndWork', guide)] : []),
        ].join('\n'),
      ),
    )
    await refreshBoard(interaction.client, ctx, view)
  },
}

export const eventLeaveButton: ComponentModule = {
  key: customIdKeys.eventLeave,
  async execute(interaction, [projectId], ctx) {
    const view = await activeEvent(interaction, ctx, projectId)
    if (!view) return void (await interaction.reply(notice(ctx.t('events:ended'))))
    const removed = await withdrawParticipant(ctx.db, view.project.id, interaction.user.id)
    await interaction.reply(notice(ctx.t(removed ? 'events:left' : 'events:notJoined')))
    await refreshBoard(interaction.client, ctx, view)
  },
}

/** 入れるチーム（募集中で空きのあるもの） */
async function openTeams(ctx: AppContext, view: EventView) {
  return (await listTeams(ctx.db, view.project.id)).filter(
    (team) => team.recruiting && hasRoom(team.members.length, capacityOf(team, view.event)),
  )
}

async function pickerFor(t: T, ctx: AppContext, view: EventView, page: number) {
  return buildTeamPicker(t, view.project.id, view.event, await openTeams(ctx, view), page)
}

export const eventPickButton: ComponentModule = {
  key: customIdKeys.eventPick,
  async execute(interaction, [projectId], ctx) {
    const view = await activeEvent(interaction, ctx, projectId)
    if (!view) return void (await interaction.reply(notice(ctx.t('events:ended'))))
    if (!canSelfJoin(view.event)) {
      const reason = view.event.formationLocked ? 'locked' : 'assign-only'
      return void (await interaction.reply(notice(ctx.t(`events:refusal.${reason}`))))
    }
    await interaction.reply(await pickerFor(ctx.t, ctx, view, 0))
  },
}

export const eventPageButton: ComponentModule = {
  key: customIdKeys.eventPage,
  async execute(interaction, [projectId, page], ctx) {
    const view = await activeEvent(interaction, ctx, projectId)
    if (!view) return void (await interaction.reply(notice(ctx.t('events:ended'))))
    await interaction.update(asUpdate(await pickerFor(ctx.t, ctx, view, Number(page) || 0)))
  },
}

export const eventChooseSelect: ComponentModule = {
  key: customIdKeys.eventChoose,
  async execute(interaction, [projectId], ctx) {
    if (!interaction.isStringSelectMenu()) return
    const view = await activeEvent(interaction, ctx, projectId)
    if (!view) return void (await interaction.reply(notice(ctx.t('events:ended'))))
    const teamId = Number(interaction.values[0])
    // チームを選んだ人は、参加もしたことにする（先に「参加する」を押さなくても済むように）
    await registerParticipant(
      ctx.db,
      view.project.id,
      interaction.user.id,
      displayNameOf(interaction),
      ctx.now(),
    )
    const result = await joinTeam(
      ctx.db,
      {
        teamId,
        userId: interaction.user.id,
        role: 'member',
        addedBy: interaction.user.id,
        by: 'self',
        event: view.event,
      },
      ctx.now(),
    )
    const team = (await listTeams(ctx.db, view.project.id)).find(
      (candidate) => candidate.id === teamId,
    )
    const text = result.ok
      ? ctx.t(result.movedFrom ? 'events:movedTeam' : 'events:joinedTeam', {
          team: team?.name ?? '',
        })
      : ctx.t(`events:refusal.${result.reason}`)
    await interaction.update(asUpdate(notice(text)))
    await refreshBoard(interaction.client, ctx, view)
  },
}

/** 自分のチームの募集を切り替え、返事を作る。できるのはリーダーだけ */
async function setRecruiting(ctx: AppContext, view: EventView, userId: string, open: boolean) {
  const membership = await membershipOf(ctx.db, view.project.id, userId)
  if (membership?.role !== 'leader') return notice(ctx.t('events:leadersOnly'))
  const team = await updateTeam(ctx.db, membership.teamId, { recruiting: open }, ctx.now())
  const text = ctx.t(open ? 'events:recruitOn' : 'events:recruitOff', { team: team?.name ?? '' })
  return buildRecruitNotice(ctx.t, text, view.project.id, open)
}

export const eventRecruitButton: ComponentModule = {
  key: customIdKeys.eventRecruit,
  async execute(interaction, [projectId, state], ctx) {
    const view = await activeEvent(interaction, ctx, projectId)
    if (!view) return void (await interaction.reply(notice(ctx.t('events:ended'))))
    const message = await setRecruiting(ctx, view, interaction.user.id, state === 'on')
    await interaction.update(asUpdate(message))
    await refreshBoard(interaction.client, ctx, view)
  },
}

export const eventCreateTeamButton: ComponentModule = {
  key: customIdKeys.eventCreateTeam,
  async execute(interaction, [projectId], ctx) {
    const view = await activeEvent(interaction, ctx, projectId)
    if (!view) return void (await interaction.reply(notice(ctx.t('events:ended'))))
    if (!canSelfJoin(view.event)) {
      const reason = view.event.formationLocked ? 'locked' : 'assign-only'
      return void (await interaction.reply(notice(ctx.t(`events:refusal.${reason}`))))
    }
    await interaction.showModal(buildCreateTeamModal(ctx.t, view.project.id))
  },
}

export const eventCreateTeamModal: ModalModule = {
  key: customIdKeys.eventCreateTeamSubmit,
  async execute(interaction, [projectId], ctx) {
    const view = await activeEvent(interaction, ctx, projectId)
    if (!view) return void (await interaction.reply(notice(ctx.t('events:ended'))))
    if (!canSelfJoin(view.event)) {
      const reason = view.event.formationLocked ? 'locked' : 'assign-only'
      return void (await interaction.reply(notice(ctx.t(`events:refusal.${reason}`))))
    }
    const name = interaction.fields.getTextInputValue(fieldIds.title).trim().slice(0, TEAM_NAME_MAX)
    const now = ctx.now()
    const team = await createTeam(
      ctx.db,
      {
        projectId: view.project.id,
        name,
        capacity: null,
        recruiting: true,
        createdBy: interaction.user.id,
      },
      now,
    )
    if (!team)
      return void (await interaction.reply(notice(ctx.t('events:teamDuplicate', { name }))))
    await registerParticipant(
      ctx.db,
      view.project.id,
      interaction.user.id,
      displayNameOf(interaction),
      now,
    )
    // 作った人はリーダーとして入る。定員などの確認は要らない（できたばかりで空なので）
    await joinTeam(
      ctx.db,
      {
        teamId: team.id,
        userId: interaction.user.id,
        role: 'leader',
        addedBy: interaction.user.id,
        by: 'assign',
        event: view.event,
      },
      now,
    )
    await interaction.reply(
      buildRecruitNotice(ctx.t, ctx.t('events:teamCreated', { name }), view.project.id, true),
    )
    await refreshBoard(interaction.client, ctx, view)
  },
}
