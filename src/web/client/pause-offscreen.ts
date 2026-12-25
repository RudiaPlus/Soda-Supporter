/**
 * 動き続ける絵（グラスとトマトの水面・泡、しずく）を、画面の外にあるあいだ止める。svg の ref に渡す
 * SVG の中の動きは、見えていなくてもブラウザが毎フレーム計算し、スマホの電池を使うため
 * 裏にあるタブの分は、ブラウザが自分で止めるので見ない
 * 止めるのは styles.css の [data-offscreen]。描き直しを起こさないよう、React の状態ではなく属性を直に付ける
 */
export function pauseOffscreen(element: Element | null) {
  // テスト（jsdom）には無い
  if (!element || typeof IntersectionObserver === 'undefined') return
  const observer = new IntersectionObserver((entries) => {
    element.toggleAttribute('data-offscreen', !entries.at(-1)?.isIntersecting)
  })
  observer.observe(element)
  return () => observer.disconnect()
}
