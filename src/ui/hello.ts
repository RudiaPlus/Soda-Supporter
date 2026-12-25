import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  SeparatorSpacingSize,
} from 'discord.js'
import { sodaColors } from '../config/theme.ts'
import type { T } from '../i18n/index.ts'
import { hourIn } from '../utils/time.ts'
import { greetingFor, type Random, say } from '../voice/lines.ts'
import { customIds } from './custom-ids.ts'
import { type PublicMessage, publicMessage } from './message.ts'

export type HelloOptions = {
  now: Date
  random?: Random
  timeZone?: string
}

// 何を頼めるBotなのかを最初の1枚で伝えるため、できることを並べる（翻訳ファイルの help.hello.features）
// 準備中の欄は、もう使える機能が残ったままになっていたので外した。準備中のものは載せず、できてから足す

/** `/soda あいさつ` の返答。チームのみんなに見える */
export function buildHelloMessage(t: T, { now, random, timeZone }: HelloOptions): PublicMessage {
  const greeting = greetingFor(t, hourIn(now, timeZone))
  const features = t('help:hello.features', { returnObjects: true }) as readonly string[]

  const buttons = new ActionRowBuilder<ButtonBuilder>().setComponents(
    new ButtonBuilder()
      .setCustomId(customIds.help)
      .setStyle(ButtonStyle.Primary)
      .setLabel(t('help:hello.help')),
    new ButtonBuilder()
      .setCustomId(customIds.poke)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('🫧')
      .setLabel(t('help:hello.poke')),
  )

  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents(
      (text) => text.setContent(t('help:hello.title', { greeting })),
      (text) => text.setContent(say(t, 'hello', random)),
    )
    .addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents((text) =>
      text.setContent([t('help:hello.featuresHeading'), ...features].join('\n')),
    )
    .addActionRowComponents(buttons)

  return publicMessage([container])
}
