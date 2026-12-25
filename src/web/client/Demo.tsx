import { useEffect } from 'react'
import { REPOSITORY_URL } from '../../config/project.ts'
import { isDemo } from './demo.ts'
import { useT } from './i18n.ts'
import { GuideLink } from './projects/GuideLink.tsx'
import { showToast } from './ui/index.ts'

/** 公開するデモのサイトだけに出す説明。guideUrl は「自分でソーダを動かす」のガイド */
export function DemoNote({ guideUrl }: { guideUrl: string | null }) {
  const t = useT()
  if (!isDemo()) return null
  return (
    <section className="demo-note" aria-label={t('web:demo.title')}>
      <h2>{t('web:demo.title')}</h2>
      <p>{t('web:demo.lead')}</p>
      {guideUrl && <GuideLink page="hostYourOwn" url={guideUrl} />}
    </section>
  )
}

/**
 * デモのデータの Discord や成果物のリンクは、開いても何も無い。押したら開かずに知らせる
 * リンクを隠さないのは、実際と同じ見え方で試してもらうため。使い方のガイドと、ソーダのソースコードは開く
 */
export function useDemoLinks(guideUrl: string | null): void {
  const t = useT()
  useEffect(() => {
    if (!isDemo()) return
    const guides = guideUrl?.slice(0, guideUrl.lastIndexOf('/') + 1)
    const stop = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null
      if (!link || link.origin === location.origin) return
      if (link.href === REPOSITORY_URL) return
      if (guides && link.href.startsWith(guides.slice(0, -1))) return
      event.preventDefault()
      showToast({ text: t('web:demo.linkStopped') }, 5000)
    }
    // auxclick は中央のボタン。別のタブで開く操作も止める
    document.addEventListener('click', stop, { capture: true })
    document.addEventListener('auxclick', stop, { capture: true })
    return () => {
      document.removeEventListener('click', stop, { capture: true })
      document.removeEventListener('auxclick', stop, { capture: true })
    }
  }, [guideUrl, t])
}
