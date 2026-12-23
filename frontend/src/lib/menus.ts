// 本人画面の項目の組み立て。副作用は持たない。
// 画面の言葉と並びはパネル定義(形式 masumel/1。Issue #239 段 2)から作る。パネル定義は、介助者が
// 保存したもの(lib/panelTree.ts の `libra:panels`)か、同梱の標準ツリー(docs/masumel/libra-standard.{ja,en}.yaml)。
// ここでは、読み込んだパネル定義に固定マスと、設定で出る項目を差し込む:
// - ホーム: 先頭に 緊急・もう一度・はい・いいえ(位置と時間は構造で守る)
// - ホーム以外の画面: 先頭に 戻る・緊急
// - 文字盤の行を選ぶ画面: モールスを使う設定のときだけ、最後にモールスの入口(#239 段 3。それまではホームの「その他」)
// 中身をアプリが作る画面(緊急の詳細・緊急を解除・痛みの強さ・文字盤の行と文字・モールス・できた文と登録する場所・
// パターン作文の段)は、ここで組み立てる。
// 正本: docs/requirements.md §2, §4 / docs/menu-tree.md

import { currentLocale, t, tx, type Locale } from './i18n'
import { PAIN_INTENSITY_WORDS, composePainText, type PainIntensity } from './phrases'
import type { BbsBoard, MasumelDoc, PanelDef, ScreenDef } from 'masumel'
import { BBS_POST_SLOTS, bbsPostLabel, bbsPostSpeech, bbsStatusText, type BbsView } from './bbs'
import {
  MY_PHRASES_SCREEN,
  SUPPORTED_BUILTINS,
  findScreen,
  standardTree,
  treeParents,
} from './panelTree'
import { isTileIconKey } from './iconKeys'
import { registerTargets } from './sentenceRegister'
import {
  PATTERN_CHAIN,
  PATTERN_LAST_SCREEN,
  PATTERN_SCREENS,
  patternOptions,
  patternSlotOf,
  type PatternSlot,
} from './pattern'

export type Tone = 'neutral' | 'urgent'

/**
 * 文字盤の「確定」の次の画面「できた文」と、定型文に登録する場所を選ぶ画面(#239 段 3。設計 §4.2)。
 * 入口は文字盤の中にだけあり、パネル定義には書かない(仕様の builtin の名前にも無い)。利用者のファイルの画面 id と
 * 重ならないよう、パネル定義の id には使えない文字(@)で始める
 */
export const SENTENCE_SCREEN = '@sentence'
export const SENTENCE_REGISTER_SCREEN = '@sentenceRegister'

/**
 * 掲示板の画面(#239 段 7。設計 §4.5)。入口はパネル定義の bbs パネル。板を選ぶ画面は、パネルの板が 2 つ以上のときだけ通る。
 * できた文の画面と同じく、パネル定義の id には使えない文字(@)で始める
 */
export const BBS_BOARDS_SCREEN = '@bbsBoards'
export const BBS_SCREEN = '@bbs'
/**
 * 掲示板に書く画面(#239 段 8。設計 §4.2・§4.5)。書く定型文を選ぶ画面は、投稿を読む画面の「定型文から書く」から入り、
 * ホームからたどるいつもの画面の並びのまま定型文を選ぶ。書く前に確かめる画面は、選んだ定型文か、できた文の
 * 「BBS に書く」から入り、書く文と「書き込む」を出す
 */
export const BBS_PHRASES_SCREEN = '@bbsPhrases'
export const BBS_WRITE_SCREEN = '@bbsWrite'

/** 中身をアプリが作る画面。パネル定義には画面として書かず、入口だけを書く(仕様 8.3) */
export const APP_SCREEN_IDS = [
  'urgentDetail',
  'emergencyRelease',
  'painIntensity',
  'letters',
  'lettersRow',
  'morse',
  SENTENCE_SCREEN,
  SENTENCE_REGISTER_SCREEN,
  // パターン作文の段(#239 段 4)。入口はパネル定義の pattern パネル
  PATTERN_SCREENS.what,
  PATTERN_SCREENS.action,
  PATTERN_SCREENS.amount,
  PATTERN_SCREENS.when,
  PATTERN_SCREENS.where,
  // 掲示板(#239 段 7・段 8)。入口はパネル定義の bbs パネル
  BBS_BOARDS_SCREEN,
  BBS_SCREEN,
  BBS_PHRASES_SCREEN,
  BBS_WRITE_SCREEN,
] as const
export type AppScreenId = (typeof APP_SCREEN_IDS)[number]

/**
 * 画面の id。パネル定義の画面(標準ツリーの home・reply など、利用者のファイルで足した画面)と、
 * 中身をアプリが作る画面(AppScreenId)のどちらか。パネル定義の画面の id は利用者が決められるので文字列
 */
export type ScreenId = string

export function isAppScreen(id: ScreenId): id is AppScreenId {
  return (APP_SCREEN_IDS as readonly string[]).includes(id)
}

/**
 * 標準ツリーの本人画面の全 ScreenId(標準ツリーの画面の順に、アプリが中身を作る画面を差し込んだ並び)。
 * 案内(SCREEN_GUIDANCE)と単体テストが追従する正本。利用者のファイルの画面はここに無くても描ける
 */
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
  MY_PHRASES_SCREEN,
  PATTERN_SCREENS.what,
  PATTERN_SCREENS.action,
  PATTERN_SCREENS.amount,
  PATTERN_SCREENS.when,
  PATTERN_SCREENS.where,
  BBS_BOARDS_SCREEN,
  BBS_SCREEN,
  BBS_PHRASES_SCREEN,
  BBS_WRITE_SCREEN,
  'letters',
  'lettersRow',
  SENTENCE_SCREEN,
  SENTENCE_REGISTER_SCREEN,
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
  /** できた文を伝える(#239 段 3。今までの「確定」と同じ伝達) */
  | { type: 'sentenceTell' }
  /** できた文を声で読む。伝達欄も履歴も変えない */
  | { type: 'sentenceReadAloud' }
  /** できた文を、その画面の定型文に登録する */
  | { type: 'sentenceRegister'; screen: ScreenId }
  /** パターン作文を始める(#239 段 4)。最初の段(何を)へ進む(伝えていない作りかけは残す) */
  | { type: 'patternStart' }
  /** パターン作文の段で選択肢を選ぶ(段には選択肢の id を入れる)。選んだら次の段(最後の段なら、できた文)へ進む */
  | { type: 'patternChoose'; slot: PatternSlot; optionId: string }
  /** パターン作文の段を飛ばす(その段に何も入れずに次へ進む) */
  | { type: 'patternSkip'; slot: PatternSlot }
  /** パターン作文の段の言葉を、文字盤で書く(その段だけ) */
  | { type: 'patternType'; slot: PatternSlot }
  /**
   * 掲示板を開く(#239 段 7)。パネルの板が 1 つならその板の投稿を読む画面へ、2 つ以上なら板を選ぶ画面へ進む
   * (押した画面を「戻る」の行き先として覚える)
   */
  | { type: 'bbsOpen'; boards: BbsBoard[] }
  /** 板を選んで、その板の投稿を読む画面へ進む */
  | { type: 'bbsBoard'; board: BbsBoard }
  /** 投稿(か、投稿が無い・読めないことの文)を声で読む。伝達ではないので、伝達欄も履歴も変えない */
  | { type: 'bbsRead'; text: string }
  /** 板をもう一度読む(画面は移らない) */
  | { type: 'bbsReload' }
  /**
   * できた文を掲示板に書く(#239 段 8)。boards はホームから最初にたどり着く掲示板の入口の板。
   * 板が 1 つなら書く前に確かめる画面へ、2 つ以上なら板を選ぶ画面へ進む。entry はその入口のある画面
   * (書いた後に開く投稿を読む画面の「戻る」の行き先)
   */
  | { type: 'bbsWriteSentence'; boards: BbsBoard[]; entry: ScreenId }
  /** 読んでいる板に書く定型文を選び始める(書く定型文を選ぶ画面へ。ホームの画面から) */
  | { type: 'bbsPickStart' }
  /** 書く定型文を選ぶ画面で、下の画面へ進む(画面の id は @bbsPhrases のまま、たどる画面だけが変わる) */
  | { type: 'bbsPickScreen'; screen: ScreenId }
  /** 書く定型文を選ぶ画面で、定型文を選ぶ(書く前に確かめる画面へ) */
  | { type: 'bbsPickPhrase'; text: string }
  /** 書く前に確かめる画面で、書く文を声で読む(伝達ではないので、伝達欄も履歴も変えない) */
  | { type: 'bbsWriteRead' }
  /** 書く前に確かめる画面で、書く文を板に書き込む(本人の確かめの 1 回) */
  | { type: 'bbsPost' }
  /** パネル定義の空きマス(empty)。押しても何も起きず、スキャンの枠も止まらない(isScanStop) */
  | { type: 'empty' }

/** タイルに添えるアイコンの種類。項目の id では決めない(Issue #194):
 *  フレーズの id は介助者が編集でき、たまたまシステムの項目と同じ id になりうるため。
 *  キーの正本は lib/iconKeys.ts。ここでは互換のため再エクスポートする */
export type { TileIconKey } from './iconKeys'
import type { TileIconKey } from './iconKeys'

export interface MenuItem {
  id: string
  label: string
  /** アイコンの種類。システム項目と「戻る」はここで明示的に持ち、パネル定義の項目は
   *  パネルの `icon` をそのまま通す(アプリが知らない名前は付けない。仕様 6.3) */
  icon?: TileIconKey
  detail?: string
  action: ActionId
  /** 下位画面へ進むタイル(navigate)だけが持つ、遷移先の中身の予告(例:「痛い・苦しい・…」)。
   *  読み上げ対象外(ラベルのみ読む)。タイル表示でだけ使う。 */
  preview?: string
}

/**
 * スキャンの枠が止まる項目か。パネル定義の空きマス(empty)は位置だけを保ち、枠は止まらずに飛ばす
 * (押しても何も起きないので、止まると本人は待つだけになる。Issue #239 段 2)。直接押しても何も起きない
 */
export function isScanStop(item: MenuItem): boolean {
  return item.action.type !== 'empty'
}

/**
 * パネルを押したときの色調。urgent になるのは、伝える項目(message)の tone が urgent のときだけ。
 * urgent は「押すと緊急に合流する(赤フラグ。#203。パネル定義の urgent: true)」の意味で、押すと
 * raiseEmergency(App.tsx)を通り、伝達欄は変えない。画面遷移(胸などの痛い場所を含む)・緊急・緊急の詳細は neutral。
 * 合流の判定(App.tsx の message の処理)とパネルの色(.tile-urgent)は、必ずこの関数から決める(Issue #136)。
 */
export function transmissionTone(action: ActionId): Tone {
  return action.type === 'message' ? (action.tone ?? 'neutral') : 'neutral'
}

/** 使うパネル定義。省略時は、その言語の標準ツリー */
function resolveTree(tree: MasumelDoc | undefined, loc: Locale | undefined): MasumelDoc {
  return tree ?? standardTree(loc ?? currentLocale())
}

/** 文字盤の入口(keyboard か builtin の letters)を持つ画面のうち、ホームから最初にたどり着く画面 */
function keyboardScreen(tree: MasumelDoc): ScreenId | undefined {
  const queue = ['home']
  const seen = new Set(queue)
  while (queue.length > 0) {
    const screen = findScreen(tree, queue.shift() as string)
    if (!screen) continue
    if (screen.panels.some(isKeyboardPanel)) return screen.id
    for (const panel of screen.panels) {
      if (panel.type === 'screen' && !seen.has(panel.to)) {
        seen.add(panel.to)
        queue.push(panel.to)
      }
    }
  }
  return undefined
}

function isKeyboardPanel(panel: PanelDef): boolean {
  return panel.type === 'keyboard' || (panel.type === 'builtin' && panel.name === 'letters')
}

/**
 * パターン作文の入口(pattern)を持つ画面のうち、ホームから最初にたどり着く画面(#239 段 4)。
 * 実際の 何を の「戻る」は、入口を押した画面(状態の PatternState.entry)へ戻る。これは状態が無いときの行き先
 */
function patternEntryScreen(tree: MasumelDoc): ScreenId | undefined {
  for (const id of ['home', ...treeParents(tree).keys()]) {
    if (findScreen(tree, id)?.panels.some((panel) => panel.type === 'pattern')) return id
  }
  return undefined
}

/**
 * 掲示板の入口(bbs)のうち、ホームから最初にたどり着くもの(#239 段 7)。画面の id と、そのパネルの板の数。
 * 実際の「戻る」は、入口を押した画面(状態の BbsState.entry)と、押したパネルの板の数で決まる。これは状態が無いときの行き先
 */
function bbsEntry(tree: MasumelDoc): { screen: ScreenId; boards: number } | undefined {
  const found = firstBbsPanel(tree)
  return found ? { screen: found.screen, boards: found.boards.length } : undefined
}

/**
 * ホームから最初にたどり着く掲示板の入口(bbs)の画面と板(#239 段 8)。できた文の「BBS に書く」は、この板に書く
 * (読むときと同じ板。入口が無ければ書けない)
 */
export function firstBbsPanel(
  tree: MasumelDoc,
): { screen: ScreenId; boards: BbsBoard[] } | undefined {
  for (const id of ['home', ...treeParents(tree).keys()]) {
    const panel = findScreen(tree, id)?.panels.find((p) => p.type === 'bbs')
    if (panel?.type === 'bbs') return { screen: id, boards: panel.boards.map((b) => ({ ...b })) }
  }
  return undefined
}

/**
 * 「戻る」の行き先。パネル定義の画面は木の親(その画面へ進むパネルを持つ画面)。中身をアプリが作る画面は:
 * 緊急の詳細 → ホーム、緊急を解除 → 緊急の詳細、文字盤の文字 → 文字盤の行、文字盤の行 → 文字盤の入口のある画面、
 * できた文 → 文字盤の行(打った文は残るので、直してもう一度確定できる)、登録する場所 → できた文、
 * モールス → 文字盤の行、痛みの強さ → 痛い場所(実際は App が、場所を選んだ画面 PainChoice.from へ戻す)、
 * パターン作文の段(#239 段 4): 何を → パターン作文の入口のある画面、どうしたい → 何を、どれだけ → どうしたい、
 * いつ・どこ → できた文。掲示板(#239 段 7): 板を選ぶ → 掲示板の入口のある画面、投稿を読む → 板を選ぶ(板が 2 つ以上)か入口のある画面。
 * パターン作文から来た できた文 → どれだけ、その段のために開いた文字盤の行 → その段、何を → 入口を押した画面 は、
 * 状態で決まるので runMenuAction(lib/transmission.ts)とパンくず(buildScreenBreadcrumb の dynamic)が決める。
 * 行き先の画面がパネル定義に無いときはホーム
 */
export function parentScreen(screen: ScreenId, tree?: MasumelDoc, loc?: Locale): ScreenId {
  const doc = resolveTree(tree, loc)
  if (screen === 'home') return 'home'
  const inTree = (id: string): ScreenId => (findScreen(doc, id) ? id : 'home')
  switch (screen) {
    case 'urgentDetail':
      return 'home'
    case 'emergencyRelease':
      return 'urgentDetail'
    case 'lettersRow':
      return 'letters'
    case 'letters':
      return keyboardScreen(doc) ?? 'home'
    case SENTENCE_SCREEN:
    case 'morse':
      return 'letters'
    case SENTENCE_REGISTER_SCREEN:
      return SENTENCE_SCREEN
    case 'painIntensity':
      return inTree('painLocation')
    case PATTERN_SCREENS.what:
      return patternEntryScreen(doc) ?? 'home'
    case PATTERN_SCREENS.when:
    case PATTERN_SCREENS.where:
      return SENTENCE_SCREEN
    case BBS_BOARDS_SCREEN:
      return bbsEntry(doc)?.screen ?? 'home'
    case BBS_SCREEN: {
      const entry = bbsEntry(doc)
      if (!entry) return 'home'
      return entry.boards > 1 ? BBS_BOARDS_SCREEN : entry.screen
    }
    case BBS_PHRASES_SCREEN:
    case BBS_WRITE_SCREEN:
      return BBS_SCREEN
  }
  const slot = patternSlotOf(screen)
  if (slot) return PATTERN_SCREENS[PATTERN_CHAIN[PATTERN_CHAIN.indexOf(slot) - 1]]
  return treeParents(doc).get(screen) ?? 'home'
}

/** 標準ツリー(日本語)の「戻る」の行き先。標準の画面の木を docs・単体テストで確かめるための表 */
export const PARENT_SCREEN: Readonly<Record<ScreenId, ScreenId>> = Object.fromEntries(
  PATIENT_SCREEN_IDS.filter((id) => id !== 'home').map((id) => [
    id,
    parentScreen(id, standardTree('ja')),
  ]),
)

/** 中身をアプリが作る画面の題(日本語の正本)。パネル定義の画面の題は、ファイルの title */
export const SCREEN_TITLES: Record<AppScreenId, string> = {
  urgentDetail: '緊急',
  emergencyRelease: '緊急を解除',
  painIntensity: '痛みの強さ',
  letters: '文字盤',
  lettersRow: '文字盤・文字',
  morse: 'モールス入力',
  [SENTENCE_SCREEN]: 'できた文',
  [SENTENCE_REGISTER_SCREEN]: '登録する場所',
  [PATTERN_SCREENS.what]: '何を',
  [PATTERN_SCREENS.action]: 'どうしたい',
  [PATTERN_SCREENS.amount]: 'どれだけ',
  [PATTERN_SCREENS.when]: 'いつ',
  [PATTERN_SCREENS.where]: 'どこ',
  [BBS_BOARDS_SCREEN]: '板を選ぶ',
  [BBS_SCREEN]: '掲示板',
  [BBS_PHRASES_SCREEN]: '定型文を選ぶ',
  [BBS_WRITE_SCREEN]: '書く前に確かめる',
}

/** 画面の題。中身をアプリが作る画面は現在の言語の辞書で、パネル定義の画面はファイルの title */
export function screenTitle(id: ScreenId, tree?: MasumelDoc, loc?: Locale): string {
  if (isAppScreen(id)) return tx(SCREEN_TITLES[id])
  return findScreen(resolveTree(tree, loc), id)?.title ?? tx('ホーム')
}

/**
 * 画面の案内を現在の言語で返す(Issue #208)。SCREEN_GUIDANCE は日本語の正本。
 * 利用者のファイルで足した画面のように案内の無い画面は、木をさかのぼって最初に案内のある画面の案内を使う
 */
export function screenGuidance(id: ScreenId, tree?: MasumelDoc, loc?: Locale): string {
  let current = id
  for (let depth = 0; depth < 64; depth += 1) {
    const guidance = SCREEN_GUIDANCE[current]
    if (guidance !== undefined) return tx(guidance)
    if (current === 'home') break
    current = parentScreen(current, tree, loc)
  }
  return tx(SCREEN_GUIDANCE.home)
}

export interface BreadcrumbItem {
  title: string
  /** 移動先。祖先だけが持つ。現在地と、移動先が現在地自身の動的要素は持たない。 */
  screen?: ScreenId
}

/** 現在地をホームからの親子経路として表示する。親は parentScreen(パネル定義の木)から導く */
export function buildScreenBreadcrumb(
  screen: ScreenId,
  dynamic?: {
    painLabel?: string
    painFrom?: ScreenId
    letterRowLabel?: string
    /** できた文(と登録する場所)を、パターン作文から開いたか(#239 段 4)。親を どれだけ にする */
    sentenceFromPattern?: boolean
    /** パターン作文の段のために文字盤を開いているときの段(#239 段 4)。文字盤の行の親をその段にする */
    patternTyping?: PatternSlot
    /** パターン作文の入口を押した画面(#239 段 4)。何を の親をその画面にする */
    patternEntry?: ScreenId
    /** 掲示板の入口を押した画面(#239 段 7)。板を選ぶ画面(板が 1 つなら投稿を読む画面)の親をその画面にする */
    bbsEntry?: ScreenId
    /** 押した掲示板の入口の板が 2 つ以上か(#239 段 7)。投稿を読む画面の親を、板を選ぶ画面にする */
    bbsChooseBoard?: boolean
    /**
     * 書く前に確かめる画面へ来た道(#239 段 8)。sentence はできた文の「BBS に書く」(親はできた文か、板が 2 つ以上なら
     * 板を選ぶ画面)、phrases は投稿を読む画面の「定型文から書く」(親は書く定型文を選ぶ画面)
     */
    bbsWriteFrom?: 'sentence' | 'phrases'
  },
  tree?: MasumelDoc,
  loc?: Locale,
): BreadcrumbItem[] {
  const parentOf = (id: ScreenId): ScreenId => {
    if (id === SENTENCE_SCREEN && dynamic?.sentenceFromPattern) return PATTERN_LAST_SCREEN
    if (id === 'letters' && dynamic?.patternTyping) return PATTERN_SCREENS[dynamic.patternTyping]
    if (id === PATTERN_SCREENS.what && dynamic?.patternEntry) return dynamic.patternEntry
    if (id === BBS_BOARDS_SCREEN && dynamic?.bbsEntry) return dynamic.bbsEntry
    if (id === BBS_SCREEN && dynamic?.bbsEntry)
      return dynamic.bbsChooseBoard ? BBS_BOARDS_SCREEN : dynamic.bbsEntry
    if (id === BBS_WRITE_SCREEN && dynamic?.bbsWriteFrom === 'phrases') return BBS_PHRASES_SCREEN
    if (id === BBS_WRITE_SCREEN && dynamic?.bbsWriteFrom === 'sentence')
      return dynamic.bbsChooseBoard ? BBS_BOARDS_SCREEN : SENTENCE_SCREEN
    return parentScreen(id, tree, loc)
  }
  const path: ScreenId[] = [screen]
  let current = screen
  while (current !== 'home' && path.length < 64) {
    current = parentOf(current)
    path.unshift(current)
  }
  const items: BreadcrumbItem[] = path.map((id, index) =>
    index === path.length - 1
      ? { title: screenTitle(id, tree, loc) }
      : { title: screenTitle(id, tree, loc), screen: id },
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

/** 画面上部に常に出す、本人向けの目的と操作案内。選択結果や緊急状態はここへ混ぜない。
 *  標準ツリーの画面と、中身をアプリが作る画面の分を持つ(パネル定義には案内を書かない) */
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
  [MY_PHRASES_SCREEN]: '伝えたいことを選んでください。',
  letters: '文字の行を選んでください。',
  lettersRow: '入力する文字を選んでください。',
  [SENTENCE_SCREEN]: 'できた文をどうするか選んでください。',
  [SENTENCE_REGISTER_SCREEN]: '定型文を置く画面を選んでください。',
  [PATTERN_SCREENS.what]: '何のことか選んでください。',
  [PATTERN_SCREENS.action]: 'どうしてほしいか選んでください。',
  [PATTERN_SCREENS.amount]: 'どれくらいか選んでください。',
  [PATTERN_SCREENS.when]: 'いつか選んでください。',
  [PATTERN_SCREENS.where]: 'どこか選んでください。',
  [BBS_BOARDS_SCREEN]: '板を選んでください。',
  [BBS_SCREEN]: '読みたい投稿を選んでください。',
  [BBS_PHRASES_SCREEN]: '掲示板に書く定型文を選んでください。',
  [BBS_WRITE_SCREEN]: '書く文を確かめて、「書き込む」を選んでください。',
  morse: '短押し・長押しで文字を入力します。',
}

function makeEmergencyItem(): MenuItem {
  return { id: 'emergency', label: t('緊急'), icon: 'emergency', action: { type: 'emergency' } }
}

// 戻るは常に { type: 'back' } のみ（遷移先は parentScreen から解決する）。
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

/** 予告の文: 項目数が PREVIEW_ITEM_COUNT 以下なら全項目のラベルを区切り文字 tx('・') で繋ぐ(英語では ', ' になる。
 *  「…」は付けない)。超えるときだけ先頭 PREVIEW_ITEM_COUNT 項目＋末尾に「…」(本当に省略したときだけ付ける。Issue #74) */
function previewText(labels: string[]): string {
  if (labels.length === 0) return ''
  if (labels.length <= PREVIEW_ITEM_COUNT) return labels.join(tx('・'))
  return `${labels.slice(0, PREVIEW_ITEM_COUNT).join(tx('・'))}…`
}

/** 遷移先の中身の予告テキスト。緊急・戻る・空きマスは除く。遷移項目(要望・気分など)も名前で並べる
 *  (矢印は付けない)。パネル定義の画面は、その画面のパネルのラベル(+ 設定で出るモールス)から作る
 *  (予告のために下の画面を組み立て直さないので、木の深さに依らない)。中身をアプリが作る画面は組み立てて数える */
function buildPreview(screen: ScreenId, options: MenuOptions): string {
  if (isAppScreen(screen)) {
    return previewText(
      buildMenu(screen, options)
        .filter((item) => item.action.type !== 'emergency' && item.action.type !== 'back')
        .map((item) => item.label),
    )
  }
  const def = findScreen(resolveTree(options.tree, options.locale), screen)
  if (!def) return ''
  const labels = visiblePanels(def).flatMap((panel) => ('label' in panel ? [panel.label] : []))
  return previewText(labels)
}

function navigate(
  id: string,
  label: string,
  screen: ScreenId,
  options: MenuOptions & { icon?: TileIconKey } = {},
): MenuItem {
  const { icon } = options
  return {
    id,
    label,
    ...(icon ? { icon } : {}),
    action: { type: 'navigate', screen },
    preview: buildPreview(screen, options),
  }
}

/** 痛い場所として選ばれた項目(強さの画面で使う) */
export interface PainChoice {
  label: string
  text: string
  tone?: Tone
  /**
   * その場所を選んだ画面(#203 段階 5)。強さの画面の「戻る」は、静的な親(painLocation)ではなく
   * 来た画面へ戻る: 胸は痛い場所の画面から、細かい部位はまとまりの画面(painHead 等)から来る。
   * 未設定のときは静的な親(parentScreen('painIntensity'))へ戻る
   */
  from?: ScreenId
}

export interface MenuOptions {
  /** 痛みの強さの画面で、直前に選んだ痛い場所(Issue #12) */
  pain?: PainChoice
  /** モールス入力を使うか(Issue #14)。介助者が ON にしたときだけ、文字盤の行を選ぶ画面の最後に入口を出す
   *  (OFF の間は空きマス。#239 段 3) */
  morseEnabled?: boolean
  /** 使うパネル定義(Issue #239 段 2)。App は、保存したパネル定義か標準ツリーのうち、表示言語のものを渡す。
   *  省略時は locale(省略時は現在の表示言語)の標準ツリー */
  tree?: MasumelDoc
  /** tree が属する言語(Issue #208)。tree を省略したときの標準ツリーの言語にも使う */
  locale?: Locale
  /** 緊急詳細ですでに伝えた状態。候補と選択済み表示を重複させないため除外する。 */
  emergencyDetails?: readonly string[]
  /** 文字盤の文字段階(lettersRow)で表示する行の添字(LETTER_ROWS)。省略時は先頭の行 */
  letterRow?: number
  /** パターン作文の段のために文字盤を開いているときの段(#239 段 4)。文字盤の中のモールスの入口を出さない */
  patternTyping?: PatternSlot
  /** できた文を、パターン作文から開いたか(#239 段 4)。できた文の最後に いつを足す・どこを足す を出す */
  sentenceFromPattern?: boolean
  /**
   * 掲示板(#239 段 7)。boards は押した入口の板(板を選ぶ画面に並べる)、view は読んでいる板の投稿の状態
   * (投稿を読む画面に出す)
   */
  bbs?: {
    boards?: readonly BbsBoard[]
    view?: BbsView
    /** 書く定型文を選ぶ画面でたどっている、パネル定義の画面(#239 段 8)。省略時はホーム */
    pickAt?: ScreenId
    /** 書く前に確かめる画面の、書く文(#239 段 8) */
    draft?: string
    /** 書き込んでいる途中か(#239 段 8)。「書き込む」を「書き込んでいます」にする */
    sending?: boolean
  }
}

/** 互換の名前(HomeMenuOptions)。中身は MenuOptions と同じ */
export type HomeMenuOptions = MenuOptions

/** 描くパネル(固定マスの予約名の builtin と、この版の libra が描かない builtin を除く) */
function visiblePanels(screen: ScreenDef): PanelDef[] {
  return screen.panels.filter(
    (panel) => panel.type !== 'builtin' || SUPPORTED_BUILTINS.includes(panel.name),
  )
}

/** 画面の id を、項目の id に使う小文字とハイフンの形にする(例 homeOther → home-other) */
function kebab(id: string): string {
  return id.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
}

/** パネル 1 つを項目にする */
function panelItem(
  screen: ScreenDef,
  panel: PanelDef,
  index: number,
  options: MenuOptions,
): MenuItem {
  const icon = 'icon' in panel && isTileIconKey(panel.icon) ? panel.icon : undefined
  switch (panel.type) {
    case 'phrase': {
      const tone: Tone | undefined = panel.urgent ? 'urgent' : undefined
      if (panel.ask === 'painIntensity') {
        // 痛い場所(胸と細かい部位)は、選んだあとに強さを選ぶ(Issue #12・#203 段階 5)
        return {
          id: panel.id,
          label: panel.label,
          ...(icon ? { icon } : {}),
          action: { type: 'painLocation', label: panel.label, text: panel.text, tone },
        }
      }
      return message(panel.id, panel.label, panel.text, { tone, icon })
    }
    case 'screen':
      return navigate(`${kebab(panel.to)}-nav`, panel.label, panel.to, { ...options, icon })
    case 'keyboard':
      return navigate('letters-nav', panel.label, 'letters', { ...options, icon })
    case 'pattern':
      // パターン作文の入口(#239 段 4)。押すと最初の段(何を)へ進む(伝えていない作りかけは残す)。
      // 予告には段の名前(何を・どうしたい・どれだけ)を出す
      return {
        id: 'pattern-start',
        label: panel.label,
        ...(icon ? { icon } : {}),
        action: { type: 'patternStart' },
        preview: previewText(PATTERN_CHAIN.map((slot) => tx(SCREEN_TITLES[PATTERN_SCREENS[slot]]))),
      }
    case 'bbs':
      // 掲示板の入口(#239 段 7)。押すと、板が 1 つならその板の投稿を読む画面へ、2 つ以上なら板を選ぶ画面へ進む
      return {
        id: 'bbs-open',
        label: panel.label,
        ...(icon ? { icon } : {}),
        action: { type: 'bbsOpen', boards: panel.boards.map((b) => ({ ...b })) },
        preview: previewText(panel.boards.map((b) => b.name)),
      }
    case 'builtin':
      // 描く builtin は letters(文字盤の入口)だけ(visiblePanels で絞ってある)
      return navigate('letters-nav', panel.label, 'letters', { ...options, icon })
    case 'empty':
      return { id: `empty-${screen.id}-${index}`, label: '', action: { type: 'empty' } }
  }
}

/** パネル定義の画面を組み立てる。固定マスとアプリが差し込む項目を足す */
function buildTreeScreen(screen: ScreenDef, options: MenuOptions): MenuItem[] {
  const items = visiblePanels(screen).map((panel, index) =>
    panelItem(screen, panel, index, options),
  )
  if (screen.id === 'home') {
    return homeScreen([
      // 緊急の次に常設(Issue #123)。聞き逃されたとき、同じ選択をやり直さずに直前の伝達をもう一度伝える。
      // 伝達が無いときも位置を空けない(出入りで はい・いいえ の位置を動かさない)
      { id: 'repeat', label: t('もう一度'), icon: 'repeat', action: { type: 'repeat' } },
      // はい・いいえ は添字 2・3。2 列・4 列・5 列のどの格子でも同じ段で左右に隣り合う(Issue #126)
      message('yes', t('はい'), t('はい。'), { icon: 'yes' }),
      message('no', t('いいえ'), t('いいえ。'), { icon: 'no' }),
      ...items,
    ])
  }
  return subScreen(items)
}

/** ホーム(パネル定義の home に固定マスを足したもの) */
export function buildHomeMenu(options: MenuOptions = {}): MenuItem[] {
  return buildMenu('home', options)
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
    navigate('emergency-release-nav', t('緊急を解除'), 'emergencyRelease', {}),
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
 * 文字盤の行段階: 戻る / 緊急 / 1字消す / あ〜わ行 / 確定(14 項目)。モールスを使う設定のときだけ、最後に
 * モールスの入口(15 項目。#239 段 3。OFF の間は空きマスにして、ほかの位置を動かさない)。
 * 「1字消す」は見つけやすいよう上(緊急の次)に置く(Issue #121)。専用の 15 セル格子で全項目を
 * スクロールなしで出す(gridLayout.ts の letters)
 */
export function buildLettersMenu(options: MenuOptions = {}): MenuItem[] {
  const rowItems: MenuItem[] = letterRows().map((row, index) => ({
    id: `letter-row-${index}`,
    label: row.name,
    action: { type: 'letterRow', row: index },
  }))
  return subScreen([
    { id: 'backspace', label: t('1字消す'), action: { type: 'letterBackspace' } },
    ...rowItems,
    { id: 'commit', label: t('確定'), action: { type: 'letterCommit' } },
    // パターン作文の段のために開いた文字盤(#239 段 4)では、モールスの入口を出さない(空きマス)。
    // モールスで打った文は普段の文字盤の文になり、その段に入らないため
    ...(options.morseEnabled && !options.patternTyping
      ? [navigate('morse-nav', t('モールス'), 'morse', { icon: 'morse' })]
      : []),
  ])
}

/**
 * できた文(#239 段 3。設計 §4.2): 戻る / 緊急 / 伝える / 定型文に登録 / BBS に書く / 読み上げる。
 * 文字盤の「確定」の次に来る。伝えるのは今までの「確定」と同じ伝達で、いちばん先に置く。
 * 「戻る」は文字盤の行へ戻る(打った文は消さない。設計の「作り直す」)。
 * BBS に書く(#239 段 8)は、定型文に登録 と 読み上げる の間。掲示板の入口の無いパネル定義では空きマス。
 * パターン作文から来たとき(#239 段 4)だけ、最後に いつを足す・どこを足す を出す(設計 §4.3 の「必要なら
 * 『いつ』『どこ』を足せる」)。伝える・定型文に登録・読み上げる の位置は変わらない
 */
export function buildSentenceMenu(options: MenuOptions = {}): MenuItem[] {
  const bbsWrite = firstBbsPanel(resolveTree(options.tree, options.locale))
  return subScreen([
    { id: 'sentence-tell', label: t('伝える'), action: { type: 'sentenceTell' } },
    {
      id: 'sentence-register-nav',
      label: t('定型文に登録'),
      action: { type: 'navigate', screen: SENTENCE_REGISTER_SCREEN },
    },
    // BBS に書く(#239 段 8)。書く板は、ホームから最初にたどり着く掲示板の入口の板。入口が無いパネル定義では
    // 空きマスにして、読み上げる・いつを足す・どこを足す の位置を動かさない
    bbsWrite
      ? {
          id: 'sentence-bbs-write',
          label: t('BBS に書く'),
          action: {
            type: 'bbsWriteSentence',
            boards: bbsWrite.boards,
            entry: bbsWrite.screen,
          } as ActionId,
        }
      : { id: 'empty-sentence-bbs', label: '', action: { type: 'empty' } as ActionId },
    { id: 'sentence-read-aloud', label: t('読み上げる'), action: { type: 'sentenceReadAloud' } },
    ...(options.sentenceFromPattern
      ? [
          {
            id: 'pattern-add-when',
            label: t('いつを足す'),
            action: { type: 'navigate', screen: PATTERN_SCREENS.when } as ActionId,
          },
          {
            id: 'pattern-add-where',
            label: t('どこを足す'),
            action: { type: 'navigate', screen: PATTERN_SCREENS.where } as ActionId,
          },
        ]
      : []),
  ])
}

/**
 * パターン作文の段(#239 段 4。設計 §4.3): 戻る / 緊急 / 選択肢 4 つ / 飛ばす / 文字盤で書く(8 マス)。
 * 選択肢は言語ごとにアプリが持つ(lib/pattern.ts)。「飛ばす」と「文字盤で書く」は、どの段も最後の 2 マス
 */
export function buildPatternStepMenu(slot: PatternSlot, options: MenuOptions = {}): MenuItem[] {
  const loc = options.locale ?? currentLocale()
  return subScreen([
    ...patternOptions(loc, slot).map(
      (option): MenuItem => ({
        id: `pattern-${slot}-${option.id}`,
        label: option.label,
        action: { type: 'patternChoose', slot, optionId: option.id },
      }),
    ),
    { id: 'pattern-skip', label: t('飛ばす'), action: { type: 'patternSkip', slot } },
    { id: 'pattern-type', label: t('文字盤で書く'), action: { type: 'patternType', slot } },
  ])
}

/**
 * 定型文に登録する場所(#239 段 3。設計 §4.2.1): 戻る / 緊急 / 空きマスのある画面(私の言葉 を先頭に 6 つまで)。
 * 空きの無い画面は並べない。予告には、その画面に今ある言葉を出す
 */
export function buildSentenceRegisterMenu(options: MenuOptions = {}): MenuItem[] {
  const tree = resolveTree(options.tree, options.locale)
  return subScreen(
    registerTargets(tree).map((target) => ({
      id: `register-${kebab(target.screen)}`,
      label: target.label,
      action: { type: 'sentenceRegister', screen: target.screen } as ActionId,
      preview: buildPreview(target.screen, options),
    })),
  )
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

/**
 * 板を選ぶ(#239 段 7): 戻る / 緊急 / 板(6 つまで。仕様 6.4)。押した入口のパネルの板を、パネルの順に並べる
 */
export function buildBbsBoardsMenu(options: MenuOptions = {}): MenuItem[] {
  return subScreen(
    (options.bbs?.boards ?? []).map(
      (board, index): MenuItem => ({
        id: `bbs-board-${index}`,
        label: board.name,
        action: { type: 'bbsBoard', board: { ...board } },
      }),
    ),
  )
}

/**
 * 投稿を読む(#239 段 7・段 8。設計 §4.5): 戻る / 緊急 / 新しい投稿 4 つ / 定型文から書く / 読み直す(いつも 8 マス)。
 * 投稿のマスは新しい順で、押すと本文を声で読む(伝達欄も履歴も変えない)。投稿が 5 つに満たないマスは空きマスにし、
 * 読み直す の位置を動かさない。読み込み中・板がまだ無い・投稿が無い・読めないときは、最初のマスにその文を出し
 * (押すとその文を読む)、ほかは空きマス
 */
export function buildBbsMenu(options: MenuOptions = {}): MenuItem[] {
  const view: BbsView = options.bbs?.view ?? { status: 'loading' }
  const loc = options.locale ?? currentLocale()
  const status = bbsStatusText(view)
  const filled: MenuItem[] = status
    ? [{ id: 'bbs-status', label: status.label, action: { type: 'bbsRead', text: status.speech } }]
    : view.status === 'ok'
      ? view.posts.slice(0, BBS_POST_SLOTS).map((post, index) => ({
          id: `bbs-post-${index}`,
          label: bbsPostLabel(post.message),
          action: { type: 'bbsRead', text: bbsPostSpeech(post, loc) } as ActionId,
        }))
      : []
  const blanks: MenuItem[] = Array.from({ length: BBS_POST_SLOTS - filled.length }, (_, index) => ({
    id: `empty-bbs-${filled.length + index}`,
    label: '',
    action: { type: 'empty' },
  }))
  return subScreen([
    ...filled,
    ...blanks,
    // 定型文を書く入口(#239 段 8。設計 §4.2 の「定型文を BBS へ書きたいときは、BBS の画面の側から定型文を選ぶ」)
    { id: 'bbs-pick', label: t('定型文から書く'), action: { type: 'bbsPickStart' } },
    { id: 'bbs-reload', label: t('読み直す'), action: { type: 'bbsReload' } },
  ])
}

/**
 * 書く定型文を選ぶ(#239 段 8): 戻る / 緊急 / たどっている画面(options.bbs.pickAt。省略時はホーム)のパネル。
 * パネルの並びはいつもの画面と同じ(位置を覚え直さないため)。下の画面へ進むパネルは、この画面の中で下の画面をたどる。
 * 定型文を選ぶと、書く前に確かめる画面へ進む。赤い定型文は、いつもどおり押すと緊急になる(書く文にはしない)。
 * 文字盤・パターン作文・掲示板の入口は空きマスにする(ここでは書く定型文だけを選ぶ)。
 * ホームの固定マス(もう一度・はい・いいえ)は出さない(パネル定義のパネルだけ)
 */
export function buildBbsPhrasesMenu(options: MenuOptions = {}): MenuItem[] {
  const tree = resolveTree(options.tree, options.locale)
  const at = options.bbs?.pickAt ?? 'home'
  const def = findScreen(tree, at)
  if (!def) return subScreen([])
  return subScreen(
    visiblePanels(def).map((panel, index): MenuItem => {
      const icon = 'icon' in panel && isTileIconKey(panel.icon) ? panel.icon : undefined
      if (panel.type === 'phrase' && panel.urgent) return panelItem(def, panel, index, options)
      if (panel.type === 'phrase')
        return {
          id: `pick-${panel.id}`,
          label: panel.label,
          ...(icon ? { icon } : {}),
          action: { type: 'bbsPickPhrase', text: panel.text },
        }
      if (panel.type === 'screen')
        return {
          id: `pick-${kebab(panel.to)}-nav`,
          label: panel.label,
          ...(icon ? { icon } : {}),
          action: { type: 'bbsPickScreen', screen: panel.to },
        }
      return { id: `empty-pick-${def.id}-${index}`, label: '', action: { type: 'empty' } }
    }),
  )
}

/**
 * 書く前に確かめる(#239 段 8。設計 §4.5): 戻る / 緊急 / 読み上げる / 書き込む。
 * 書く文は画面の上の文の欄に出す(App)。読み上げる を先に置き、スキャンの枠が 書き込む より先に止まるようにする。
 * 書き込んでいる間は「書き込む」を「書き込んでいます」にする(押しても、もう一度は送らない。App)
 */
export function buildBbsWriteMenu(options: MenuOptions = {}): MenuItem[] {
  return subScreen([
    { id: 'bbs-write-read', label: t('読み上げる'), action: { type: 'bbsWriteRead' } },
    {
      id: 'bbs-post',
      label: options.bbs?.sending ? t('書き込んでいます') : t('書き込む'),
      action: { type: 'bbsPost' },
    },
  ])
}

/** 画面の項目を組み立てる。表示中メニューは App がここでしか作らない */
export function buildMenu(screen: ScreenId, options: MenuOptions = {}): MenuItem[] {
  switch (screen) {
    case 'urgentDetail':
      return buildUrgentDetailMenu(options.emergencyDetails)
    case 'emergencyRelease':
      return buildEmergencyReleaseMenu()
    case 'painIntensity':
      return buildPainIntensityMenu(options.pain)
    case 'letters':
      return buildLettersMenu(options)
    case SENTENCE_SCREEN:
      return buildSentenceMenu(options)
    case SENTENCE_REGISTER_SCREEN:
      return buildSentenceRegisterMenu(options)
    case 'lettersRow':
      return buildLettersRowMenu(options.letterRow)
    case 'morse':
      return buildMorseMenu()
    case BBS_BOARDS_SCREEN:
      return buildBbsBoardsMenu(options)
    case BBS_SCREEN:
      return buildBbsMenu(options)
    case BBS_PHRASES_SCREEN:
      return buildBbsPhrasesMenu(options)
    case BBS_WRITE_SCREEN:
      return buildBbsWriteMenu(options)
  }
  const slot = patternSlotOf(screen)
  if (slot) return buildPatternStepMenu(slot, options)
  const def = findScreen(resolveTree(options.tree, options.locale), screen)
  // パネル定義に無い画面(読み込み直す前の古い画面など)は、戻る・緊急だけにする(ホームなら固定マスだけ)
  if (!def) return buildTreeScreen({ id: screen, title: '', panels: [] }, options)
  return buildTreeScreen(def, options)
}
