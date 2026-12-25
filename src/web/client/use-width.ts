import { useEffect, useRef, useState } from 'react'

/**
 * 要素の今の幅。画面の幅ではなく、置かれた場所の幅で形を変えるために使う
 * （左のメニューの有る無しで、同じ画面の幅でも使える幅が変わるため）
 */
export function useWidth<E extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<E>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(() => setWidth(el.clientWidth))
    observer.observe(el)
    setWidth(el.clientWidth)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}
