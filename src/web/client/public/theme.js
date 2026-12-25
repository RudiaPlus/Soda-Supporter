// 画面の明るさ（ライト・ダーク）を、最初に描く前に決める
// 画面の本体（main.tsx）は読み終わってから動くので、そこで決めると、暗くしている人の画面が一瞬白く光る
// CSP がページに直に書いたスクリプトを止めるため、ファイルを分けている。画面からは theme.ts を通して使う
;(() => {
  const KEY = 'soda:theme'
  const CHOICES = ['system', 'light', 'dark']
  // ブラウザの枠の色。styles.css の --surface と同じ値。まだ CSS を読んでいないので値を書く
  const BAR = { light: '#ffffff', dark: '#18242a' }
  const system = matchMedia('(prefers-color-scheme: dark)')

  const known = (value) => (CHOICES.includes(value) ? value : 'system')
  const read = () => {
    try {
      return known(localStorage.getItem(KEY))
    } catch {
      return 'system'
    }
  }

  let choice = read()
  const apply = () => {
    const theme = choice === 'system' ? (system.matches ? 'dark' : 'light') : choice
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[theme])
  }

  window.sodaTheme = {
    get: () => choice,
    set: (next) => {
      choice = known(next)
      try {
        localStorage.setItem(KEY, choice)
      } catch {
        // 保存できない環境（プライベートウィンドウなど）でも、開いているあいだは変わる
      }
      apply()
    },
  }

  system.addEventListener('change', apply)
  // 別のタブで変えたとき
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY && event.key !== null) return
    choice = read()
    apply()
  })
  apply()
})()
