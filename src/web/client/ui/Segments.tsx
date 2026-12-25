import { useRef } from 'react'
import { Radio, RadioGroup } from 'react-aria-components'
import { Mark, SlideMark } from './SlideMark.tsx'

/**
 * 横に並べて、いつも1つだけ選ぶ切り替え。左右の矢印だけで選べ、Tab は1回で抜ける
 * ToggleButtonGroup の1つ選びは、読み上げがラジオなのに矢印では選ばれないので使わない
 */
export function Segments<Key extends string>({
  label,
  options,
  selected,
  onChange,
}: {
  label: string
  options: readonly { key: Key; label: string; count: string }[]
  selected: Key
  onChange: (key: Key) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  return (
    <SlideMark selected={selected} within={root}>
      <RadioGroup
        ref={root}
        className="scopes"
        aria-label={label}
        orientation="horizontal"
        value={selected}
        onChange={(value) => {
          const option = options.find((candidate) => candidate.key === value)
          if (option) onChange(option.key)
        }}
      >
        {options.map((option) => (
          <Radio key={option.key} value={option.key} className="scope">
            <Mark />
            {option.label} <span className="scope-count">{option.count}</span>
          </Radio>
        ))}
      </RadioGroup>
    </SlideMark>
  )
}
