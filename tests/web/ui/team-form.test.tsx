// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiEvent } from '../../../src/web/api-types.ts'
import { api } from '../../../src/web/client/api.ts'
import '../../../src/web/client/i18n.ts'
import { AddTeam } from '../../../src/web/client/projects/TeamForm.tsx'
import { draw } from './render.tsx'

const ROLE = '700000000000000001'
const EVENT: ApiEvent = {
  id: 1,
  name: 'ゲームジャム',
  status: 'active',
  channelName: null,
  boardUrl: null,
  joinMode: 'both',
  maxTeamSize: 4,
  registrationOpen: true,
  formationLocked: false,
  canManage: true,
  canEditRole: true,
  canDelete: true,
  eventsInviteUrl: null,
  organizerRoleId: null,
  channelId: '100000000000000001',
  teams: [],
  participants: [],
}

const teamPlaces = vi.spyOn(api, 'teamPlaces')
beforeEach(() => {
  teamPlaces.mockReset()
  teamPlaces.mockResolvedValue({
    roles: [{ id: ROLE, name: '1班', blocked: null, usedBy: null }],
    text: [],
    voice: [],
  } as unknown as Awaited<ReturnType<typeof api.teamPlaces>>)
})

const select = (name: string) => screen.getByRole<HTMLSelectElement>('combobox', { name })
const nameField = () => screen.getByRole<HTMLInputElement>('textbox', { name: '名前' })
const openForm = async (event: ApiEvent, onAdd: Parameters<typeof AddTeam>[0]['onAdd']) => {
  const drawn = draw(<AddTeam guildId="1" event={event} onAdd={onAdd} />)
  await drawn.user.click(screen.getByRole('button', { name: 'チームを追加' }))
  await waitFor(() => expect(document.activeElement).toBe(nameField()))
  return drawn
}

describe('チームを追加する欄', () => {
  it('名前・定員・ロールとチャンネルを1つのフォームで送り、続けて追加できる', async () => {
    const onAdd = vi.fn(async () => true)
    const { user } = await openForm(EVENT, onAdd)
    await user.keyboard('1班')
    await user.selectOptions(select('定員'), '5')
    await waitFor(() => expect(select('ロール').disabled).toBe(false))
    await user.selectOptions(select('ロール'), ROLE)
    await user.selectOptions(select('ボイスチャンネル'), 'none')
    await user.click(screen.getByRole('button', { name: '追加' }))
    await waitFor(() => expect(nameField().value).toBe(''))
    expect(document.activeElement).toBe(nameField())
    // 使ったロールは戻し、定員と「使わない」は残す
    expect(select('ロール').value).toBe('create')
    await user.keyboard('2班{Enter}')
    await waitFor(() =>
      expect(onAdd.mock.calls).toEqual([
        [{ name: '1班', capacity: 5, places: { role: ROLE, text: 'create', voice: 'none' } }],
        [{ name: '2班', capacity: 5, places: { role: 'create', text: 'create', voice: 'none' } }],
      ]),
    )
  })

  it('サーバーの管理者でなければ、ロールとチャンネルを出さず、送りもしない', async () => {
    const onAdd = vi.fn(async () => true)
    const { user } = await openForm({ ...EVENT, canEditRole: false }, onAdd)
    expect(screen.queryByRole('combobox', { name: 'ロール' })).toBeNull()
    await user.keyboard('1班{Enter}')
    await waitFor(() => expect(onAdd.mock.calls).toEqual([[{ name: '1班', capacity: null }]]))
    expect(teamPlaces).not.toHaveBeenCalled()
  })

  it('追加できなかったら、書いたものを残す', async () => {
    const { user } = await openForm(EVENT, async () => false)
    await user.selectOptions(select('定員'), '3')
    await user.type(nameField(), '1班{Enter}')
    expect(nameField().value).toBe('1班')
    expect(select('定員').value).toBe('3')
  })

  it('Esc で閉じると開いたボタンに戻り、開き直すと空の欄になる', async () => {
    const { user } = await openForm(EVENT, async () => true)
    await user.keyboard('1班{Escape}')
    const button = screen.getByRole('button', { name: 'チームを追加' })
    expect(document.activeElement).toBe(button)
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
    await user.click(button)
    expect(nameField().value).toBe('')
  })
})
