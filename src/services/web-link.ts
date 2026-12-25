// Web の外向きの URL。ボードに「Web で開く」を付けるときに使う
// ボードはコマンド・Web・見回りの12か所から描き直すので、引数で渡して回さずに起動のときに1回だけ入れる
// 入れていない（SODA_WEB_BASE_URL が無い）ときは、ボードにボタンを付けない

let base: string | undefined

export function setWebBaseUrl(url: string | undefined): void {
  base = url
}

export function webBaseUrl(): string | undefined {
  return base
}
