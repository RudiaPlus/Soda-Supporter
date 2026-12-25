import type { T } from '../i18n/index.ts'
import type { SourceResources } from '../i18n/locales/index.ts'

// ソーダのセリフは翻訳ファイルの voice（src/i18n/locales/ja/voice.json）に集める
// 口調をそろえやすくするためと、場面ごとの言い回しを増やすときに1か所だけ触れば済むようにするため
// 口調のルールは docs/design.md の「ソーダの声」
// キャラクター性は暫定。作り直すときは voice.json を差し替えれば済むよう、他のファイルにセリフを書かない
// エラーや使えなくなったボタンの案内はここに置かない（common.json）。急いで読む文にセリフを混ぜないため

export type Random = () => number

export type LineKey = Exclude<keyof SourceResources['voice'], 'greeting'>

/**
 * 場面に合うセリフを1つ選ぶ
 * 乱数を引数で受け取るのは、テストで結果を固定するため
 */
export function say(t: T, key: LineKey, random: Random = Math.random): string {
  const options = t(`voice:${key}`, { returnObjects: true }) as readonly string[]
  // random() が 1 を返す実装に当たっても範囲外にならないよう丸める
  const index = Math.min(Math.floor(random() * options.length), options.length - 1)
  return options[index] ?? options[0] ?? ''
}

/** 時間帯に合わせたあいさつ。深夜は「こんばんは」より労いのほうが自然なので分けている */
export function greetingFor(t: T, hour: number): string {
  if (hour >= 5 && hour < 10) return t('voice:greeting.morning')
  if (hour >= 10 && hour < 17) return t('voice:greeting.day')
  if (hour >= 17) return t('voice:greeting.evening')
  return t('voice:greeting.lateNight')
}
