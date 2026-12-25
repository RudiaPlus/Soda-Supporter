import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  TextDisplayBuilder,
} from 'discord.js'
import { sodaColors } from '../config/theme.ts'
import type { DeadlineChange, ProjectChange, TaskChange } from '../core/change-notices.ts'
import type { Project } from '../db/schema.ts'
import type { T } from '../i18n/index.ts'
import { discordTimestamp } from '../utils/time.ts'
import { type PublicMessage, plain, publicMessage, truncate } from './message.ts'
import { boardUrl } from './projects.ts'

// 変更のお知らせ（docs/features/change-notices.md）

export type ChangeSummary = {
  // プロジェクトかチームの名前
  name: string
  project: Project
  projectChanges: readonly ProjectChange[]
  deadlines: readonly { title: string; dueAt: Date; change: DeadlineChange }[]
  // by は割り当てた・取り消した人
  tasks: readonly { title: string; change: TaskChange; by: string }[]
  submissions: readonly { deadline: string; submittedBy: string; again: boolean }[]
  // 提出を確認する人
  leaders: readonly string[]
  // 変えた人。重なりは除いておく。提出は行に名前が出るので含めない
  changedBy: readonly string[]
  // そのプロジェクト（チーム）のタスクを開く URL。Web を使わない運用では無い
  webUrl: string | undefined
}

// 1つのメッセージは4000文字まで（docs/constraints.md）。見出しと人の名前の分を残して、行に使う長さを決める
const LINES_LENGTH = 3000
const TITLE_LENGTH = 50
const LINES = 15
const PEOPLE = 5

const mention = (userId: string) => `<@${userId}>`
const people = (t: T, ids: readonly string[]) =>
  ids.slice(0, PEOPLE).map(mention).join(t('separator'))
const short = (text: string) => plain(truncate(text, TITLE_LENGTH))

function deadlineLine(t: T, { title, dueAt, change }: ChangeSummary['deadlines'][number]) {
  const name = short(title)
  const when = t('projects:when', {
    at: discordTimestamp(dueAt, 'f'),
    relative: discordTimestamp(dueAt, 'R'),
  })
  switch (change.kind) {
    case 'added':
      return t('changes:deadline.added', { title: name, when })
    case 'moved':
      return t('changes:deadline.moved', {
        title: name,
        from: discordTimestamp(new Date(change.from), 'f'),
        when,
      })
    case 'renamed':
      return t('changes:deadline.renamed', { title: name, from: short(change.from) })
    default:
      return t(`changes:deadline.${change.kind}`, { title: name })
  }
}

function taskLine(t: T, { title, change }: ChangeSummary['tasks'][number]) {
  const name = short(title)
  if (change.kind !== 'assigned') {
    return t(`changes:task.${change.kind}`, { title: name, from: change.from })
  }
  return change.from === null
    ? t('changes:task.assigned', { title: name, to: change.to })
    : t('changes:task.reassigned', { title: name, from: change.from, to: change.to })
}

/**
 * まとめた変更。知らせることが無ければ undefined
 * メンションは、次に手を動かす人（新しく担当になった人と、提出を確認するリーダー）だけにする
 */
export function buildChangeNotice(t: T, summary: ChangeSummary): PublicMessage | undefined {
  const { project, submissions, webUrl } = summary
  let room = LINES_LENGTH
  const section = (heading: string, lines: readonly string[]) => {
    if (lines.length === 0) return []
    const shown: string[] = []
    for (const line of lines) {
      if (shown.length === LINES || line.length > room) break
      room -= line.length
      shown.push(line)
    }
    const rest = lines.length - shown.length
    return [[heading, ...shown, ...(rest > 0 ? [t('changes:more', { count: rest })] : [])]]
  }

  const projectLines = summary.projectChanges.map((change) =>
    change.kind === 'renamed'
      ? t('changes:projectRenamed', { from: plain(change.from), name: plain(project.name) })
      : t(`changes:${change.kind}`),
  )
  // 出した本人がリーダーなら、その人には頼まない。ほかにリーダーがいなければ、頼む行ごと出さない
  const reviewers = summary.leaders.filter((id) =>
    submissions.some((submission) => submission.submittedBy !== id),
  )
  const blocks = [
    ...(projectLines.length > 0 ? [projectLines] : []),
    ...section(
      t('changes:deadlines'),
      summary.deadlines.map((row) => deadlineLine(t, row)),
    ),
    ...section(
      t('changes:tasks'),
      summary.tasks.map((row) => taskLine(t, row)),
    ),
    ...section(
      t('changes:submissions'),
      submissions.map((row) =>
        t(row.again ? 'changes:submission.resubmitted' : 'changes:submission.submitted', {
          title: short(row.deadline),
          userId: row.submittedBy,
        }),
      ),
    ),
    ...(reviewers.length > 0
      ? [[t('changes:submission.review', { leaders: people(t, reviewers) })]]
      : []),
  ]
  if (blocks.length === 0) return undefined

  const container = new ContainerBuilder().setAccentColor(sodaColors.soda)
  const heading = t('changes:heading', { name: plain(summary.name) })
  const texts = [
    heading,
    ...blocks.map((lines) => lines.join('\n')),
    ...(summary.changedBy.length > 0
      ? [t('changes:changedBy', { users: people(t, summary.changedBy) })]
      : []),
  ]
  for (const content of texts) {
    container.addTextDisplayComponents((text) => text.setContent(content))
  }

  // 開いた先で続きができるものだけを出す。担当と提出は Web、締め切りはボード
  const board =
    projectLines.length > 0 || summary.deadlines.length > 0 ? boardUrl(project) : undefined
  const web = summary.tasks.length > 0 || submissions.length > 0 ? webUrl : undefined
  const links = [
    ...(board ? [{ url: board, label: t('projects:openBoard') }] : []),
    ...(web ? [{ url: web, label: t('changes:openWeb') }] : []),
  ]
  if (links.length > 0) {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        links.map(({ url, label }) =>
          new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(label),
        ),
      ),
    )
  }

  const assignees = summary.tasks.flatMap(({ change, by }) =>
    change.kind === 'assigned' && change.to !== by ? [change.to] : [],
  )
  // 「ほか○件」に隠れた人には飛ばさない。呼ばれた理由が本文に無いと分からないため
  const body = texts.join('\n')
  const mentions = [...new Set([...assignees, ...reviewers])].filter((id) =>
    body.includes(mention(id)),
  )
  return publicMessage([container], mentions)
}

const line = (content: string) => publicMessage([new TextDisplayBuilder().setContent(content)])

/** 前のチャンネルに出す、ボードとお知らせの行き先 */
export function buildBoardMoved(t: T, project: Pick<Project, 'name' | 'channelId'>) {
  return line(t('changes:boardMoved', { name: plain(project.name), channelId: project.channelId }))
}

export function buildProjectDeleted(t: T, name: string, by: string) {
  return line(
    [
      t('changes:deleted', { name: plain(name) }),
      t('changes:changedBy', { users: mention(by) }),
    ].join('\n'),
  )
}
