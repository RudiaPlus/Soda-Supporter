// 名前での絞り込み（docs/features/events.md・web-dashboard.md）
// Discord の表示名は全角・半角、ひらがな・カタカナ、大文字・小文字がまちまちなので、そろえてから比べる

// これより多いときだけ検索欄を出す。少ないうちは見れば分かり、欄が場所を取るだけなので
export const SEARCH_MIN_PEOPLE = 10
export const SEARCH_MIN_TEAMS = 8

// カタカナの「ァ」〜「ヶ」は、同じ音のひらがなと文字コードが 0x60 ずれている
// 正規表現に文字の範囲を書くと、カタカナが文字のまま残り日本語の直書きのテストに掛かるため、コードで比べる
const KATAKANA_FIRST = 0x30a1
const KATAKANA_LAST = 0x30f6
const KANA_GAP = 0x60

/** 比べるための形。全角英数・半角カナは NFKC でそろえ、カタカナはひらがなにする */
export function foldName(text: string): string {
  let out = ''
  for (const char of text.normalize('NFKC').toLowerCase()) {
    const code = char.charCodeAt(0)
    out +=
      code >= KATAKANA_FIRST && code <= KATAKANA_LAST ? String.fromCharCode(code - KANA_GAP) : char
  }
  return out
}

/** 空白で区切った語をすべて含めば当たり。「ソーダ はると」でチーム名と人の名前の両方から絞れる */
export function matchesName(query: string, ...names: readonly string[]): boolean {
  const words = foldName(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const haystack = names.map(foldName).join('\n')
  return words.every((word) => haystack.includes(word))
}

/** 検索欄を出すか */
export function needsSearch(people: number, teams = 0): boolean {
  return people > SEARCH_MIN_PEOPLE || teams > SEARCH_MIN_TEAMS
}
