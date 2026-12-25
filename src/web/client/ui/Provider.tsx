import type { ReactNode } from 'react'
import { I18nProvider } from 'react-aria-components'
import { ConfirmProvider } from './Confirm.tsx'
import { ToastArea } from './Toast.tsx'

/**
 * 画面の部品の土台。いちばん外側で1回だけ包む（main.tsx）
 * 部品の中の言葉や日付の並びを、i18next と同じ言語にする。ずれると、画面の言葉は日本語なのに
 * 日付の欄だけ英語の並びになる、ということが起こるため
 * 確認の画面（useConfirm）と、画面の端のお知らせ（showToast）もここで1つだけ持つ
 */
export function UiProvider({ locale, children }: { locale: string; children: ReactNode }) {
  return (
    <I18nProvider locale={locale}>
      <ConfirmProvider>
        {children}
        <ToastArea />
      </ConfirmProvider>
    </I18nProvider>
  )
}
