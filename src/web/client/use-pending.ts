import { useCallback, useRef, useState } from 'react'

/**
 * 送っている途中の変更を持つ。画面には先に反映し、返事は裏で待つ
 * サーバーは Discord のボードを描き直してから返事をするので1秒近くかかり、
 * それまで何も変わらないと、効いていないと思って何度も操作してしまうため
 *
 * 送るのは1つずつ、操作した順。まとめて送ると返事の順が入れ替わり、新しい結果を古い結果で上書きしてしまう
 */
export function usePending<Change>() {
  const [pending, setPending] = useState<readonly Change[]>([])
  const last = useRef<Promise<unknown>>(Promise.resolve())
  const send = useCallback((change: Change, run: () => Promise<boolean>): Promise<boolean> => {
    setPending((list) => [...list, change])
    // 失敗したときも外す。外れると、画面は保存されている内容に戻る
    const result = last.current.then(run).finally(() => {
      setPending((list) => list.filter((item) => item !== change))
    })
    last.current = result.catch(() => {})
    return result
  }, [])
  return { pending, send }
}
