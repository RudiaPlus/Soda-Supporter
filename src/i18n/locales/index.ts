import changes from './ja/changes.json' with { type: 'json' }
import common from './ja/common.json' with { type: 'json' }
import digest from './ja/digest.json' with { type: 'json' }
import events from './ja/events.json' with { type: 'json' }
import help from './ja/help.json' with { type: 'json' }
import keyPoints from './ja/keyPoints.json' with { type: 'json' }
import polls from './ja/polls.json' with { type: 'json' }
import pomodoro from './ja/pomodoro.json' with { type: 'json' }
import projects from './ja/projects.json' with { type: 'json' }
import reminders from './ja/reminders.json' with { type: 'json' }
import settings from './ja/settings.json' with { type: 'json' }
import tasks from './ja/tasks.json' with { type: 'json' }
import voice from './ja/voice.json' with { type: 'json' }
import web from './ja/web.json' with { type: 'json' }

// 画面の文字の一覧。日本語（ja）が元で、他の言語は同じ形のファイルを足す（CONTRIBUTING.md の「翻訳を追加する」）
// 言語を足したら resources に並べる。サーバーの設定に言語の選択が自動で出る

const ja = {
  changes,
  common,
  digest,
  events,
  help,
  keyPoints,
  polls,
  pomodoro,
  projects,
  reminders,
  settings,
  tasks,
  voice,
  web,
}

export const resources = { ja }

export type AppLocale = keyof typeof resources
export type Namespace = keyof typeof ja

export const DEFAULT_LOCALE: AppLocale = 'ja'
export const SUPPORTED_LOCALES = Object.keys(resources) as AppLocale[]
export const NAMESPACES = Object.keys(ja) as Namespace[]

/** 型の元にする言語。キーの書き間違いを型検査で見つけるため */
export type SourceResources = typeof ja
