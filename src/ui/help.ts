import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  SeparatorSpacingSize,
} from 'discord.js'
import { sodaColors } from '../config/theme.ts'
import type { GuidePage } from '../core/guide.ts'
import type { T } from '../i18n/index.ts'
import { customIds } from './custom-ids.ts'
import { type PrivateMessage, privateMessage } from './message.ts'

// 場面ごとに分けるのは、「何がしたいか」から使い方を探せるようにするため
// 文は翻訳ファイルの help.sections にあり、ここでは並べる順だけを決める
// 順番は README の「できること」とあいさつに合わせる
const SECTIONS = [
  'deadlines',
  'tasks',
  'events',
  'polls',
  'keyPoints',
  'remind',
  'laterReply',
  'pomodoro',
  'web',
] as const

/** 初めて行動する人の返事に、1行だけ添えるガイドのリンク */
export function guideLine(t: T, page: GuidePage, url: string): string {
  return `[${t('help:guide.link', { page: t(`help:guide.pages.${page}`) })}](${url})`
}

/** 使い方の案内。チャンネルを埋めないよう本人にだけ見せる */
export function buildHelpMessage(t: T, guideUrl?: string): PrivateMessage {
  const guide = guideUrl
    ? [
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setURL(guideUrl)
          .setLabel(t('help:guide.title')),
      ]
    : []
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents((text) => text.setContent(t('help:title')))

  for (const section of SECTIONS) {
    const title = t(`help:sections.${section}.title`)
    const lines = t(`help:sections.${section}.lines`, { returnObjects: true }) as readonly string[]
    container.addTextDisplayComponents((text) =>
      text.setContent([`**${title}**`, ...lines].join('\n')),
    )
  }

  container
    .addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents((text) => text.setContent(t('help:footer')))
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        ...guide,
        new ButtonBuilder()
          .setCustomId(customIds.report)
          .setStyle(ButtonStyle.Secondary)
          .setLabel(t('help:report.button')),
      ),
    )

  return privateMessage(container)
}
