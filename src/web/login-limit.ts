// ログインの試しすぎを止める（docs/deploy.md の「誰でも開ける場所に置くとき」）
// でたらめなログインを続けられると、そのたびに Discord へ問い合わせ、Bot ごと Discord に止められるおそれがある
// 成功した分は数えない。会場の Wi-Fi のように、同じ接続元から大勢が一度にログインしても止めないため

export const LOGIN_WINDOW_MS = 60_000
export const LOGIN_LIMIT_PER_CLIENT = 20
// 接続元を変えながら試されたときの歯止め
export const LOGIN_LIMIT_TOTAL = 200

export type LoginLimit = {
  /** 試してよければ、成功したときに呼ぶ関数を返す。多すぎれば undefined */
  begin: (client: string, now: Date) => (() => void) | undefined
}

export function createLoginLimit(): LoginLimit {
  let windowStart = Number.NEGATIVE_INFINITY
  let total = 0
  let byClient = new Map<string, number>()
  return {
    begin(client, now) {
      // 1分ごとに全部忘れる。接続元（IP アドレス）を必要より長く覚えないため
      if (now.getTime() - windowStart >= LOGIN_WINDOW_MS) {
        windowStart = now.getTime()
        total = 0
        byClient = new Map()
      }
      const count = byClient.get(client) ?? 0
      if (count >= LOGIN_LIMIT_PER_CLIENT || total >= LOGIN_LIMIT_TOTAL) return undefined
      // 結果を待たずに数える。待つと、同時に送られた分が全部通ってしまう
      byClient.set(client, count + 1)
      total += 1
      const counted = byClient
      return () => {
        // 待っている間に次の1分になっていたら、もう数え直されている
        if (counted !== byClient) return
        byClient.set(client, Math.max(0, (byClient.get(client) ?? 0) - 1))
        total = Math.max(0, total - 1)
      }
    },
  }
}
