import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resources } from '../../src/i18n/locales/index.ts'

// 画面の言葉の決まり（docs/design.md の「文の型」と docs/glossary.md）を確かめる
// 読み直しだけでは、前に直した言い方が新しい文言でまた戻ってくるため

/** 決まりに合わない文言のうち、残すもの。キーと理由を書く。直したら消す */
const ALLOWED: Record<string, string> = {
  'events:command.openOption.description':
    'Discord の選択肢に True・False と出るので、同じ文字で書く',
  'projects:calendar.note': 'コマンドの入力欄に True と出るので、同じ文字で書く',
}
const ALLOWED_MAX = 10

/** 用語表の「使わない言葉」のうち、別の意味でも使うので、文字だけでは見分けられないもの */
const OTHER_MEANINGS: Record<string, string> = {
  作る: '文の中の動詞（「タスクを作る」）。ボタンと見出しは「作成」',
  作業: 'ポモドーロの作業中',
  完了: 'タスク・締め切りの完了',
  済み: '提出済み・確認済み・確定済み',
  削除: 'プロジェクト・イベント・チームの削除',
  消す: '「取り消す」の一部。自分のデータや回答にも使う',
  出す: '「提出する」の一部ではないが、募集やお知らせにも使う動詞',
  出し直す: '「提出し直す」の一部',
  提出物: '締め切りに提出したもの',
  メモ: '要点に付ける一言',
  通知: 'ブラウザ通知',
}

/** 使わない言葉を含むが、使ってよい言い方。先に取り除いてから探す */
const ALLOWED_PHRASES = ['ゲームジャム', '期限切れ', '期限後に提出', 'ピン留め']

/** 活用しても見つけられるように、語尾を落として探す言葉 */
const STEMS: Record<string, string> = {
  割り振る: '割り振',
  変える: '変え',
  まだに戻す: 'まだに戻',
}

const VAGUE = ['ようです', 'かもしれません', 'うまく', '少し時間をおいて']
const CODE_VALUES = /\b(true|false|null)\b/i
// 励ましはソーダのセリフ（voice）だけ。知らせに混ぜると、何が起きたのかが埋もれるため
const CHEERS = ['おつかれさま', '応援']

/** 用語表の「使わない言葉」の列。表に足した言葉が、そのままテストに入るように、表から読む */
function glossaryWords(): string[] {
  const text = readFileSync(join(import.meta.dirname, '../../docs/glossary.md'), 'utf8')
  return text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .slice(2)
    .flatMap((line) => (line.split('|')[2] ?? '').split('、'))
    .map((word) => word.trim())
    .filter(Boolean)
}

const GLOSSARY = glossaryWords()
const SEARCHED = GLOSSARY.filter((word) => !(word in OTHER_MEANINGS)).map(
  (word) => STEMS[word] ?? word,
)

function problemsOf(key: string, text: string): string[] {
  const rest = ALLOWED_PHRASES.reduce((left, phrase) => left.replaceAll(phrase, ''), text)
  // 差し込みの名前（{{name}}）は画面に出ない
  const shown = text.replaceAll(/\{\{.*?\}\}/g, '')
  return [
    ...VAGUE.filter((word) => text.includes(word)),
    ...(CODE_VALUES.test(shown) ? ['コードの値'] : []),
    ...(key.startsWith('voice:') ? [] : CHEERS.filter((word) => text.includes(word))),
    ...SEARCHED.filter((word) => rest.includes(word)),
    ...(text.split('ください').length > 2 ? ['「ください」が2回以上'] : []),
  ]
}

function flatten(value: unknown, key: string): [string, string][] {
  if (typeof value === 'string') return [[key, value]]
  return Object.entries(value as object).flatMap(([name, child]) =>
    flatten(child, key.endsWith(':') ? key + name : `${key}.${name}`),
  )
}

const messages = Object.entries(resources.ja).flatMap(([ns, tree]) => flatten(tree, `${ns}:`))

describe('画面の言葉の決まり', () => {
  const found = new Map(
    messages
      .map(([key, text]) => [key, problemsOf(key, text)] as const)
      .filter(([, problems]) => problems.length > 0),
  )

  it('決まりに合わない文言が無い（許したものを除く）', () => {
    expect([...found].filter(([key]) => !(key in ALLOWED))).toEqual([])
  })

  it('許可の一覧は、残っているものだけで、10件以下', () => {
    expect(Object.keys(ALLOWED).filter((key) => !found.has(key))).toEqual([])
    expect(Object.keys(ALLOWED).length).toBeLessThanOrEqual(ALLOWED_MAX)
  })

  it('用語表を読めていて、別の意味の一覧は用語表の言葉だけ', () => {
    expect(GLOSSARY.length).toBeGreaterThan(30)
    expect(
      Object.keys({ ...OTHER_MEANINGS, ...STEMS }).filter((w) => !GLOSSARY.includes(w)),
    ).toEqual([])
  })
})

describe('problemsOf', () => {
  it('ぼかし・コードの値・励まし・使わない言葉・重ねたお願いを見つける', () => {
    expect(problemsOf('web:x', 'もう無いようです')).toEqual(['ようです'])
    expect(problemsOf('web:x', '`募集中にする:False`')).toEqual(['コードの値'])
    expect(problemsOf('web:x', 'おつかれさまでした。')).toEqual(['おつかれさま'])
    expect(problemsOf('web:x', '運営が割り振ります。')).toContain('割り振')
    expect(problemsOf('web:x', '見てください。押してください。')).toEqual(['「ください」が2回以上'])
  })

  it('セリフの励まし、使ってよい言い方、差し込みの名前は通す', () => {
    expect(problemsOf('voice:x', 'おつかれさまです。')).toEqual([])
    expect(problemsOf('web:x', 'ゲームジャム・期限切れ')).toEqual([])
    expect(problemsOf('web:x', '{{null}}件')).toEqual([])
  })
})
