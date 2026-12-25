import { X } from 'lucide-react'
import { type ReactNode, useEffect, useRef } from 'react'
import { Button, Dialog, Modal, ModalOverlay } from 'react-aria-components'
import { useT } from '../i18n.ts'
import { useLast } from './Reveal.tsx'

/**
 * 下から出る選ぶ画面。スマホでは画面の下に、広い画面では真ん中に出す（styles.css）
 * 割り当て（AssignSheet）と、タスクの場所選びで使う
 * 外側を押す・閉じるボタン・Esc で閉じる。開いたら最初の選択肢へ移る
 * フォーカスを中に閉じ込め、閉じたら開く前の場所へ戻し、後ろのページはスクロールさせない（React Aria）
 * 自前のときはこの3つが無く、Tab で後ろのページへ抜けてしまった
 * 閉じる動きがあるので、呼ぶ側は外さずに open で閉じる。閉じる間は、閉じる前の中身をそのまま出しておく
 * （選んだものを消したり、検索の文字を戻したりしても、消えていく途中の中身は変わらない）
 */
export function Sheet({
  open,
  plain = false,
  head,
  label,
  onClose,
  children,
}: {
  open: boolean
  /** 上を問いの文だけにする。割り当てでは上に選んだものを枠で出すが、場所選びでは選んだものが無い */
  plain?: boolean
  head: ReactNode
  label: string
  onClose: () => void
  children: ReactNode
}) {
  const t = useT()
  const shownHead = useLast(open ? head : null)
  const shownLabel = useLast(open ? label : null)
  const shownBody = useLast(open ? children : null)
  return (
    <ModalOverlay
      className="sheet-layer"
      isOpen={open}
      isDismissable
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <Modal className="sheet">
        <Dialog aria-label={shownLabel ?? undefined} className="sheet-dialog">
          <div className={plain ? 'sheet-head plain' : 'sheet-head'}>
            <div className="sheet-head-body">{shownHead}</div>
            <Button
              className="icon-button quiet"
              aria-label={t('web:assign.close')}
              onPress={onClose}
            >
              <X size={18} aria-hidden="true" />
            </Button>
          </div>
          <SheetBody>{shownBody}</SheetBody>
        </Dialog>
      </Modal>
    </ModalOverlay>
  )
}

function SheetBody({ children }: { children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null)
  // 閉じるボタンではなく、最初の選択肢から始める。開いた目的は選ぶことなので
  // 検索欄があっても欄には移らない。スマホでキーボードが開き、選択肢が隠れるため
  // Tab で止まらないもの（検索の「×」）は飛ばす
  useEffect(() => {
    body.current
      ?.querySelector<HTMLElement>('button:not(:disabled):not([tabindex="-1"]), a')
      ?.focus()
  }, [])
  return (
    <div className="sheet-body" ref={body}>
      {children}
    </div>
  )
}
