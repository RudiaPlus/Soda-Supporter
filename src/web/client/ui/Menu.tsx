import { ChevronDown, ExternalLink, MoreHorizontal } from 'lucide-react'
import { type ReactElement, type ReactNode, type Ref, useRef, useState } from 'react'
import {
  Menu as AriaMenu,
  MenuItem as AriaMenuItem,
  Button,
  MenuSection,
  MenuTrigger,
  Popover,
  Separator,
  Tooltip,
  TooltipTrigger,
} from 'react-aria-components'

// ボタンで開く操作の一覧
// 矢印キー・Home/End・頭文字での移動、閉じたあとにボタンへフォーカスを戻す、画面の端での向きの反転は
// React Aria に任せる。自前ではこれらが入っておらず、キーボードでは開いたあと中へ移れなかったため

/**
 * 「…」のボタンで開く操作の一覧
 * よく使わない操作や、消すなどの重い操作をここに入れ、カードの見出しを軽く保つ
 */
export type MenuItem =
  | { label: string; onSelect: () => void; danger?: boolean }
  // 外のページ（Discord のボードなど）を新しいタブで開く。本物のリンクにして、スマホでもアプリが開くようにする
  | { label: string; href: string }

export function Menu({
  label,
  items,
  buttonRef,
}: {
  label: string
  items: MenuItem[]
  /** 選んだ操作で開いた欄を閉じたときに、フォーカスを戻す先 */
  buttonRef?: Ref<HTMLButtonElement>
}) {
  if (items.length === 0) return null
  return (
    <div className="menu">
      <MenuTrigger>
        <Button ref={buttonRef} className="icon-button quiet" aria-label={label}>
          <MoreHorizontal size={18} aria-hidden="true" />
        </Button>
        <MenuList label={label} items={items} placement="bottom end" />
      </MenuTrigger>
    </div>
  )
}

/**
 * ページの名前そのものをボタンにしたメニュー。名前の右の V 字で、押すと開くことを示す
 * 見出しの中に置いて使う。読み上げでは名前だけを読み、操作の説明は一覧に付ける
 * できる操作が無い人には、ただの名前を出す
 */
export function TitleMenu({
  title,
  label,
  items,
}: {
  title: string
  label: string
  items: MenuItem[]
}) {
  // 読み終わって操作が付いても名前が動かないよう、同じ大きさの枠に入れる
  if (items.length === 0) return <span className="title-menu plain">{title}</span>
  return (
    <MenuTrigger>
      <Button className="title-menu">
        <span className="title-menu-name">{title}</span>
        <ChevronDown size={20} aria-hidden="true" className="title-menu-mark" />
      </Button>
      <MenuList label={label} items={items} placement="bottom start" />
    </MenuTrigger>
  )
}

/**
 * 開いたときに中身を読む「…」のメニュー。一覧の行のように、開かれるまで何ができるか分からないところで使う
 * 前に読んだものは出さない。ほかの人が変えて、できない操作が残ることがあるため
 */
export function LazyMenu({
  label,
  load,
  loading,
  failed,
  empty,
}: {
  label: string
  load: () => Promise<MenuItem[]>
  loading: string
  failed: string
  /** できる操作が1つも無いとき */
  empty: string
}) {
  const [state, setState] = useState<MenuItem[] | string>(loading)
  // 閉じてすぐ開き直したときに、前の返事を使わない
  const latest = useRef(0)
  const read = () => {
    latest.current += 1
    const turn = latest.current
    setState(loading)
    load().then(
      (items) => turn === latest.current && setState(items.length > 0 ? items : empty),
      () => turn === latest.current && setState(failed),
    )
  }
  return (
    <MenuTrigger onOpenChange={(open) => open && read()}>
      <Button className="icon-button quiet" aria-label={label}>
        <MoreHorizontal size={18} aria-hidden="true" />
      </Button>
      {typeof state === 'string' ? (
        <Popover className="menu-list" placement="bottom end" offset={4}>
          <AriaMenu className="menu-items" aria-label={label}>
            <AriaMenuItem className="menu-item note" isDisabled>
              {state}
            </AriaMenuItem>
          </AriaMenu>
        </Popover>
      ) : (
        <MenuList label={label} items={state} placement="bottom end" />
      )}
    </MenuTrigger>
  )
}

function MenuList({
  label,
  items,
  placement,
}: {
  label: string
  items: MenuItem[]
  placement: 'bottom start' | 'bottom end'
}) {
  return (
    <Popover className="menu-list" placement={placement} offset={4}>
      <AriaMenu
        className="menu-items"
        aria-label={label}
        onAction={(key) => {
          const item = items[Number(key)]
          if (item && 'onSelect' in item) item.onSelect()
        }}
      >
        {items.map((item, index) => (
          <AriaMenuItem
            // 同じ名前の操作は並ばないので、並び順をキーにする
            key={item.label}
            id={index}
            textValue={item.label}
            className={'danger' in item && item.danger ? 'menu-item danger' : 'menu-item'}
            {...('href' in item ? { href: item.href, target: '_blank', rel: 'noreferrer' } : {})}
          >
            {item.label}
            {'href' in item && <ExternalLink size={14} aria-hidden="true" />}
          </AriaMenuItem>
        ))}
      </AriaMenu>
    </Popover>
  )
}

/**
 * 中身を自由に組める、ボタンで開く一覧。サーバーの切り替えで使う
 * 一覧の幅はボタンと同じにする（--trigger-width）
 */
export function DropdownMenu({
  button,
  buttonClassName,
  tooltip,
  label,
  className,
  onAction,
  children,
}: {
  button: ReactNode
  buttonClassName: string
  /** ボタンに乗せたときの説明 */
  tooltip?: string
  label: string
  className: string
  onAction: (id: string) => void
  children: ReactNode
}) {
  return (
    <MenuTrigger>
      <WithTooltip text={tooltip}>
        <Button className={buttonClassName}>{button}</Button>
      </WithTooltip>
      <Popover className={className} placement="bottom start" offset={4}>
        <AriaMenu aria-label={label} onAction={(key) => onAction(String(key))}>
          {children}
        </AriaMenu>
      </Popover>
    </MenuTrigger>
  )
}

/**
 * 一覧の中の、1つだけ選べるまとまり。今のものに印を付けるだけで、選んだことは DropdownMenu の onAction に届く
 * 選び直しを onSelectionChange で受けると、onAction と2回届くため
 */
export function MenuChoices({
  label,
  selected,
  children,
}: {
  label: string
  selected: string | undefined
  children: ReactNode
}) {
  return (
    <MenuSection
      aria-label={label}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={selected ? [selected] : []}
    >
      {children}
    </MenuSection>
  )
}

/** 一覧の1行。選んでいるかどうかで中身を変えられる */
export function MenuEntry({
  id,
  className,
  textValue,
  children,
}: {
  id: string
  className: string
  /** 頭文字で移動するときに使う文字。中身が文字だけでないときに渡す */
  textValue: string
  children: (state: { selected: boolean }) => ReactNode
}) {
  return (
    <AriaMenuItem id={id} className={className} textValue={textValue}>
      {({ isSelected }) => children({ selected: isSelected })}
    </AriaMenuItem>
  )
}

/** 開くボタンに吹き出しを付ける。React Aria のボタンは、TooltipTrigger で包むとそのまま使える */
function WithTooltip({ text, children }: { text: string | undefined; children: ReactElement }) {
  if (!text) return children
  return (
    <TooltipTrigger delay={600} closeDelay={150}>
      {children}
      <Tooltip className="tooltip" offset={6}>
        {text}
      </Tooltip>
    </TooltipTrigger>
  )
}

export function MenuSeparator({ className }: { className: string }) {
  return <Separator className={className} />
}
