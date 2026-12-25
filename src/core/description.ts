// 締め切りの「提出物の説明」とタスクの「説明」。何を提出すれば完了かを書いておくもの（docs/features/tasks.md）
// 利用者が書いた文なので、HTML や Markdown として扱わず、https の URL だけをリンクにする

export const DESCRIPTION_MAX = 500

/** 入力を読む。空なら null（説明なし）、長すぎる・文字でないものは undefined */
export function parseDescription(value: unknown): string | null | undefined {
  if (value === null) return null
  if (typeof value !== 'string') return undefined
  // Windows と Discord では改行の書き方が違う。長さと見た目がそろうよう、1つにする
  const text = value.replace(/\r\n?/g, '\n').trim()
  if (text.length > DESCRIPTION_MAX) return undefined
  return text === '' ? null : text
}

export type DescriptionPart = { text: string; href?: string }

// 日本語の句読点と括弧、全角の記号の前で切る。URL のあとに空白を入れずに文を続けることが多いため
const URLS = /https:\/\/[^\s<>\u0022\u3000-\u303f\uff00-\uff60]+/gi

/** 文のすぐ後ろに付いた記号は URL に含めない。「(https://…)」の閉じ括弧も、対になる開き括弧が無ければ外す */
function trimUrl(raw: string): string {
  let url = raw.replace(/[.,!?:;']+$/, '')
  while (url.endsWith(')') && url.split(')').length > url.split('(').length) {
    url = url.slice(0, -1).replace(/[.,!?:;']+$/, '')
  }
  return url
}

/** 文を、ふつうの文字と https のリンクに分ける。つなげると元の文に戻る */
export function descriptionParts(text: string): DescriptionPart[] {
  const parts: DescriptionPart[] = []
  let end = 0
  for (const match of text.matchAll(URLS)) {
    const url = trimUrl(match[0])
    if (!URL.canParse(url)) continue
    if (match.index > end) parts.push({ text: text.slice(end, match.index) })
    parts.push({ text: url, href: url })
    end = match.index + url.length
  }
  if (end < text.length) parts.push({ text: text.slice(end) })
  return parts
}

/**
 * ボードに出す短い形。改行は空白にし、長ければ切って「…」を付ける
 * URL の途中では切らない。切れた URL を押すと、別の場所が開くため
 */
export function descriptionExcerpt(text: string, max: number): string {
  let left = max
  let out = ''
  for (const part of descriptionParts(text.replace(/\s+/g, ' '))) {
    // 絵文字の途中で切らないよう、文字の単位で数える
    const chars = [...part.text]
    if (chars.length <= left) {
      out += part.text
      left -= chars.length
      continue
    }
    // 先頭が長い URL だけのときは、何も出ないより全部出すほうがよい
    if (part.href) return out === '' ? part.text : `${out.trimEnd()}…`
    return `${out}${chars.slice(0, left).join('').trimEnd()}…`
  }
  return out
}
