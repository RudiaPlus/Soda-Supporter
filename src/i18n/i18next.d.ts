import 'i18next'
import type { SourceResources } from './locales/index.ts'

// 日本語のファイルからキーの型を作る。キーを書き間違えると型検査で落ちる
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common'
    resources: SourceResources
    returnNull: false
  }
}
