// 本人画面の「伝達」まわりの状態遷移(Issue #103)。副作用を持たない純関数だけを置く。
// 状態(TransmissionState)とアクションから、次の状態と「実行すべき副作用(Effect)」を返す。
// 振動・読み上げ・保存・タイマー・スキャンの再開は App が Effect を解釈して実行する。
// 呼び出し順序は従来の App.tsx の実装と一致させる(Effect の並び = 実際の発火順)。
// 正本: docs/requirements.md §3, §4 / Issue #76, #108, #120, #123, #125, #203

import type { BbsBoard } from 'masumel'
import {
  BBS_BOARDS_SCREEN,
  BBS_PHRASES_SCREEN,
  BBS_SCREEN,
  BBS_WRITE_SCREEN,
  SENTENCE_SCREEN,
  parentScreen,
  transmissionTone,
  type ActionId,
  type MenuItem,
  type PainChoice,
  type ScreenId,
  type Tone,
} from './menus'
import { emergencyMessage } from './phrases'
import { currentLocale, t, tx } from './i18n'
import {
  PATTERN_FIRST_SCREEN,
  PATTERN_LAST_SCREEN,
  PATTERN_SCREENS,
  composePatternSentence,
  nextPatternScreen,
  type PatternChoice,
  type PatternSlot,
  type PatternSlots,
} from './pattern'
import {
  EMERGENCY_DETAIL_MAX_LENGTH,
  EMERGENCY_DETAILS_MAX_COUNT,
  type EmergencyState,
} from './emergencyState'
import { advanceIdleSteps } from './idleLaps'
import type { FeedbackEvent } from './feedback'

export const DEFAULT_MESSAGE = '選んだ内容がここに大きく出ます。'
/** 本人が緊急を解除したときに伝達欄へ出す文(Issue #108) */
export const EMERGENCY_RELEASED_MESSAGE = '緊急を解除しました。'
/** 伝達欄の初期文を現在の言語で返す(Issue #208)。defaultMessage() は日本語の正本 */
export const defaultMessage = (): string => tx(DEFAULT_MESSAGE)
/**
 * 本人が緊急を解除したときの伝達文。選んだ詳細があれば文に含め、解除した後も緊急の中身が分かるようにする
 * (例「緊急を解除しました。息ができない・痛いと伝えていました。」)。詳細が無ければ「緊急を解除しました。」
 */
export const emergencyReleasedMessage = (details: readonly string[]) =>
  details.length === 0
    ? tx(EMERGENCY_RELEASED_MESSAGE)
    : t('緊急を解除しました。{details}と伝えていました。', {
        details: details.map((d) => tx(d)).join(tx('・')),
      })
/** 緊急の詳細を伝達履歴に積むときの文(読み上げと同じ、緊急の主文(EMERGENCY_MESSAGE)＋詳細) */
export const emergencyDetailHistoryText = (label: string) => `${emergencyMessage()}${tx(label)}`
/** 振り返れる伝達の件数の上限(Issue #120)。古いものから捨てる */
export const HISTORY_MAX = 50

/**
 * 伝達履歴の1件。tone はその内容が持つ色で、過去を表示するときの背景色になる(Issue #135)。
 * emergency は緊急の呼び出し・詳細の記録(緊急中は帯に同じ中身が出ている)
 */
export interface HistoryEntry {
  text: string
  tone: Tone
  emergency: boolean
}

/** パターン作文の途中の状態(#239 段 4) */
export interface PatternState {
  /** 段に入れたもの(選んだ選択肢の id か、文字盤で打った言葉。飛ばした段は持たない) */
  slots: PatternSlots
  /** 文字盤で書いている段。文字盤を開いていないときは null */
  typing: PatternSlot | null
  /** その段のために文字盤で打っている言葉(普段の文字盤の書きかけ letterText とは別に持つ) */
  typed: string
  /** 入口(文を作る)を押した画面。何を の段の「戻る」とパンくずの行き先(入口が複数の画面にあっても、押した画面へ戻る) */
  entry: ScreenId
}

/** 掲示板を開いている間の状態(#239 段 7) */
export interface BbsState {
  /** 押した入口(bbs パネル)の板。2 つ以上なら、板を選ぶ画面に並べる */
  boards: BbsBoard[]
  /** 読んでいる板。板を選ぶ前は null */
  board: BbsBoard | null
  /** 入口を押した画面。板を選ぶ画面(板が 1 つなら投稿を読む画面)の「戻る」とパンくずの行き先 */
  entry: ScreenId
  /**
   * 書く文(#239 段 8)。書く前に確かめる画面に出し、「書き込む」で送る。書いていないときは無い。
   * できた文の「BBS に書く」から来たときは、板を選ぶ前から持つ(板を選ぶ画面は、選んだ板に書く)
   */
  draft?: string
  /** 書く文を作った道(#239 段 8)。sentence はできた文、phrases は投稿を読む画面の「定型文から書く」 */
  writeFrom?: 'sentence' | 'phrases'
  /** 書く定型文を選ぶ画面でたどっている、パネル定義の画面(#239 段 8)。選び始めはホーム */
  pickAt?: ScreenId
}

/** できた文を作った道(#239 段 4)。文字盤か、パターン作文か */
export type SentenceSource = 'letters' | 'pattern'

/** その段のために文字盤を開いたまま居られる画面(ほかの画面へ移ると、その段の文字盤はやめる) */
const PATTERN_TYPING_SCREENS: readonly ScreenId[] = ['letters', 'lettersRow']

/**
 * 本人画面の伝達まわりの状態を1つにまとめた型(Issue #103)。
 * 以前は App のクロージャ変数だった無入力ステップ数(idleSteps)・「もう一度」の対象が
 * 緊急か(repeatTargetsEmergency)も、列挙・保存・再現できるよう状態として持つ。
 * (注: 直前の伝達の振動イベントは持たない。自分で選んだ操作への合図は出さないため、
 *  「もう一度」でも出し直す振動は無い。Issue #219)
 * (注: 「取り消し」の残り周回に当たる状態は現行仕様に存在しない。取り消しタイル自体が
 *  無いことが Issue #125 で固定されているため、ここにも持たない)
 */
export interface TransmissionState {
  /** いまの画面 */
  screen: ScreenId
  /** 直前に伝えたこと(伝達欄の最新)。何も伝えていないときは null(初期文の文字列では
   * 持たない。言語を切り替えても「何も伝えていない」ことが構造で分かるようにするため。
   * 表示側は null のとき現在の言語の defaultMessage() を出す) */
  message: string | null
  /** 直前に伝えたことの色 */
  messageTone: Tone
  /** 伝達履歴(古い順)。端末のメモリ内だけに持ち、保存しない */
  history: HistoryEntry[]
  /** 何件前を表示しているか(0 = 最新) */
  historyBack: number
  /** 緊急が有効か */
  emergencyActive: boolean
  /** 緊急の詳細。積み上げ式・重複なし */
  emergencyDetails: string[]
  /** 緊急中に選ばれた直前の伝達(帯の副表示) */
  emergencySub: { text: string; tone: Tone } | null
  /** 「もう一度」の対象が、直前の伝達ではなく緊急(帯)か */
  repeatTargetsEmergency: boolean
  /** 伝達欄を「もう一度」として点滅させる対象か */
  repeatedMessage: boolean
  /** 緊急の帯を「もう一度」として点滅させる対象か */
  repeatedEmergency: boolean
  /** 「もう一度」伝えた回数(点滅の位相) */
  repeatPulse: number
  /** 文字盤の入力中文字列 */
  letterText: string
  /** 文字盤の文字段階で表示している行(letterRows() の添字) */
  letterRow: number
  /** 直前に選んだ痛い場所(Issue #12) */
  painChoice?: PainChoice
  /** パターン作文の途中の状態(#239 段 4)。始めていなければ null */
  pattern: PatternState | null
  /** できた文を作った道(#239 段 4)。できた文の画面の文と「戻る」の行き先が、これで決まる */
  sentenceSource: SentenceSource
  /** 掲示板(#239 段 7)。入口を押す前は null */
  bbs: BbsState | null
  /** 下位画面での無入力ステップ数(カーソルが進んだ項目数。Issue #76) */
  idleSteps: number
}

/**
 * 遷移が App に実行させる副作用。並び順がそのまま実行順になる。
 * - feedback: 本人へのフィードバック(lib/feedback.ts のイベント)。緊急の発生と、
 *   介助者による解除だけがここを通る。自分で選んだ操作(伝達・はい/いいえ・もう一度・
 *   本人による解除・詳細の追加)では Effect を出さない(Issue #219)
 * - announce: 伝達の読み上げ(announce。shortText 省略時は text と同じ)
 * - morseStart / morseStop: モールス入力の開始・停止(開始時の下書き文字列は App が持つ)
 * - restartScan: スキャンを先頭から再開する(goTo の一部)
 * - announceFirstItem: 遷移先の先頭項目の聴覚スキャン読み上げ(goTo の一部。
 *   設定が OFF のときは何もしないのは App 側の解釈。項目は遷移後の状態から App が引く)
 * - readAloud: できた文を声で読む(#239 段 3)。本人が自分で選んだ操作なので、読み上げの設定(voiceMode)が
 *   「なし」「効果音だけ」でも、全文を読む。伝達ではないので、伝達欄も履歴も変えない
 * - registerSentence: できた文を、その画面の定型文に登録する(#239 段 3)。パネル定義の組み替え・検査・保存と、
 *   結果を知らせるのは App(パネル定義と保存を持つ側)。登録した後も文は残す(続けて「伝える」を選べる)
 * - bbsLoad: 掲示板の板を読む(#239 段 7)。通信は App が行い、結果を投稿を読む画面に出す。失敗しても
 *   伝達・緊急・スキャンには触らない
 * - bbsPost: 掲示板の板に、書く文を書き込む(#239 段 8)。通信と、結果を知らせるのは App。結果は bbsPostDone で
 *   状態に戻す。失敗しても伝達・緊急・スキャンには触らない
 */
export type TransmissionEffect =
  | { type: 'feedback'; event: FeedbackEvent }
  | { type: 'announce'; text: string; shortText: string }
  | { type: 'morseStart' }
  | { type: 'morseStop' }
  | { type: 'restartScan' }
  | { type: 'announceFirstItem'; screen: ScreenId }
  | { type: 'readAloud'; text: string }
  | { type: 'registerSentence'; screen: ScreenId; text: string }
  | { type: 'bbsLoad'; board: BbsBoard }
  | { type: 'bbsPost'; board: BbsBoard; text: string }

export interface TransitionResult {
  state: TransmissionState
  effects: TransmissionEffect[]
  /**
   * この遷移が画面遷移を含むか(goToScreen を経たか)。App はこれを見て無入力の
   * 数え直し時刻を更新する。Effect の並び(restartScan の有無)から推測すると、
   * restartScan を返す別の経路が増えたときに静かにずれるため、遷移を作る側が
   * 明示する(goToScreen は常に true、それ以外は経た遷移の値をそのまま伝える)
   */
  screenChanged: boolean
}

const result = (
  state: TransmissionState,
  effects: TransmissionEffect[] = [],
  screenChanged = false,
): TransitionResult => ({
  state,
  effects,
  screenChanged,
})

/** 再起動で復元した緊急状態(restored)から初期状態を作る。通常起動は restored = null */
export function initialTransmissionState(restored: EmergencyState | null): TransmissionState {
  return {
    screen: 'home',
    message: restored?.sub ?? null,
    messageTone: restored?.subTone ?? 'neutral',
    history: restored?.sub
      ? [{ text: restored.sub, tone: restored.subTone ?? 'neutral', emergency: false }]
      : [],
    historyBack: 0,
    emergencyActive: restored !== null,
    emergencyDetails: restored?.details ?? [],
    emergencySub: restored?.sub
      ? { text: restored.sub, tone: restored.subTone ?? 'neutral' }
      : null,
    repeatTargetsEmergency: false,
    repeatedMessage: false,
    repeatedEmergency: false,
    repeatPulse: 0,
    letterText: '',
    letterRow: 0,
    painChoice: undefined,
    pattern: null,
    sentenceSource: 'letters',
    bbs: null,
    idleSteps: 0,
  }
}

/**
 * できた文の画面で扱う文(#239 段 4)。パターン作文から来たときは選んだ言葉を型に入れた文、
 * 文字盤から来たときは打った文(前後の空白を除く)
 */
export function sentenceText(state: TransmissionState): string {
  if (state.sentenceSource === 'pattern') {
    return composePatternSentence(state.pattern?.slots ?? {}, currentLocale())
  }
  return state.letterText.trim()
}

/** パターン作文の段で文字盤を開いているときの段(#239 段 4)。開いていなければ null */
export function patternTyping(state: TransmissionState): PatternSlot | null {
  return state.pattern?.typing ?? null
}

/** 履歴へ1件積む(上限を超えたら古いものから捨てる)。表示は必ず最新(0)に戻す */
function pushHistory(
  state: TransmissionState,
  text: string,
  tone: Tone,
  emergency = false,
): TransmissionState {
  return {
    ...state,
    history: [...state.history, { text, tone, emergency }].slice(-HISTORY_MAX),
    historyBack: 0,
  }
}

const clearRepeatMarks = (state: TransmissionState): TransmissionState => ({
  ...state,
  repeatedMessage: false,
  repeatedEmergency: false,
})

/**
 * 画面遷移。無入力ステップ数を 0 に戻し、スキャンの再開と遷移先の先頭項目の
 * 読み上げ、モールス入力の開始・停止を Effect として返す。
 */
export function goToScreen(state: TransmissionState, next: ScreenId): TransitionResult {
  // パターン作文の段のために開いた文字盤は、文字盤の行と文字の画面の間だけ続く。ほかの画面へ移ったら
  // (戻る・パンくず・無入力でホームへ・伝達など)、その段の文字盤はやめ、打ちかけの言葉は捨てる(#239 段 4)
  const pattern =
    state.pattern?.typing && !PATTERN_TYPING_SCREENS.includes(next)
      ? { ...state.pattern, typing: null, typed: '' }
      : state.pattern
  return result(
    { ...state, screen: next, idleSteps: 0, pattern },
    [
      next === 'morse' ? { type: 'morseStart' } : { type: 'morseStop' },
      { type: 'restartScan' },
      { type: 'announceFirstItem', screen: next },
    ],
    true,
  )
}

/** 「もう一度」で伝え直せるものがあるか(直前の伝達、または緊急の呼び出し) */
export const canRepeat = (state: TransmissionState): boolean =>
  state.message !== null || state.emergencyActive

/**
 * 通常の伝達完了。緊急状態は専用領域に残したまま、後続伝達を別の結果領域へ出す。
 * 伝達は自分で選んだ操作なので、振動・効果音の合図は出さない(Issue #219)
 */
export function completeTransmission(
  state: TransmissionState,
  text: string,
  tone: Tone = 'neutral',
): TransitionResult {
  let next = pushHistory(state, text, tone)
  next = clearRepeatMarks(next)
  next = {
    ...next,
    repeatTargetsEmergency: false,
  }
  if (next.emergencyActive) {
    const moved: TransmissionState = {
      ...next,
      emergencySub: { text, tone },
      message: text,
      messageTone: tone,
    }
    const home = goToScreen(moved, 'home')
    return result(
      home.state,
      [{ type: 'announce', text, shortText: text }, ...home.effects],
      home.screenChanged,
    )
  }
  const shown: TransmissionState = { ...next, message: text, messageTone: tone }
  const home = goToScreen(shown, 'home')
  return result(
    home.state,
    [{ type: 'announce', text, shortText: text }, ...home.effects],
    home.screenChanged,
  )
}

/**
 * 緊急の入口(#203)。ホームの緊急・緊急の詳細・SOS・赤い定型文・赤い痛みの強さが、全部ここを通る。
 * detail が無いとき(ホームの緊急・SOS)は緊急の詳細の画面へ、あるとき(詳細・赤い定型文)はホームへ移る
 * (何が起きたかはもう伝わっているので、ホームなら 0 秒で緊急・2.0 秒でもう一度に届く)
 */
export function raiseEmergency(state: TransmissionState, rawDetail?: string): TransitionResult {
  const detail = rawDetail?.slice(0, EMERGENCY_DETAIL_MAX_LENGTH)
  // S1: 緊急の再選択は詳細を消さない。緊急主文は専用領域に立てる
  const alreadyActive = state.emergencyActive
  const effects: TransmissionEffect[] = []
  // 新しい緊急の振動は、周期の振動の起点(緊急が有効になった時点で始まる 3 秒の間隔)より先に出す。
  // 後に出すと最初の周期の振動が、直前の本人の振動を打ち消さない規則で飛ばされ、次が 6 秒後になる
  if (!alreadyActive) effects.push({ type: 'feedback', event: 'emergency' })
  let next: TransmissionState = { ...state, emergencyActive: true, historyBack: 0 }
  next = clearRepeatMarks(next)
  if (!alreadyActive) {
    // 緊急の呼び出しを伝達履歴に積む。本人が後で解除しても、後から来た介助者が矢印で振り返れる
    next = pushHistory(next, emergencyMessage(), 'urgent', true)
    next = {
      ...next,
      emergencyDetails: [],
      emergencySub: null,
      message: null,
      messageTone: 'neutral',
    }
    // 詳細つきで立つときは、主文と詳細を 1 つの文で読む(2 回に分けると後の読み上げが前を切る)
    effects.push({
      type: 'announce',
      text: detail === undefined ? emergencyMessage() : `${emergencyMessage()}${tx(detail)}`,
      shortText: emergencyMessage(),
    })
  } else if (detail === undefined) {
    effects.push({ type: 'feedback', event: 'emergency' })
  } else {
    // 詳細を足すのは自分で選んだ操作なので、振動の合図は出さない(Issue #219)。
    // 読み上げでだけ知らせる
    effects.push({
      type: 'announce',
      text: `${emergencyMessage()}${tx(detail)}`,
      shortText: tx(detail),
    })
  }
  if (detail === undefined) {
    const moved = goToScreen(next, 'urgentDetail')
    return result(moved.state, [...effects, ...moved.effects], moved.screenChanged)
  }
  // S1: 見出しは変えず、詳細を積み上げ式(重複なし)で見出し下に表示する。同じ言葉は二重に積まない
  if (
    !next.emergencyDetails.includes(detail) &&
    next.emergencyDetails.length < EMERGENCY_DETAILS_MAX_COUNT
  ) {
    next = { ...next, emergencyDetails: [...next.emergencyDetails, detail] }
    // 詳細も伝達履歴に積む(解除の後でも、何が起きたかを介助者が振り返れる)
    next = pushHistory(next, emergencyDetailHistoryText(detail), 'urgent', true)
  }
  // 「もう一度」は帯(緊急＋詳細)を伝え直す。詳細が既出・上限で積まれなかったときも、緊急の伝え直しになる(仕様)
  next = { ...next, repeatTargetsEmergency: true }
  const home = goToScreen(next, 'home')
  return result(home.state, [...effects, ...home.effects], home.screenChanged)
}

/**
 * 緊急の解除(介助者の解除・帯の解除ボタン・本人による解除で共有する中身)。
 * 伝達欄は「まだ伝えたことはありません」に戻り、履歴の表示位置も最新へ戻す。
 * 画面遷移はしない(呼び出し側が必要なら goToScreen を続ける)。
 * 解除の合図([500] の振動)は経路で分ける(Issue #219): 帯の解除ボタン=介助者による
 * 解除では出す(緊急の一生の一部)。本人による解除は自分で選んだ操作なので出さない
 * (withClearedFeedback = false。本人による解除は releaseEmergency が使う)
 */
export function clearEmergency(
  state: TransmissionState,
  withClearedFeedback = true,
): TransitionResult {
  const next = clearRepeatMarks({
    ...state,
    repeatTargetsEmergency: false,
    emergencyActive: false,
    emergencyDetails: [],
    emergencySub: null,
    historyBack: 0,
    message: null,
    messageTone: 'neutral',
  })
  // 画面遷移はしないので screenChanged は false(既定値)
  return result(next, withClearedFeedback ? [{ type: 'feedback', event: 'cleared' }] : [])
}

/** 本人による緊急の解除(Issue #108)。解除したことを伝達欄と読み上げで知らせる */
function releaseEmergency(state: TransmissionState): TransitionResult {
  if (!state.emergencyActive) return goToScreen(state, 'home')
  // 解除の文に選んだ詳細を含める(帯が消えても、何の緊急だったかが伝達欄と履歴に残る)
  const releasedMessage = emergencyReleasedMessage(state.emergencyDetails)
  const cleared = clearEmergency(state, false)
  let next = pushHistory(cleared.state, releasedMessage, 'neutral')
  next = { ...next, message: releasedMessage }
  const home = goToScreen(next, 'home')
  return result(
    home.state,
    [
      ...cleared.effects,
      { type: 'announce', text: releasedMessage, shortText: releasedMessage },
      ...home.effects,
    ],
    home.screenChanged,
  )
}

/** Issue #123: 直前の伝達をもう一度伝える。新しい伝達ではないので、履歴は変えない */
function repeatTransmission(state: TransmissionState): TransitionResult {
  let next: TransmissionState = { ...state, historyBack: 0 }
  const effects: TransmissionEffect[] = []
  const lastMessage = next.message
  if (lastMessage !== null && !(next.emergencyActive && next.repeatTargetsEmergency)) {
    // 直前の伝達の出し直しは自分で選んだ操作なので、振動の合図は出さない(Issue #219)。
    // 読み上げと表示の点滅で伝える
    effects.push({ type: 'announce', text: lastMessage, shortText: lastMessage })
    next = {
      ...next,
      repeatedMessage: true,
      repeatedEmergency: false,
      repeatPulse: next.repeatPulse + 1,
    }
  } else if (next.emergencyActive) {
    const details = next.emergencyDetails
    effects.push({ type: 'feedback', event: 'emergency' })
    effects.push({
      type: 'announce',
      text: `${emergencyMessage()}${details.map((d) => tx(d)).join(tx('、'))}`,
      shortText: emergencyMessage(),
    })
    next = { ...next, repeatedEmergency: true, repeatPulse: next.repeatPulse + 1 }
  }
  const home = goToScreen(next, 'home')
  return result(home.state, [...effects, ...home.effects], home.screenChanged)
}

/**
 * パターン作文の段に選択肢か打った言葉を入れて(choice が undefined なら、その段を空にして)次へ進む(#239 段 4)。
 * 次は、順に選ぶ段なら次の段、最後の段(どれだけ)と、できた文から足す段(いつ・どこ)なら できた文。
 * できた文へ進むときに文が空(どの段も飛ばした)なら、できた文へは進まず最初の段(何を)へ戻る
 */
function setPatternSlot(
  state: TransmissionState,
  slot: PatternSlot,
  choice: PatternChoice | undefined,
): TransitionResult {
  const current = state.pattern ?? emptyPattern(state.screen)
  const slots: PatternSlots = { ...current.slots }
  if (choice === undefined) delete slots[slot]
  else slots[slot] = choice
  const next: TransmissionState = {
    ...state,
    pattern: { ...current, slots, typing: null, typed: '' },
  }
  const screen = nextPatternScreen(slot, SENTENCE_SCREEN)
  if (screen !== SENTENCE_SCREEN) return goToScreen(next, screen)
  if (composePatternSentence(slots, currentLocale()) === '') {
    return goToScreen(next, PATTERN_FIRST_SCREEN)
  }
  return goToScreen({ ...next, sentenceSource: 'pattern' }, SENTENCE_SCREEN)
}

/** まだ何も入れていないパターン作文の状態。entry は入口を押した画面 */
function emptyPattern(entry: ScreenId): PatternState {
  return { slots: {}, typing: null, typed: '', entry }
}

/**
 * 掲示板の画面の「戻る」の行き先(#239 段 7)。板を選ぶ画面は入口を押した画面へ、投稿を読む画面は、板が 2 つ以上なら
 * 板を選ぶ画面へ、1 つなら入口を押した画面へ。掲示板の画面でないとき・状態が無いときは undefined(静的な親)
 */
function bbsParent(state: TransmissionState): ScreenId | undefined {
  const bbs = state.bbs
  if (!bbs) return undefined
  // 板を選ぶ画面は、できた文を書くために来たなら(#239 段 8)できた文へ、そうでなければ入口を押した画面へ
  if (state.screen === BBS_BOARDS_SCREEN)
    return bbs.writeFrom === 'sentence' && bbs.draft !== undefined ? SENTENCE_SCREEN : bbs.entry
  if (state.screen === BBS_SCREEN) return bbs.boards.length > 1 ? BBS_BOARDS_SCREEN : bbs.entry
  // 書く前に確かめる画面(#239 段 8): 定型文から来たら書く定型文を選ぶ画面へ、できた文から来たら、
  // 板が 2 つ以上なら板を選ぶ画面へ、1 つならできた文へ
  if (state.screen === BBS_WRITE_SCREEN) {
    if (bbs.writeFrom === 'phrases') return BBS_PHRASES_SCREEN
    if (bbs.writeFrom === 'sentence')
      return bbs.boards.length > 1 ? BBS_BOARDS_SCREEN : SENTENCE_SCREEN
  }
  return undefined
}

/** 書く文を作るのをやめた掲示板の状態(#239 段 8)。書いた後と、読む画面へ戻ったときに使う */
function withoutDraft(bbs: BbsState): BbsState {
  return { boards: bbs.boards, board: bbs.board, entry: bbs.entry }
}

/**
 * 書き込んだ結果を状態に戻す(#239 段 8)。App が postBbs の結果を受けて呼ぶ。sentText は送った文。
 * 書けたら書く文を捨て、できた文から書いたなら、伝えたときと同じくその文も消す(ただし、そのあと本人が
 * 文を直していたら消さない)。書く前に確かめる画面にいれば、その板の投稿を読む画面へ移って読み直す
 * (書いた投稿が見える)。ほかの画面へ移っていたら(戻った・緊急など)、画面は動かさない。
 * 書けなかったら何も変えない(書く文は残り、もう一度「書き込む」を選べる)。
 * 書いている間に本人が書く文を変えていたら(今の書く文が送った文と違う)、書けても何も変えない
 * (送っていない新しい文を捨てたり、画面を移したりしないため)
 */
export function bbsPostDone(
  state: TransmissionState,
  ok: boolean,
  sentText: string,
): TransitionResult {
  const bbs = state.bbs
  if (!ok || !bbs || bbs.draft === undefined || bbs.draft !== sentText) return result(state)
  let next: TransmissionState = { ...state, bbs: withoutDraft(bbs) }
  if (bbs.writeFrom === 'sentence' && sentenceText(state) === bbs.draft) {
    next =
      state.sentenceSource === 'pattern' ? { ...next, pattern: null } : { ...next, letterText: '' }
  }
  if (state.screen !== BBS_WRITE_SCREEN || !bbs.board) return result(next)
  return openBoard(next, withoutDraft(bbs), bbs.board)
}

/** 板を読む画面へ進み、板を読む(#239 段 7)。読み込みの結果を読み上げより後に出すため、bbsLoad は最後に置く */
function openBoard(state: TransmissionState, bbs: BbsState, board: BbsBoard): TransitionResult {
  const moved = goToScreen({ ...state, bbs: { ...bbs, board } }, BBS_SCREEN)
  return result(moved.state, [...moved.effects, { type: 'bbsLoad', board }], moved.screenChanged)
}

/** できた文が空のときに戻る画面(文を作り直す画面)。文字盤から来たなら文字盤の行、パターン作文なら最初の段 */
function sentenceRestart(state: TransmissionState): ScreenId {
  return state.sentenceSource === 'pattern' ? PATTERN_FIRST_SCREEN : 'letters'
}

/**
 * メニュー項目のアクションを実行する遷移。従来の App の runAction と同じ分岐・同じ順序。
 * item は表示中メニューの項目(並びの正本は lib/menus.ts の buildMenu)。
 * parentOf は「戻る」の行き先を決める関数。App は、表示中のパネル定義の木から決める
 * (Issue #239 段 2。省略時は表示言語の標準ツリー)
 */
export function runMenuAction(
  state: TransmissionState,
  item: MenuItem,
  parentOf: (screen: ScreenId) => ScreenId = (screen) => parentScreen(screen),
): TransitionResult {
  const action: ActionId = item.action
  switch (action.type) {
    case 'emergency': {
      return raiseEmergency(state)
    }
    case 'emergencyDetail': {
      return raiseEmergency(state, action.label)
    }
    case 'emergencyRelease': {
      // Issue #108: 本人による緊急の解除。緊急 → 緊急を解除 → 解除する の明示操作でだけ届く
      return releaseEmergency(state)
    }
    case 'repeat': {
      return repeatTransmission(state)
    }
    case 'back': {
      const current = state.screen
      // 書く定型文を選ぶ画面(#239 段 8): たどっている画面の木の親へ。ホームなら、読んでいた板の投稿を読む画面へ戻る
      if (current === BBS_PHRASES_SCREEN && state.bbs) {
        const at = state.bbs.pickAt ?? 'home'
        if (at !== 'home') {
          return goToScreen(
            { ...state, bbs: { ...state.bbs, pickAt: parentOf(at) } },
            BBS_PHRASES_SCREEN,
          )
        }
        const back = withoutDraft(state.bbs)
        return back.board ? openBoard(state, back, back.board) : goToScreen(state, BBS_SCREEN)
      }
      // 痛みの強さは、場所を選んだ画面へ戻る(胸なら痛い場所、細かい部位ならまとまりの画面。
      // #203 段階 5)。選んだ画面が分からないときは静的な親へ戻る
      const painFrom = current === 'painIntensity' ? state.painChoice?.from : undefined
      // パターン作文の段のために開いた文字盤の行は、その段へ戻る。パターン作文から来た できた文 は、
      // 最後の段(どれだけ)へ戻る(#239 段 4)
      // 何を の段は、入口(文を作る)を押した画面へ戻る
      const typing = current === 'letters' ? patternTyping(state) : null
      const dynamic =
        painFrom ??
        (typing
          ? PATTERN_SCREENS[typing]
          : current === SENTENCE_SCREEN && state.sentenceSource === 'pattern'
            ? PATTERN_LAST_SCREEN
            : current === PATTERN_FIRST_SCREEN
              ? state.pattern?.entry
              : bbsParent(state))
      const parent = current === 'home' ? 'home' : (dynamic ?? parentOf(current))
      return goToScreen(state, parent)
    }
    case 'navigate': {
      return goToScreen(state, action.screen)
    }
    case 'empty': {
      // パネル定義の空きマス。押しても何も起きない(仕様 6.2)
      return result(state, [], false)
    }
    case 'message': {
      // 赤い定型文(tone: 'urgent')は、押すと緊急に合流する(#203)。伝達欄は変えない
      if (action.tone === 'urgent') {
        return raiseEmergency(state, action.detail ?? item.label)
      }
      // はい・いいえも自分で選んだ操作なので、振動の合図は出さない(Issue #219)
      return completeTransmission(state, action.text, transmissionTone(action))
    }
    case 'painLocation': {
      // 痛い場所を選んだら、強さ(場所だけ/少し/かなり/とても)を選ぶ画面へ。
      // 強さの画面の「戻る」で戻れるよう、いまの画面(選んだ画面)を一緒に覚える(#203 段階 5)
      const chosen: TransmissionState = {
        ...state,
        painChoice: {
          label: action.label,
          text: action.text,
          tone: action.tone,
          from: state.screen,
        },
      }
      return goToScreen(chosen, 'painIntensity')
    }
    case 'letterRow': {
      return goToScreen({ ...state, letterRow: action.row }, 'lettersRow')
    }
    case 'patternStart': {
      // 最初の段(何を)から始める。伝えていない作りかけ(無入力でホームへ戻った・戻るで出たなど)があれば、
      // 入れた言葉は残す(文字盤の書きかけ letterText と同じく、伝えるまで消えない)。画面の上の文に出るので、
      // 選び直す(上書き)か飛ばす(外す)。押した画面を、何を の段の「戻る」の行き先として覚える
      const pattern: PatternState = state.pattern
        ? { ...state.pattern, typing: null, typed: '', entry: state.screen }
        : emptyPattern(state.screen)
      return goToScreen({ ...state, pattern }, PATTERN_FIRST_SCREEN)
    }
    case 'patternChoose': {
      return setPatternSlot(state, action.slot, { optionId: action.optionId })
    }
    case 'patternSkip': {
      return setPatternSlot(state, action.slot, undefined)
    }
    case 'patternType': {
      // その段の言葉だけを文字盤で打つ。普段の文字盤の書きかけ(letterText)は触らない
      const current = state.pattern ?? emptyPattern(state.screen)
      return goToScreen(
        { ...state, pattern: { ...current, typing: action.slot, typed: '' } },
        'letters',
      )
    }
    case 'letterAppend': {
      const pattern = state.pattern
      if (pattern?.typing) {
        // パターン作文の段のための文字盤: その段の言葉に足す
        const moved = goToScreen(
          { ...state, pattern: { ...pattern, typed: pattern.typed + action.char } },
          'letters',
        )
        return result(
          moved.state,
          [{ type: 'announce', text: action.char, shortText: action.char }, ...moved.effects],
          moved.screenChanged,
        )
      }
      const appended: TransmissionState = { ...state, letterText: state.letterText + action.char }
      // 1字入れたら行段階へ戻る(次の文字も 行 → 文字 の2段階で選ぶ)
      const moved = goToScreen(appended, 'letters')
      return result(
        moved.state,
        [{ type: 'announce', text: action.char, shortText: action.char }, ...moved.effects],
        moved.screenChanged,
      )
    }
    case 'letterBackspace': {
      // 画面は移らないので screenChanged は false(既定値)
      const pattern = state.pattern
      if (pattern?.typing) {
        return result({ ...state, pattern: { ...pattern, typed: pattern.typed.slice(0, -1) } })
      }
      return result({ ...state, letterText: state.letterText.slice(0, -1) })
    }
    case 'letterCommit': {
      // #239 段 3: 確定した文は、すぐ伝えずに「できた文」の画面へ進む(伝える・定型文に登録・読み上げる を選ぶ)。
      // 文はまだ消さない(できた文の「戻る」で文字盤へ戻ったとき、そのまま直せる)
      const pattern = state.pattern
      if (pattern?.typing) {
        // パターン作文の段のための文字盤(#239 段 4): 打った言葉をその段に入れて、次の段(か できた文)へ進む
        const typed = pattern.typed.trim()
        if (!typed) return goToScreen({ ...state, pattern: { ...pattern, typed: '' } }, 'letters')
        return setPatternSlot(state, pattern.typing, { typed })
      }
      if (!state.letterText.trim()) return goToScreen({ ...state, letterText: '' }, 'letters')
      return goToScreen({ ...state, sentenceSource: 'letters' }, SENTENCE_SCREEN)
    }
    case 'sentenceTell': {
      // 今までの「確定」と同じ伝達。伝えたら文を消す(パターン作文から来たときは、選んだ言葉を消す)
      const text = sentenceText(state)
      if (!text) return goToScreen(state, sentenceRestart(state))
      const cleared: TransmissionState =
        state.sentenceSource === 'pattern'
          ? { ...state, pattern: null }
          : { ...state, letterText: '' }
      return completeTransmission(cleared, text, 'neutral')
    }
    case 'sentenceReadAloud': {
      const text = sentenceText(state)
      // 画面は移らないので screenChanged は false(既定値)
      return result(state, text ? [{ type: 'readAloud', text }] : [])
    }
    case 'bbsOpen': {
      // 掲示板の入口(#239 段 7)。押した画面を「戻る」の行き先として覚える。板が 1 つなら板を選ぶ画面を通らない
      const bbs: BbsState = { boards: action.boards, board: null, entry: state.screen }
      if (action.boards.length === 1) return openBoard(state, bbs, action.boards[0])
      return goToScreen({ ...state, bbs }, BBS_BOARDS_SCREEN)
    }
    case 'bbsBoard': {
      const bbs: BbsState = state.bbs ?? { boards: [action.board], board: null, entry: 'home' }
      // できた文を書くために板を選んだ(#239 段 8)なら、その板に書く前に確かめる画面へ
      if (bbs.writeFrom === 'sentence' && bbs.draft !== undefined)
        return goToScreen({ ...state, bbs: { ...bbs, board: action.board } }, BBS_WRITE_SCREEN)
      return openBoard(state, withoutDraft(bbs), action.board)
    }
    case 'bbsWriteSentence': {
      // できた文を掲示板に書く(#239 段 8)。書く板は、ホームから最初にたどり着く掲示板の入口の板。
      // 入口の画面(action.entry)を、書いた後に開く投稿を読む画面の「戻る」の行き先として覚える
      const text = sentenceText(state)
      if (!text) return goToScreen(state, sentenceRestart(state))
      if (action.boards.length === 0) return result(state)
      const bbs: BbsState = {
        boards: action.boards,
        board: action.boards.length === 1 ? action.boards[0] : null,
        entry: action.entry,
        draft: text,
        writeFrom: 'sentence',
      }
      return goToScreen(
        { ...state, bbs },
        action.boards.length === 1 ? BBS_WRITE_SCREEN : BBS_BOARDS_SCREEN,
      )
    }
    case 'bbsPickStart': {
      // 読んでいる板に書く定型文を、ホームの画面から選び始める(#239 段 8)
      if (!state.bbs?.board) return result(state)
      return goToScreen(
        { ...state, bbs: { ...withoutDraft(state.bbs), writeFrom: 'phrases', pickAt: 'home' } },
        BBS_PHRASES_SCREEN,
      )
    }
    case 'bbsPickScreen': {
      if (!state.bbs) return result(state)
      return goToScreen(
        { ...state, bbs: { ...state.bbs, pickAt: action.screen } },
        BBS_PHRASES_SCREEN,
      )
    }
    case 'bbsPickPhrase': {
      if (!state.bbs?.board) return result(state)
      return goToScreen(
        { ...state, bbs: { ...state.bbs, draft: action.text, writeFrom: 'phrases' } },
        BBS_WRITE_SCREEN,
      )
    }
    case 'bbsWriteRead': {
      // 書く文を声で読む。伝達ではないので、伝達欄も履歴も変えない(画面は移らない)
      const text = state.bbs?.draft
      return result(state, text ? [{ type: 'readAloud', text }] : [])
    }
    case 'bbsPost': {
      // 本人が「書き込む」を選んだ(確かめの 1 回)。送るのと結果を知らせるのは App(画面は移らない)
      const bbs = state.bbs
      if (!bbs?.board || !bbs.draft) return result(state)
      return result(state, [{ type: 'bbsPost', board: bbs.board, text: bbs.draft }])
    }
    case 'bbsRead': {
      // 投稿を声で読む。伝達ではないので、伝達欄も履歴も変えない(できた文の「読み上げる」と同じ)
      return result(state, action.text ? [{ type: 'readAloud', text: action.text }] : [])
    }
    case 'bbsReload': {
      // 画面は移らないので screenChanged は false(既定値)
      const board = state.bbs?.board
      return result(state, board ? [{ type: 'bbsLoad', board }] : [])
    }
    case 'sentenceRegister': {
      const text = sentenceText(state)
      if (!text) return goToScreen(state, sentenceRestart(state))
      // 結果の読み上げを、遷移先の先頭項目の聴覚スキャン読み上げより先に出す(結果を読んでいる間、
      // 先頭項目の読み上げは伝達のときと同じく保留される。Issue #101)
      const moved = goToScreen(state, SENTENCE_SCREEN)
      return result(
        moved.state,
        [{ type: 'registerSentence', screen: action.screen, text }, ...moved.effects],
        moved.screenChanged,
      )
    }
  }
}

/**
 * 最新の表示(message)に当たる履歴の位置。緊急の開始・解除で最新が空のときは -1。
 * 最新は緊急の記録ではない最後の伝達(緊急中は、直前の伝達の後に詳細の記録が続くことがある)
 */
export const liveIndex = (state: TransmissionState): number =>
  state.message === null ? -1 : state.history.findLastIndex((entry) => !entry.emergency)

/** いまの最新を除いた、振り返れる伝達(古い順) */
export const olderEntries = (state: TransmissionState): HistoryEntry[] =>
  state.history.filter((_, index) => index !== liveIndex(state))

/** 表示中の過去の伝達(最新を表示しているときは null) */
export const pastEntry = (state: TransmissionState): HistoryEntry | null => {
  const back = state.historyBack
  if (back <= 0) return null
  const items = olderEntries(state)
  return items[items.length - back] ?? null
}

/** 伝達履歴の振り返り(介助者の矢印)。範囲外には出ない。副作用は無い */
export function stepHistory(state: TransmissionState, delta: -1 | 1): TransmissionState {
  const max = olderEntries(state).length
  return { ...state, historyBack: Math.min(max, Math.max(0, state.historyBack + delta)) }
}

export interface IdleLapResult extends TransitionResult {
  /** 無入力の周回が満ちてホームへ戻ったか */
  returnedHome: boolean
}

/**
 * スキャンのカーソルが1項目進んだときの無入力周回の遷移(Issue #76)。
 * ホーム・モールスは数えない(呼び出し側も数えないが、ここでも守る)。
 * 押している間(held)は数えず、ステップ数は 0 に戻す(従来の App の扱いと同じ)。
 * 規定の周回数ぶん進んだらホームへ戻る(goToScreen の Effect を含む)
 */
export function applyIdleLap(
  state: TransmissionState,
  itemCount: number,
  held: boolean,
): IdleLapResult {
  if (state.screen === 'home' || state.screen === 'morse') {
    return { state, effects: [], screenChanged: false, returnedHome: false }
  }
  if (held)
    return {
      state: { ...state, idleSteps: 0 },
      effects: [],
      screenChanged: false,
      returnedHome: false,
    }
  const lap = advanceIdleSteps(state.idleSteps, itemCount)
  if (!lap.returnHome) {
    return {
      state: { ...state, idleSteps: lap.steps },
      effects: [],
      screenChanged: false,
      returnedHome: false,
    }
  }
  const home = goToScreen({ ...state, idleSteps: lap.steps }, 'home')
  return {
    state: home.state,
    effects: home.effects,
    screenChanged: home.screenChanged,
    returnedHome: true,
  }
}
