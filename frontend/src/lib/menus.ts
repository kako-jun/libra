// 画面ごとの項目定義。ホーム以外の通常下位画面は「先頭=戻る、2番目=緊急」、
// 緊急詳細は「先頭=戻る、緊急項目なし」を構造で保証するビルダー。副作用は持たない。
// 正本: docs/requirements.md §2, §4

import { currentLocale, t, tx, type Locale } from './i18n'
import {
  PAIN_INTENSITY_WORDS,
  PAIN_PHRASE_GROUPS,
  composePainText,
  phrasesFor,
  type PainIntensity,
  type PhraseGroup,
  type PhraseSets,
} from './phrases'

export type Tone = 'neutral' | 'urgent'

export type ScreenId =
  | 'home'
  | 'urgentDetail'
  | 'emergencyRelease'
  | 'discomfort'
  | 'discomfortOther'
  | 'discomfortMore'
  | 'painLocation'
  | 'painHead'
  | 'painBack'
  | 'painBelly'
  | 'painArm'
  | 'painLeg'
  | 'painIntensity'
  | 'reply'
  | 'replyMore'
  | 'replyMore2'
  | 'requests'
  | 'requestsMore'
  | 'requestsMore2'
  | 'homeOther'
  | 'feelingsMain'
  | 'feelingsMore'
  | 'greetingsMain'
  | 'greetingsMore'
  | 'surroundingsMain'
  | 'surroundingsMore'
  | 'questionsMain'
  | 'questionsMore'
  | 'letters'
  | 'lettersRow'
  | 'morse'

/** 本人画面の全 ScreenId。画面ツリーの追加時に、案内・親子関係・テストを追従させる正本。 */
export const PATIENT_SCREEN_IDS: readonly ScreenId[] = [
  'home',
  'urgentDetail',
  'emergencyRelease',
  'discomfort',
  'discomfortOther',
  'discomfortMore',
  'painLocation',
  'painHead',
  'painBack',
  'painBelly',
  'painArm',
  'painLeg',
  'painIntensity',
  'reply',
  'replyMore',
  'replyMore2',
  'requests',
  'requestsMore',
  'requestsMore2',
  'homeOther',
  'feelingsMain',
  'feelingsMore',
  'greetingsMain',
  'greetingsMore',
  'surroundingsMain',
  'surroundingsMore',
  'questionsMain',
  'questionsMore',
  'letters',
  'lettersRow',
  'morse',
]

export type ActionId =
  | { type: 'emergency' }
  | { type: 'emergencyDetail'; label: string }
  | { type: 'emergencyRelease' }
  | { type: 'repeat' }
  | { type: 'back' }
  | { type: 'navigate'; screen: ScreenId }
  | { type: 'message'; text: string; tone?: Tone; detail?: string }
  | { type: 'painLocation'; label: string; text: string; tone?: Tone }
  | { type: 'letterRow'; row: number }
  | { type: 'letterAppend'; char: string }
  | { type: 'letterBackspace' }
  | { type: 'letterCommit' }

/** タイルに添えるアイコンの種類。項目の id では決めない(Issue #194):
 *  フレーズの id は介助者が編集でき、たまたまシステムの項目と同じ id になりうるため。
 *  キーの正本は lib/iconKeys.ts(#203 段階 7 で §6.2 の割り当てぶんまで広げた。
 *  comfort は廃止し、返事は `reply`)。ここでは互換のため再エクスポートする */
export type { TileIconKey } from './iconKeys'
import type { TileIconKey } from './iconKeys'

export interface MenuItem {
  id: string
  label: string
  /** アイコンの種類。システム項目と「戻る」はここで明示的に持ち、フレーズ由来の項目は
   *  フレーズの `icon` をそのまま通す(#203 段階 7。id では決めない。Issue #194) */
  icon?: TileIconKey
  detail?: string
  action: ActionId
  /** 下位画面へ進むタイル(navigate)だけが持つ、遷移先の中身の予告(例:「痛い・苦しい・…」)。
   *  読み上げ対象外(ラベルのみ読む)。タイル表示でだけ使う。 */
  preview?: string
}

/**
 * パネルを押したときの色調。urgent になるのは、伝える項目(message)の tone が urgent のときだけ。
 * urgent は「押すと緊急に合流する(赤フラグ。#203)」の意味で、押すと raiseEmergency(App.tsx)を通り、
 * 伝達欄は変えない。画面遷移(胸などの痛い場所を含む)・緊急・緊急の詳細は neutral。
 * 合流の判定(App.tsx の message の処理)とパネルの色(.tile-urgent)は、必ずこの関数から決める(Issue #136)。
 */
export function transmissionTone(action: ActionId): Tone {
  return action.type === 'message' ? (action.tone ?? 'neutral') : 'neutral'
}

/** 下位画面の「戻る」の遷移先。画面ツリーに従う（painLocation は discomfort の子）。 */
export const PARENT_SCREEN: Record<Exclude<ScreenId, 'home'>, ScreenId> = {
  urgentDetail: 'home',
  // 本人による緊急の解除の確認(Issue #108)。緊急詳細の下
  emergencyRelease: 'urgentDetail',
  discomfort: 'home',
  discomfortOther: 'discomfort',
  discomfortMore: 'discomfortOther',
  painLocation: 'discomfort',
  // 痛い場所の細かい部位の画面(#203 段階 5)。親はまとまりを選ぶ痛い場所の画面
  painHead: 'painLocation',
  painBack: 'painLocation',
  painBelly: 'painLocation',
  painArm: 'painLocation',
  painLeg: 'painLocation',
  // 強さの画面の静的な親は痛い場所の画面(胸の経路)。細かい部位から来たときは、選んだ画面
  // (まとまりの画面)へ戻る。実際の戻り先は App が PainChoice.from で決める(#203 段階 5)
  painIntensity: 'painLocation',
  reply: 'home',
  replyMore: 'reply',
  replyMore2: 'replyMore',
  // 要望はホームから直接開く(Issue #93)。
  requests: 'home',
  requestsMore: 'requests',
  requestsMore2: 'requestsMore',
  // ホームの「その他」(#203 段階 6)。気持ち・あいさつ・まわり・聞きたい・文字盤・モールスの親
  homeOther: 'home',
  // 画面 ID は保存キー(feelings・greetings・surroundings・questions)と衝突させないため、
  // 本体画面には Main を付け、その他の画面はフレーズグループと同じ名前にする(menu-tree.md §8 段階 6)
  feelingsMain: 'homeOther',
  feelingsMore: 'feelingsMain',
  greetingsMain: 'homeOther',
  greetingsMore: 'greetingsMain',
  surroundingsMain: 'homeOther',
  surroundingsMore: 'surroundingsMain',
  questionsMain: 'homeOther',
  questionsMore: 'questionsMain',
  // 文字盤・モールスは段階 6 でホームから「その他」の中へ移った
  letters: 'homeOther',
  lettersRow: 'letters',
  morse: 'homeOther',
}

export const SCREEN_TITLES: Record<ScreenId, string> = {
  home: 'ホーム',
  urgentDetail: '緊急',
  emergencyRelease: '緊急を解除',
  discomfort: '不快',
  discomfortOther: '不快・その他',
  discomfortMore: 'その他',
  painLocation: '痛い場所',
  painHead: '頭・首',
  painBack: '肩・背中・腰',
  painBelly: 'おなか・お尻',
  painArm: '腕・手',
  painLeg: '脚・足',
  painIntensity: '痛みの強さ',
  reply: '返事',
  // 「その他」の画面の題は、どれも「その他」にそろえる(menu-tree.md §8)
  replyMore: 'その他',
  replyMore2: 'その他',
  requests: '要望',
  requestsMore: 'その他',
  requestsMore2: 'その他',
  // 「その他」の画面の題は、どれも「その他」にそろえる(上の replyMore 等と同じ)
  homeOther: 'その他',
  feelingsMain: '気持ち',
  feelingsMore: 'その他',
  greetingsMain: 'あいさつ',
  greetingsMore: 'その他',
  surroundingsMain: 'まわり',
  surroundingsMore: 'その他',
  questionsMain: '聞きたい',
  questionsMore: 'その他',
  letters: '文字盤',
  lettersRow: '文字盤・文字',
  morse: 'モールス入力',
}

/** 画面の題を現在の言語で返す(Issue #208)。SCREEN_TITLES は日本語の正本 */
export function screenTitle(id: ScreenId): string {
  return tx(SCREEN_TITLES[id])
}

/** 画面の案内を現在の言語で返す(Issue #208)。SCREEN_GUIDANCE は日本語の正本 */
export function screenGuidance(id: ScreenId): string {
  return tx(SCREEN_GUIDANCE[id])
}

export interface BreadcrumbItem {
  title: string
  /** 移動先。祖先だけが持つ。現在地と、移動先が現在地自身の動的要素は持たない。 */
  screen?: ScreenId
}

/** 現在地をホームからの親子経路として表示する。全ScreenIdをPARENT_SCREENから導出する。 */
export function buildScreenBreadcrumb(
  screen: ScreenId,
  dynamic?: { painLabel?: string; painFrom?: ScreenId; letterRowLabel?: string },
): BreadcrumbItem[] {
  const path: ScreenId[] = [screen]
  let current = screen
  while (current !== 'home') {
    current = PARENT_SCREEN[current]
    path.unshift(current)
  }
  const items: BreadcrumbItem[] = path.map((id, index) =>
    index === path.length - 1 ? { title: screenTitle(id) } : { title: screenTitle(id), screen: id },
  )
  if (screen === 'painIntensity' && dynamic?.painLabel) {
    // 選んだ場所のラベルは痛い場所の選択階層にあたる。移動先は、その場所を選んだ画面
    // (胸は painLocation、細かい部位はまとまりの画面。#203 段階 5)
    items[items.length - 2] = {
      title: dynamic.painLabel,
      screen: dynamic.painFrom ?? 'painLocation',
    }
  }
  if (screen === 'lettersRow' && dynamic?.letterRowLabel) {
    // 行ラベルの移動先は現在地自身なのでリンクにしない
    items.splice(items.length - 1, 0, { title: dynamic.letterRowLabel })
  }
  return items
}

/** 画面上部に常に出す、本人向けの目的と操作案内。選択結果や緊急状態はここへ混ぜない。 */
export const SCREEN_GUIDANCE: Record<ScreenId, string> = {
  home: '伝えたいことを選んでください。',
  urgentDetail: '緊急です。いま伝えたい状態を選んでください。',
  emergencyRelease: '緊急を解除するときは「解除する」を選んでください。',
  discomfort: 'つらいことを選んでください。',
  discomfortOther: 'つらいことを選んでください。',
  discomfortMore: 'つらいことを選んでください。',
  painLocation: '痛い場所を選んでください。',
  painHead: '痛い場所を選んでください。',
  painBack: '痛い場所を選んでください。',
  painBelly: '痛い場所を選んでください。',
  painArm: '痛い場所を選んでください。',
  painLeg: '痛い場所を選んでください。',
  painIntensity: '痛みの強さを選んでください。',
  reply: '聞かれたことへの返事を選んでください。',
  replyMore: '聞かれたことへの返事を選んでください。',
  replyMore2: '聞かれたことへの返事を選んでください。',
  requests: 'してほしいことを選んでください。',
  requestsMore: 'してほしいことを選んでください。',
  requestsMore2: 'してほしいことを選んでください。',
  homeOther: '伝えたいことを選んでください。',
  feelingsMain: 'いまの気持ちを選んでください。',
  feelingsMore: 'いまの気持ちを選んでください。',
  greetingsMain: 'あいさつを選んでください。',
  greetingsMore: 'あいさつを選んでください。',
  surroundingsMain: 'まわりのことを選んでください。',
  surroundingsMore: 'まわりのことを選んでください。',
  questionsMain: '聞きたいことを選んでください。',
  questionsMore: '聞きたいことを選んでください。',
  letters: '文字の行を選んでください。',
  lettersRow: '入力する文字を選んでください。',
  morse: '短押し・長押しで文字を入力します。',
}

function makeEmergencyItem(): MenuItem {
  return { id: 'emergency', label: t('緊急'), icon: 'emergency', action: { type: 'emergency' } }
}

// 戻るは常に { type: 'back' } のみ（遷移先は PARENT_SCREEN から解決する）。
function makeBackItem(): MenuItem {
  return { id: 'back', label: t('戻る'), icon: 'back', action: { type: 'back' } }
}

/** ホーム画面: 先頭は緊急。他はここでしか組み立てない。 */
function homeScreen(items: MenuItem[]): MenuItem[] {
  return [makeEmergencyItem(), ...items]
}

/** 通常下位画面共通: 先頭は戻る、2番目は緊急。 */
function subScreen(items: MenuItem[]): MenuItem[] {
  return [makeBackItem(), makeEmergencyItem(), ...items]
}

function message(
  id: string,
  label: string,
  text: string,
  options: { tone?: Tone; icon?: TileIconKey; detail?: string } = {},
): MenuItem {
  const { tone, icon, detail } = options
  return {
    id,
    label,
    ...(icon ? { icon } : {}),
    // 赤い項目は押すと緊急に合流し、帯の「伝えた状態:」に detail(既定はラベル)が入る
    action: {
      type: 'message',
      text,
      tone,
      ...(tone === 'urgent' ? { detail: detail ?? label } : {}),
    },
  }
}

const PREVIEW_ITEM_COUNT = 6

/** 遷移先メニューの中身の予告テキストを自動生成する。緊急・戻るは除き、
 *  項目数が PREVIEW_ITEM_COUNT 以下なら全項目のラベルを区切り文字 tx('・') で繋ぐ(英語では ', ' になる。「…」は付けない)。
 *  超えるときだけ先頭 PREVIEW_ITEM_COUNT 項目＋末尾に「…」(本当に省略したときだけ付ける。Issue #74)。
 *  遷移項目(要望・気分など)も名前で並べる(矢印は付けない)。ハードコードしない
 *  ことで menus.ts の項目定義を変更しても自動で追従する。 */
function buildPreview(
  screen: ScreenId,
  phrases?: PhraseSets,
  morseEnabled?: boolean,
  loc?: Locale,
): string {
  const items = buildMenu(screen, { phrases, morseEnabled, locale: loc })
  const contentLabels = items
    .filter((item) => item.action.type !== 'emergency' && item.action.type !== 'back')
    .map((item) => item.label)
  if (contentLabels.length === 0) return ''
  if (contentLabels.length <= PREVIEW_ITEM_COUNT) return contentLabels.join(tx('・'))
  return `${contentLabels.slice(0, PREVIEW_ITEM_COUNT).join(tx('・'))}…`
}

function navigate(
  id: string,
  label: string,
  screen: ScreenId,
  options: {
    phrases?: PhraseSets
    icon?: TileIconKey
    morseEnabled?: boolean
    locale?: Locale
  } = {},
): MenuItem {
  const { phrases, icon, morseEnabled, locale } = options
  return {
    id,
    label,
    ...(icon ? { icon } : {}),
    action: { type: 'navigate', screen },
    // morseEnabled は、遷移先(ホームの「その他」)の中身の予告にモールスを含めるかどうかだけに使う
    preview: buildPreview(screen, phrases, morseEnabled, locale),
  }
}

/** 痛い場所の項目。選んだあとに強さを選ぶ(Issue #12) */
function painItem(p: {
  id: string
  label: string
  text: string
  tone?: Tone
  icon?: TileIconKey
}): MenuItem {
  return {
    id: p.id,
    label: p.label,
    ...(p.icon ? { icon: p.icon } : {}),
    action: { type: 'painLocation', label: p.label, text: p.text, tone: p.tone },
  }
}

/** 介助者が編集できるフレーズ項目(Issue #8)。編集内容がなければ既定値。
 *  アイコンはフレーズの `icon` フィールドから通す(id では決めない。Issue #194・#203 段階 7) */
function phraseItems(
  group: PhraseGroup,
  phrases?: PhraseSets,
  loc: Locale = currentLocale(),
): MenuItem[] {
  return phrasesFor(group, phrases, loc).map((p) =>
    PAIN_PHRASE_GROUPS.includes(group)
      ? // 痛い場所(胸と細かい部位)は、選んだあとに強さを選ぶ(Issue #12・#203 段階 5)
        painItem(p)
      : message(p.id, p.label, p.text, { tone: p.tone, icon: p.icon }),
  )
}

/** 痛い場所として選ばれた項目(強さの画面で使う) */
export interface PainChoice {
  label: string
  text: string
  tone?: Tone
  /**
   * その場所を選んだ画面(#203 段階 5)。強さの画面の「戻る」は、静的な親(painLocation)ではなく
   * 来た画面へ戻る: 胸は痛い場所の画面から、細かい部位はまとまりの画面(painHead 等)から来る。
   * 未設定のときは静的な親(PARENT_SCREEN.painIntensity = painLocation)へ戻る
   */
  from?: ScreenId
}

export interface HomeMenuOptions {
  /** 痛みの強さの画面で、直前に選んだ痛い場所(Issue #12) */
  pain?: PainChoice
  /** モールス入力を使うか(Issue #14)。介助者が ON にしたときだけ「その他」の画面に入口を出す
   *  (OFF の間は空きマス。#203 段階 6) */
  morseEnabled?: boolean
  /** 介助者が編集したフレーズ(Issue #8)。省略時は既定のプリセット */
  phrases?: PhraseSets
  /** phrases が属する言語(Issue #208)。App は phraseSetsForLocale(settings, localeSignal()) と
   *  対で localeSignal() を渡す。省略時は現在の表示言語(phrases が表示言語の sets である前提) */
  locale?: Locale
  /** 緊急詳細ですでに伝えた状態。候補と選択済み表示を重複させないため除外する。 */
  emergencyDetails?: readonly string[]
  /** 文字盤の文字段階(lettersRow)で表示する行の添字(LETTER_ROWS)。省略時は先頭の行 */
  letterRow?: number
}

export function buildHomeMenu(options: HomeMenuOptions = {}): MenuItem[] {
  return homeScreen([
    // 緊急の次に常設(Issue #123)。聞き逃されたとき、同じ選択をやり直さずに直前の伝達をもう一度伝える。
    // 伝達が無いときも位置を空けない(出入りで はい・いいえ の位置を動かさない)
    { id: 'repeat', label: t('もう一度'), icon: 'repeat', action: { type: 'repeat' } },
    // はい・いいえ は添字 2・3。2 列・4 列・5 列のどの格子でも同じ段で左右に隣り合う(Issue #126)
    message('yes', t('はい'), t('はい。'), { icon: 'yes' }),
    message('no', t('いいえ'), t('いいえ。'), { icon: 'no' }),
    // 並びは 返事 → 不快 → 要望(Issue #93 で 快 として分離、#203 段階 3 で 返事 に改名)。
    // 続けて・やめて・変えて(質問への受動の答え)を先に、要望(会話寄り)を後ろに置く。
    // アイコンは段階 7 で `reply` に差し替えた(旧 `comfort` の笑顔は §6.2 で廃止。
    // 絵そのものは未採用なので、採用されるまでは何も出ない)
    navigate('reply-nav', t('返事'), 'reply', {
      phrases: options.phrases,
      locale: options.locale,
      icon: 'reply',
    }),
    navigate('discomfort-nav', t('不快'), 'discomfort', {
      phrases: options.phrases,
      locale: options.locale,
      icon: 'discomfort',
    }),
    navigate('requests-nav', t('要望'), 'requests', {
      phrases: options.phrases,
      locale: options.locale,
      icon: 'requests',
    }),
    // その他は常に最後(#203 段階 6)。文字盤・モールスは、この中へ移った。
    // ホームはモールスの有無にかかわらず常に 8 項目(旧: モールス ON で 9 項目・10 マス)
    navigate('home-other-nav', t('その他'), 'homeOther', {
      phrases: options.phrases,
      locale: options.locale,
      morseEnabled: options.morseEnabled,
      icon: 'more',
    }),
  ])
}

/**
 * ホームの「その他」(#203 段階 6): 気持ち・あいさつ・まわり・聞きたい・文字盤・モールス。
 * 自由作文(文字盤・モールス)は定型文より後ろ(requirements.md §2)。
 * 介助者がモールスを OFF にしている間は、モールスのマスを空きマスにし、位置を動かさない
 * (モールスは最後の項目なので、出さなければ末尾が空きマスになる)
 */
export function buildHomeOtherMenu(options: HomeMenuOptions = {}): MenuItem[] {
  const { phrases, morseEnabled, locale: loc } = options
  return subScreen([
    navigate('feelings-nav', t('気持ち'), 'feelingsMain', { phrases, locale: loc, icon: 'feelings' }),
    navigate('greetings-nav', t('あいさつ'), 'greetingsMain', { phrases, locale: loc, icon: 'greet' }),
    navigate('surroundings-nav', t('まわり'), 'surroundingsMain', { phrases, locale: loc }),
    navigate('questions-nav', t('聞きたい'), 'questionsMain', { phrases, locale: loc, icon: 'question' }),
    navigate('letters-nav', t('文字盤'), 'letters', { phrases, locale: loc, icon: 'letters' }),
    ...(morseEnabled ? [navigate('morse-nav', t('モールス'), 'morse', { icon: 'morse' })] : []),
  ])
}

/** 緊急詳細の項目(id とラベル)。ラベルの正本。保存値の検証(emergencyState.ts)も参照する。
    並びは重症度順(2026-11-27 kako 判断): 呼吸・胸部を先にし、汎用的な訴えと痛みを後に置く。 */
export const URGENT_DETAIL_ITEMS = [
  { id: 'cant-breathe', label: '息ができない' },
  { id: 'chest-pain', label: '胸が痛い' },
  { id: 'suffering', label: '苦しい' },
  { id: 'nausea', label: '吐きそう' },
  { id: 'pain', label: '痛い' },
  // 現場の言い回しは要確認(#203)。この次(8 番目)が「緊急を解除」
  { id: 'tube-out', label: '管が抜けた' },
] as const

export const URGENT_DETAIL_LABELS: readonly string[] = URGENT_DETAIL_ITEMS.map((i) => i.label)

export function buildUrgentDetailMenu(selectedDetails: readonly string[] = []): MenuItem[] {
  // 緊急状態はこの画面へ入る前に既に成立しており、上部の専用領域で常時示す。
  // 候補内にもう一度「緊急」を置くと、状態と操作を取り違えるため置かない(Issue #44)。
  return [
    makeBackItem(),
    ...URGENT_DETAIL_ITEMS.filter(({ label }) => !selectedDetails.includes(label)).map(
      ({ id, label }) => ({
        id,
        // 表示は現在の言語。action の label は保存・照合に使う正本なので日本語のまま(Issue #208)
        label: tx(label),
        action: { type: 'emergencyDetail' as const, label },
      }),
    ),
    // 本人が自分で緊急を解除する入口(Issue #108)。詳細候補より後ろ(末尾)に置き、ここでは解除しない。
    // 次の確認画面で「解除する」を選んだときだけ解除する(誤操作で緊急が消えないようにする)
    navigate('emergency-release-nav', t('緊急を解除'), 'emergencyRelease'),
  ]
}

/**
 * 本人による緊急の解除の確認(Issue #108): 戻る / 解除する。
 * 先頭は「戻る」なので、続けて押しても解除にならない。緊急詳細と同じく、成立済みの「緊急」タイルは置かない。
 */
export function buildEmergencyReleaseMenu(): MenuItem[] {
  return [
    makeBackItem(),
    { id: 'emergency-release', label: t('解除する'), action: { type: 'emergencyRelease' } },
  ]
}

// 1画面の項目数は緊急・戻るを含めて8以内(requirements.md §4.1)。既定はこれを満たし、
// 介助者が編集して超える場合は介助者メニューで警告する(phrases.ts)。
// 不快(#203 段階 4): 痛い→ の次に 苦しい(赤)・息ができない(赤)・痰を取ってほしい・
// 体の向きを変えたい が並び、「その他」は最後。トイレは要望へ移した。
export function buildDiscomfortMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen([
    navigate('pain-nav', t('痛い'), 'painLocation', { phrases, locale: loc, icon: 'pain' }),
    ...phraseItems('discomfort', phrases, loc),
    navigate('discomfort-other-nav', t('その他'), 'discomfortOther', { phrases, locale: loc, icon: 'more' }),
  ])
}

/** 不快 › その他(#203 段階 4): 赤い 4 つ(気分が悪い・吐きそう・管が抜けた・落ちそう)を先にまとめ、
 *  熱っぽい(赤でない)が続き、「その他」は最後 */
export function buildDiscomfortOtherMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen([
    ...phraseItems('discomfortOther', phrases, loc),
    navigate('discomfort-more-nav', t('その他'), 'discomfortMore', { phrases, locale: loc, icon: 'more' }),
  ])
}

/** 不快 › その他 › その他(#203 段階 4): 暑い・寒い・喉が渇いた・かゆい・眠れない・しびれる。
 *  すべて編集でき、赤い言葉は無い。これ以上「その他」は置かない */
export function buildDiscomfortMoreMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen(phraseItems('discomfortMore', phrases, loc))
}

/**
 * 痛い場所(#203 段階 5): 体の上から下へ、頭・首 → 胸 → 肩・背中・腰 → おなか・お尻 →
 * 腕・手 → 脚・足。まとまりは下の画面へ進む構造項目で、胸だけが痛い場所のフレーズとして
 * 直接、強さの画面へ進む(赤い経路を短く保つため)。
 * 胸は保存キー `painLocation` の id 'chest' の項目から取る(段階 5 より前の保存一覧でも、
 * 胸の編集内容はそのまま使う。それ以外の旧項目は画面に出ない。phrases.ts の注記を見る)。
 * 胸が保存一覧に無いときは、胸の項目を出さない(画面は 7 項目になる)
 */
export function buildPainLocationMenu(
  phrases?: PhraseSets,
  loc: Locale = currentLocale(),
): MenuItem[] {
  const chest = phrasesFor('painLocation', phrases, loc).find((p) => p.id === 'chest')
  return subScreen([
    navigate('pain-head-nav', t('頭・首'), 'painHead', { phrases, locale: loc, icon: 'part-head' }),
    ...(chest ? [painItem(chest)] : []),
    navigate('pain-back-nav', t('肩・背中・腰'), 'painBack', { phrases, locale: loc, icon: 'part-back' }),
    navigate('pain-belly-nav', t('おなか・お尻'), 'painBelly', { phrases, locale: loc, icon: 'part-belly' }),
    navigate('pain-arm-nav', t('腕・手'), 'painArm', { phrases, locale: loc, icon: 'part-arm' }),
    navigate('pain-leg-nav', t('脚・足'), 'painLeg', { phrases, locale: loc, icon: 'part-leg' }),
  ])
}

/** 痛い場所の細かい部位(#203 段階 5)。まとまりごとに 6 か所、どれも選ぶと強さの画面へ進む */
function buildPainSitesMenu(
  group: PhraseGroup,
  phrases?: PhraseSets,
  loc: Locale = currentLocale(),
): MenuItem[] {
  return subScreen(phraseItems(group, phrases, loc))
}

export function buildPainHeadMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return buildPainSitesMenu('painHead', phrases, loc)
}

export function buildPainBackMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return buildPainSitesMenu('painBack', phrases, loc)
}

export function buildPainBellyMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return buildPainSitesMenu('painBelly', phrases, loc)
}

export function buildPainArmMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return buildPainSitesMenu('painArm', phrases, loc)
}

export function buildPainLegMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return buildPainSitesMenu('painLeg', phrases, loc)
}

/** 緊急の詳細として帯に入れる痛みの文。伝える文から終わりの「です。」を除く(例: 胸がとても痛いです。 → 胸がとても痛い) */
const painDetail = (text: string): string =>
  currentLocale() === 'en' ? text.replace(/\.$/, '') : text.replace(/です。?$/, '')

/**
 * 痛みの強さ(Issue #12): 戻る / 緊急 / 場所だけ / 少し / かなり / とても。
 * 「場所だけ」を先頭に置き、強さを選べない・選びたくない場合でも最短で伝えられる。
 * 「とても」は緊急色。例: 不快→痛い→胸→とても →「胸がとても痛いです」。
 */
export function buildPainIntensityMenu(pain?: PainChoice): MenuItem[] {
  // pain の文は、表示言語のメニュー(App が localeSignal() の sets で組んだ画面)から選ばれた
  // 項目そのものなので、その言語は構築上つねに表示言語と一致する。composePainText /
  // painDetail が現在の言語(currentLocale)で引くのはこの前提による(Issue #208 round 2 S1)
  if (!pain) return subScreen([])
  const tone = (intensity?: PainIntensity): Tone | undefined =>
    intensity === 'very' ? 'urgent' : pain.tone
  const intensityItem = (intensity: PainIntensity): MenuItem =>
    message(
      `pain-${intensity}`,
      tx(PAIN_INTENSITY_WORDS[intensity]),
      composePainText(pain.text, intensity),
      // 帯には、伝える文から終わりの「です。」を除いた形を入れる(例: 胸がとても痛い)
      { tone: tone(intensity), detail: painDetail(composePainText(pain.text, intensity)) },
    )
  return subScreen([
    message('pain-only', t('場所だけ'), pain.text, {
      tone: pain.tone,
      detail: painDetail(pain.text),
    }),
    intensityItem('little'),
    intensityItem('quite'),
    intensityItem('very'),
  ])
}

/**
 * 返事(Issue #12 で「快・要望」として導入、Issue #93 で「快」として分離、#203 段階 3 で「返事」に改名):
 * 二値の入口「続けて・やめて・変えて」を最上位に置き(「もっと」は「続けて」と意味が同じため置かない。Issue #78)、
 * 編集できる 待って・わからない(reply)が続き、最後に「その他」へ進む。要望はホーム直下の別画面
 * (buildRequestsMenu)で、ここには入口を置かない。
 * 続けて/やめて/変えて は、はい・いいえと同じく編集できない固定項目。
 * 気分(旧 快 › 気分)は段階 3 の表に無いため、ここには入口を置かない(8 マスで満ちる)。
 * 段階 6 で その他 › 気持ち へ移した(buildFeelingsMenu。menu-tree.md §8)。
 */
export function buildReplyMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen([
    message('continue', t('続けて'), t('続けてください。')),
    message('stop', t('やめて'), t('やめてください。')),
    message('change', t('変えて'), t('変えてください。')),
    ...phraseItems('reply', phrases, loc),
    navigate('reply-more-nav', t('その他'), 'replyMore', { phrases, locale: loc, icon: 'more' }),
  ])
}

/** 返事 › その他(すべて編集できる言葉 replyMore)。最後に「その他」へ進む */
export function buildReplyMoreMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen([
    ...phraseItems('replyMore', phrases, loc),
    navigate('reply-more2-nav', t('その他'), 'replyMore2', { phrases, locale: loc, icon: 'more' }),
  ])
}

/** 返事 › その他 › その他(すべて編集できる言葉 replyMore2)。これ以上「その他」は置かない */
export function buildReplyMore2Menu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen(phraseItems('replyMore2', phrases, loc))
}

/**
 * 要望(#203 段階 4 で作り直し)。ホーム直下(Issue #93)。介助者が編集できる。
 * 保存キー名 `moodRequest` は、この「要望」のフレーズグループ(画面ID `requests`)。画面ID `reply`(返事)ではない。
 * 来てほしい・助けて(赤)、トイレ(不快から移動)、おむつを替えてほしい、眠りたい が並び、「その他」は最後。
 * 大丈夫は #203 段階 3 で 返事 › その他(replyMore の既定)へ移した。
 * ありがとうは段階 4 で あいさつ(greetings)へ駐車した(phrases.ts の greetings の注記を見る)。
 */
export function buildRequestsMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen([
    ...phraseItems('moodRequest', phrases, loc),
    navigate('requests-more-nav', t('その他'), 'requestsMore', { phrases, locale: loc, icon: 'more' }),
  ])
}

/** 要望 › その他(#203 段階 4): 静かにしてほしい・話したい・家族に会いたい・先生と話したい・
 *  薬がほしい。すべて編集でき、赤い言葉は無い。「その他」は最後 */
export function buildRequestsMoreMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen([
    ...phraseItems('requestsMore', phrases, loc),
    navigate('requests-more2-nav', t('その他'), 'requestsMore2', { phrases, locale: loc, icon: 'more' }),
  ])
}

/** 要望 › その他 › その他(#203 段階 4): 口を湿らせてほしい・体を拭いてほしい・そばにいてほしい・
 *  一人にしてほしい・手を握ってほしい・ベッドを起こしてほしい。すべて編集でき、赤い言葉は無い。
 *  これ以上「その他」は置かない */
export function buildRequestsMore2Menu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen(phraseItems('requestsMore2', phrases, loc))
}

/**
 * 気持ち(#203 段階 6 で その他 › 気持ち として入口を作った)。フレーズグループは段階 3 からある
 * `feelings`(保存キーは変えない)。助けて(赤)・不安・さみしい・こわい・つらい が並び、「その他」は最後。
 * 画面 ID は保存キーと衝突させないため feelingsMain(phrases.ts の PHRASE_GROUP_SCREEN の注記を見る)
 */
export function buildFeelingsMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen([
    ...phraseItems('feelings', phrases, loc),
    navigate('feelings-more-nav', t('その他'), 'feelingsMore', { phrases, locale: loc, icon: 'more' }),
  ])
}

/** 気持ち › その他(#203 段階 6): うれしい・落ち着かない・悲しい・腹が立つ・疲れた・安心した。
 *  すべて編集でき、赤い言葉は無い。これ以上「その他」は置かない */
export function buildFeelingsMoreMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen(phraseItems('feelingsMore', phrases, loc))
}

/**
 * あいさつ(#203 段階 4 では駐車グループとして先に作り、段階 6 で その他 › あいさつ に入口を作った)。
 * ありがとう・おはよう・おやすみ・ごめんね・またね が並び、「その他」は最後。
 * 画面 ID は保存キー(greetings)と衝突させないため greetingsMain
 */
export function buildGreetingsMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen([
    ...phraseItems('greetings', phrases, loc),
    navigate('greetings-more-nav', t('その他'), 'greetingsMore', { phrases, locale: loc, icon: 'more' }),
  ])
}

/** あいさつ › その他(#203 段階 6): こんにちは・おかえり・いってらっしゃい・よろしく・お疲れさま・
 *  大好き。すべて編集でき、赤い言葉は無い。これ以上「その他」は置かない */
export function buildGreetingsMoreMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen(phraseItems('greetingsMore', phrases, loc))
}

/** まわり(#203 段階 6): まぶしい・暗い・カーテン・テレビ・音楽 が並び、「その他」は最後。
 *  画面 ID は保存キー(surroundings)と衝突させないため surroundingsMain */
export function buildSurroundingsMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen([
    ...phraseItems('surroundings', phrases, loc),
    navigate('surroundings-more-nav', t('その他'), 'surroundingsMore', { phrases, locale: loc, icon: 'more' }),
  ])
}

/** まわり › その他(#203 段階 6): 窓・エアコン・布団・眼鏡・携帯電話・写真。
 *  すべて編集でき、赤い言葉は無い。これ以上「その他」は置かない */
export function buildSurroundingsMoreMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen(phraseItems('surroundingsMore', phrases, loc))
}

/** 聞きたい(#203 段階 6): いま何時・今日は何日・家族はいつ来る・これから何をする・
 *  体はどうなっている が並び、「その他」は最後。
 *  画面 ID は保存キー(questions)と衝突させないため questionsMain */
export function buildQuestionsMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen([
    ...phraseItems('questions', phrases, loc),
    navigate('questions-more-nav', t('その他'), 'questionsMore', { phrases, locale: loc, icon: 'more' }),
  ])
}

/** 聞きたい › その他(#203 段階 6): いつ帰れる・ここはどこ・外の天気・家は大丈夫・何の薬・
 *  検査の結果。すべて編集でき、赤い言葉は無い。これ以上「その他」は置かない */
export function buildQuestionsMoreMenu(phrases?: PhraseSets, loc: Locale = currentLocale()): MenuItem[] {
  return subScreen(phraseItems('questionsMore', phrases, loc))
}

/** 文字盤の行。清音 46 字 + 長音「ー」(requirements.md §4.6)。濁点・半濁点・小書きは置かない */
/** 英語の文字盤(Issue #208): アルファベット順の行→文字の2段選びは日本語と同じ。
 *  行は A-E / F-J / K-O / P-T / U-Z の 5〜6 字。行段階は 戻る・緊急・1字消す・6 行・確定 = 10 項目で
 *  専用 15 セル格子に収まり、文字段階は最大 6 字 + 戻る・緊急 = 8 項目(1画面8項目以内)に収まる */
export const LETTER_ROWS_EN: { name: string; chars: string[] }[] = [
  { name: 'A-E', chars: ['A', 'B', 'C', 'D', 'E'] },
  { name: 'F-J', chars: ['F', 'G', 'H', 'I', 'J'] },
  { name: 'K-O', chars: ['K', 'L', 'M', 'N', 'O'] },
  { name: 'P-T', chars: ['P', 'Q', 'R', 'S', 'T'] },
  { name: 'U-Z', chars: ['U', 'V', 'W', 'X', 'Y', 'Z'] },
]

/** 現在の言語の文字盤の行。日本語は LETTER_ROWS(五十音)、英語は LETTER_ROWS_EN */
export function letterRows(): { name: string; chars: string[] }[] {
  return currentLocale() === 'en' ? LETTER_ROWS_EN : LETTER_ROWS
}

export const LETTER_ROWS: { name: string; chars: string[] }[] = [
  { name: 'あ行', chars: ['あ', 'い', 'う', 'え', 'お'] },
  { name: 'か行', chars: ['か', 'き', 'く', 'け', 'こ'] },
  { name: 'さ行', chars: ['さ', 'し', 'す', 'せ', 'そ'] },
  { name: 'た行', chars: ['た', 'ち', 'つ', 'て', 'と'] },
  { name: 'な行', chars: ['な', 'に', 'ぬ', 'ね', 'の'] },
  { name: 'は行', chars: ['は', 'ひ', 'ふ', 'へ', 'ほ'] },
  { name: 'ま行', chars: ['ま', 'み', 'む', 'め', 'も'] },
  { name: 'や行', chars: ['や', 'ゆ', 'よ'] },
  { name: 'ら行', chars: ['ら', 'り', 'る', 'れ', 'ろ'] },
  { name: 'わ行', chars: ['わ', 'を', 'ん', 'ー'] },
]

/**
 * 文字盤の行段階: 戻る / 緊急 / 1字消す / あ〜わ行 / 確定(14 項目)。
 * 「1字消す」は見つけやすいよう上(緊急の次)に置く(Issue #121)。専用の 15 セル格子で全項目を
 * スクロールなしで出す(gridLayout.ts の letters)
 */
export function buildLettersMenu(): MenuItem[] {
  const rowItems: MenuItem[] = letterRows().map((row, index) => ({
    id: `letter-row-${index}`,
    label: row.name,
    action: { type: 'letterRow', row: index },
  }))
  return subScreen([
    { id: 'backspace', label: t('1字消す'), action: { type: 'letterBackspace' } },
    ...rowItems,
    { id: 'commit', label: t('確定'), action: { type: 'letterCommit' } },
  ])
}

/** 文字盤の文字段階: 戻る(行段階へ) / 緊急 / その行の文字 */
export function buildLettersRowMenu(row = 0): MenuItem[] {
  const rows = letterRows()
  const chars = rows[row]?.chars ?? rows[0].chars
  return subScreen(
    chars.map((char) => ({
      id: `letter-${char}`,
      label: char,
      action: { type: 'letterAppend', char } as ActionId,
    })),
  )
}

/** モールス入力画面。符号の入力に使うので項目は選ばない。戻る・緊急だけを構造として持つ */
export function buildMorseMenu(): MenuItem[] {
  return subScreen([])
}

export function buildMenu(screen: ScreenId, homeOptions: HomeMenuOptions = {}): MenuItem[] {
  switch (screen) {
    case 'home':
      return buildHomeMenu(homeOptions)
    case 'urgentDetail':
      return buildUrgentDetailMenu(homeOptions.emergencyDetails)
    case 'emergencyRelease':
      return buildEmergencyReleaseMenu()
    case 'discomfort':
      return buildDiscomfortMenu(homeOptions.phrases, homeOptions.locale)
    case 'discomfortOther':
      return buildDiscomfortOtherMenu(homeOptions.phrases, homeOptions.locale)
    case 'discomfortMore':
      return buildDiscomfortMoreMenu(homeOptions.phrases, homeOptions.locale)
    case 'painLocation':
      return buildPainLocationMenu(homeOptions.phrases, homeOptions.locale)
    case 'painHead':
      return buildPainHeadMenu(homeOptions.phrases, homeOptions.locale)
    case 'painBack':
      return buildPainBackMenu(homeOptions.phrases, homeOptions.locale)
    case 'painBelly':
      return buildPainBellyMenu(homeOptions.phrases, homeOptions.locale)
    case 'painArm':
      return buildPainArmMenu(homeOptions.phrases, homeOptions.locale)
    case 'painLeg':
      return buildPainLegMenu(homeOptions.phrases, homeOptions.locale)
    case 'painIntensity':
      return buildPainIntensityMenu(homeOptions.pain)
    case 'reply':
      return buildReplyMenu(homeOptions.phrases, homeOptions.locale)
    case 'replyMore':
      return buildReplyMoreMenu(homeOptions.phrases, homeOptions.locale)
    case 'replyMore2':
      return buildReplyMore2Menu(homeOptions.phrases, homeOptions.locale)
    case 'requests':
      return buildRequestsMenu(homeOptions.phrases, homeOptions.locale)
    case 'requestsMore':
      return buildRequestsMoreMenu(homeOptions.phrases, homeOptions.locale)
    case 'requestsMore2':
      return buildRequestsMore2Menu(homeOptions.phrases, homeOptions.locale)
    case 'homeOther':
      return buildHomeOtherMenu(homeOptions)
    case 'feelingsMain':
      return buildFeelingsMenu(homeOptions.phrases, homeOptions.locale)
    case 'feelingsMore':
      return buildFeelingsMoreMenu(homeOptions.phrases, homeOptions.locale)
    case 'greetingsMain':
      return buildGreetingsMenu(homeOptions.phrases, homeOptions.locale)
    case 'greetingsMore':
      return buildGreetingsMoreMenu(homeOptions.phrases, homeOptions.locale)
    case 'surroundingsMain':
      return buildSurroundingsMenu(homeOptions.phrases, homeOptions.locale)
    case 'surroundingsMore':
      return buildSurroundingsMoreMenu(homeOptions.phrases, homeOptions.locale)
    case 'questionsMain':
      return buildQuestionsMenu(homeOptions.phrases, homeOptions.locale)
    case 'questionsMore':
      return buildQuestionsMoreMenu(homeOptions.phrases, homeOptions.locale)
    case 'letters':
      return buildLettersMenu()
    case 'lettersRow':
      return buildLettersRowMenu(homeOptions.letterRow)
    case 'morse':
      return buildMorseMenu()
  }
}
