import { Search, X } from 'lucide-react'
import { SearchField as AriaSearchField, Button, Input } from 'react-aria-components'
import { useT } from '../i18n.ts'

/**
 * 一覧を名前で絞る欄。打つたびに絞り、Esc か「×」で消す（React Aria の SearchField）
 * Enter では何もしない。打った時点で絞り終わっているため
 * 「×」は Tab で止まらない（Esc で消せる。止まると一覧までの Tab が1つ増えるため）
 */
export function SearchField({
  value,
  onChange,
  label,
  className,
  onDown,
}: {
  value: string
  onChange: (value: string) => void
  /** 読み上げの名前と、空のときの薄い字 */
  label: string
  className?: string
  /** ↓ を押したとき。すぐ下の一覧へ移るために使う */
  onDown?: () => void
}) {
  const t = useT()
  return (
    <AriaSearchField
      className={className ? `search-field ${className}` : 'search-field'}
      value={value}
      onChange={onChange}
      aria-label={label}
      onKeyDown={(e) => {
        // 日本語の変換の候補を選ぶ ↓ では移らない
        if (!onDown || e.key !== 'ArrowDown' || e.nativeEvent.isComposing) {
          e.continuePropagation()
          return
        }
        e.preventDefault()
        onDown()
      }}
    >
      <Search size={16} aria-hidden="true" className="search-icon" />
      <Input className="input search-input" placeholder={label} />
      <Button className="icon-button quiet search-clear" aria-label={t('web:search.clear')}>
        <X size={16} aria-hidden="true" />
      </Button>
    </AriaSearchField>
  )
}
