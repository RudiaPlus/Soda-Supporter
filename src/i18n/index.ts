import i18next, { type TFunction } from 'i18next'
import { resolveLocale } from './locale.ts'
import { NAMESPACES, type Namespace } from './locales/index.ts'
import { i18nOptions } from './options.ts'

// Bot 側の翻訳。言語ごとに決めた t を、画面を作る関数（src/ui）に引数で渡す
// ui の関数がグローバルな言語を読まないのは、同じ時間に別の言語の人へ送ることがあるため

const instance = i18next.createInstance()
void instance.init(i18nOptions)

// どの分類のキーも `分類:キー` で書けるようにする（common だけは分類を省ける）
export type T = TFunction<Namespace[]>

/** その言語の t。用意していない言語なら既定の言語になる */
export function translatorFor(locale?: string | null): T {
  return instance.getFixedT(resolveLocale([locale]), NAMESPACES)
}

/** 日本語の t。テストと、言語が決まらない場所で使う */
export const tJa: T = translatorFor('ja')
