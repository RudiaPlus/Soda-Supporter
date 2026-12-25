import { FEATURE_DEFAULT, FEATURE_KEYS, type FeatureKey, isFeatureKey } from '../config/features.ts'
import { fizzOf, urgencyOf } from '../core/deadlines.ts'
import {
  advanceTimer,
  type PomodoroAction,
  pomodoroActions,
  remainingMs,
} from '../core/pomodoro.ts'
import { type Overrides, resolveSwitch } from '../core/settings.ts'
import { stateOf } from '../db/pomodoros.ts'
import type { Deadline, FeatureSetting, Pomodoro, Project } from '../db/schema.ts'
import { supportedLocale } from '../i18n/locale.ts'
import { boardUrl } from '../ui/projects.ts'
import { isTimeZone } from '../utils/time.ts'
import type {
  ApiDeadline,
  ApiPomodoro,
  ApiProject,
  CategoryRow,
  ChannelRow,
  OverrideMap,
  PomodoroUpdate,
  PreferencesUpdate,
  SettingsResponse,
} from './api-types.ts'
import type { ChannelSummary, MemberPermissions } from './directory.ts'

// DB と Discord の情報から、API が返す形を組み立てる。通信をしない純粋な関数にしてテストしやすくする

function overridesFor(rows: readonly FeatureSetting[], scopeId: string): OverrideMap {
  const map: OverrideMap = {}
  for (const row of rows) {
    if (row.scopeId === scopeId && isFeatureKey(row.feature)) map[row.feature] = row.enabled
  }
  return map
}

const byPosition = (a: ChannelSummary, b: ChannelSummary) => a.position - b.position

export function buildSettingsView(
  guildId: string,
  channels: readonly ChannelSummary[],
  rows: readonly FeatureSetting[],
  permissions: MemberPermissions,
  timeZone: string,
): SettingsResponse {
  const guildOverrides = overridesFor(rows, guildId)

  const channelRow = (channel: ChannelSummary): ChannelRow => {
    const own = overridesFor(rows, channel.id)
    const category = channel.parentId ? overridesFor(rows, channel.parentId) : {}
    const effective = Object.fromEntries(
      FEATURE_KEYS.map((key) => {
        const layers: Overrides = {
          channel: own[key],
          category: category[key],
          guild: guildOverrides[key],
        }
        return [key, resolveSwitch(layers, FEATURE_DEFAULT)]
      }),
    ) as ChannelRow['effective']
    return {
      id: channel.id,
      name: channel.name,
      canEdit: permissions.manageChannel(channel.id),
      overrides: own,
      effective,
    }
  }

  const texts = channels.filter((channel) => channel.kind === 'text').sort(byPosition)
  const categoryIds = new Set(
    channels.filter((channel) => channel.kind === 'category').map((channel) => channel.id),
  )
  const categories: CategoryRow[] = channels
    .filter((channel) => channel.kind === 'category')
    .sort(byPosition)
    .map((category) => ({
      id: category.id,
      name: category.name,
      canEdit: permissions.manageChannel(category.id),
      overrides: overridesFor(rows, category.id),
      channels: texts.filter((channel) => channel.parentId === category.id).map(channelRow),
    }))

  return {
    canConfigure:
      permissions.manageGuild || channels.some((channel) => permissions.manageChannel(channel.id)),
    // 機能の名前と説明は、画面がその人の言語で翻訳ファイルから作る
    features: FEATURE_KEYS.map((key) => ({ key })),
    timeZone: { current: timeZone, canEdit: permissions.manageGuild },
    guild: { canEdit: permissions.manageGuild, overrides: guildOverrides },
    channels: texts
      .filter((channel) => !channel.parentId || !categoryIds.has(channel.parentId))
      .map(channelRow),
    categories,
  }
}

/** 見ている人。変えられるかどうかを画面に伝えるのに使う */
export type Viewer = {
  userId: string
  manageGuild: boolean
  // チャンネルの要点を見られるか。無ければ見られない扱い
  canView?: (channelId: string) => boolean
}

/** プロジェクトを終える・消す・名前を変えられるのは、作った人とサーバーの管理者（Discord と同じ） */
export function canManageProject(viewer: Viewer, project: Pick<Project, 'createdBy'>): boolean {
  return viewer.manageGuild || viewer.userId === project.createdBy
}

function deadlineView(deadline: Deadline, now: Date, canEdit: boolean): ApiDeadline {
  const done = deadline.status === 'done'
  const fizz = done ? null : fizzOf(deadline.createdAt, deadline.dueAt, now)
  return {
    id: deadline.id,
    title: deadline.title,
    description: deadline.description,
    dueAt: deadline.dueAt.toISOString(),
    status: done ? 'done' : 'open',
    closedAt: deadline.closedAt?.toISOString() ?? null,
    urgency: done ? 'done' : urgencyOf(deadline.dueAt, now),
    bubbles: fizz?.bubbles ?? 0,
    percent: fizz?.percent ?? 0,
    canEdit,
  }
}

export function buildProjectView(
  project: Project,
  // 取り消したものも含めた全部（一覧では取り消したものを外す）
  deadlines: readonly Deadline[],
  channelName: string | null,
  now: Date,
  viewer: Viewer,
  isEvent: boolean,
  keyPoints: ApiProject['keyPoints'] = null,
): ApiProject {
  const manage = canManageProject(viewer, project)
  return {
    id: project.id,
    name: project.name,
    status: project.status,
    isEvent,
    canManage: manage,
    visibility: project.visibility,
    channelId: project.channelId,
    channelName,
    boardUrl: boardUrl(project) ?? null,
    hasCalendar: project.icsToken !== null,
    keyPoints,
    deadlines: deadlines
      .filter((deadline) => deadline.status !== 'cancelled')
      .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
      .map((deadline) =>
        deadlineView(
          deadline,
          now,
          // 締め切りを変える・取り消すのは、その締め切りを足した人・プロジェクトを作った人・管理者（Discord と同じ）
          project.status === 'active' && (manage || deadline.createdBy === viewer.userId),
        ),
      ),
  }
}

export type { FeatureKey }

export function buildPomodoroView(row: Pomodoro, now: Date): ApiPomodoro {
  // 区切りを過ぎたまま見回り（15秒ごと）を待っている間も、画面では今の区切りを出す
  const state = advanceTimer(stateOf(row), now)
  return {
    workMinutes: state.workMinutes,
    breakMinutes: state.breakMinutes,
    phase: state.phase,
    round: state.round,
    status: state.status,
    remainingMs: remainingMs(state, now),
    dmFailed: row.dmFailed,
  }
}

/** 画面から来た操作を確かめる。長さの範囲は core の clampLengths で直すので、ここでは数かどうかだけ見る */
export function parsePomodoroUpdate(value: unknown): PomodoroUpdate | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const body = value as Record<string, unknown>
  if (
    typeof body.action !== 'string' ||
    !(pomodoroActions as readonly string[]).includes(body.action)
  )
    return undefined
  const minutes = (key: string) => {
    const raw = body[key]
    return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined
  }
  return {
    action: body.action as PomodoroAction,
    workMinutes: minutes('workMinutes'),
    breakMinutes: minutes('breakMinutes'),
    ...(typeof body.locale === 'string' && supportedLocale(body.locale)
      ? { locale: supportedLocale(body.locale) }
      : {}),
  }
}

export function parsePreferencesUpdate(value: unknown): PreferencesUpdate | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { timeZone } = value as Record<string, unknown>
  return typeof timeZone === 'string' && isTimeZone(timeZone) ? { timeZone } : undefined
}
