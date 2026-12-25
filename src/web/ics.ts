import ical, { ICalEventStatus } from 'ical-generator'
import type { Deadline, Project } from '../db/schema.ts'
import type { T } from '../i18n/index.ts'

// プロジェクトの締め切りを、Google / Apple / Outlook カレンダーで購読できる形（iCalendar）にする
// 書き出しは ical-generator に任せる（エスケープや折り返しの決まりが細かいため）

// カレンダーアプリに何分ごとに読み直してほしいか。多くのアプリはこれより長い間隔で読むので目安
const REFRESH_SECONDS = 60 * 60

export function buildProjectCalendar(
  t: T,
  project: Project,
  deadlines: readonly Deadline[],
  now: Date,
  boardUrl?: string,
): string {
  const calendar = ical({
    name: t('projects:ics.name', { name: project.name }),
    description: t('projects:ics.description'),
    ttl: REFRESH_SECONDS,
    prodId: { company: 'Soda-Supporter', product: 'soda', language: 'JA' },
  })
  for (const deadline of deadlines) {
    const done = deadline.status === 'done'
    calendar.createEvent({
      // ID を固定すると、締め切りを動かしたときにカレンダー側でも同じ予定として更新される
      id: `deadline-${deadline.id}@soda-supporter`,
      // 終わりの時刻を付けない。締め切りは「その時刻」であって、時間の幅を持たないため
      start: deadline.dueAt,
      stamp: now,
      summary: done ? t('projects:ics.done', { title: deadline.title }) : deadline.title,
      description: t('projects:ofProject', { name: project.name }),
      status: ICalEventStatus.CONFIRMED,
      ...(boardUrl ? { url: boardUrl } : {}),
    })
  }
  return calendar.toString()
}

/** 購読 URL。.ics で終えると、拡張子でカレンダーだと判断するアプリでも読める */
export function calendarUrl(baseUrl: string, token: string): string {
  return `${baseUrl}/ics/${token}.ics`
}
