import { cleanup, render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { afterEach } from 'vitest'
import { UiProvider } from '../../../src/web/client/ui/index.ts'

// 画面の部品のテストで共通の描き方。アプリと同じく UiProvider で包む
// vitest の globals を使っていないので、描いたものはテストごとに自分で片付ける
afterEach(cleanup)

// jsdom には CSS.escape が無い。React Aria が meta を探すときに使うので、テストの中だけで足す
if (typeof CSS === 'undefined' || !CSS.escape) {
  const cssEscape = (value: string) => value.replace(/[^\w-]/g, (c) => `\\${c}`)
  Object.assign(globalThis, { CSS: { ...(globalThis.CSS ?? {}), escape: cssEscape } })
}

export function draw(ui: ReactElement) {
  const user = userEvent.setup()
  return { user, ...render(<UiProvider locale="ja">{ui}</UiProvider>) }
}
