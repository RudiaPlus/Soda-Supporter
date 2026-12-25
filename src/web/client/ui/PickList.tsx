import { type ReactNode, useRef } from 'react'
import {
  GridList,
  GridListHeader,
  GridListItem,
  GridListSection,
  ToggleButton,
  Tooltip,
  TooltipTrigger,
} from 'react-aria-components'
import { SearchField } from './SearchField.tsx'
import { Slide } from './Slide.tsx'

export type PickItem = {
  id: number
  /** 読み上げと、文字を打って移るときに使う */
  name: string
  content: ReactNode
  /** 行にマウスを乗せると右に出るボタン。中は RowToggle と LazyMenu にする（行を選ぶ操作と混ざらない） */
  actions?: ReactNode
}

const row = (item: PickItem) => (
  <GridListItem key={item.id} id={item.id} textValue={item.name} className="pick-item">
    {item.content}
    {item.actions && <span className="pick-actions">{item.actions}</span>}
  </GridListItem>
)

/**
 * 一覧から1つを選ぶ。選ぶと中身が変わる画面のため
 * 検索欄から ↓ で行へ移り、Enter で開く。いちばん上の行で ↑ を押すと検索欄へ戻る
 * 矢印で移っただけでは開かない。開くたびに中身を読み込み、履歴も増えるため
 * 行の中にボタンを置けるよう、ListBox ではなく GridList にする。→ で行のボタンへ移る
 * GridList は、検索欄にいるまま行を選ぶ Autocomplete に対応していないので、行へ本当に移す
 * 絞るのは使う側で行い、ここでは受け取った行をそのまま出す
 */
export function PickList({
  label,
  pinned,
  items,
  others,
  selected,
  onSelect,
  search,
  tools,
  view,
  options,
  empty,
}: {
  label: string
  /** 見出しを付けて、いちばん上にまとめて出す行 */
  pinned?: { label: string; icon: ReactNode; items: readonly PickItem[] }
  items: readonly PickItem[]
  /** 見出しを付けて、下に続けて出す行。見出しをまたいで上下で移れる */
  others: { label: string; items: readonly PickItem[] }
  selected: number | null
  onSelect: (id: number) => void
  search: { label: string; value: string; onChange: (value: string) => void }
  /** 検索欄の下に置く切り替え。1つずつ出す幅では、検索欄と一緒にスクロールしても残す */
  tools: ReactNode
  /** tools で選んでいるもの。変わったら別の一覧へ移ったので、行は滑らせずに替える */
  view?: string
  /** 並べ替えなど。残す高さを抑えるため、一緒には残さない */
  options: ReactNode
  /** 1件も出ないとき */
  empty: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const firstRow = () => root.current?.querySelector<HTMLElement>('.pick-item')
  return (
    <div
      ref={root}
      className="pick"
      onKeyDownCapture={(e) => {
        if (e.key !== 'ArrowUp' || e.target !== firstRow()) return
        e.preventDefault()
        e.stopPropagation()
        root.current?.querySelector<HTMLElement>('.search-input')?.focus()
      }}
    >
      <div className="pick-tools">
        <SearchField
          className="pick-search"
          value={search.value}
          onChange={search.onChange}
          label={search.label}
          onDown={() => firstRow()?.focus()}
        />
        {tools}
      </div>
      {options}
      <Slide
        order={[...(pinned?.items ?? []), ...items, ...others.items].map((item) => item.id).join()}
        view={view}
        rows=".pick-item"
      >
        <GridList
          className="pick-list"
          aria-label={label}
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={selected === null ? [] : [selected]}
          onSelectionChange={(keys) => {
            const [id] = keys === 'all' ? [] : keys
            if (typeof id === 'number') onSelect(id)
          }}
          renderEmptyState={() => <div className="note pick-empty">{empty}</div>}
        >
          {pinned && pinned.items.length > 0 && (
            <GridListSection aria-label={pinned.label} className="pick-pinned">
              <GridListHeader className="pick-section">
                {pinned.icon}
                {pinned.label}
              </GridListHeader>
              {pinned.items.map(row)}
            </GridListSection>
          )}
          {items.map(row)}
          {others.items.length > 0 && (
            <GridListSection aria-label={others.label}>
              <GridListHeader className="pick-section">{others.label}</GridListHeader>
              {others.items.map(row)}
            </GridListSection>
          )}
        </GridList>
      </Slide>
    </div>
  )
}

/** 行の中の、押すたびに付け外しするアイコンのボタン */
export function RowToggle({
  label,
  on,
  onToggle,
  children,
}: {
  label: string
  on: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <TooltipTrigger delay={600} closeDelay={150}>
      <ToggleButton
        className={on ? 'icon-button quiet favorite on' : 'icon-button quiet favorite'}
        aria-label={label}
        isSelected={on}
        onChange={onToggle}
      >
        {children}
      </ToggleButton>
      <Tooltip className="tooltip" offset={6}>
        {label}
      </Tooltip>
    </TooltipTrigger>
  )
}
