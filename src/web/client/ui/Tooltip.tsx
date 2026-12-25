import type { ComponentProps, ReactNode } from 'react'
import {
  Tooltip as AriaTooltip,
  Button,
  Dialog,
  DialogTrigger,
  Focusable,
  OverlayArrow,
  Popover,
  TooltipTrigger,
} from 'react-aria-components'

// 説明の吹き出し
// title= はマウスを乗せたときしか出ず、キーボードでは読めなかった。ここではフォーカスでも出す
// ただし吹き出しは、タッチでは出ない（React Aria もそういう作り）。スマホで読む必要がある説明は
// InfoPopover（押すと開く）にする

/** マウスを乗せる・フォーカスすると、少し待ってから出す。中身は押せる HTML の要素1つ（button・a） */
export function Tooltip({
  text,
  children,
}: {
  text: string
  children: ComponentProps<typeof Focusable>['children']
}) {
  return (
    <TooltipTrigger delay={600} closeDelay={150}>
      <Focusable>{children}</Focusable>
      <AriaTooltip className="tooltip" offset={6}>
        {text}
      </AriaTooltip>
    </TooltipTrigger>
  )
}

/**
 * 押すと開く説明。スマホでも読める
 * trigger の中身がそのままボタンになる。読み上げの名前は label
 */
export function InfoPopover({
  label,
  className,
  trigger,
  children,
}: {
  label: string
  className: string
  trigger: ReactNode
  children: ReactNode
}) {
  return (
    <DialogTrigger>
      <Button className={className} aria-label={label}>
        {trigger}
      </Button>
      <Popover className="info-popover" offset={8}>
        <OverlayArrow className="info-arrow">
          <svg width={12} height={6} viewBox="0 0 12 6" aria-hidden="true">
            <path d="M0 0 L6 6 L12 0" />
          </svg>
        </OverlayArrow>
        <Dialog className="info-body" aria-label={label}>
          {children}
        </Dialog>
      </Popover>
    </DialogTrigger>
  )
}
