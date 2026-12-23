// パターン作文(Issue #239 段 4。設計 §4.3)。副作用は持たない。
// 「何を」「どうしたい」「どれだけ」を順に選び、必要なら「いつ」「どこ」を足して、文を組み立てる。
// 「誰が」は聞かない(ほぼ自分。#239 の 2026-12-10 のコメント)。
// - 段と選択肢と型は、アプリが言語ごとに持つ。パネル定義(ファイル)には入口(パネルの種類 pattern)だけを書く
//   (文字盤の文字の並びと同じく、中身をアプリが作る。設計 §3 の「文を作る部品」)
// - 文の組み立ては、選んだ言葉を言語ごとの型に入れるだけ。助詞は型の側に書く
// 画面の組み立ては lib/menus.ts、状態の遷移は lib/transmission.ts が行う。
// 正本: docs/requirements.md §4.6.2

import type { Locale } from './i18n'

/** 段の名前 */
export const PATTERN_SLOTS = ['what', 'action', 'amount', 'when', 'where'] as const
export type PatternSlot = (typeof PATTERN_SLOTS)[number]

/** 入口から順に選ぶ段(この順に進む)。いつ・どこ は、できた文の画面から足す */
export const PATTERN_CHAIN: readonly PatternSlot[] = ['what', 'action', 'amount']

/** 段ごとの画面の id。中身をアプリが作る画面で、パネル定義の id に使えない文字(@)で始める */
export const PATTERN_SCREENS: Readonly<Record<PatternSlot, string>> = {
  what: '@patternWhat',
  action: '@patternAction',
  amount: '@patternAmount',
  when: '@patternWhen',
  where: '@patternWhere',
}

/** 入口から最初に開く段の画面 */
export const PATTERN_FIRST_SCREEN = PATTERN_SCREENS.what
/** 順に選ぶ段の最後の画面(できた文の「戻る」の行き先) */
export const PATTERN_LAST_SCREEN = PATTERN_SCREENS.amount

/** 画面の id から段の名前を引く。段の画面でなければ undefined */
export function patternSlotOf(screen: string): PatternSlot | undefined {
  return PATTERN_SLOTS.find((slot) => PATTERN_SCREENS[slot] === screen)
}

/** 段で選んだ言葉。飛ばした段は持たない */
export type PatternSlots = Partial<Record<PatternSlot, string>>

/** 選択肢 1 つ。label はパネルに出す名前、word は文に入れる言葉 */
export interface PatternOption {
  id: string
  label: string
  word: string
}

/**
 * 言語ごとの選択肢。1 段に 4 つ(1 画面 8 マス = 戻る・緊急 + 選択肢 4 + 飛ばす・文字盤で書く)。
 * 選択肢に無い言葉は、その段だけ文字盤で書く(設計 §4.3)
 */
export const PATTERN_OPTIONS: Readonly<
  Record<Locale, Readonly<Record<PatternSlot, readonly PatternOption[]>>>
> = {
  ja: {
    what: [
      { id: 'water', label: '水', word: '水' },
      { id: 'bed', label: 'ベッド', word: 'ベッド' },
      { id: 'tv', label: 'テレビ', word: 'テレビ' },
      { id: 'aircon', label: 'エアコン', word: 'エアコン' },
    ],
    action: [
      { id: 'give', label: 'ください', word: 'ください' },
      { id: 'raise', label: '上げて', word: '上げてください' },
      { id: 'lower', label: '下げて', word: '下げてください' },
      { id: 'stop', label: '止めて', word: '止めてください' },
    ],
    amount: [
      { id: 'little', label: '少し', word: '少し' },
      { id: 'more', label: 'もう少し', word: 'もう少し' },
      { id: 'lot', label: 'たくさん', word: 'たくさん' },
      { id: 'all', label: '全部', word: '全部' },
    ],
    when: [
      { id: 'now', label: '今すぐ', word: '今すぐ' },
      { id: 'later', label: 'あとで', word: 'あとで' },
      { id: 'morning', label: '朝', word: '朝に' },
      { id: 'night', label: '夜', word: '夜に' },
    ],
    where: [
      { id: 'reach', label: '手もと', word: '手もとに' },
      { id: 'head', label: '頭の下', word: '頭の下に' },
      { id: 'feet', label: '足もと', word: '足もとに' },
      { id: 'side', label: 'そば', word: 'そばに' },
    ],
  },
  en: {
    what: [
      { id: 'water', label: 'Water', word: 'water' },
      { id: 'bed', label: 'Bed', word: 'the bed' },
      { id: 'tv', label: 'TV', word: 'the TV' },
      { id: 'aircon', label: 'Air conditioner', word: 'the air conditioner' },
    ],
    action: [
      { id: 'give', label: 'Give me', word: 'give me' },
      { id: 'raise', label: 'Raise', word: 'raise' },
      { id: 'lower', label: 'Lower', word: 'lower' },
      { id: 'stop', label: 'Stop', word: 'stop' },
    ],
    amount: [
      { id: 'little', label: 'A little', word: 'a little' },
      { id: 'more', label: 'A little more', word: 'a little more' },
      { id: 'lot', label: 'A lot', word: 'a lot' },
      { id: 'all', label: 'Completely', word: 'completely' },
    ],
    when: [
      { id: 'now', label: 'Right now', word: 'right now' },
      { id: 'later', label: 'Later', word: 'later' },
      { id: 'morning', label: 'In the morning', word: 'in the morning' },
      { id: 'night', label: 'At night', word: 'at night' },
    ],
    where: [
      { id: 'reach', label: 'Within reach', word: 'within reach' },
      { id: 'head', label: 'Under my head', word: 'under my head' },
      { id: 'feet', label: 'At my feet', word: 'at my feet' },
      { id: 'side', label: 'Next to me', word: 'next to me' },
    ],
  },
}

/**
 * 段で言葉を選んだ(飛ばした・文字盤で書いた)あとに開く画面。順に選ぶ段は次の段、最後の段(どれだけ)と、
 * できた文から足す段(いつ・どこ)は、できた文の画面(sentenceScreen)
 */
export function nextPatternScreen(slot: PatternSlot, sentenceScreen: string): string {
  const index = PATTERN_CHAIN.indexOf(slot)
  if (index >= 0 && index < PATTERN_CHAIN.length - 1) {
    return PATTERN_SCREENS[PATTERN_CHAIN[index + 1]]
  }
  return sentenceScreen
}

/** 言葉の前後の空白を除いた値。空なら undefined */
function word(slots: PatternSlots, slot: PatternSlot): string | undefined {
  const value = slots[slot]?.trim()
  return value ? value : undefined
}

/**
 * 選んだ言葉を、言語の型に入れて文にする。何も選んでいなければ空文字。
 * - 日本語: いつ・どこ・何を・どれだけ・どうしたい の順(例「あとで手もとに水を少しください。」)。
 *   どうしたい が無いときは、助詞を付けずに「、」でつなぐ(例「水、少し。」)
 * - 英語: Please ＋ どうしたい・何を・どれだけ・どこ・いつ(例 "Please give me water a little.")。
 *   どうしたい が無いときは ", " でつなぎ、先頭を大文字にする(例 "Water, a little.")
 */
export function composePatternSentence(slots: PatternSlots, loc: Locale): string {
  const what = word(slots, 'what')
  const action = word(slots, 'action')
  const amount = word(slots, 'amount')
  const when = word(slots, 'when')
  const where = word(slots, 'where')
  if (loc === 'en') {
    if (action) {
      const parts = [action, what, amount, where, when].filter((p): p is string => !!p)
      return `Please ${parts.join(' ')}.`
    }
    const parts = [what, amount, where, when].filter((p): p is string => !!p)
    if (parts.length === 0) return ''
    const joined = parts.join(', ')
    return `${joined.charAt(0).toUpperCase()}${joined.slice(1)}.`
  }
  if (action) {
    const prefix = [when, where].filter((p): p is string => !!p).join('')
    return `${prefix}${what ? `${what}を` : ''}${amount ?? ''}${action}。`
  }
  const parts = [when, where, what, amount].filter((p): p is string => !!p)
  if (parts.length === 0) return ''
  return `${parts.join('、')}。`
}
