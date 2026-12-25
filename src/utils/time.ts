// 利用者は日本が中心なので既定は Asia/Tokyo。サーバーごとの設定と、環境変数 SODA_DEFAULT_TIME_ZONE で変えられる
export const DEFAULT_TIME_ZONE = 'Asia/Tokyo'

/** Intl が知っているタイムゾーンの名前か。打ち間違いを保存しないため */
export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

/**
 * 指定タイムゾーンでの「時」（0〜23）を返す
 * Bot を動かすマシンのタイムゾーンに左右されないよう、Intl で明示的に変換する
 */
export function hourIn(date: Date, timeZone: string = DEFAULT_TIME_ZONE): number {
  const text = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    hourCycle: 'h23',
    timeZone,
  }).format(date)
  return Number(text)
}

/**
 * その瞬間のタイムゾーンのUTCからのずれ（分）。Asia/Tokyo なら 540
 * 夏時間のある地域でも正しくなるよう、固定値ではなく日時ごとに求める
 */
export function offsetMinutes(date: Date, timeZone: string = DEFAULT_TIME_ZONE): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(date)
    .find((part) => part.type === 'timeZoneName')?.value
  // "GMT" だけのときは UTC と同じ
  const match = name?.match(/GMT([+-])(\d{2}):(\d{2})/)
  if (!match) return 0
  const [, sign, hours, minutes] = match
  const total = Number(hours) * 60 + Number(minutes)
  return sign === '-' ? -total : total
}

/**
 * Discord のタイムスタンプ記法。見る人それぞれの端末のタイムゾーンで表示されるので、自前で変換しなくて済む
 * F: 2026年12月1日火曜日 15:00 / R: 3時間後
 */
export function discordTimestamp(date: Date, style: 'F' | 'f' | 'R' | 'd' | 't' = 'f'): string {
  return `<t:${Math.floor(date.getTime() / 1000)}:${style}>`
}
