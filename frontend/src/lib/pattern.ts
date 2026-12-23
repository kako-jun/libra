// パターン作文(Issue #239 段 4。設計 §4.3)。副作用は持たない。
// 「何を」「どうしたい」「どれだけ」を順に選び、必要なら「いつ」「どこ」を足して、文を組み立てる。
// 「誰が」は聞かない(ほぼ自分。#239 の 2026-12-10 のコメント)。
// - 段と選択肢と型は、アプリが言語ごとに持つ。パネル定義(ファイル)には入口(パネルの種類 pattern)だけを書く
//   (文字盤の文字の並びと同じく、中身をアプリが作る。設計 §3 の「文を作る部品」)
// - 段には選んだ選択肢の id(か文字盤で打った言葉)を入れ、文にするときに表示言語の選択肢と型から言葉を引く。
//   助詞・語順・言い換え(上げて × たくさん → 大きく など)は、型と選択肢の側に書く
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

/**
 * 段に入れたもの。選択肢を選んだら選択肢の id(optionId)、文字盤で書いたら打った言葉(typed)。
 * 言葉そのものは持たず、文にするときに表示言語の選択肢から引く(途中で言語を替えても、その言語の文になる)
 */
export type PatternChoice = { optionId: string } | { typed: string }

/** 段に入れたもの。飛ばした段は持たない */
export type PatternSlots = Partial<Record<PatternSlot, PatternChoice>>

/** どれだけ の選択肢の id(言語で共通) */
export type PatternAmountId = 'little' | 'more' | 'lot' | 'all'

/** 選択肢 1 つ。label はパネルに出す名前。文に入れる形は、言語ごとの型(下の Ja・En の選択肢)が持つ */
export interface PatternOption {
  id: string
  label: string
}

/**
 * 日本語の 何を。switchable はスイッチで操る物(テレビなど。「止めて」を「消して」、「上げて」を「音を上げて」と言う)。
 * places は、物を動かす言葉(verb)のときに「どこ の 何を」を言い換える形(ベッド × 足もと → ベッドの足側)
 */
interface JaWhat extends PatternOption {
  word: string
  switchable?: boolean
  places?: Partial<Record<string, string>>
}

/**
 * 日本語の どうしたい。give は「ください」(どこ があると placeWord「置いてください」)、verb は物を動かす言葉。
 * switchWord は 何を が switchable のときの言い方。switchPart は 何を が switchable のときに 何を の後に足す
 * 部分(上げて の「音」で「テレビの音を上げてください」)。amounts は、この言葉と合わせるときの どれだけ の言い換え
 */
interface JaAction extends PatternOption {
  kind: 'give' | 'verb'
  word: string
  placeWord?: string
  switchWord?: string
  switchPart?: string
  amounts?: Partial<Record<PatternAmountId, string>>
}

/** 日本語の どれだけ・いつ。word は文に入れる言葉(いつ の 朝 は「朝に」) */
interface JaWord extends PatternOption {
  word: string
}

/** 日本語の どこ。場所の名前だけを持ち、助詞(に・の・を)は型の側で付ける */
type JaWhere = PatternOption

/**
 * 英語の 何を。np は give の後に置く形(water / the bed)、def は all of の後と、verb の後に置く形(the water)。
 * count は数える物(a little ではなく a little of {def})、switchable はスイッチで操る物(stop を turn off、
 * raise を turn up と言う)。places は、verb のときに「何を どこ」を言い換える形(bed × feet → the foot of the bed)。
 * plural は数える物の複数の形。文字盤で打った数と合わせるときに of の後に置く(two of my pillows)
 */
interface EnWhat extends PatternOption {
  np: string
  def: string
  count?: boolean
  plural?: string
  switchable?: boolean
  places?: Partial<Record<string, string>>
}

/**
 * 英語の どうしたい。give は Please give me … / Please put …(どこ があるとき)、verb は Please {verb} ….
 * switchVerb は 何を が switchable のときの言い方。adverbs は、この言葉と合わせるときの どれだけ の言い換え
 */
interface EnAction extends PatternOption {
  kind: 'give' | 'verb'
  verb?: string
  switchVerb?: string
  adverbs?: Partial<Record<PatternAmountId, string>>
}

/**
 * 英語の どれだけ。noun は数えない物の前に置く形、countNoun は数える物の前に置く形({np}・{def} に 何を が入る)、
 * bare は 何を が無いときの形、adverb は verb の後ろに置く形
 */
interface EnAmount extends PatternOption {
  id: PatternAmountId
  noun: string
  countNoun: string
  bare: string
  adverb: string
}

/** 英語の いつ・どこ。word は文に入れる言葉 */
interface EnWord extends PatternOption {
  word: string
}

interface JaOptions {
  what: readonly JaWhat[]
  action: readonly JaAction[]
  amount: readonly (JaWord & { id: PatternAmountId })[]
  when: readonly JaWord[]
  where: readonly JaWhere[]
}

interface EnOptions {
  what: readonly EnWhat[]
  action: readonly EnAction[]
  amount: readonly EnAmount[]
  when: readonly EnWord[]
  where: readonly EnWord[]
}

/**
 * 言語ごとの選択肢。1 段に 4 つ(1 画面 8 マス = 戻る・緊急 + 選択肢 4 + 飛ばす・文字盤で書く)。
 * 選択肢に無い言葉は、その段だけ文字盤で書く(設計 §4.3)。
 * 言葉は仮のもの(kako-jun の確認待ち。requirements §4.6.2)。何を と どこ は、ベッドの上で使う物と場所でそろえる
 */
export const PATTERN_OPTIONS: Readonly<{ ja: JaOptions; en: EnOptions }> = {
  ja: {
    what: [
      { id: 'water', label: '水', word: '水' },
      { id: 'pillow', label: '枕', word: '枕' },
      { id: 'bed', label: 'ベッド', word: 'ベッド', places: { feet: 'ベッドの足側' } },
      { id: 'tv', label: 'テレビ', word: 'テレビ', switchable: true },
    ],
    action: [
      {
        id: 'give',
        label: 'ください',
        kind: 'give',
        word: 'ください',
        placeWord: '置いてください',
      },
      {
        id: 'raise',
        label: '上げて',
        kind: 'verb',
        word: '上げてください',
        switchPart: '音',
        amounts: { lot: '大きく', all: 'いっぱいまで' },
      },
      {
        id: 'lower',
        label: '下げて',
        kind: 'verb',
        word: '下げてください',
        switchPart: '音',
        amounts: { lot: '大きく', all: 'いちばん下まで' },
      },
      {
        id: 'stop',
        label: '止めて・消して',
        kind: 'verb',
        word: '止めてください',
        switchWord: '消してください',
        amounts: { little: '少しの間', more: 'もう少しの間', lot: 'しばらく', all: '完全に' },
      },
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
      { id: 'reach', label: '手もと' },
      { id: 'side', label: 'そば' },
      { id: 'feet', label: '足もと' },
      { id: 'table', label: 'テーブル' },
    ],
  },
  en: {
    what: [
      { id: 'water', label: 'Water', np: 'water', def: 'the water' },
      {
        id: 'pillow',
        label: 'Pillow',
        np: 'my pillow',
        def: 'my pillow',
        count: true,
        plural: 'my pillows',
      },
      {
        id: 'bed',
        label: 'Bed',
        np: 'the bed',
        def: 'the bed',
        count: true,
        plural: 'the beds',
        places: { feet: 'the foot of the bed' },
      },
      {
        id: 'tv',
        label: 'TV',
        np: 'the TV',
        def: 'the TV',
        count: true,
        plural: 'the TVs',
        switchable: true,
      },
    ],
    action: [
      { id: 'give', label: 'Give me', kind: 'give' },
      { id: 'raise', label: 'Raise', kind: 'verb', verb: 'raise', switchVerb: 'turn up' },
      { id: 'lower', label: 'Lower', kind: 'verb', verb: 'lower', switchVerb: 'turn down' },
      {
        id: 'stop',
        label: 'Stop / Turn off',
        kind: 'verb',
        verb: 'stop',
        switchVerb: 'turn off',
        adverbs: {
          little: 'for a little while',
          more: 'for a little longer',
          lot: 'for a long while',
          all: 'completely',
        },
      },
    ],
    amount: [
      {
        id: 'little',
        label: 'A little',
        noun: 'a little {np}',
        countNoun: 'a little of {def}',
        bare: 'a little',
        adverb: 'a little',
      },
      {
        id: 'more',
        label: 'A little more',
        noun: 'a little more {np}',
        countNoun: 'a little more of {def}',
        bare: 'a little more',
        adverb: 'a little more',
      },
      {
        id: 'lot',
        label: 'A lot',
        noun: 'a lot of {np}',
        countNoun: 'a lot of {def}',
        bare: 'a lot',
        adverb: 'a lot',
      },
      {
        id: 'all',
        label: 'All',
        noun: 'all of {def}',
        countNoun: 'all of {def}',
        bare: 'all of it',
        adverb: 'all the way',
      },
    ],
    when: [
      { id: 'now', label: 'Right now', word: 'right now' },
      { id: 'later', label: 'Later', word: 'later' },
      { id: 'morning', label: 'In the morning', word: 'in the morning' },
      { id: 'night', label: 'At night', word: 'at night' },
    ],
    where: [
      { id: 'reach', label: 'Within reach', word: 'within reach' },
      { id: 'side', label: 'Next to me', word: 'next to me' },
      { id: 'feet', label: 'At my feet', word: 'at my feet' },
      { id: 'table', label: 'On the table', word: 'on the table' },
    ],
  },
}

/** 段の選択肢(パネルに出す id と名前)。画面の組み立て(lib/menus.ts)が使う */
export function patternOptions(loc: Locale, slot: PatternSlot): readonly PatternOption[] {
  return PATTERN_OPTIONS[loc][slot]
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

/** 段に入れたものを、表示言語の選択肢と、文字盤で打った言葉に分ける。空の言葉・知らない id は無いことにする */
function pick<T extends PatternOption>(
  slots: PatternSlots,
  slot: PatternSlot,
  options: readonly T[],
): { option?: T; typed?: string } | undefined {
  const choice = slots[slot]
  if (!choice) return undefined
  if ('typed' in choice) {
    const typed = choice.typed.trim()
    return typed ? { typed } : undefined
  }
  const option = options.find((o) => o.id === choice.optionId)
  return option ? { option } : undefined
}

/** 英語の文の先頭を大文字にする */
const capitalize = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

/** 前に空白を付けた言葉(無ければ空文字) */
const spaced = (text: string | undefined) => (text ? ` ${text}` : '')

/** 文字盤で打った どこ の終わりに付いていたら外す助詞 */
const JA_WHERE_PARTICLES: readonly string[] = ['に', 'へ', 'の']

/** 文字盤で打った どこ の終わりの助詞(に・へ・の)を外す。型の側で助詞を付けるため(「窓に」→「窓」) */
function stripJaParticle(text: string): string {
  let word = text
  while (JA_WHERE_PARTICLES.some((particle) => word.endsWith(particle))) word = word.slice(0, -1)
  return word.trimEnd()
}

/**
 * 日本語の型。いつ・どこ・何を・どれだけ・どうしたい の順で、最後に「。」。
 * - ください: どこ があれば「どこに 何を どれだけ 置いてください」(例「あとで、手もとに水を少し置いてください。」)
 * - 上げて・下げて・止めて: 「何を どれだけ 上げてください」。どこ は 何を に掛ける(「そばのテレビを消してください」。
 *   何を が無ければ「足もとの物を少し上げてください」)。どれだけ は言葉ごとに言い換える(上げて × たくさん → 大きく など)。
 *   テレビ × 止めて は「消してください」、テレビ × 上げて・下げて は「テレビの音を上げてください」。
 *   ベッド × 足もと は「ベッドの足側を上げてください」(物の places)
 * - いつ の後に どこ が続くとき、文字盤で打った いつ の後には「、」を入れる(「3時、水をください。」)
 * - どうしたい が無いときは、助詞を付けずに「、」でつなぐ(例「水、少し。」)
 * 文字盤で書いた言葉は、その段の選択肢と同じ位置にそのまま入れる(どこ は終わりの に・へ・の を外して型の助詞を付ける。
 * どうしたい は語尾まで打った言葉)
 */
function composeJa(slots: PatternSlots): string {
  const o = PATTERN_OPTIONS.ja
  const what = pick(slots, 'what', o.what)
  const action = pick(slots, 'action', o.action)
  const amount = pick(slots, 'amount', o.amount)
  const when = pick(slots, 'when', o.when)
  const where = pick(slots, 'where', o.where)
  const whatWord = what?.option?.word ?? what?.typed
  const whereWord =
    where?.option?.label ?? (where?.typed ? stripJaParticle(where.typed) || undefined : undefined)
  if (!action) {
    const parts = [
      when?.option?.label ?? when?.typed,
      whereWord,
      whatWord,
      amount?.option?.word ?? amount?.typed,
    ].filter((p): p is string => !!p)
    return parts.length === 0 ? '' : `${parts.join('、')}。`
  }
  const amountWord =
    amount?.option && action.option?.amounts?.[amount.option.id]
      ? action.option.amounts[amount.option.id]
      : (amount?.option?.word ?? amount?.typed)
  const verb = action.option
  const actionWord = !verb
    ? (action.typed as string)
    : verb.kind === 'give'
      ? whereWord && verb.placeWord
        ? verb.placeWord
        : verb.word
      : what?.option?.switchable && verb.switchWord
        ? verb.switchWord
        : verb.word
  const whenWord = when?.option?.word ?? when?.typed ?? ''
  const comma = whenWord && (whereWord || when?.typed) ? '、' : ''
  // 物を動かす言葉(verb)では、どこ を 何を に掛ける。ください と、文字盤で打った どうしたい では行き先(に)
  const place = where?.option && what?.option?.places?.[where.option.id]
  const thing =
    whatWord && what?.option?.switchable && verb?.switchPart
      ? `${whatWord}の${verb.switchPart}`
      : whatWord
  const target =
    verb?.kind === 'verb'
      ? place
        ? `${place}を`
        : whereWord
          ? `${whereWord}の${thing ?? '物'}を`
          : thing
            ? `${thing}を`
            : ''
      : `${whereWord ? `${whereWord}に` : ''}${whatWord ? `${whatWord}を` : ''}`
  return `${whenWord}${comma}${target}${amountWord ?? ''}${actionWord}。`
}

/** 限定詞(the・my など)か数で始まる言葉。文字盤で打った 何を・どこ の形を決める */
const EN_DETERMINER =
  /^(the|my|a|an|this|that|these|those|your|his|her|its|our|their|\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s/i

/** 前置詞で始まる言葉。文字盤で打った どこ がこれで始まらなければ "by the" を前に付ける */
const EN_PREPOSITION =
  /^(in|on|at|by|near|next|under|underneath|beneath|within|beside|behind|above|below|to|into|onto|over|around|close|from|inside|outside|between|against|along|across|upon|off|with|toward|towards|past)\b/i

/** それだけで場所を言う副詞。文字盤で打った どこ がこれだけなら何も付けない(Please put water here.) */
const EN_PLACE_ADVERB = /^(here|there|nearby|home|upstairs|downstairs|somewhere|everywhere)$/i

/**
 * 英語の 何を。選択肢ならその形。文字盤で打った言葉は、限定詞か数で始まれば数える物(def もそのまま。
 * a little of my glasses)、ほかは数えない物として扱う(the を付けて def にする。a little tea / all of the tea)
 */
function enWhat(
  what: { option?: EnWhat; typed?: string } | undefined,
): Pick<EnWhat, 'np' | 'def' | 'count' | 'plural' | 'switchable' | 'places'> | undefined {
  if (!what) return undefined
  if (what.option) return what.option
  const typed = what.typed as string
  if (EN_DETERMINER.test(typed)) return { np: typed, def: typed, count: true }
  const some = /^some\s/i.test(typed)
  return { np: typed, def: some ? typed : `the ${typed}` }
}

/**
 * 英語の 文字盤で打った どこ。前置詞で始まらなければ by を付ける(window → by the window、my bed → by my bed)。
 * here・there など、それだけで場所を言う副詞はそのまま
 */
function enTypedWhere(typed: string): string {
  if (EN_PREPOSITION.test(typed) || EN_PLACE_ADVERB.test(typed.trim())) return typed
  return EN_DETERMINER.test(typed) ? `by ${typed}` : `by the ${typed}`
}

/**
 * 英語の型。最後に「.」。
 * - Give me: Please give me {どれだけ 何を}{いつ}.(例 "Please give me a little water later.")。
 *   どこ があれば Please put {どれだけ 何を} {どこ}{いつ}.(例 "Please put a little water within reach.")。
 *   数える物(枕など)は of を挟む(例 "Please give me a little of my pillow.")。
 *   何を が無ければ it(例 "Please give it to me.")
 * - Raise・Lower・Stop: Please {verb} {何を(def)} {どこ}{どれだけ}{いつ}.(例 "Please raise the bed a little.")。
 *   どこ は 何を に掛ける("Please turn off the TV on the table.")。何を が無ければ it(どこ があれば the one)。
 *   どれだけ は言葉ごとに言い換える(stop × a little → for a little while)。TV × stop は turn off、
 *   TV × raise・lower は turn up・turn down。bed × at my feet は the foot of the bed(物の places)。
 *   どれだけ の後の いつ は ", " で区切る("Please raise the bed a little, later.")
 * - どうしたい が無いときは ", " でつなぎ、先頭を大文字にする(例 "Water, a little.")
 * 文字盤で書いた言葉は、その段の選択肢と同じ位置にそのまま入れる(どうしたい は verb、どれだけ は物の前か verb の後ろ。
 * 何を は限定詞か数で始まれば数える物(enWhat)、どこ は前置詞で始まらなければ by the を付ける(enTypedWhere))
 */
function composeEn(slots: PatternSlots): string {
  const o = PATTERN_OPTIONS.en
  const what = enWhat(pick(slots, 'what', o.what))
  const action = pick(slots, 'action', o.action)
  const amount = pick(slots, 'amount', o.amount)
  const when = pick(slots, 'when', o.when)
  const where = pick(slots, 'where', o.where)
  const whenWord = when?.option?.word ?? when?.typed
  const whereWord = where?.option?.word ?? (where?.typed ? enTypedWhere(where.typed) : undefined)
  if (!action) {
    const parts = [what?.np, amount?.option?.bare ?? amount?.typed, whereWord, whenWord].filter(
      (p): p is string => !!p,
    )
    return parts.length === 0 ? '' : `${capitalize(parts.join(', '))}.`
  }
  const verb = action.option
  if (verb?.kind === 'give') {
    let object = what?.np
    if (amount?.option) {
      const form = amount.option
      object = !what
        ? form.bare
        : (what.count ? form.countNoun : form.noun)
            .replace('{np}', what.np)
            .replace('{def}', what.def)
    } else if (amount?.typed) {
      // 数える物・限定詞の付いた物には of を挟む。選択肢の数える物は複数の形にする(two of my pillows)
      object = !what
        ? amount.typed
        : what.count
          ? `${amount.typed} of ${what.plural ?? what.def}`
          : `${amount.typed} ${what.np}`
    }
    if (whereWord) return `Please put ${object ?? 'it'} ${whereWord}${spaced(whenWord)}.`
    if (!object) return `Please give it to me${spaced(whenWord)}.`
    return `Please give me ${object}${spaced(whenWord)}.`
  }
  const verbWord = !verb
    ? (action.typed as string)
    : what?.switchable && verb.switchVerb
      ? verb.switchVerb
      : (verb.verb as string)
  const place = where?.option && what?.places?.[where.option.id]
  const target = place
    ? place
    : what
      ? `${what.def}${spaced(whereWord)}`
      : whereWord
        ? `the one ${whereWord}`
        : 'it'
  const adverb = amount?.option
    ? (verb?.adverbs?.[amount.option.id] ?? amount.option.adverb)
    : amount?.typed
  // どれだけ の後に いつ が続くときは ", " で区切る("a little later" が「少しあとで」と読めないように)
  const whenPart = adverb && whenWord ? `, ${whenWord}` : spaced(whenWord)
  return `Please ${verbWord} ${target}${spaced(adverb)}${whenPart}.`
}

/**
 * 段に入れたものを、言語の型に入れて文にする。何も入れていなければ空文字。
 * 選択肢は id で持っているので、言葉は loc の選択肢から引く(作りかけで言語を替えても、その言語の文になる)。
 * 型の決まりは composeJa・composeEn の説明(正本は requirements §4.6.2)
 */
export function composePatternSentence(slots: PatternSlots, loc: Locale): string {
  return loc === 'en' ? composeEn(slots) : composeJa(slots)
}
