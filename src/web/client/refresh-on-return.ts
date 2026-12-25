// ホーム画面から開いたときは再読み込みのボタンが無い。スマホは画面を何日も残すので、古い締め切りが出続けないよう読み直す

const STALE_MS = 60 * 60_000

/** 書きかけのものを消さないよう、入力中と、欄や確認が開いているあいだは読み直さない */
const busy = () =>
  document.activeElement?.matches('input, textarea') === true ||
  document.querySelector('[role="dialog"], [role="alertdialog"]') !== null

export function refreshOnReturn(reload = () => location.reload()) {
  if (!matchMedia('(display-mode: standalone)').matches) return
  let leftAt: number | null = null
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'hidden') {
      leftAt = Date.now()
      return
    }
    const stale = leftAt !== null && Date.now() - leftAt >= STALE_MS
    leftAt = null
    if (!stale || busy()) return
    // つながらないのに読み直すと、ブラウザのエラーの画面になり、そこから戻るボタンも無い
    const reachable = await fetch('/healthz', { cache: 'no-store' }).then(
      (response) => response.ok,
      () => false,
    )
    if (reachable && !busy()) reload()
  })
}
