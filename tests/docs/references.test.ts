import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { is } from 'drizzle-orm'
import { getTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core'
import { describe, expect, it } from 'vitest'
import { ENV_KEYS } from '../../src/config/env.ts'
import { BASIC_PERMISSIONS, EVENT_PERMISSIONS } from '../../src/config/invite.ts'
import * as schema from '../../src/db/schema.ts'
import { commandDefinitions } from '../../src/interactions/index.ts'

// docs に書いた名前（リンク・コマンド・ファイル・環境変数・権限・保存するもの）が、実物と合っているか
// 文の正しさまでは分からないが、名前が変わったのに古いまま残るのは、ここで止められる
// どれを直せばよいかは docs/README.md の「何を変えたら、どこを直すか」

const ROOT = join(import.meta.dirname, '../..')
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8').replaceAll('\r\n', '\n')
const listed = (dir: string) =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' }).map((name) =>
    join(dir, name).replaceAll('\\', '/'),
  )

// docs/local と AGENTS.md は作者の手元だけのメモ。git に入らず、CI にも無い
const pages = [...readdirSync(ROOT), ...listed('docs'), ...listed('.github')]
  .filter((path) => path.endsWith('.md') && !path.startsWith('docs/local/'))
  // 変更履歴はリリースのときに自動で作られる
  .filter((path) => path !== 'CHANGELOG.md' && path !== 'AGENTS.md')
  .map((path) => [path, read(path)] as const)

const fileNames = new Set(
  ['src', 'scripts', 'tests', 'docs', '.github'].flatMap(listed).map((path) => basename(path)),
)

/** GitHub が見出しに付けるリンクの名前 */
const anchorOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, '')
    .replaceAll(' ', '-')
const anchorsOf = (text: string) =>
  new Set([...text.matchAll(/^#+ (.+)$/gm)].map((match) => anchorOf(match[1] as string)))

const slashNames = (text: string) =>
  new Set([...text.matchAll(/`\/([^\s`]+)/g)].map((match) => match[1] as string))

/** 見出しから、同じ深さの次の見出しまで */
const section = (text: string, title: string) => {
  const part = text.split(/^#{2,3} /m).find((body) => body.startsWith(`${title}\n`))
  if (!part) throw new Error(`「${title}」がありません`)
  return part
}

const scripts = JSON.parse(read('package.json')).scripts as Record<string, string>

describe.each(pages)('%s', (path, text) => {
  it('リンクの先と、その見出しがある', () => {
    const broken = [...text.matchAll(/\]\(([^)\s]+)\)|src="([^"]+)"/g)]
      .map((match) => (match[1] ?? match[2]) as string)
      .filter((link) => !/^(https?:|mailto:)/.test(link))
      .filter((link) => {
        const [file, anchor] = decodeURIComponent(link).split('#') as [string, string?]
        const target = file ? join(ROOT, dirname(path), file) : join(ROOT, path)
        if (!existsSync(target)) return true
        return anchor !== undefined && !anchorsOf(read(relative(ROOT, target))).has(anchor)
      })
    expect(broken).toEqual([])
  })

  it('リンクの後ろに書いた「見出し」が、その先にある', () => {
    const missing = [...text.matchAll(/\]\(([^)#\s]+\.md)\)\s*の「([^」]+)」/g)].filter(
      ([, file, title]) => {
        const target = join(ROOT, dirname(path), file as string)
        return existsSync(target) && !readFileSync(target, 'utf8').includes(title as string)
      },
    )
    expect(missing.map((match) => match[0])).toEqual([])
  })

  it('npm run の名前と、ファイルの名前が実際にある', () => {
    const commands = [...text.matchAll(/npm run ([\w:-]+)/g)].map((match) => match[1] as string)
    expect(commands.filter((name) => !(name in scripts))).toEqual([])
    const files = [...text.matchAll(/`([\w./-]+\.(?:tsx?|css|svg|png|mp3|ps1|bat|md))`/g)]
      .map((match) => match[1] as string)
      .filter((name) => name !== 'CHANGELOG.md')
    expect(
      files.filter((name) =>
        name.includes('/')
          ? !['', 'src', 'src/web/client', dirname(path)].some((base) =>
              existsSync(join(ROOT, base, name)),
            )
          : !fileNames.has(name) && !existsSync(join(ROOT, name)),
      ),
    ).toEqual([])
  })
})

it('環境変数は、配布の手順の表と .env.example に全部ある', () => {
  const keys = Object.values(ENV_KEYS).sort()
  const names = (text: string, pattern: RegExp) =>
    [...text.matchAll(pattern)].map((match) => match[1] as string).sort()
  expect(names(read('docs/deploy.md'), /^\| `(SODA_\w+)`/gm)).toEqual(keys)
  expect(names(read('.env.example'), /^(SODA_\w+)=/gm)).toEqual(keys)
})

it('目次に、機能とガイドのファイルが全部並んでいる', () => {
  const features = readdirSync(join(ROOT, 'docs/features'))
  expect(features.filter((name) => !read('docs/README.md').includes(`(features/${name})`))).toEqual(
    [],
  )
  const guides = readdirSync(join(ROOT, 'docs/guides')).filter(
    (name) => name.endsWith('.md') && name !== 'README.md',
  )
  expect(guides.filter((name) => !read('docs/guides/README.md').includes(`(${name})`))).toEqual([])
})

/** README の「できること」に書かないコマンド。理由を書く */
const NOT_IN_README: Record<string, string> = {
  reminders: '/remind で作ったものを見るだけ',
  'Reply later': '右クリックのメニュー。コマンドの形では書かない',
  'Add to key points': '右クリックのメニュー。コマンドの形では書かない',
}

type Named = { name: string; name_localizations?: Partial<Record<string, string | null>> | null }
type Definition = Named & { options?: readonly Named[] }

// 元の名前は英語で、日本語の Discord にだけ日本語の名前が出る。README もそれぞれの名前で書く
it('README の「できること」に、コマンドがその言語の名前で全部ある', () => {
  const definitions = commandDefinitions() as readonly Definition[]
  expect(Object.keys(NOT_IN_README).filter((n) => !definitions.some((d) => d.name === n))).toEqual(
    [],
  )
  const shown = definitions.filter(({ name }) => !(name in NOT_IN_README))
  const ja = (one: Named) => one.name_localizations?.ja ?? one.name
  expect([...slashNames(section(read('README.md'), 'できること'))].sort()).toEqual(
    shown.map(ja).sort(),
  )
  const english = read('README.en.md')
  expect([...slashNames(section(english, 'Features'))].sort()).toEqual(
    shown.map(({ name }) => name).sort(),
  )
  // 中の操作（/soda digest など）の名前も、英語の README では英語で書く
  const all = new Set(
    definitions.flatMap((d) => [d.name, ...(d.options ?? []).map((o) => `${d.name} ${o.name}`)]),
  )
  const written = [...english.matchAll(/`\/([^`]+)`/g)].map((match) => match[1] as string)
  expect(written.filter((name) => !all.has(name))).toEqual([])
})

/** Discord の英語の画面での権限の名前 */
const PERMISSION_EN: Record<string, string> = {
  ViewChannel: 'View Channels',
  SendMessages: 'Send Messages',
  ReadMessageHistory: 'Read Message History',
  ManageRoles: 'Manage Roles',
  ManageChannels: 'Manage Channels',
  PinMessages: 'Pin Messages',
  Connect: 'Connect',
  Speak: 'Speak',
}

it('README の「Bot の権限」は、招待で求めるものと同じ', () => {
  const rows = (text: string, split: RegExp) =>
    [...text.matchAll(/^\| ([^|]+?) +\| ([^|]+?) +\|/gm)]
      .slice(2)
      .flatMap(([, names, url]) => (names as string).split(split).map((name) => `${name}:${url}`))
  const expected = (name: (p: (typeof BASIC_PERMISSIONS)[number]) => string, urls: string[]) =>
    [BASIC_PERMISSIONS, EVENT_PERMISSIONS].flatMap((list, i) =>
      list.map((permission) => `${name(permission)}:${urls[i]}`),
    )
  expect(rows(section(read('README.md'), 'Bot の権限'), /・/)).toEqual(
    expected((p) => p.label, ['基本', 'イベントも使う']),
  )
  expect(rows(section(read('README.en.md'), 'Bot permissions'), /, /)).toEqual(
    expected((p) => PERMISSION_EN[p.name] ?? p.name, ['Basic', 'With events']),
  )
})

/** README のクレジットでの名前が、パッケージの名前と違うもの */
const CREDIT_NAMES: Record<string, string> = {
  '@fontsource-variable/noto-sans-jp': 'Noto Sans JP',
  '@internationalized/date': 'React Aria Components',
  '@libsql/client': 'libSQL client',
  '@testing-library/dom': 'Testing Library',
  '@testing-library/react': 'Testing Library',
  '@testing-library/user-event': 'Testing Library',
  '@biomejs/biome': 'Biome',
  'chrono-node': 'chrono',
  'drizzle-orm': 'Drizzle ORM',
  'drizzle-kit': 'Drizzle Kit',
  'lucide-react': 'Lucide',
  'playwright-core': 'Playwright',
  'react-aria-components': 'React Aria Components',
  'react-dom': 'React',
}

it('使っているライブラリは、README のクレジットに全部ある', () => {
  const { dependencies, devDependencies } = JSON.parse(read('package.json'))
  const credits = read('README.md').split('## クレジット')[1]?.toLowerCase() ?? ''
  const missing = Object.keys({ ...dependencies, ...devDependencies })
    // 型だけのパッケージは、元のライブラリの分に含める
    .filter((name) => !name.startsWith('@types/'))
    .filter((name) => !credits.includes(`[${(CREDIT_NAMES[name] ?? name).toLowerCase()}]`))
  expect(missing).toEqual([])
})

/** DB の表と、プライバシーポリシーの「保存するもの」の行。表を足したら、どの行に書いたかをここに足す */
const STORED: Record<string, string> = {
  reminders: 'リマインダー・あとで返信',
  key_points: '要点',
  key_point_boards: '要点',
  projects: 'プロジェクト・締め切り',
  deadlines: 'プロジェクト・締め切り',
  deadline_alerts: 'プロジェクト・締め切り',
  project_favorites: 'プロジェクト・締め切り',
  polls: '予定合わせ',
  poll_candidates: '予定合わせ',
  poll_answers: '予定合わせ',
  pomodoros: 'ポモドーロ',
  member_digests: '毎日のまとめ',
  events: 'イベントとチーム',
  event_participants: 'イベントとチーム',
  teams: 'イベントとチーム',
  team_members: 'イベントとチーム',
  tasks: 'タスクと提出',
  submissions: 'タスクと提出',
  project_members: 'タスクと提出',
  help_requests: 'ヘルプの依頼',
  change_notices: '変更のお知らせ',
  feature_settings: '設定',
  guild_preferences: '設定',
  web_sessions: 'Web ダッシュボード',
}

it('DB の表は、どれもプライバシーポリシーに書いてある', () => {
  const tables = Object.values(schema)
    .filter((value) => is(value, SQLiteTable))
    .map((table) => getTableConfig(table as SQLiteTable).name)
  expect(tables.sort()).toEqual(Object.keys(STORED).sort())
  const policy = read('docs/privacy.md')
  const missing = [...new Set(Object.values(STORED))].filter(
    (row) => !new RegExp(`^\\| ${row} +\\|`, 'm').test(policy),
  )
  expect(missing).toEqual([])
})
