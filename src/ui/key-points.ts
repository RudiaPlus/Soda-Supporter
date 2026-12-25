import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputStyle,
} from 'discord.js'
import { sodaColors } from '../config/theme.ts'
import type { KeyPoint } from '../db/schema.ts'
import type { T } from '../i18n/index.ts'
import { discordTimestamp } from '../utils/time.ts'
import { type Random, say } from '../voice/lines.ts'
import { customIds, fieldIds } from './custom-ids.ts'
import {
  type PrivateMessage,
  type PublicMessage,
  privateMessage,
  publicMessage,
  truncate,
} from './message.ts'

// 要点ボード：会話に埋もれた大事な発言を、チャンネルごとに一か所へ集める

export const NOTE_MAX = 300
// ボードに載せる件数。10件 × (メモ200字 + 付記) で TextDisplay の上限 4000字に収まる
export const BOARD_LIMIT = 10
const NOTE_ON_BOARD = 200

function pointLines(t: T, points: KeyPoint[]): string {
  return points
    .map((point) =>
      t('keyPoints:point', {
        note: truncate(point.note, NOTE_ON_BOARD),
        authorId: point.authorId,
        url: point.messageUrl,
        date: discordTimestamp(point.createdAt, 'd'),
      }),
    )
    .join('\n')
}

function boardContainer(t: T, points: KeyPoint[], total: number): ContainerBuilder {
  const hint = t('keyPoints:addHint')
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents((text) => text.setContent(t('keyPoints:boardHeading')))

  if (points.length === 0) {
    return container.addTextDisplayComponents((text) =>
      text.setContent(t('keyPoints:empty', { hint })),
    )
  }
  const more =
    total > points.length
      ? t('keyPoints:more', { rest: total - points.length, shown: points.length })
      : ''
  return container.addTextDisplayComponents((text) =>
    text.setContent(`${pointLines(t, points)}${more}\n${hint}`),
  )
}

/**
 * 右クリック直後に開くモーダル。元の発言を初期値に入れて、そのままでも書き換えても保存できるようにする
 * 一言にまとめ直せると、あとで見返したときに分かりやすい
 */
export function buildKeyPointModal(
  t: T,
  messageId: string,
  authorId: string,
  content: string,
): ModalBuilder {
  const initial = truncate(content.trim(), NOTE_MAX)
  return new ModalBuilder()
    .setCustomId(customIds.keyPointSave(messageId, authorId))
    .setTitle(t('keyPoints:modalTitle'))
    .addLabelComponents((label) =>
      label
        .setLabel(t('keyPoints:modalLabel'))
        .setDescription(t('keyPoints:modalDescription'))
        .setTextInputComponent((input) => {
          input
            .setCustomId(fieldIds.note)
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(NOTE_MAX)
          return initial ? input.setValue(initial) : input
        }),
    )
}

/** 追加したあと本人に返す確認 */
export function buildKeyPointAdded(t: T, total: number, random?: Random): PrivateMessage {
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents((text) =>
      text.setContent(t('keyPoints:added', { line: say(t, 'keyPointAdded', random), total })),
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().setComponents(
        new ButtonBuilder()
          .setCustomId(customIds.keyPointList)
          .setStyle(ButtonStyle.Secondary)
          .setLabel(t('keyPoints:show')),
        new ButtonBuilder()
          .setCustomId(customIds.keyPointShare)
          .setStyle(ButtonStyle.Secondary)
          .setLabel(t('keyPoints:share')),
      ),
    )
  return privateMessage(container)
}

/**
 * 本人だけに見える一覧。共有と、要点を外す操作ができる
 * 外す操作をボードに置かないのは、みんなが見る場所で誤って押されないようにするため
 */
export function buildKeyPointList(t: T, points: KeyPoint[], total: number): PrivateMessage {
  const container = boardContainer(t, points, total)
  if (points.length > 0) {
    container.addActionRowComponents(
      new ActionRowBuilder<StringSelectMenuBuilder>().setComponents(
        new StringSelectMenuBuilder()
          .setCustomId(customIds.keyPointRemove)
          .setPlaceholder(t('keyPoints:removePlaceholder'))
          .addOptions(
            points.map((point) => ({
              label: truncate(point.note.replace(/\s+/g, ' '), 100),
              value: String(point.id),
            })),
          ),
      ),
    )
  }
  container.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().setComponents(
      new ButtonBuilder()
        .setCustomId(customIds.keyPointShare)
        .setStyle(ButtonStyle.Primary)
        .setLabel(t('keyPoints:share')),
    ),
  )
  return privateMessage(container)
}

/** チャンネルに出す要点ボード。発言者の名前は出すが、通知は飛ばさない */
export function buildKeyPointBoard(t: T, points: KeyPoint[], total: number): PublicMessage {
  return publicMessage([boardContainer(t, points, total)])
}
