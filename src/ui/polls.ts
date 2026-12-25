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
import {
  CANDIDATE_LABEL_MAX,
  CANDIDATES_MAX,
  leaders,
  respondents,
  type Tally,
  tally,
} from '../core/polls.ts'
import { POLL_TITLE_MAX, type PollView } from '../db/polls.ts'
import type { PollCandidate } from '../db/schema.ts'
import { formatDateTime } from '../i18n/format.ts'
import type { T } from '../i18n/index.ts'
import { discordTimestamp } from '../utils/time.ts'
import { customIds, fieldIds } from './custom-ids.ts'
import {
  type PrivateMessage,
  type PublicMessage,
  plain,
  privateMessage,
  publicMessage,
  truncate,
} from './message.ts'

// 予定合わせ：候補の日時ごとに ○（参加できる）と △（調整すれば行ける）を集める
// ○△ にしたのは、日本のチームで広く使われている日程調整の書き方に合わせるため

// 1つの候補に名前を並べる人数。候補が多いときは減らして、メッセージの文字数上限（4000字）に収める
const NAMES_SHOWN = { few: 8, many: 4 } as const
const MANY_CANDIDATES = 5
// 本文に出す候補の文字数。セレクトメニューでは全文を見せる
const LABEL_SHOWN = 60

// 開始の何分前にお知らせするか
export const POLL_REMIND_BEFORE_MINUTES = 30

/** 本文での候補の見せ方。時刻まで分かっていれば、見る人それぞれのタイムゾーンで表示する */
function candidateText(candidate: PollCandidate): string {
  return candidate.startsAt
    ? discordTimestamp(candidate.startsAt, 'f')
    : plain(truncate(candidate.label, LABEL_SHOWN))
}

/** セレクトメニューでの見せ方。メニューの中ではタイムスタンプ記法が使えないので、文字で書く */
export function candidateOption(t: T, candidate: PollCandidate, timeZone: string): string {
  return truncate(
    candidate.startsAt ? formatDateTime(t, candidate.startsAt, timeZone) : candidate.label,
    100,
  )
}

function names(t: T, userIds: string[], limit: number): string {
  const shown = userIds.slice(0, limit).map((id) => `<@${id}>`)
  const more = userIds.length > limit ? t('polls:moreNames', { count: userIds.length - limit }) : ''
  return shown.join(' ') + more
}

function candidateBlock(
  t: T,
  candidate: PollCandidate,
  counts: Tally,
  leading: boolean,
  nameLimit: number,
): string {
  const head = t('polls:candidateHead', {
    star: leading ? t('polls:star') : '',
    candidate: candidateText(candidate),
    yes: counts.yes.length,
    maybe: counts.maybe.length,
  })
  const who = [
    ...(counts.yes.length > 0
      ? [t('polls:yesNames', { names: names(t, counts.yes, nameLimit) })]
      : []),
    ...(counts.maybe.length > 0
      ? [t('polls:maybeNames', { names: names(t, counts.maybe, nameLimit) })]
      : []),
  ]
  return who.length > 0 ? `${head}\n-# ${who.join(t('polls:whoSeparator'))}` : head
}

function answerMenu(
  t: T,
  view: PollView,
  kind: 'yes' | 'maybe',
  timeZone: string,
): ActionRowBuilder<StringSelectMenuBuilder> {
  const { poll, candidates } = view
  return new ActionRowBuilder<StringSelectMenuBuilder>().setComponents(
    new StringSelectMenuBuilder()
      .setCustomId(kind === 'yes' ? customIds.pollYes(poll.id) : customIds.pollMaybe(poll.id))
      .setPlaceholder(kind === 'yes' ? t('polls:yesPlaceholder') : t('polls:maybePlaceholder'))
      // 0個にして閉じると、その種類の答えを全部外せる
      .setMinValues(0)
      .setMaxValues(candidates.length)
      .addOptions(
        candidates.map((candidate) => ({
          label: candidateOption(t, candidate, timeZone),
          value: String(candidate.id),
        })),
      ),
  )
}

/** 決まった候補（同点なら複数）。誰も ○ を付けていなければ空 */
export function winners(view: PollView): PollCandidate[] {
  const ids = leaders(
    tally(
      view.candidates.map((candidate) => candidate.id),
      view.answers,
    ),
  )
  return view.candidates.filter((candidate) => ids.includes(candidate.id))
}

/**
 * 予定合わせのメッセージ。答えるたびに同じメッセージを描き直す
 * いちばん集まっている候補に ★ を付けて、比べなくても今の様子が分かるようにする
 */
export function buildPollMessage(t: T, view: PollView, timeZone: string): PublicMessage {
  const { poll, candidates, answers } = view
  const closed = poll.status === 'closed'
  const tallies = tally(
    candidates.map((candidate) => candidate.id),
    answers,
  )
  const leading = new Set(leaders(tallies))
  const nameLimit = candidates.length > MANY_CANDIDATES ? NAMES_SHOWN.many : NAMES_SHOWN.few

  const container = new ContainerBuilder().addTextDisplayComponents(
    (text) =>
      text.setContent(
        t(closed ? 'polls:titleClosed' : 'polls:title', { title: plain(poll.title) }),
      ),
    (text) =>
      text.setContent(
        t(closed ? 'polls:byline' : 'polls:bylineOpen', {
          userId: poll.createdBy,
          count: respondents(answers),
        }),
      ),
  )
  if (!closed) container.setAccentColor(sodaColors.soda)

  container.addTextDisplayComponents((text) =>
    text.setContent(
      candidates
        .map((candidate, index) =>
          candidateBlock(
            t,
            candidate,
            tallies[index] ?? { candidateId: candidate.id, yes: [], maybe: [] },
            leading.has(candidate.id),
            nameLimit,
          ),
        )
        .join('\n'),
    ),
  )

  if (closed) {
    const decided = winners(view)
    const result =
      decided.length === 0
        ? t('polls:noYes')
        : decided.length === 1
          ? t('polls:decided', { candidate: candidateText(decided[0] as PollCandidate) })
          : t('polls:tied', { count: decided.length })
    container
      .addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small))
      .addTextDisplayComponents((text) => text.setContent(result))
    return publicMessage([container])
  }

  container
    .addActionRowComponents(
      answerMenu(t, view, 'yes', timeZone),
      answerMenu(t, view, 'maybe', timeZone),
    )
    .addTextDisplayComponents((text) => text.setContent(t('polls:closeNote')))
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().setComponents(
        new ButtonBuilder()
          .setCustomId(customIds.pollClear(poll.id))
          .setStyle(ButtonStyle.Secondary)
          .setLabel(t('polls:clear')),
        new ButtonBuilder()
          .setCustomId(customIds.pollClose(poll.id))
          .setStyle(ButtonStyle.Secondary)
          .setLabel(t('polls:close')),
      ),
    )
  return publicMessage([container])
}

/** /予定合わせ で開くモーダル */
export function buildPollModal(t: T): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(customIds.pollCreate)
    .setTitle(t('polls:modalTitle'))
    .addLabelComponents(
      (label) =>
        label
          .setLabel(t('polls:modalTitleLabel'))
          .setTextInputComponent((input) =>
            input
              .setCustomId(fieldIds.title)
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
              .setMaxLength(POLL_TITLE_MAX)
              .setPlaceholder(t('polls:modalTitlePlaceholder')),
          ),
      (label) =>
        label
          .setLabel(t('polls:modalCandidates'))
          .setDescription(t('polls:modalCandidatesDescription', { max: CANDIDATES_MAX }))
          .setTextInputComponent((input) =>
            input
              .setCustomId(fieldIds.candidates)
              .setStyle(TextInputStyle.Paragraph)
              .setRequired(true)
              .setMaxLength(CANDIDATES_MAX * (CANDIDATE_LABEL_MAX + 1))
              .setPlaceholder(t('polls:modalCandidatesPlaceholder')),
          ),
    )
}

/** 締め切った人への案内。決まった日時の前にお知らせを設定できるようにする */
export function buildPollClosedNotice(t: T, view: PollView, now: Date): PrivateMessage {
  const decided = winners(view)
  const [only] = decided
  const container = new ContainerBuilder()
    .setAccentColor(sodaColors.soda)
    .addTextDisplayComponents((text) =>
      text.setContent(
        !only
          ? t('polls:closedNoYes')
          : decided.length === 1
            ? t('polls:closedDecided', { candidate: candidateText(only) })
            : t('polls:closedTied'),
      ),
    )
  if (decided.length === 1 && only?.startsAt && only.startsAt.getTime() > now.getTime()) {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().setComponents(
        new ButtonBuilder()
          .setCustomId(customIds.pollRemind(view.poll.id, only.id))
          .setStyle(ButtonStyle.Primary)
          .setLabel(t('polls:remindBefore', { minutes: POLL_REMIND_BEFORE_MINUTES })),
      ),
    )
  }
  return privateMessage(container)
}
