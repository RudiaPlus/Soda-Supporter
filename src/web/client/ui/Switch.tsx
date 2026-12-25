import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Switch as AriaSwitch, Tooltip as AriaTooltip, TooltipTrigger } from 'react-aria-components'

// 吹き出しを出すまでの待ち。ほかの吹き出し（Tooltip）と同じ
const HINT_DELAY = 600

/**
 * オン・オフのスイッチ。名前を右に並べるときは children に渡す
 * 中は本物のチェックボックス（role=switch）なので、Space で切り替わり、読み上げでも状態が伝わる
 * 見た目は .switch の箱で描く。状態は外側の data-selected などで当てる（styles.css）
 */
export function Switch({
  on,
  onToggle,
  disabled = false,
  label,
  hint,
  className,
  children,
}: {
  on: boolean
  onToggle: () => void
  disabled?: boolean
  /** 名前を出さないとき（表の中など）の読み上げの名前 */
  label?: string
  /**
   * マウスを乗せる・キーボードで移ったときの吹き出し
   * Tooltip の部品は HTML の要素しか包めないので、スイッチではここで出す
   */
  hint?: string
  className?: string
  children?: ReactNode
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const [showHint, setShowHint] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  // 押したときのフォーカスでは出さない。押すたびに吹き出しが出ると、表の上が騒がしくなる
  const pressing = useRef(false)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const show = (delay: number) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setShowHint(true), delay)
  }
  const hide = () => {
    window.clearTimeout(timer.current)
    setShowHint(false)
  }
  const field = (
    <AriaSwitch
      className={className ? `switch-field ${className}` : 'switch-field'}
      isSelected={on}
      isDisabled={disabled}
      aria-label={label}
      onChange={() => onToggle()}
      onFocus={() => {
        if (hint && !pressing.current) show(0)
      }}
      onBlur={hide}
    >
      <span className="switch" aria-hidden="true">
        <span className="switch-knob" />
      </span>
      {children}
    </AriaSwitch>
  )
  if (!hint) return field
  return (
    // マウスは外側の箱で見る。変えられないスイッチでは React Aria がマウスを見なくなるが、
    // そのときこそ「なぜ変えられないか」を出したいため
    <span
      ref={ref}
      className="switch-hint"
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') show(HINT_DELAY)
      }}
      onPointerLeave={hide}
      onPointerDown={() => {
        pressing.current = true
        hide()
      }}
      onPointerUp={() => {
        pressing.current = false
      }}
    >
      {/* 出す・隠すはここで決める。TooltipTrigger は開いた状態を吹き出しへ渡すためだけに使う */}
      <TooltipTrigger isOpen={showHint} onOpenChange={setShowHint}>
        {field}
        <AriaTooltip className="tooltip" triggerRef={ref} offset={6}>
          {hint}
        </AriaTooltip>
      </TooltipTrigger>
    </span>
  )
}
