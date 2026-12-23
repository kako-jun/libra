// 定型フレーズの検査と、伝える文の組み立て(痛みの強さ・緊急の主文)。
// 定型フレーズそのもの(言葉と並び)の正本は、パネル定義の標準ツリー(docs/masumel/libra-standard.{ja,en}.yaml。
// Issue #239 段 2)で、組み立ては lib/menus.ts、置き場は lib/panelTree.ts。
// 正本: docs/requirements.md §4.4, §4.5, §6 / Issue #8
//
// phraseProblemKind(と文にした phraseProblem)は、介助者が「パネル」タブの編集画面で書いた言葉や、取り込んだ
// パネル定義の言葉が表示に使えるかを決める(使えない言葉は検査のエラーにして、パネル定義に保存しない。
// lib/panelTree.ts の checkPanels)。緊急・戻る・はい・いいえは menus.ts が構造で差し込むので、
// 編集内容がどうであっても位置は変わらない。

import { currentLocale, t, translateIn, tx, type Locale } from './i18n'

/** 検査する言葉(表示ラベルと伝える文) */
export interface PhraseWords {
  label: string
  text: string
}

/** 1画面の項目数(緊急・戻る・遷移項目を含む)の上限(requirements.md §4.1) */
export const SCREEN_ITEM_LIMIT = 8

export const PHRASE_LABEL_MAX = 20
export const PHRASE_TEXT_MAX = 100

/** 編集で作らせない表示ラベル(応答や操作と取り違える・位置を奪うのを防ぐ) */
const RESERVED_LABELS = ['戻る', 'はい', 'いいえ']

/** 緊急と取り違えさせない。ラベルにこれらを含む項目は作れない */
const EMERGENCY_WORDS = ['緊急', 'きんきゅう', 'キンキュウ']
/** 緊急の主文(上部の緊急表示・読み上げ・緊急と同じ文の拒否判定の正本)。本文なので句点を付ける(requirements.md §4.1.3) */
export const EMERGENCY_MESSAGE = '緊急です。来てください。'

/** 句読点・「…」「・」の有無や違いで同一判定を回避されないよう、比較用にこれらと空白を除く */
function stripPunctuation(value: string): string {
  return compact(value).replace(/[。、．，.,！!？?…・]/g, '')
}

/** 全角/半角・空白の違いで予約語を回避されないよう揃える */
function compact(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, '')
}

/** 英語の予約語(戻る・はい・いいえの英訳。Issue #208) */
const RESERVED_LABELS_EN = ['back', 'yes', 'no']

/** 表示に使えない理由の種類(パネル定義の検査 checkPanels が、文にせずに持つため) */
export type PhraseProblemKind =
  | 'emptyLabel'
  | 'emptyText'
  | 'reservedLabel'
  | 'emergencyLabel'
  | 'emergencyText'

/**
 * 表示に使えない理由の種類。使える項目なら null。
 * 予約語・緊急語・緊急文の判定は、画面の言語ではなく、そのフレーズが属する
 * パネル定義の言語(loc)で決める(Issue #208)。日本語のパネル定義には日本語の規則だけ、英語には
 * 英語の規則だけが効く(例: 英語のパネル定義の「はい」は日本の予約語では弾かれない)。
 */
export function phraseProblemKind(phrase: PhraseWords, loc: Locale): PhraseProblemKind | null {
  const label = compact(phrase.label)
  const text = compact(phrase.text)
  if (label === '') return 'emptyLabel'
  if (text === '') return 'emptyText'
  if (loc === 'ja') {
    if (RESERVED_LABELS.includes(stripPunctuation(label))) return 'reservedLabel'
    if (EMERGENCY_WORDS.some((word) => label.includes(word))) return 'emergencyLabel'
    if (stripPunctuation(text) === stripPunctuation(EMERGENCY_MESSAGE)) return 'emergencyText'
    return null
  }
  if (RESERVED_LABELS_EN.includes(stripPunctuation(label).toLowerCase())) return 'reservedLabel'
  // 英語の "Emergency" も、日本語の「緊急」と同じく緊急と取り違えるため使えない(Issue #208)
  if (label.toLowerCase().includes('emergency')) return 'emergencyLabel'
  if (
    stripPunctuation(text).toLowerCase() ===
    stripPunctuation(translateIn('en', EMERGENCY_MESSAGE)).toLowerCase()
  )
    return 'emergencyText'
  return null
}

/**
 * 表示に使えない理由。使える項目なら null(編集画面で理由を示すのに使う)。
 * 判定は phraseProblemKind(パネル定義の言語 loc で決める)。理由の文言は表示する画面の言語(t())で返す。
 */
export function phraseProblem(phrase: PhraseWords, loc: Locale): string | null {
  switch (phraseProblemKind(phrase, loc)) {
    case null:
      return null
    case 'emptyLabel':
      return t('表示ラベルが空です。')
    case 'emptyText':
      return t('伝える文が空です。')
    case 'reservedLabel':
      return t('「{label}」は予約された名前です。', { label: compact(phrase.label) })
    case 'emergencyLabel':
      return t('緊急と取り違えるため「緊急」を含むラベルは使えません。')
    case 'emergencyText':
      return t('緊急の表示と同じ文は使えません。')
  }
}

/** 表示に使える項目か(loc はそのフレーズの属するパネル定義の言語) */
export function isUsablePhrase(phrase: PhraseWords, loc: Locale): boolean {
  return phraseProblem(phrase, loc) === null
}

/** 緊急の主文を、現在の言語で返す(Issue #208)。EMERGENCY_MESSAGE は日本語の正本 */
export function emergencyMessage(): string {
  return tx(EMERGENCY_MESSAGE)
}

/** 痛みの強さ(Issue #12)。場所を選んだあとに選ぶ */
export type PainIntensity = 'little' | 'quite' | 'very'

export const PAIN_INTENSITY_WORDS: Record<PainIntensity, string> = {
  little: '少し',
  quite: 'かなり',
  very: 'とても',
}

/**
 * 痛い場所の全文に強さを入れる。「胸が痛いです」→「胸がとても痛いです」。
 * 全文に「痛いです」が無い(介助者が自由に編集した)ときは、強さを読点の後ろに足す。
 * 句点で終わる文は句点の前に入れ(「…変です、とても。」)、句点がない文は末尾に足す。
 */
export function composePainText(text: string, intensity: PainIntensity): string {
  const word = PAIN_INTENSITY_WORDS[intensity]
  if (currentLocale() === 'en') {
    // 英語は強さを文末(句点の前)に足す: "My chest hurts." → "My chest hurts a little."
    const enWord = { little: 'a little', quite: 'a lot', very: 'very much' }[intensity]
    if (text.endsWith('.')) return `${text.slice(0, -1)} ${enWord}.`
    return `${text} ${enWord}`
  }
  if (text.includes('痛いです')) return text.replace('痛いです', `${word}痛いです`)
  // 句点で終わる文は、強さを句点の前に入れる(本人の伝達文に括弧書きを混ぜない)
  if (text.endsWith('。')) return `${text.slice(0, -1)}、${word}。`
  return `${text}、${word}`
}
