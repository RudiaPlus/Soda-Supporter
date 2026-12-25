// ポモドーロが変わったことを、開いている Web の画面に知らせる
// Discord のボタンで止めたり始め直したりしたとき、画面が古いタイマーを数え続けないようにするため
// Bot と Web は同じプロセスで動くので、プロセスの中だけで配る（Bot を複数台に分けるときは作り直す）

// phase: 時間が来て区切りが進んだ（画面で合図を出す）
// action: だれかが操作した（本人の操作なので合図は出さない）
export type PomodoroChange = 'phase' | 'action'

type Listener = (change: PomodoroChange) => void

export type PomodoroEvents = {
  notify: (userId: string, change: PomodoroChange) => void
  subscribe: (userId: string, listener: Listener) => () => void
  /** その人が開いている画面の数 */
  watching: (userId: string) => number
}

export function createPomodoroEvents(): PomodoroEvents {
  const listeners = new Map<string, Set<Listener>>()
  return {
    notify(userId, change) {
      for (const listener of listeners.get(userId) ?? []) listener(change)
    },
    watching: (userId) => listeners.get(userId)?.size ?? 0,
    subscribe(userId, listener) {
      const set = listeners.get(userId) ?? new Set()
      set.add(listener)
      listeners.set(userId, set)
      return () => {
        set.delete(listener)
        if (set.size === 0) listeners.delete(userId)
      }
    },
  }
}
