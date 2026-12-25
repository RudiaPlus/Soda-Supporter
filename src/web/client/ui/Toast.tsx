import { X } from 'lucide-react'
import {
  Button,
  Text,
  UNSTABLE_Toast as Toast,
  UNSTABLE_ToastContent as ToastContent,
  UNSTABLE_ToastQueue as ToastQueue,
  UNSTABLE_ToastRegion as ToastRegion,
} from 'react-aria-components'
import { useT } from '../i18n.ts'

// 画面の端に重ねて出すお知らせ（React Aria の Toast）
// 一覧の上に差し込むと、行が下にずれて続けて押すときに別の行を押しやすかったため、位置を動かさない形にする

export type ToastMessage = {
  text: string
  tone?: 'error'
  // 「元に戻す」のような、お知らせの中のボタン。className はフォーカスを移す先を探すのに使う
  action?: { label: string; onAction: () => void; className?: string }
}

// 1つずつ出す。続けて押したときは新しいものに置き換わる（古い「元に戻す」が残ると、どれを戻すのか迷うため）
const queue = new ToastQueue<ToastMessage>({
  maxVisibleToasts: 1,
  // お知らせには、メニューや確認の画面のような「消える途中」の印が無い。自分で印を付け、動き終わってから外す
  // 新しいお知らせに置き換わるときは、待たずに入れ替わる
  wrapUpdate: (update, action) => {
    const toast = action === 'remove' ? document.querySelector<HTMLElement>('.toast') : null
    if (toast) toast.dataset.exiting = ''
    const running = toast?.getAnimations?.() ?? []
    if (running.length === 0) update()
    else void Promise.allSettled(running.map((animation) => animation.finished)).then(update)
  },
})

/** お知らせを出す。前のお知らせは閉じる。消えるまでの時間を決めなければ、閉じるか次のお知らせまで残す */
export function showToast(message: ToastMessage, timeout?: number): string {
  for (const toast of queue.visibleToasts) queue.close(toast.key)
  return queue.add(message, timeout ? { timeout } : {})
}

export function closeToasts(): void {
  for (const toast of queue.visibleToasts) queue.close(toast.key)
}

/** 直して送り直せたときに、前のエラーだけを閉じる。残っていると、まだ失敗しているように見えるため */
export function closeErrorToasts(): void {
  for (const toast of queue.visibleToasts) {
    if (toast.content.tone === 'error') queue.close(toast.key)
  }
}

/** お知らせを出す場所。UiProvider が1つだけ置く */
export function ToastArea() {
  const t = useT()
  return (
    <ToastRegion queue={queue} className="toast-region">
      {({ toast }) => (
        <Toast toast={toast} className={toast.content.tone === 'error' ? 'toast error' : 'toast'}>
          <ToastContent className="toast-content">
            <Text slot="title">{toast.content.text}</Text>
          </ToastContent>
          {toast.content.action && (
            <Button
              className={`button quiet small ${toast.content.action.className ?? ''}`}
              onPress={() => {
                toast.content.action?.onAction()
                queue.close(toast.key)
              }}
            >
              {toast.content.action.label}
            </Button>
          )}
          <Button slot="close" className="icon-button" aria-label={t('web:close')}>
            <X size={16} aria-hidden="true" />
          </Button>
        </Toast>
      )}
    </ToastRegion>
  )
}
