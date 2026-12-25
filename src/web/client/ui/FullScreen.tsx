import { X } from 'lucide-react'
import { type ReactNode, useRef } from 'react'
import { Button, Dialog, Modal, ModalOverlay } from 'react-aria-components'
import { useT } from '../i18n.ts'

/**
 * 画面全体に重ねる画面。ポモドーロの集中の画面で使う
 * 閉じるボタンか Esc で閉じ、開く前の場所へフォーカスを戻す（React Aria）
 */
export function FullScreen({
  open,
  label,
  onClose,
  children,
}: {
  open: boolean
  label: string
  onClose: () => void
  children: ReactNode
}) {
  const t = useT()
  // リンクから開いたときは動かさない。ページ全体が動くと、すぐ読めないため
  const still = useRef(open)
  if (!open) still.current = false
  return (
    <ModalOverlay
      className={still.current ? 'full-screen still' : 'full-screen'}
      isOpen={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <Modal className="full-screen-body">
        <Dialog aria-label={label} className="full-screen-dialog">
          <Button
            className="icon-button quiet full-screen-close"
            aria-label={t('web:assign.close')}
            onPress={onClose}
          >
            <X size={20} aria-hidden="true" />
          </Button>
          {children}
        </Dialog>
      </Modal>
    </ModalOverlay>
  )
}
