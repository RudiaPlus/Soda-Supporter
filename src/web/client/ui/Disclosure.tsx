import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import {
  Disclosure as AriaDisclosure,
  DisclosurePanel as AriaDisclosurePanel,
  Button,
} from 'react-aria-components'

// 押すと中身が開く・畳まれる欄
// 前は hidden の付け外しと <details> で瞬間に切り替わり、開いたのではなく別の画面に変わったように見えた
// 高さを動かし、下のものがついてくるようにする（styles.css の .fold）。畳み終わるまで中身を残すのは React Aria がする
// 開く前後で、見出しの中身は変えない。変えると、開閉ではなく入れ替わりに見えるため

/** 開閉する欄の外枠。中に DisclosureButton と DisclosureBody を1つずつ置く */
export function Disclosure({
  className,
  open,
  onToggle,
  children,
}: {
  className: string
  /** 渡さなければ、畳んだ状態から自分で覚える */
  open?: boolean
  onToggle?: () => void
  children: ReactNode
}) {
  return (
    <AriaDisclosure
      className={className}
      {...(open === undefined ? {} : { isExpanded: open })}
      {...(onToggle ? { onExpandedChange: onToggle } : {})}
    >
      {children}
    </AriaDisclosure>
  )
}

export function DisclosureButton({
  className,
  children,
}: {
  className: string
  children: ReactNode
}) {
  return (
    <Button slot="trigger" className={className}>
      {children}
    </Button>
  )
}

/** 余白は中の要素に付ける。外側に付けると、畳んでも余白の分だけ高さが残るため */
export function DisclosureBody({
  className,
  children,
}: {
  className: string
  children: ReactNode
}) {
  return (
    <AriaDisclosurePanel className="fold">
      <div className={className}>{children}</div>
    </AriaDisclosurePanel>
  )
}

/** 名前だけの見出しで開く、控えめな欄（完了したタスク・表で見る） */
export function Fold({
  label,
  className,
  children,
}: {
  label: string
  className: string
  children: ReactNode
}) {
  return (
    <Disclosure className={className}>
      <DisclosureButton className="fold-button">
        <ChevronDown size={16} aria-hidden="true" className="fold-mark" />
        {label}
      </DisclosureButton>
      <DisclosureBody className="fold-body">{children}</DisclosureBody>
    </Disclosure>
  )
}
