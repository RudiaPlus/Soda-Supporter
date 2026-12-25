// サーバーの設定で選べるタイムゾーン。よく使われる地域を東から並べる
// ここに無い地域は、環境変数 SODA_DEFAULT_TIME_ZONE で Bot 全体の既定にできる
export const TIME_ZONE_CHOICES = [
  'Pacific/Auckland',
  'Australia/Sydney',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Shanghai',
  'Asia/Taipei',
  'Asia/Singapore',
  'Asia/Bangkok',
  'Asia/Kolkata',
  'Europe/Berlin',
  'Europe/London',
  'UTC',
  'America/Sao_Paulo',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Pacific/Honolulu',
] as const
