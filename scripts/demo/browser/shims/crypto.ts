// node:crypto の代わり。サーバーのコードがデモで使う分だけ
// 守るものの無いデモなので、同じ動きをすれば足りる。Bot や手元のサーバーでは使わない

export const randomBytes = (size: number) => ({
  toString: (_encoding: 'base64url') =>
    btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(size))))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replaceAll('=', ''),
})

export const timingSafeEqual = (a: Uint8Array, b: Uint8Array) => a.every((x, i) => x === b[i])

/** ボードの中身が前と同じかを見分けるのに使う。元の文をそのまま返しても見分けられる */
export const createHash = (_algorithm: string) => {
  let all = ''
  const hash = {
    update(text: string) {
      all += text
      return hash
    },
    digest: (_encoding: 'hex') => all,
  }
  return hash
}
