import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  ModalBuilder,
  TextInputStyle,
} from 'discord.js'
import { sodaColors } from '../config/theme.ts'
import { HELP_MAX } from '../core/help.ts'
import type { HelpRequest, Task } from '../db/schema.ts'
import type { T } from '../i18n/index.ts'
import type { HelpPosting } from '../services/help-requests.ts'
import { customIds, fieldIds } from './custom-ids.ts'
import {
  type PrivateMessage,
  type PublicMessage,
  plain,
  privateMessage,
  publicMessage,
  quoteText,
  truncate,
} from './message.ts'
import { buildTextNotice } from './notice.ts'

// ヘルプの依頼の画面（Discord）。docs/features/tasks.md

/**
 * チャンネルに出す依頼。解決済みになると、同じメッセージをボタンの無い形に描き直す
 * 内容は残す。あとから同じところで止まった人が、読み返せるように
 */
export function buildHelpRequest(
  t: T,
  input: { request: HelpRequest; task: Pick<Task, 'title'> | null },
): PublicMessage {
  const { request, task } = input
  const resolved = request.status === 'resolved'
  const container = new ContainerBuilder()
    .setAccentColor(resolved ? sodaColors.soda : sodaColors.lemon)
    .addTextDisplayComponents((text) =>
      text.setContent(
        [
          t(resolved ? 'tasks:help.headingResolved' : 'tasks:help.heading'),
          t('tasks:help.from', { userId: request.createdBy }),
          ...(task ? [t('tasks:help.task', { title: plain(task.title) })] : []),
          quoteText(request.content),
          ...(resolved && request.resolvedBy
            ? [t('tasks:help.resolvedBy', { userId: request.resolvedBy })]
            : []),
        ].join('\n'),
      ),
    )
  if (!resolved) {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(customIds.helpResolve(request.id))
          .setStyle(ButtonStyle.Secondary)
          .setLabel(t('tasks:help.resolve')),
      ),
    )
  }
  // だれにも通知しない。名前は見せるだけ（publicMessage は既定で誰にも通知しない）
  return publicMessage([container])
}

/** 消された依頼のボタンを押したとき、メッセージを置き換える文 */
export function buildHelpGone(t: T): PublicMessage {
  return publicMessage([
    new ContainerBuilder()
      .setAccentColor(sodaColors.soda)
      .addTextDisplayComponents((text) => text.setContent(t('tasks:help.gone'))),
  ])
}

/** チームのボードの「ヘルプを依頼」 */
export function helpButton(t: T, projectId: number, teamId: number | null): ButtonBuilder {
  return new ButtonBuilder()
    .setCustomId(customIds.helpAsk(projectId, teamId))
    .setStyle(ButtonStyle.Secondary)
    .setLabel(t('tasks:help.ask'))
}

/** 依頼を書く画面。1つの欄だけにする。書くことが多いと、言い出しにくくなるため */
export function buildHelpModal(
  t: T,
  input: { projectId: number; teamId: number | null; task: Pick<Task, 'id' | 'title'> | null },
): ModalBuilder {
  const { projectId, teamId, task } = input
  return new ModalBuilder()
    .setCustomId(customIds.helpAskModal(projectId, teamId, task?.id ?? null))
    .setTitle(t('tasks:help.ask'))
    .addLabelComponents((label) => {
      label
        .setLabel(t('tasks:help.content'))
        .setTextInputComponent((field) =>
          field
            .setCustomId(fieldIds.help)
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(HELP_MAX),
        )
      if (task) {
        label.setDescription(truncate(t('tasks:help.modalTask', { title: task.title }), 100))
      }
      return label
    })
}

/** 依頼した本人への返事。投稿できなかったときは、何が起きたかを書く */
export function buildHelpAsked(t: T, posting: HelpPosting): PrivateMessage {
  return buildTextNotice(t(`tasks:help.posting.${posting}`))
}

/** 同じタスクの依頼がもうあるとき。投稿があれば、そこへ行けるようにする */
export function buildHelpExists(t: T, request: HelpRequest): PrivateMessage {
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.lemon)
    .addTextDisplayComponents((text) => text.setContent(t('tasks:help.exists')))
  const url = helpPostUrl(request)
  if (url) {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(t('tasks:help.open')),
      ),
    )
  }
  return privateMessage(container)
}

export function helpPostUrl(
  request: Pick<HelpRequest, 'guildId' | 'channelId' | 'messageId'>,
): string | null {
  if (!request.channelId || !request.messageId) return null
  return `https://discord.com/channels/${request.guildId}/${request.channelId}/${request.messageId}`
}
