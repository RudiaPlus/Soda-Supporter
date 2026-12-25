import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components'
import { Mark, SlideMark } from './SlideMark.tsx'
import { useSwipe } from './swipe.ts'

/**
 * 1つのものの中身を、見出しで切り替える。左右の矢印（React Aria の Tabs）と、指で左右に払う操作で移る
 * 名前と見出しは、スクロールしても上に残す。何を見ているかと、切り替える所を見失わないように
 * 残した高さは --view-head で中身に渡す。中身の側で貼り付けるもの（メンバーの欄など）が、下に隠れないようにするため
 */
export function ViewTabs<Key extends string>({
  label,
  head,
  below,
  startKey,
  views,
  selected,
  onSelect,
  children,
}: {
  label: string
  /** 見出しの上に、一緒に残すもの */
  head: ReactNode
  /** 見出しと中身の間に出すもの（名前の変更の欄など）。一緒には残さない */
  below?: ReactNode
  /** 変わったら、中身の始まりまで戻す。途中までスクロールしたまま別の中身になると、真ん中から始まって見えるため */
  startKey: string
  views: readonly { key: Key; label: string }[]
  selected: Key
  onSelect: (key: Key) => void
  /** 選んでいる見出しの中身 */
  children: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const measure = () => setHeight(el.offsetHeight)
    measure()
    // テストの画面（jsdom）には無い
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useSwipe(
    root,
    views.map((view) => view.key),
    selected,
    onSelect,
  )
  const started = useRef(startKey)
  useLayoutEffect(() => {
    if (started.current === startKey) return
    started.current = startKey
    const top = (root.current?.getBoundingClientRect().top ?? 0) + window.scrollY
    if (window.scrollY > top) window.scrollTo(0, top)
  }, [startKey])
  return (
    // Tabs の中に置くと、React Aria が裏でもう一度描く分も動かそうとして、滑る動きを打ち消してしまう
    <SlideMark selected={selected} within={list}>
      <Tabs
        ref={root}
        className="view-root"
        style={{ '--view-head': `${height}px` } as CSSProperties}
        selectedKey={selected}
        onSelectionChange={(key) => {
          const view = views.find((candidate) => candidate.key === key)
          if (view && view.key !== selected) onSelect(view.key)
        }}
      >
        <div className="view-head" ref={bar}>
          {head}
          <TabList ref={list} className="view-tabs" aria-label={label}>
            {views.map((view) => (
              <Tab key={view.key} id={view.key} className="view-tab">
                <Mark />
                {view.label}
              </Tab>
            ))}
          </TabList>
        </div>
        {below}
        <TabPanel id={selected} className="view-panel">
          {children}
        </TabPanel>
      </Tabs>
    </SlideMark>
  )
}
