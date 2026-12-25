import { isDigestHour } from '../core/digest.ts'
import { type MemberSummary, nextDeadlineOf, type SummaryPlace } from '../core/member-summary.ts'
import type { Reminder } from '../db/schema.ts'
import { isTimeZone } from '../utils/time.ts'
import type { ApiHomePlace, ApiReminder, DigestUpdate, HomeResponse } from './api-types.ts'

// ホームの API の形にする。日時は ISO の文字列に

const placeView = (place: SummaryPlace): ApiHomePlace => ({
  projectId: place.projectId,
  projectName: place.projectName,
  isEvent: place.isEvent,
  teamId: place.teamId,
  teamName: place.teamName,
  leader: place.leader,
  organizer: place.organizer,
})

export function buildHomeView(summary: MemberSummary): HomeResponse {
  return {
    tasks: summary.tasks.map((task) => ({
      id: task.id,
      version: task.version,
      title: task.title,
      place: placeView(task.place),
      deadline: task.deadline
        ? {
            id: task.deadline.id,
            title: task.deadline.title,
            dueAt: task.deadline.dueAt.toISOString(),
          }
        : null,
      overdue: task.overdue,
    })),
    deadlines: summary.deadlines.map((deadline) => ({
      id: deadline.id,
      title: deadline.title,
      dueAt: deadline.dueAt.toISOString(),
      place: placeView(deadline.place),
      urgency: deadline.urgency,
      bubbles: deadline.fizz.bubbles,
      percent: deadline.fizz.percent,
      submitted: deadline.submitted,
      review: deadline.review,
    })),
    nextDeadlineId: nextDeadlineOf(summary)?.id ?? null,
    places: summary.places.map(placeView),
    reviews: summary.reviews.map((review) => ({
      deadlineId: review.deadline.id,
      title: review.deadline.title,
      place: placeView(review.place),
      submittedAt: review.submittedAt.toISOString(),
    })),
  }
}

export function buildReminderView(reminder: Reminder): ApiReminder | undefined {
  // 時刻の無いもの（あとで返信の下書き）はホームに出さない
  if (!reminder.dueAt) return undefined
  return {
    id: reminder.id,
    kind: reminder.kind,
    content: reminder.content,
    dueAt: reminder.dueAt.toISOString(),
    delivered: reminder.status === 'sent',
    sourceUrl: reminder.sourceUrl,
  }
}

export function parseDigestUpdate(body: unknown): DigestUpdate | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  const { enabled, hour, timeZone } = body as Record<string, unknown>
  if (typeof enabled !== 'boolean' || !isDigestHour(hour)) return undefined
  if (typeof timeZone !== 'string' || !isTimeZone(timeZone)) return undefined
  return { enabled, hour, timeZone }
}
