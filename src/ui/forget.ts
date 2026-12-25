import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  TextDisplayBuilder,
} from 'discord.js'
import { sodaColors } from '../config/theme.ts'
import type { DeletedUserData } from '../db/guild-data.ts'
import type { T } from '../i18n/index.ts'
import { customIds } from './custom-ids.ts'
import { type PrivateMessage, privateMessage } from './message.ts'

// 自分のデータを消す画面。消すものと残るものを先に見せ、押し間違いでは消えないよう確かめてから消す

export function buildForgetConfirm(t: T): PrivateMessage {
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents(
      (text) => text.setContent(t('help:forget.title')),
      (text) => text.setContent(t('help:forget.body')),
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().setComponents(
        new ButtonBuilder()
          .setCustomId(customIds.forgetConfirm)
          .setStyle(ButtonStyle.Danger)
          .setLabel(t('help:forget.confirm')),
        new ButtonBuilder()
          .setCustomId(customIds.forgetCancel)
          .setStyle(ButtonStyle.Secondary)
          .setLabel(t('help:forget.cancel')),
      ),
    )
  return privateMessage(container)
}

/** 消したあと。何を何件消したかを見せる */
export function buildForgetDone(t: T, deleted: DeletedUserData): PrivateMessage {
  return privateMessage(
    new TextDisplayBuilder().setContent(
      t('help:forget.done', {
        reminders: deleted.reminders,
        answers: deleted.pollAnswers,
        pomodoro: deleted.pomodoro ? 1 : 0,
        digest: deleted.digest ? 1 : 0,
        sessions: deleted.sessions,
        events: deleted.events,
        projects: deleted.projects,
        favorites: deleted.favorites,
        help: deleted.helpRequests,
      }),
    ),
  )
}

export function buildForgetCancelled(t: T): PrivateMessage {
  return privateMessage(new TextDisplayBuilder().setContent(t('help:forget.cancelled')))
}
