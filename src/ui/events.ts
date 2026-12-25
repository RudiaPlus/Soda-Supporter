import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  ModalBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  TextInputStyle,
} from 'discord.js'
import { sodaColors } from '../config/theme.ts'
import { canSelfJoin, capacityOf, TEAM_NAME_MAX } from '../core/events.ts'
import type { TeamWithMembers } from '../db/events.ts'
import type { Deadline, EventRow, Project } from '../db/schema.ts'
import type { T } from '../i18n/index.ts'
import { discordTimestamp } from '../utils/time.ts'
import { customIds, fieldIds } from './custom-ids.ts'
import {
  type PrivateMessage,
  type PublicMessage,
  plain,
  privateMessage,
  publicMessage,
} from './message.ts'
import { boardDescription, type DeadlineGroups, projectBoardContainer } from './projects.ts'

// イベント（ハッカソン・ゲームジャム）の画面。docs/features/events.md

// ボードに並べるチームの数。1チーム1行で、TextDisplay の上限（4000字）に余裕を持って収める
export const BOARD_TEAMS = 30
// セレクトメニューに並べられる数（Discord の上限）
export const PICKER_PAGE = 25

function membersText(t: T, team: TeamWithMembers, event: EventRow): string {
  const capacity = capacityOf(team, event)
  return capacity === null
    ? t('events:board.members', { count: team.members.length })
    : t('events:board.membersOf', { count: team.members.length, capacity })
}

/**
 * イベントのボード。プロジェクトのカウントダウンボードの下に、参加とチームの欄を足す
 * 同じチャンネルにボードが2枚並ばないよう、プロジェクトのボードをそのまま差し替える
 */
export function buildEventBoard(
  t: T,
  input: {
    project: Project
    event: EventRow
    groups: DeadlineGroups
    teams: readonly TeamWithMembers[]
    participants: number
    now: Date
  },
): PublicMessage {
  const { project, event, teams, participants, now } = input
  const container = projectBoardContainer(t, project, input.groups, now)
  const ended = project.status === 'ended'

  const status = [
    t('events:board.people', { participants, teams: teams.length }),
    ...(event.registrationOpen ? [] : [t('events:board.closed')]),
    ...(event.formationLocked ? [t('events:board.locked')] : []),
  ].join(t('separator'))

  // チームの一覧は1つの TextDisplay にまとめる。1チーム1部品にすると、部品の上限（40個）をすぐ超えるため
  const shown = teams.slice(0, BOARD_TEAMS)
  const lines =
    teams.length === 0
      ? [t('events:board.noTeams')]
      : [
          ...shown.map(
            (team) =>
              t('events:board.teamLine', {
                name: plain(team.name),
                members: membersText(t, team, event),
              }) + (team.recruiting && canSelfJoin(event) ? t('events:board.recruiting') : ''),
          ),
          ...(teams.length > shown.length
            ? [t('events:board.moreTeams', { count: teams.length - shown.length })]
            : []),
        ]

  container
    .addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents((text) => text.setContent([`-# ${status}`, ...lines].join('\n')))

  if (!ended) {
    const buttons = [
      ...(event.registrationOpen
        ? [
            new ButtonBuilder()
              .setCustomId(customIds.eventJoin(project.id))
              .setStyle(ButtonStyle.Primary)
              .setLabel(t('events:board.join')),
          ]
        : []),
      ...(canSelfJoin(event)
        ? [
            new ButtonBuilder()
              .setCustomId(customIds.eventPick(project.id))
              .setStyle(ButtonStyle.Secondary)
              .setLabel(t('events:board.pick')),
            new ButtonBuilder()
              .setCustomId(customIds.eventCreateTeam(project.id))
              .setStyle(ButtonStyle.Secondary)
              .setLabel(t('events:board.create')),
          ]
        : []),
      new ButtonBuilder()
        .setCustomId(customIds.eventLeave(project.id))
        .setStyle(ButtonStyle.Secondary)
        .setLabel(t('events:board.leave')),
    ]
    container.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().setComponents(buttons))
  }
  return publicMessage([container])
}

/**
 * 入るチームを選ぶ画面（本人だけ）。募集中で空きのあるチームだけを並べる
 * セレクトメニューは25件までなので、多いときは前へ・次へで切り替える
 */
export function buildTeamPicker(
  t: T,
  projectId: number,
  event: EventRow,
  teams: readonly TeamWithMembers[],
  page: number,
): PrivateMessage {
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents((text) => text.setContent(t('events:picker.heading')))
  if (teams.length === 0) {
    container.addTextDisplayComponents((text) => text.setContent(t('events:picker.empty')))
    return privateMessage(container)
  }
  const pages = Math.ceil(teams.length / PICKER_PAGE)
  const current = Math.min(Math.max(0, page), pages - 1)
  const shown = teams.slice(current * PICKER_PAGE, (current + 1) * PICKER_PAGE)
  container.addActionRowComponents(
    new ActionRowBuilder<StringSelectMenuBuilder>().setComponents(
      new StringSelectMenuBuilder()
        .setCustomId(customIds.eventChoose(projectId))
        .setPlaceholder(t('events:picker.placeholder'))
        .addOptions(
          shown.map((team) => ({
            label: t('events:picker.option', {
              name: team.name,
              members: membersText(t, team, event),
            }).slice(0, 100),
            value: String(team.id),
          })),
        ),
    ),
  )
  if (pages > 1) {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().setComponents(
        new ButtonBuilder()
          .setCustomId(customIds.eventPage(projectId, current - 1))
          .setStyle(ButtonStyle.Secondary)
          .setLabel(t('events:picker.prev'))
          .setDisabled(current === 0),
        new ButtonBuilder()
          .setCustomId(customIds.eventPageInfo(projectId))
          .setStyle(ButtonStyle.Secondary)
          .setLabel(t('events:picker.page', { page: current + 1, pages }))
          .setDisabled(true),
        new ButtonBuilder()
          .setCustomId(customIds.eventPage(projectId, current + 1))
          .setStyle(ButtonStyle.Secondary)
          .setLabel(t('events:picker.next'))
          .setDisabled(current >= pages - 1),
      ),
    )
  }
  return privateMessage(container)
}

/** 「チームを作る」のモーダル */
export function buildCreateTeamModal(t: T, projectId: number): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(customIds.eventCreateTeamSubmit(projectId))
    .setTitle(t('events:createModal.title'))
    .addLabelComponents((label) =>
      label
        .setLabel(t('events:createModal.name'))
        .setTextInputComponent((input) =>
          input
            .setCustomId(fieldIds.title)
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(TEAM_NAME_MAX)
            .setPlaceholder(t('events:createModal.placeholder')),
        ),
    )
}

/** 募集の状態を伝える返事。コマンドを打たずに切り替えられるよう、逆にするボタンを付ける */
export function buildRecruitNotice(
  t: T,
  text: string,
  projectId: number,
  recruiting: boolean,
): PrivateMessage {
  const button = new ButtonBuilder()
    .setCustomId(customIds.eventRecruit(projectId, !recruiting))
    .setStyle(ButtonStyle.Secondary)
    .setLabel(t(recruiting ? 'events:recruitStop' : 'events:recruitStart'))
  return privateMessage(
    new ContainerBuilder()
      .setAccentColor(sodaColors.soda)
      .addTextDisplayComponents((display) => display.setContent(text))
      .addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(button)),
  )
}

/**
 * チームのボード。チームのテキストチャンネルにピン留めしておく
 * メンバーと、イベントの次の締め切り、未完了のタスクと提出の様子を見せる
 */
export function buildTeamBoard(
  t: T,
  input: {
    team: TeamWithMembers
    project: Project
    next: Deadline | undefined
    // タスクと提出の欄（ui/tasks.ts の teamBoardTaskTexts で作る）
    tasks?: readonly string[]
    // いちばん下に並べるボタン（Web で開く・ヘルプを依頼）
    actions?: readonly ButtonBuilder[]
  },
): PublicMessage {
  const { team, project, next } = input
  const members =
    team.members.length === 0
      ? t('events:teamBoard.noMembers')
      : team.members
          .map((member) =>
            t('events:teamBoard.member', {
              mark: member.role === 'leader' ? t('events:teamBoard.leader') : '',
              userId: member.userId,
            }),
          )
          .join('\n')
  const container = new ContainerBuilder().setAccentColor(sodaColors.soda).addTextDisplayComponents(
    (text) =>
      text.setContent(
        `${t('events:teamBoard.heading', { team: plain(team.name) })}\n${t('events:teamBoard.event', { event: plain(project.name) })}`,
      ),
    (text) => text.setContent(t('events:teamBoard.members', { members })),
    (text) =>
      text.setContent(
        next
          ? [
              t('events:teamBoard.next', {
                title: plain(next.title),
                when: t('projects:when', {
                  at: discordTimestamp(next.dueAt, 'f'),
                  relative: discordTimestamp(next.dueAt, 'R'),
                }),
              }),
              ...boardDescription(next),
            ].join('\n')
          : t('events:teamBoard.noDeadline'),
      ),
  )
  for (const text of input.tasks ?? []) {
    container.addTextDisplayComponents((display) => display.setContent(text))
  }
  if (input.actions && input.actions.length > 0) {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(...input.actions),
    )
  }
  // 名前は見せるが、通知は飛ばさない（publicMessage は既定で誰にも通知しない）
  return publicMessage([container])
}
