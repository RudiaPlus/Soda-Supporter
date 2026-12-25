// 使い方のガイド（docs/guides/）のどのページか。ファイルの名前は、公開したガイドの URL の末尾になる
export const GUIDE_PAGES = {
  startAJam: 'start-a-jam.md',
  joinAndWork: 'join-and-work.md',
  submitAndReview: 'submit-and-review.md',
  hostYourOwn: 'host-your-own.md',
} as const

export type GuidePage = keyof typeof GUIDE_PAGES

/** ガイドの1ページの URL。ガイドを公開していなければ undefined */
export function guidePageUrl(base: string | undefined, page: GuidePage): string | undefined {
  return base ? `${base}/${GUIDE_PAGES[page]}` : undefined
}

/**
 * 初めて行動する人にだけ添えるガイドの URL。2回目からは出さない
 * 表示したかどうかは覚えず、いまある記録（done）だけで決める。覚える表を増やすほどのことではないため
 */
export function guideForFirstTime(
  base: string | undefined,
  page: GuidePage,
  done: boolean,
): string | undefined {
  return done ? undefined : guidePageUrl(base, page)
}
