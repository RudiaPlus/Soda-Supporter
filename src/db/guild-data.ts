import { eq, inArray, sql } from 'drizzle-orm'
import type { Database } from './client.ts'
import { forgetEventUser } from './events.ts'
import { writeTransaction } from './exclusive.ts'
import { getGuildPreferences } from './preferences.ts'
import {
  changeNotices,
  deadlineAlerts,
  deadlines,
  eventParticipants,
  events,
  featureSettings,
  guildPreferences,
  helpRequests,
  keyPointBoards,
  keyPoints,
  memberDigests,
  pollAnswers,
  pollCandidates,
  polls,
  pomodoros,
  projectFavorites,
  projects,
  reminders,
  teamMembers,
  teams,
  webSessions,
} from './schema.ts'
import { deleteProjectWork, forgetTaskUser } from './tasks.ts'

// データを消す処理を1か所に集める（docs/privacy.md）
// - Bot が外されて、しばらく戻らなかったサーバーのデータ
// - 本人が「自分のデータを消す」を選んだときの、その人だけのデータ
// 新しい表を足したら、ここにも足す。guild_id を持つ表が漏れていないかはテストで確かめる

/** サーバーのデータを消す表（guild_id を持つもの）。子の表は親と一緒に消す */
export const GUILD_SCOPED_TABLES = [
  'reminders',
  'key_points',
  'projects',
  'polls',
  'feature_settings',
  'guild_preferences',
  'events',
  'tasks',
  'help_requests',
  'change_notices',
] as const

/** そのサーバーで作ったものか、変えた設定があるか */
export async function hasGuildData(db: Database, guildId: string): Promise<boolean> {
  const prefs = await getGuildPreferences(db, guildId)
  if (prefs?.locale || prefs?.timeZone) return true
  for (const table of GUILD_SCOPED_TABLES) {
    // 抜けた記録だけでも行ができる。これを数えると、一度断ったサーバーを二度目に断れない
    if (table === 'guild_preferences') continue
    const rows = await db.all(
      sql`select 1 from ${sql.identifier(table)} where guild_id = ${guildId} limit 1`,
    )
    if (rows.length > 0) return true
  }
  return false
}

/** そのサーバーのデータをすべて消す。外部キーの設定に頼らず、子の表から順に消す */
export async function purgeGuildData(db: Database, guildId: string): Promise<void> {
  await writeTransaction(db, async (tx) => {
    const projectIds = (
      await tx.select({ id: projects.id }).from(projects).where(eq(projects.guildId, guildId))
    ).map((row) => row.id)
    if (projectIds.length > 0) {
      // タスク・提出・メンバーは締め切りとチームを指すので先に消す
      await deleteProjectWork(tx, projectIds)
      const deadlineIds = (
        await tx
          .select({ id: deadlines.id })
          .from(deadlines)
          .where(inArray(deadlines.projectId, projectIds))
      ).map((row) => row.id)
      if (deadlineIds.length > 0) {
        await tx.delete(deadlineAlerts).where(inArray(deadlineAlerts.deadlineId, deadlineIds))
      }
      await tx.delete(deadlines).where(inArray(deadlines.projectId, projectIds))
      // イベントの参加者・チーム。Discord に作ったロールとチャンネルは、Bot が外されているので触れない
      await tx.delete(teamMembers).where(inArray(teamMembers.projectId, projectIds))
      await tx.delete(teams).where(inArray(teams.projectId, projectIds))
      await tx.delete(eventParticipants).where(inArray(eventParticipants.projectId, projectIds))
      await tx.delete(events).where(eq(events.guildId, guildId))
      await tx.delete(projects).where(eq(projects.guildId, guildId))
    }

    const pollIds = (
      await tx.select({ id: polls.id }).from(polls).where(eq(polls.guildId, guildId))
    ).map((row) => row.id)
    if (pollIds.length > 0) {
      await tx.delete(pollAnswers).where(inArray(pollAnswers.pollId, pollIds))
      await tx.delete(pollCandidates).where(inArray(pollCandidates.pollId, pollIds))
      await tx.delete(polls).where(eq(polls.guildId, guildId))
    }

    // 要点ボードはチャンネルだけを持つので、そのサーバーの要点があったチャンネルから探す
    const channelIds = [
      ...new Set(
        (
          await tx
            .select({ channelId: keyPoints.channelId })
            .from(keyPoints)
            .where(eq(keyPoints.guildId, guildId))
        ).map((row) => row.channelId),
      ),
    ]
    if (channelIds.length > 0) {
      await tx.delete(keyPointBoards).where(inArray(keyPointBoards.channelId, channelIds))
    }
    await tx.delete(keyPoints).where(eq(keyPoints.guildId, guildId))
    await tx.delete(reminders).where(eq(reminders.guildId, guildId))
    await tx.delete(featureSettings).where(eq(featureSettings.guildId, guildId))
    await tx.delete(guildPreferences).where(eq(guildPreferences.guildId, guildId))
  })
}

export type DeletedUserData = {
  reminders: number
  pollAnswers: number
  pomodoro: boolean
  digest: boolean
  sessions: number
  events: number
  projects: number
  favorites: number
  helpRequests: number
}

/**
 * 本人だけのデータを消す
 * チームで共有しているもの（要点・プロジェクト・締め切り・予定合わせ）は残す。消すとチームの記録が欠けるため
 */
export async function deleteUserData(db: Database, userId: string): Promise<DeletedUserData> {
  const deleted = await writeTransaction(db, async (tx) => {
    const removedReminders = await tx
      .delete(reminders)
      .where(eq(reminders.userId, userId))
      .returning({ id: reminders.id })
    const removedAnswers = await tx
      .delete(pollAnswers)
      .where(eq(pollAnswers.userId, userId))
      .returning({ id: pollAnswers.candidateId })
    const removedPomodoro = await tx
      .delete(pomodoros)
      .where(eq(pomodoros.userId, userId))
      .returning({ id: pomodoros.userId })
    const removedDigest = await tx
      .delete(memberDigests)
      .where(eq(memberDigests.userId, userId))
      .returning({ id: memberDigests.userId })
    const removedSessions = await tx
      .delete(webSessions)
      .where(eq(webSessions.userId, userId))
      .returning({ id: webSessions.id })
    const removedFavorites = await tx
      .delete(projectFavorites)
      .where(eq(projectFavorites.userId, userId))
      .returning({ id: projectFavorites.projectId })
    // タスクと違い、本人が困っていることを自分の言葉で書いたものなので、チームの記録としては残さない
    const removedHelp = await tx
      .delete(helpRequests)
      .where(eq(helpRequests.createdBy, userId))
      .returning({ id: helpRequests.id })
    // 送る前のお知らせ。変えた内容はボードと Web に出ているので、送らなくても失われない
    await tx.delete(changeNotices).where(eq(changeNotices.changedBy, userId))
    return {
      reminders: removedReminders.length,
      pollAnswers: removedAnswers.length,
      pomodoro: removedPomodoro.length > 0,
      digest: removedDigest.length > 0,
      sessions: removedSessions.length,
      favorites: removedFavorites.length,
      helpRequests: removedHelp.length,
    }
  })
  // イベントの参加とチームは別に外す。チームのロールは見回りが外し、外し終えたら行も消える
  // ふつうのプロジェクトのメンバーからも外し、担当していたタスクは未割り当てに戻す。作ったタスクは残す
  const now = new Date()
  return {
    ...deleted,
    events: await forgetEventUser(db, userId),
    projects: await forgetTaskUser(db, userId, now),
  }
}
