import { REPOSITORY_URL } from '../../config/project.ts'
import { useT } from './i18n.ts'

/** ソーダの著作権と、使っているライブラリのライセンス。ほかの人が動かしていても、作った人として同じ名前を出す */
export function Credit() {
  const t = useT()
  return (
    <footer className="credit">
      <span>{t('web:credit.copyright')}</span>
      <a href={REPOSITORY_URL} target="_blank" rel="noreferrer noopener">
        GitHub
      </a>
      {/* ビルドのときに作る静的なページ（scripts/license-page.ts） */}
      <a href="/licenses.html" target="_blank" rel="noreferrer noopener">
        {t('web:credit.licenses')}
      </a>
    </footer>
  )
}
