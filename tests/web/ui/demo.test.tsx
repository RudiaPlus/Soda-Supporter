// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Credit } from '../../../src/web/client/Credit.tsx'
import { DemoNote, useDemoLinks } from '../../../src/web/client/Demo.tsx'
import { AccountRow } from '../../../src/web/client/Menu.tsx'
import { UiProvider } from '../../../src/web/client/ui/index.ts'

// 公開するデモのサイトだけの表示。印（data-demo）が無い、ふだんの画面では何も変わらない

const GUIDE = 'https://example.com/guides/host-your-own.md'
const me = {
  user: { id: '1', username: 'デモの利用者', avatarUrl: null },
  guilds: [],
  limited: true,
  hostGuideUrl: GUIDE,
}

function Page() {
  useDemoLinks(GUIDE)
  return (
    <>
      <DemoNote guideUrl={GUIDE} />
      <AccountRow me={me} onLogout={() => {}} />
      <a href="https://discord.com/channels/1/2" target="_blank" rel="noreferrer">
        Discord で開く
      </a>
      <Credit />
    </>
  )
}
const open = () =>
  render(
    <UiProvider locale="ja">
      <Page />
    </UiProvider>,
  )
/** 押したときに、ブラウザがリンクを開くか */
const opens = (name: RegExp) => fireEvent.click(screen.getByRole('link', { name }))

afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.demo
})

it('ふだんの画面には、デモの説明を出さず、リンクも止めない', () => {
  open()
  expect(screen.queryByText('デモを表示しています')).toBeNull()
  expect(screen.getByRole('button', { name: 'ログアウト' })).toBeTruthy()
  expect(opens(/Discord で開く/)).toBe(true)
})

describe('デモのサイト', () => {
  beforeEach(() => {
    document.documentElement.dataset.demo = ''
  })

  it('説明を出し、戻れなくなるログアウトは出さない', () => {
    open()
    expect(screen.getByText('デモを表示しています')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'ログアウト' })).toBeNull()
  })

  it('Discord のリンクは開かずに知らせ、ガイドとソースコードは開く', async () => {
    open()
    expect(opens(/自分でソーダを動かす/)).toBe(true)
    expect(opens(/GitHub/)).toBe(true)
    expect(opens(/Discord で開く/)).toBe(false)
    expect(await screen.findByText('デモでは、このリンクは開けません。')).toBeTruthy()
  })
})
