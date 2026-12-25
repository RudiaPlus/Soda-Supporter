// カレンダー購読 URL から、各カレンダーアプリへの入口を作る
// Discord の案内と Web の画面の両方で使う。ブラウザでも動くよう Node の機能は使わない

export type CalendarLinks = {
  // そのまま貼り付ける URL（https://… / http://…）
  url: string
  // カレンダーアプリ（Apple カレンダー、Outlook のデスクトップ版など）に直接渡す URL
  webcal: string
  // Google カレンダーの「URL で追加」をこの URL 入りで開く
  google: string
  // 手元の PC や家の中からしか開けない URL か。Google などクラウドのカレンダーは読みに来られない
  local: boolean
}

const PRIVATE_V4 = [/^127\./, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./]

export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '::1' ||
    PRIVATE_V4.some((pattern) => pattern.test(host))
  )
}

export function calendarLinks(url: string): CalendarLinks {
  const parsed = new URL(url)
  const webcal = `webcal://${parsed.host}${parsed.pathname}${parsed.search}`
  return {
    url,
    webcal,
    google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`,
    local: isLocalHost(parsed.hostname),
  }
}
