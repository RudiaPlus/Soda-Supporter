// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { ApiHelpRequest, ApiTaskDeadline } from '../../../src/web/api-types.ts'
import '../../../src/web/client/i18n.ts'
import { HelpForm, HelpList } from '../../../src/web/client/projects/Help.tsx'
import { AddTask, TaskBox } from '../../../src/web/client/projects/TaskBox.tsx'
import { draw } from './render.tsx'

const NOW = new Date('2026-12-21T00:00:00Z')
const DEADLINE: ApiTaskDeadline = {
  id: 1,
  title: 'アルファ版',
  description: null,
  dueAt: '2026-12-24T00:00:00Z',
  status: 'open',
  allDone: false,
  submission: null,
}

function Box() {
  const [open, setOpen] = useState(true)
  return (
    <TaskBox
      deadline={DEADLINE}
      count={2}
      open={open}
      submits
      now={NOW}
      onToggle={() => setOpen(!open)}
    >
      <button type="button">中のボタン</button>
    </TaskBox>
  )
}

describe('締め切りの箱', () => {
  it('締め切りだと分かる言葉が付き、名前を押すと中身だけが畳まれ、上に出すものは変わらない', async () => {
    const { user, container } = draw(<Box />)
    const toggle = screen.getByRole('button', { name: 'アルファ版' })
    const head = container.querySelector('.task-box-head')
    const before = head?.textContent
    for (const text of ['締め切り', 'タスク 2件', '未提出']) expect(before).toContain(text)
    toggle.focus()
    await user.keyboard('{Enter}')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await waitFor(() => expect(screen.queryByRole('button', { name: '中のボタン' })).toBeNull())
    expect(head?.textContent).toBe(before)
    // 押したところに残る
    expect(document.activeElement).toBe(toggle)
  })
})

describe('タスクを足す行', () => {
  it('続けて足せて、Esc で閉じると開いたボタンに戻る', async () => {
    const onAdd = vi.fn(async () => true)
    const { user } = draw(<AddTask deadlineTitle="アルファ版" onAdd={onAdd} />)
    await user.click(screen.getByRole('button', { name: '「アルファ版」にタスクを追加' }))
    await user.keyboard('敵の動き{Enter}')
    const input = screen.getByRole<HTMLInputElement>('textbox')
    await waitFor(() => expect(input.value).toBe(''))
    await user.keyboard('効果音{Enter}')
    await waitFor(() =>
      expect(onAdd.mock.calls).toEqual([
        [{ title: '敵の動き', description: null }],
        [{ title: '効果音', description: null }],
      ]),
    )
    await user.keyboard('{Escape}')
    const button = screen.getByRole('button', { name: '「アルファ版」にタスクを追加' })
    expect(document.activeElement).toBe(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  })

  it('開いているあいだは開いた状態になり、もう一度押すと閉じる', async () => {
    const { user } = draw(<AddTask deadlineTitle={null} onAdd={async () => true} />)
    const button = screen.getByRole('button', { name: 'タスクを追加' })
    await user.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('textbox')).toBeTruthy()
    await user.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  })

  it('「説明を追加」を押すと欄が開いてそこへ移り、足したら名前だけの欄に戻る', async () => {
    const onAdd = vi.fn(async () => true)
    const { user } = draw(<AddTask deadlineTitle={null} onAdd={onAdd} />)
    await user.click(screen.getByRole('button', { name: 'タスクを追加' }))
    await user.keyboard('敵の動き')
    expect(screen.queryByRole('textbox', { name: '説明' })).toBeNull()
    await user.click(screen.getByRole('button', { name: '説明を追加' }))
    const area = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '説明' })
    expect(document.activeElement).toBe(area)
    // 欄の中の Enter は改行。送るのはボタン
    await user.keyboard('歩く{Enter}止まる')
    await user.click(screen.getByRole('button', { name: '追加' }))
    await waitFor(() =>
      expect(onAdd.mock.calls).toEqual([[{ title: '敵の動き', description: '歩く\n止まる' }]]),
    )
    await waitFor(() => expect(screen.queryByRole('textbox', { name: '説明' })).toBeNull())
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'タスクの名前' }))
    expect(screen.getByRole('button', { name: '説明を追加' })).toBeTruthy()
  })

  it('足せなかったら、書いた名前を残す', async () => {
    const { user } = draw(<AddTask deadlineTitle={null} onAdd={async () => false} />)
    await user.click(screen.getByRole('button', { name: 'タスクを追加' }))
    await user.keyboard('敵の動き{Enter}')
    expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('敵の動き')
  })
})

const request = (id: number, content: string, url: string | null = null): ApiHelpRequest => ({
  id,
  taskId: null,
  content,
  by: 'はると',
  at: '2026-12-21T00:00:00Z',
  url,
})

function HelpScreen({ onEmptied }: { onEmptied: () => void }) {
  const [requests, setRequests] = useState([request(1, '1つめ'), request(2, '2つめ')])
  return (
    <HelpList
      requests={requests}
      tasks={[]}
      canResolve
      onResolve={async ({ id }) => {
        setRequests((rows) => rows.filter((row) => row.id !== id))
        return true
      }}
      onEmptied={onEmptied}
    />
  )
}

describe('ヘルプを依頼', () => {
  it('欄へ移って書け、空では送れない。失敗しても書いた内容は残る', async () => {
    const onSend = vi.fn(async () => false)
    const onClose = vi.fn()
    const { user } = draw(<HelpForm label="ヘルプを依頼" onSend={onSend} onClose={onClose} />)
    const area = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'どこで止まっているか' })
    expect(document.activeElement).toBe(area)
    const send = screen.getByRole<HTMLButtonElement>('button', { name: '依頼する' })
    await user.keyboard('  {Enter}')
    expect(send.disabled).toBe(true)
    await user.keyboard('動かない')
    await user.click(send)
    expect(onSend.mock.calls).toEqual([['動かない']])
    expect(area.value).toContain('動かない')
    await user.click(area)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('解決すると次の依頼のボタンへ移り、最後の1件なら外に任せる', async () => {
    const onEmptied = vi.fn()
    const { user, container } = draw(<HelpScreen onEmptied={onEmptied} />)
    const button = (id: number) => container.querySelector<HTMLElement>(`[data-help="${id}"]`)
    button(1)?.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(document.activeElement).toBe(button(2)))
    expect(onEmptied).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(onEmptied).toHaveBeenCalledTimes(1))
  })

  it('解決できない人にはボタンを出さず、投稿があるものだけ Discord で開ける', () => {
    draw(
      <HelpList
        requests={[request(1, 'a'), request(2, 'b', 'https://discord.com/channels/1/2/3')]}
        tasks={[]}
        canResolve={false}
        onResolve={async () => true}
        onEmptied={() => {}}
      />,
    )
    expect(screen.queryByRole('button', { name: '解決済みにする' })).toBeNull()
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      'https://discord.com/channels/1/2/3',
    ])
  })
})
