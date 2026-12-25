import type { PilotPeriod, PilotReport } from '../src/db/pilot-report.ts'

// 利用状況の集計を Markdown の表にする。Issue やメモにそのまま貼れる形
// 件数と割合だけを出す。内容や名前は集計の段階で持っていない

const percent = (part: number, whole: number) =>
  whole === 0 ? '—' : `${Math.round((part / whole) * 100)}%`

const day = (date: Date) => date.toISOString().slice(0, 10)

export function formatPilotReport(period: PilotPeriod, report: PilotReport): string {
  const r = report
  const rows: [string, string, string][] = [
    ['メンバー（プロジェクトのメンバー・イベントの参加者）', `${r.members}`, ''],
    [
      'リマインダー（作った・届いた・完了）',
      `${r.reminders.created} / ${r.reminders.delivered} / ${r.reminders.done}`,
      `完了 ${percent(r.reminders.done, r.reminders.delivered)}（届いたうち）`,
    ],
    [
      'あとで返信（作った・届いた・完了）',
      `${r.laterReplies.created} / ${r.laterReplies.delivered} / ${r.laterReplies.done}`,
      `完了 ${percent(r.laterReplies.done, r.laterReplies.delivered)}（届いたうち）`,
    ],
    ['要点', `${r.keyPoints}`, ''],
    ['締め切り（期間中が期限）', `${r.deadlines.due}`, ''],
    ['└ 期限内に完了', `${r.deadlines.onTime}`, percent(r.deadlines.onTime, r.deadlines.due)],
    ['└ 期限後に完了', `${r.deadlines.late}`, percent(r.deadlines.late, r.deadlines.due)],
    ['└ 期限切れのまま', `${r.deadlines.overdue}`, percent(r.deadlines.overdue, r.deadlines.due)],
    ['└ まだ期限前', `${r.deadlines.open}`, ''],
    [
      'タスク（作った・完了・担当あり）',
      `${r.tasks.created} / ${r.tasks.done} / ${r.tasks.assigned}`,
      `完了 ${percent(r.tasks.done, r.tasks.created)}・担当あり ${percent(r.tasks.assigned, r.tasks.created)}`,
    ],
    ['提出', `${r.submissions}`, ''],
    [
      'ヘルプの依頼（作った・解決済み）',
      `${r.helpRequests.created} / ${r.helpRequests.resolved}`,
      `解決済み ${percent(r.helpRequests.resolved, r.helpRequests.created)}`,
    ],
    ['予定合わせ', `${r.polls}`, ''],
    [
      '作られたもの（前半・後半）',
      `${r.activity.firstHalf} / ${r.activity.secondHalf}`,
      `後半 ${percent(r.activity.secondHalf, r.activity.firstHalf + r.activity.secondHalf)}`,
    ],
    ['Web にログインした人', `${r.webUsers}`, percent(r.webUsers, r.members)],
    ['毎日のまとめをオンにしている人', `${r.digestEnabled}`, percent(r.digestEnabled, r.members)],
    ['ポモドーロを使った人', `${r.pomodoroUsers}`, percent(r.pomodoroUsers, r.members)],
  ]
  return [
    `### 利用状況の集計（${day(period.from)} 〜 ${day(period.to)}）`,
    '',
    '| 項目 | 件数 | 割合 |',
    '| --- | --- | --- |',
    ...rows.map(([name, count, ratio]) => `| ${name} | ${count} | ${ratio} |`),
    '',
    '- 「作られたもの」はリマインダー・あとで返信・要点・タスク・提出・ヘルプの依頼・予定合わせの合計',
    '- Web のログインの記録は7日で消えるので、走らせた日から7日以内にログインした人だけを数える（少なめに出る）',
    '- 毎日のまとめとポモドーロはサーバーに結び付かない記録なので、このサーバーのメンバーのうちで数える。ポモドーロは最後に操作したのが期間中の人',
  ].join('\n')
}
