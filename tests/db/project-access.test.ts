import { beforeEach, describe, expect, it } from 'vitest'
import type { Database } from '../../src/db/client.ts'
import { createEvent, registerParticipant } from '../../src/db/events.ts'
import { canSeeProject, type ProjectViewer } from '../../src/db/project-access.ts'
import { createProject, setProjectVisibility } from '../../src/db/projects.ts'
import { joinProject, leaveProject } from '../../src/db/tasks.ts'
import { TEST_NOW } from '../helpers/context.ts'
import { memoryDatabase } from '../helpers/db.ts'

const GUILD = '100000000000000001'
const CHANNEL = '200000000000000002'
const ME = '300000000000000003'
const OWNER = '400000000000000004'
const ROLE = '600000000000000001'

let db: Database
let id: number
const viewer = (extra: Partial<ProjectViewer> = {}): ProjectViewer => ({
  userId: ME,
  manageGuild: false,
  roleIds: [],
  ...extra,
})
const see = (extra?: Partial<ProjectViewer>, channelId?: string) =>
  canSeeProject(db, id, viewer(extra), channelId)
const join = () =>
  joinProject(db, { projectId: id, userId: ME, displayName: 'わたし', role: 'member' }, TEST_NOW)
const makeEvent = () =>
  createEvent(
    db,
    {
      projectId: id,
      guildId: GUILD,
      joinMode: 'both',
      maxTeamSize: null,
      organizerRoleId: ROLE,
      createdBy: OWNER,
    },
    TEST_NOW,
  )

beforeEach(async () => {
  db = await memoryDatabase()
  const project = await createProject(
    db,
    { guildId: GUILD, channelId: CHANNEL, name: '制作', createdBy: OWNER },
    TEST_NOW,
  )
  id = project?.id ?? 0
})

describe('プロジェクトを見られる人', () => {
  it('はじめはメンバー・作った人・サーバーの管理者だけ', async () => {
    expect(await see()).toBe(false)
    expect(await see({ userId: OWNER })).toBe(true)
    expect(await see({ manageGuild: true })).toBe(true)
    await join()
    expect(await see()).toBe(true)
    await leaveProject(db, id, ME, TEST_NOW)
    expect(await see()).toBe(false)
  })

  it('公開にするとだれでも見られ、メンバーのみに戻せる', async () => {
    await setProjectVisibility(db, id, 'public', TEST_NOW)
    expect(await see()).toBe(true)
    await setProjectVisibility(db, id, 'members', TEST_NOW)
    expect(await see()).toBe(false)
  })

  it('コマンドは、ボードのあるチャンネルでなら使える', async () => {
    expect(await see({}, CHANNEL)).toBe(true)
    expect(await see({}, '200000000000000009')).toBe(false)
  })

  it('イベントは参加者と運営が見られ、運営ロールを外された人は見られない', async () => {
    await makeEvent()
    expect(await see()).toBe(false)
    // 運営のタスクを担当する人の行。ロールを外されても残る
    await join()
    expect(await see()).toBe(false)
    expect(await see({ roleIds: [ROLE] })).toBe(true)
    await registerParticipant(db, id, ME, 'わたし', TEST_NOW)
    expect(await see()).toBe(true)
  })
})
