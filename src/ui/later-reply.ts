import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  ModalBuilder,
  TextInputStyle,
} from 'discord.js'
import { sodaColors } from '../config/theme.ts'
import type { Reminder } from '../db/schema.ts'
import type { T } from '../i18n/index.ts'
import { type Random, say } from '../voice/lines.ts'
import { customIds, fieldIds } from './custom-ids.ts'
import { type PrivateMessage, privateMessage, quote } from './message.ts'

// 「あとで返信する」の画面
// 右クリック → すぐ時間を選ぶ、の2ステップで終わるよう、よく使う時間をボタンで並べる

/**
 * いつ知らせるかを選ぶ画面
 * presets は「いま」から計算した候補。過ぎた時刻（夜の「今日の20時」など）は入れない
 */
export function buildLaterReplyPicker(
  t: T,
  draft: Reminder,
  presets: readonly { label: string }[],
  random?: Random,
): PrivateMessage {
  const container = new ContainerBuilder().setAccentColor(sodaColors.soda).addTextDisplayComponents(
    (text) => text.setContent(t('reminders:laterReply.pickerHeading')),
    (text) => text.setContent(quote(draft.content)),
    (text) => text.setContent(say(t, 'laterReplyAsk', random)),
  )

  // ボタンは1行に5個まで
  const presetButtons = presets
    .slice(0, 5)
    .map((preset) =>
      new ButtonBuilder()
        .setCustomId(customIds.laterAt(draft.id, preset.label))
        .setStyle(ButtonStyle.Primary)
        .setLabel(preset.label),
    )
  if (presetButtons.length > 0) {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().setComponents(presetButtons),
    )
  }
  container.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().setComponents(
      new ButtonBuilder()
        .setCustomId(customIds.laterCustom(draft.id))
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('🗓️')
        .setLabel(t('reminders:laterReply.custom')),
    ),
  )
  return privateMessage(container)
}

/** 候補に無い日時を自由に入力するためのモーダル */
export function buildLaterReplyModal(t: T, draftId: number): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(customIds.laterWhen(draftId))
    .setTitle(t('reminders:laterReply.modalTitle'))
    .addLabelComponents((label) =>
      label
        .setLabel(t('reminders:laterReply.modalLabel'))
        .setDescription(t('reminders:laterReply.modalExample'))
        .setTextInputComponent((input) =>
          input
            .setCustomId(fieldIds.when)
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(100),
        ),
    )
}
