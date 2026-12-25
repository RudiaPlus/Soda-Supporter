import { useT } from '../i18n.ts'

/**
 * 読み込んでいる間の枠。読み終わったあとの行や箱と同じくらいの大きさで場所を取り、フェードせずに置き換える
 * 「読み込んでいます…」の1行だと、ページがいったん縮み、読み終わると伸びて、2回跳んで見えた
 * すぐ読み終わるときは、ちらつくだけなので枠を見せない（styles.css。場所は最初から取る）
 */
export function Loading({ rows, shape = 'row' }: { rows: number; shape?: 'row' | 'box' }) {
  const t = useT()
  return (
    <div className={`loading ${shape}`} role="status">
      <span className="visually-hidden">{t('web:loading')}</span>
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 並びが変わらない、ただの枠
        <span key={i} className="loading-item" aria-hidden="true" />
      ))}
    </div>
  )
}
