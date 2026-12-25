import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from 'react'
import { Button, Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components'
import { useT } from '../i18n.ts'

// 消す・終了するなどの前の確認。ブラウザの confirm() の代わり
// confirm() は見た目がソーダと合わず、ボタンの言葉も「OK」のままで、消す操作を赤くもできなかった

export type ConfirmOptions = {
  /** 問い。「〜しますか？」 */
  title: string
  /** 何が起こるか。元に戻せるかどうかなど */
  detail?: string
  /** 進めるボタンの言葉。操作の名前（削除・終了 など）にする。「OK」だと何が起こるか読めない */
  action: string
  /** 消すなど、元に戻せない操作。進めるボタンを赤くする */
  danger?: boolean
}

type Ask = (options: ConfirmOptions) => Promise<boolean>

const ConfirmContext = createContext<Ask | null>(null)

/** 確認を出す。進めたら true、やめたら false */
export function useConfirm(): Ask {
  const ask = useContext(ConfirmContext)
  if (!ask) throw new Error('useConfirm は UiProvider の中で使う')
  return ask
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  // 閉じても消さない。消える動きの間に、問いとボタンの言葉が空にならないようにするため
  const [asked, setAsked] = useState<
    (ConfirmOptions & { id: number; resolve: (ok: boolean) => void }) | null
  >(null)
  const count = useRef(0)
  const ask = useCallback<Ask>(
    (options) =>
      new Promise((resolve) => {
        count.current += 1
        setAsked({ ...options, id: count.current, resolve })
        setOpen(true)
      }),
    [],
  )
  const close = (ok: boolean) => {
    asked?.resolve(ok)
    setOpen(false)
  }
  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <ModalOverlay
        className="dialog-layer"
        isOpen={open}
        // 外を押す・Esc はやめたことにする
        isDismissable
        onOpenChange={(next) => {
          if (!next) close(false)
        }}
      >
        <Modal className="dialog">
          {/* 消えきる前に次の問いが出ても、「やめる」から始める */}
          <Dialog key={asked?.id} role="alertdialog" className="dialog-body">
            <Heading slot="title" className="dialog-title">
              {asked?.title}
            </Heading>
            {asked?.detail && <p className="dialog-detail">{asked.detail}</p>}
            <div className="dialog-actions">
              {/* 最初は「やめる」にいる。Enter の押しすぎで消してしまわないように */}
              <Button className="button" autoFocus onPress={() => close(false)}>
                {t('web:confirm.dismiss')}
              </Button>
              <Button
                className={asked?.danger ? 'button danger' : 'button primary'}
                onPress={() => close(true)}
              >
                {asked?.action}
              </Button>
            </div>
          </Dialog>
        </Modal>
      </ModalOverlay>
    </ConfirmContext.Provider>
  )
}
