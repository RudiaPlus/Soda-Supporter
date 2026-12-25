import { describe, expect, it } from 'vitest'
import { foldName, matchesName, needsSearch } from '../../src/core/search.ts'

describe('matchesName', () => {
  it('空なら全部当たる', () => {
    expect(matchesName('', 'はると')).toBe(true)
    expect(matchesName('   ', 'はると')).toBe(true)
  })

  it('ひらがな・カタカナ、全角・半角、大文字・小文字を区別しない', () => {
    expect(matchesName('ハル', 'はると')).toBe(true)
    expect(matchesName('はる', 'ハルト')).toBe(true)
    expect(matchesName('ﾊﾙﾄ', 'はると')).toBe(true)
    expect(matchesName('soda', 'ＳＯＤＡ部')).toBe(true)
    expect(matchesName('Ａｋｉ', 'aki_dev')).toBe(true)
  })

  it('空白で区切った語は、すべて含むときだけ当たる（全角の空白も）', () => {
    expect(matchesName('ソーダ　はる', 'チームソーダ', 'はると')).toBe(true)
    expect(matchesName('ソーダ みお', 'チームソーダ', 'はると')).toBe(false)
  })

  it('含まなければ当たらない', () => {
    expect(matchesName('みお', 'はると')).toBe(false)
  })

  it('長音や濁点はそのまま比べる', () => {
    expect(foldName('ソーダ')).toBe('そーだ')
    expect(matchesName('そた', 'ソーダ')).toBe(false)
  })
})

describe('needsSearch', () => {
  it('人が10人を超えるか、チームが8つを超えたら出す', () => {
    expect(needsSearch(10)).toBe(false)
    expect(needsSearch(11)).toBe(true)
    expect(needsSearch(3, 8)).toBe(false)
    expect(needsSearch(3, 9)).toBe(true)
  })
})
