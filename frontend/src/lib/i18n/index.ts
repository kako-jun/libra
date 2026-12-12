// 多言語化(Issue #208)の枠組み。方式は Issue の推奨 B: 自作の軽い型付き辞書 + t() + 言語 signal。
// 依存は増やさない。辞書(ja.ts / en.ts)は静的に import するので、全言語が最初から
// バンドル(= PWA の precache)に入り、オフラインでも言語を切り替えられる。
//
// キーは日本語の原文文字列そのもの。ja.ts は「キー=値」の恒等辞書で、en.ts は
// 同じキーを全て持たなければならない(下の `enDict` の型で、英語に無いキーは型エラーになる)。
// t() はプレースホルダ {name} を params で置換する(ICU 的な機能は持たない。必要になったら足す)。

import { createSignal } from 'solid-js'
import { JA } from './ja'
import { EN } from './en'

export type Locale = 'ja' | 'en'
export const LOCALES: readonly Locale[] = ['ja', 'en']

export type MessageKey = keyof typeof JA

// 英語辞書は日本語の全キーを持つこと。キーが欠けるとここで型エラーになる
const enDict: Record<MessageKey, string> = EN

const dictionaries: Record<Locale, Record<MessageKey, string>> = { ja: JA, en: enDict }

/**
 * 現在の言語。既定は日本語(単体テスト・e2e は日本語で動く前提)。
 * 起動時に App が、保存済み設定 → 端末の言語検出 の順で setLocale する。
 * Solid の signal なので、言語を切り替えると t() を読んでいる画面はその場で描き直される。
 */
const [localeSignal, setLocaleSignal] = createSignal<Locale>('ja')
export const locale = localeSignal

export function setLocale(next: Locale): void {
  setLocaleSignal(next)
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next === 'en' ? 'en' : 'ja'
    document.title =
      next === 'en' ? 'Libra - Bedside Communication' : 'Libra - ベッドサイドコミュニケーション'
  }
}

export function currentLocale(): Locale {
  return localeSignal()
}

/** 端末の言語から初回の言語を決める。英語なら英語、それ以外は日本語(基準言語) */
export function detectLocale(
  nav: { language?: string } | undefined = typeof navigator !== 'undefined' ? navigator : undefined,
): Locale {
  const lang = (nav?.language ?? '').toLowerCase()
  return lang === 'en' || lang.startsWith('en-') ? 'en' : 'ja'
}

/** 読み上げ(SpeechSynthesisUtterance.lang)に渡す言語タグ */
export function speechLang(loc: Locale = localeSignal()): string {
  return loc === 'en' ? 'en-US' : 'ja-JP'
}

/** 数値の書式(利用回数の桁区切りなど)。言語に合わせて Intl に任せる */
export function formatNumber(value: number, loc: Locale = localeSignal()): string {
  return value.toLocaleString(loc === 'en' ? 'en-US' : 'ja-JP')
}

/**
 * 辞書から文を引く。日本語のときはキー(=原文)そのものが返るので、外出し前と表示が同一になる。
 * params の {name} を置換する。辞書に無い文字列はそのまま返す(型の上では MessageKey のみ受け付ける)。
 */
/**
 * 動的な文字列(フレーズの既定ラベル・文など、リテラルでないもの)を辞書で引く版。
 * 辞書に無い文字列はそのまま返す(介助者が編集した言葉は翻訳しない)。
 */
export function tx(value: string, params?: Record<string, string | number>): string {
  const dict = dictionaries[localeSignal()] as Record<string, string>
  const raw = dict[value] ?? value
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (whole, name: string) =>
    params[name] !== undefined ? String(params[name]) : whole,
  )
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const raw = dictionaries[localeSignal()][key] ?? key
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (whole, name: string) =>
    params[name] !== undefined ? String(params[name]) : whole,
  )
}
