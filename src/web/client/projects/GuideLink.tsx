import { ExternalLink } from 'lucide-react'
import { useState } from 'react'
import type { GuidePage } from '../../../core/guide.ts'
import { useT } from '../i18n.ts'

/** 初めて行動する人に添える、ガイドへのリンク */
export function GuideLink({ page, url }: { page: GuidePage; url: string }) {
  const t = useT()
  return (
    <a className="guide-link" href={url} target="_blank" rel="noreferrer noopener">
      <ExternalLink size={14} aria-hidden="true" />
      {t('help:guide.link', { page: t(`help:guide.pages.${page}`) })}
    </a>
  )
}

/** 提出すると URL が無くなる。欄が畳まれる途中でリンクだけ先に消えないよう、開いたときのものを出し続ける */
export function OpenedGuideLink({ page, url }: { page: GuidePage; url: string | null }) {
  const [opened] = useState(url)
  return opened ? <GuideLink page={page} url={opened} /> : null
}
