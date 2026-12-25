import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
} from 'discord.js'
import { sodaColors } from '../config/theme.ts'
import { TIME_ZONE_CHOICES } from '../config/time-zones.ts'
import type { DigestSection } from '../core/digest.ts'
import type { SummaryPlace } from '../core/member-summary.ts'
import { timeZoneLabel } from '../i18n/format.ts'
import type { T } from '../i18n/index.ts'
import { discordTimestamp, hourIn } from '../utils/time.ts'
import { greetingFor, type Random, say } from '../voice/lines.ts'
import { customIds } from './custom-ids.ts'
import {
  type PrivateMessage,
  type PublicMessage,
  plain,
  privateMessage,
  publicMessage,
  truncate,
} from './message.ts'

// 毎日のまとめの DM と、設定のパネル（docs/features/digest.md）

// 1通に載せる数。4000字と部品40個の上限に、長い名前でも収まるようにする
export const DIGEST_GUILDS = 3
export const DIGEST_TASKS = 5
export const DIGEST_DEADLINES = 3
const TITLE_MAX = 50
const PLACE_MAX = 40

function placeText(t: T, place: SummaryPlace): string {
  const inside = place.organizer ? t('tasks:organizers') : place.teamName
  const label = inside ? `${place.projectName} › ${inside}` : place.projectName
  return plain(truncate(label, PLACE_MAX))
}

function sectionText(t: T, section: DigestSection, guildName: string): string {
  const lines = [t('digest:guild', { name: plain(truncate(guildName, PLACE_MAX)) })]
  if (section.tasks.length > 0) {
    lines.push(t('digest:tasksHead', { count: section.tasks.length }))
    for (const task of section.tasks.slice(0, DIGEST_TASKS)) {
      lines.push(
        t('digest:task', {
          title: plain(truncate(task.title, TITLE_MAX)),
          place: placeText(t, task.place),
          // 締め切りの無いタスクは何も添えない。「締め切りなし」と毎日並ぶと、読み飛ばされるため
          when: !task.deadline
            ? ''
            : task.overdue
              ? t('digest:taskOverdue')
              : t('digest:taskDue', { relative: discordTimestamp(task.deadline.dueAt, 'R') }),
        }),
      )
    }
    if (section.tasks.length > DIGEST_TASKS) {
      lines.push(t('digest:more', { count: section.tasks.length - DIGEST_TASKS }))
    }
  }
  if (section.deadlines.length > 0) {
    lines.push(t('digest:deadlinesHead'))
    for (const deadline of section.deadlines.slice(0, DIGEST_DEADLINES)) {
      const values = {
        title: plain(truncate(deadline.title, TITLE_MAX)),
        place: placeText(t, deadline.place),
        at: discordTimestamp(deadline.dueAt, 'f'),
        relative: discordTimestamp(deadline.dueAt, 'R'),
        submission:
          deadline.submitted === null
            ? ''
            : t(deadline.submitted ? 'digest:submitted' : 'digest:notSubmitted'),
      }
      lines.push(
        t(deadline.urgency === 'overdue' ? 'digest:deadlineOverdue' : 'digest:deadline', values),
      )
    }
    if (section.deadlines.length > DIGEST_DEADLINES) {
      lines.push(t('digest:more', { count: section.deadlines.length - DIGEST_DEADLINES }))
    }
  }
  return lines.join('\n')
}

export type DigestInput = {
  sections: readonly DigestSection[]
  guildName: (guildId: string) => string
  now: Date
  timeZone: string
  // Web のホームを開くボタン。Web を立てていなければ付けない
  webUrl?: string
  random?: Random
}

/** 毎日のまとめの DM。急ぎ（24時間以内か過ぎたもの）があればレモン色の帯にする */
export function buildDigestMessage(t: T, input: DigestInput): PublicMessage {
  const urgent = input.sections.some(
    (section) =>
      section.tasks.some((task) => task.overdue) ||
      section.deadlines.some((deadline) => deadline.urgency !== 'calm'),
  )
  const container = new ContainerBuilder()
    .setAccentColor(urgent ? sodaColors.lemon : sodaColors.soda)
    .addTextDisplayComponents((text) =>
      text.setContent(
        `${t('digest:title')}\n${greetingFor(t, hourIn(input.now, input.timeZone))}。${say(t, 'digest', input.random)}`,
      ),
    )
  for (const section of input.sections.slice(0, DIGEST_GUILDS)) {
    container
      .addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small))
      .addTextDisplayComponents((text) =>
        text.setContent(sectionText(t, section, input.guildName(section.guildId))),
      )
  }
  if (input.sections.length > DIGEST_GUILDS) {
    container.addTextDisplayComponents((text) =>
      text.setContent(t('digest:moreGuilds', { count: input.sections.length - DIGEST_GUILDS })),
    )
  }
  const buttons = [
    ...(input.webUrl
      ? [
          new ButtonBuilder()
            .setStyle(ButtonStyle.Link)
            .setURL(input.webUrl)
            .setLabel(t('digest:openWeb')),
        ]
      : []),
    new ButtonBuilder()
      .setCustomId(customIds.digestPanel)
      .setStyle(ButtonStyle.Secondary)
      .setLabel(t('digest:settings')),
    new ButtonBuilder()
      .setCustomId(customIds.digestOff)
      .setStyle(ButtonStyle.Secondary)
      .setLabel(t('digest:turnOff')),
  ]
  container.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().setComponents(buttons))
  // DM なのでメンションは飛ばさない
  return publicMessage([container])
}

export type DigestPanelInput = {
  enabled: boolean
  hour: number
  timeZone: string
  dmFailed: boolean
  now: Date
}

/** /soda 毎日のまとめ のパネル。オン・オフ、届く時刻、タイムゾーン */
export function buildDigestPanel(t: T, input: DigestPanelInput): PrivateMessage {
  const zone = timeZoneLabel(t, input.timeZone, input.now)
  const time = t('digest:hourOption', { hour: input.hour })
  const state = input.enabled ? t('digest:stateOn', { time, zone }) : t('digest:stateOff')
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents((text) =>
      text.setContent(
        [
          t('digest:panelTitle'),
          t('digest:panelLead'),
          state,
          ...(input.enabled && input.dmFailed ? [t('dmFailed')] : []),
        ].join('\n'),
      ),
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().setComponents(
        new ButtonBuilder()
          .setCustomId(customIds.digestToggle)
          .setStyle(input.enabled ? ButtonStyle.Secondary : ButtonStyle.Primary)
          .setLabel(input.enabled ? t('digest:turnOff') : t('digest:turnOn')),
      ),
    )
    .addActionRowComponents(
      new ActionRowBuilder<StringSelectMenuBuilder>().setComponents(
        new StringSelectMenuBuilder()
          .setCustomId(customIds.digestHour)
          .setPlaceholder(t('digest:hourPlaceholder'))
          .addOptions(
            Array.from({ length: 24 }, (_, hour) => ({
              label: t('digest:hourOption', { hour }),
              value: String(hour),
              default: hour === input.hour,
            })),
          ),
      ),
    )
  // 一覧に無い地域（環境変数で決めた既定など）がいまの値なら、それも並べて消えないようにする
  const zones: readonly string[] = TIME_ZONE_CHOICES.includes(input.timeZone as never)
    ? TIME_ZONE_CHOICES
    : [input.timeZone, ...TIME_ZONE_CHOICES]
  container.addActionRowComponents(
    new ActionRowBuilder<StringSelectMenuBuilder>().setComponents(
      new StringSelectMenuBuilder()
        .setCustomId(customIds.digestTimeZone)
        .setPlaceholder(t('digest:timeZonePlaceholder'))
        .addOptions(
          zones.map((value) => ({
            label: timeZoneLabel(t, value, input.now),
            value,
            default: value === input.timeZone,
          })),
        ),
    ),
  )
  return privateMessage(container)
}
