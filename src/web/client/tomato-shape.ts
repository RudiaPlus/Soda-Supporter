// 青いトマトの形（viewBox 0 0 120 120）。Web のタイマーの絵と、Discord に登録する絵文字の両方がここから作る
// トマトはポモドーロの由来。色はソーダ色にして、ソーダの画面になじませる

export const TOMATO_VIEWBOX = 120

// 実。少し横に広く、上が軽くへこむ。中心は (60, 68)
export const TOMATO_BODY =
  'M60 42 C74 36 96 44 96 68 C96 90 80 100 60 100 C40 100 24 90 24 68 C24 44 46 36 60 42 Z'

// へた（5枚のがく）と軸。トマトに見える一番の手がかりなので、実より濃い色で描く
export const TOMATO_CALYX =
  'M60 43 L47 36 L55 45 L41 47 L56 49 L52 57 L60 50 L68 57 L64 49 L79 47 L65 45 L73 36 Z'
export const TOMATO_STEM = 'M60 44 L60 32'

// 残り時間の輪。実の外側を回る。線の太さ（4）の半分も含めて viewBox に収める（下が見切れていた）
export const RING = { cx: 60, cy: 64, r: 52 } as const

// 塗りが入る範囲（実のいちばん上〜いちばん下）
export const FILL_TOP = 40
export const FILL_BOTTOM = 100

// 泡が入る範囲（実の中）
export const BODY_TOP = 52
export const BODY_BOTTOM = 96
