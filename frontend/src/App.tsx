import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
  untrack,
  type JSX,
} from 'solid-js'
import {
  BBS_SCREEN,
  BBS_WRITE_SCREEN,
  buildMenu,
  buildScreenBreadcrumb,
  isScanStop,
  letterRows,
  parentScreen,
  SENTENCE_REGISTER_SCREEN,
  SENTENCE_SCREEN,
  type MenuItem,
  screenGuidance,
  screenTitle,
  type PainChoice,
  type ScreenId,
  transmissionTone,
  type Tone,
} from './lib/menus'
import {
  detectLocale,
  locale as localeSignal,
  setLocale,
  speechLang,
  t,
  tx,
  type Locale,
} from './lib/i18n'
import { computeBusy, registerAppBusy } from './lib/appBusy'
import { press, resync, startScan, tick, type ScanConfig, type ScanState } from './lib/scan'
import {
  loadSettings,
  resetSettingsSection,
  saveSettings,
  type Settings,
  type SettingsSection,
} from './lib/settings'
import { initWakeLock, type WakeLockStatus } from './lib/wakeLock'
import {
  initOfflineReadyWatch,
  recheckOfflineReady,
  type OfflineReadyStatus,
} from './lib/offlineReady'
import { computeGridLayout } from './lib/gridLayout'
import { applyHeadingFit } from './lib/fitHeading'
import TileIcon from './TileIcon'
import CaregiverMenu, { type CaregiverTabId } from './CaregiverMenu'

export { OFFLINE_READY_LABELS, WAKE_LOCK_LABELS } from './CaregiverMenu'
import TilePreview from './TilePreview'
import IdleRing from './IdleRing'
import { lapProgress, timeProgress } from './lib/idleProgress'
import { clearPhoto, fileToPhotoDataUrl, loadPhoto, savePhoto } from './lib/photo'
import { fetchUsageCount } from './lib/appInfo'
import { createSwitchInput } from './lib/switchInput'
import { emergencyMessage } from './lib/phrases'
import {
  loadSavedPanels,
  saveSavedPanel,
  findScreen,
  treeFor,
  type SavedPanels,
} from './lib/panelTree'
import {
  describeRefusal,
  mergeRegistered,
  registerSentence,
  registerTargets,
} from './lib/sentenceRegister'
import { PATTERN_SCREENS, composePatternSentence, patternSlotOf } from './lib/pattern'
import {
  bbsCautionHeard,
  bbsCautionText,
  bbsPostNote,
  loadBbs,
  markBbsCautionHeard,
  sendBbsPost,
  type BbsView,
} from './lib/bbs'
import type { BbsBoard, MasumelDoc } from 'masumel'
import { EMERGENCY_REPEAT_MS, canVibrate, playFeedback, type FeedbackEvent } from './lib/feedback'
import { MORSE_MAX_HOLD_MS, createMorseInput } from './lib/morseInput'
import {
  effectiveDashMs,
  MORSE_IDLE_EXIT_MS,
  formatMorseCode,
  morseNoiseMs,
  type MorseState,
  type MorseSymbol,
} from './lib/morse'
import { buildBehaviorNoteMap, buildScreenNotes } from './lib/guidance'
import { INITIAL_INPUT_TEST, INITIAL_POINTER_TEST } from './lib/inputTest'
import { createInputDispatch, isCaregiverTabNavKey } from './lib/inputDispatch'
import { clearEmergencyState, loadEmergencyState, saveEmergencyState } from './lib/emergencyState'
import {
  applyIdleLap,
  defaultMessage,
  canRepeat as canRepeatState,
  clearEmergency as clearEmergencyTransition,
  completeTransmission as completeTransmissionTransition,
  goToScreen,
  initialTransmissionState,
  liveIndex as liveIndexOf,
  olderEntries as olderEntriesOf,
  pastEntry as pastEntryOf,
  raiseEmergency as raiseEmergencyTransition,
  bbsPostDone,
  runMenuAction,
  stepHistory as stepHistoryTransition,
  type BbsState,
  type HistoryEntry,
  type PatternState,
  type SentenceSource,
  type TransmissionEffect,
  type TransmissionState,
  type TransitionResult,
} from './lib/transmission'

export { emergencyReleasedMessage } from './lib/transmission'

/** スキャンの枠が止まる項目の数(空きマスを除く)。無入力の周回の数え方に使う */
const scanStopCount = (items: readonly MenuItem[]): number => items.filter(isScanStop).length

/**
 * スキャンの状態を表示中メニューに合わせる。メニューが縮んで(モールスを切ったなど)カーソルを末尾へ寄せた先が
 * 空きマスなら、前へ戻っていちばん近い止まれる項目に置く(枠を空きマスに止めない)
 */
const resyncToMenu = (state: ScanState, items: readonly MenuItem[]): ScanState =>
  resync(state, items.length, (i) => (items[i] ? isScanStop(items[i]) : false))

/** 案内を短縮形にする画面(globals.css の低い/狭い画面のブレークポイントと同じ) */
const COMPACT_NOTES_QUERY = '(max-height: 500px), (max-width: 480px)'
/** 帯の解除ボタン(#203): 1 回目の後の文。2 回目は 1 回目から CLEAR_CONFIRM_MIN_MS 以上・CLEAR_CONFIRM_MAX_MS 以内だけ解除する */
const CLEAR_BUTTON_LABEL = '解除'
const CLEAR_BUTTON_ARMED_LABEL = 'もう一度押すと解除します'
export const CLEAR_CONFIRM_MIN_MS = 500
export const CLEAR_CONFIRM_MAX_MS = 5000
/** 本人画面の指示文の近くに常に出す、パネル以外の押し方の案内(Issue #134) */
const PRESS_ANYWHERE_HINT = 'ボタン以外を押すと、黄色を選びます'
/** モールス画面には黄色のパネルが無く、同じ押し方は符号になる */
const MORSE_PRESS_ANYWHERE_HINT = 'ボタン以外を押すと、符号を入力します'
/** Issue #181: 「どこを押しても黄色を選ぶ」モードでは、パネル上を含めどこを押しても同じ */
const PRESS_ANYWHERE_MODE_HINT = 'どこを押しても、黄色を選びます'
const MORSE_PRESS_ANYWHERE_MODE_HINT = 'どこを押しても、符号を入力します'

/** 介助者メニュー内の操作が途絶えたときに自動で閉じるまでの時間(requirements.md §6) */
const CAREGIVER_MENU_IDLE_TIMEOUT_MS = 60000

/**
 * 伝達の読み上げを始める。発話した utterance を返す(音声モードが off / tone のときと、
 * 端末に speechSynthesis が無いときは null。無い環境で utterance だけ返すと、実際には
 * 鳴らない発話のために伝達ガードが立ってしまうため)。
 * 先頭の cancel は従来どおりで、スキャン項目の読み上げや前の伝達を打ち切れるのは伝達側だけ
 * (Issue #101: 優先は伝達 → スキャンの一方向。逆方向の打ち切りは announceScanItem 側で防ぐ)
 */
function speak(
  mode: Settings['voiceMode'],
  text: string,
  shortText = text,
): SpeechSynthesisUtterance | null {
  window.speechSynthesis?.cancel()
  if (mode === 'off') return null
  if (mode === 'tone') {
    // 効果音だけ: 読み上げはしない。伝達は自分で選んだ操作なので、読み上げの層からも
    // 振動の合図は出さない(Issue #219。旧来の 35ms の振動は廃止した)
    return null
  }
  if (!window.speechSynthesis) return null
  const utterance = new SpeechSynthesisUtterance(mode === 'short' ? shortText : text)
  utterance.lang = speechLang()
  utterance.rate = 0.85
  utterance.pitch = 0.9
  window.speechSynthesis.speak(utterance)
  return utterance
}

/**
 * Issue #101: 伝達の発話が終わらないうちに onend / onerror が来なかった場合に、スキャン読み上げの
 * 保留を解くまでの上限。発話の長さに保証を依存させないための保険なので、通常の伝達
 * (定型文は最大でも 100 字)より十分に長く取る: 1 字あたり 1 秒 + 10 秒、下限 15 秒・上限 120 秒
 */
export function transmissionGuardFallbackMs(textLength: number): number {
  return Math.min(120_000, Math.max(15_000, 10_000 + textLength * 1_000))
}

/**
 * 入力途中の文字列(文字盤の文)を画面上部に出す画面。できた文と登録する場所でも、扱っている文を見せる(#239 段 3)。
 * パターン作文の段では、選んだ言葉でできていく文を出す(#239 段 4)
 */
const LETTER_SCREENS: ScreenId[] = [
  'letters',
  'lettersRow',
  SENTENCE_SCREEN,
  SENTENCE_REGISTER_SCREEN,
  ...Object.values(PATTERN_SCREENS),
  // 書く前に確かめる画面(#239 段 8)も、書く文を同じ欄に大きく出す
  BBS_WRITE_SCREEN,
]

// PR#16 Opus レビュー nit: <meta name="theme-color"> をテーマに追従させる。
// 正本は globals.css の --message-bg(通常時)だけ(Issue #132: 色の複製をコードに持たない)。
// 実行時に computed style から読み、読めなかったときは書き換えず index.html の初期値のままにする。
// (CSS が読めていないときはアプリ自体が描画されないので、ここでフォールバックを持ってもほぼ意味がない)

/** モールスの凡例の文節。途中では改行せず、改行は文節の間(<wbr>)だけで起こす(Safari でも同じ) */
function Phrase(props: { children: JSX.Element }) {
  return (
    <>
      <span class="morse-phrase">{props.children}</span>
      <wbr />
    </>
  )
}

export default function App() {
  // 開発補助: URL に ?dev を付けると番号バッジを表示する（既定は非表示）
  const showDevNumbers = new URLSearchParams(window.location.search).has('dev')

  const [settings, setSettings] = createSignal<Settings>(loadSettings())
  // Issue #239 段 2: 利用者のパネル定義(言語ごと。保存キー `libra:panels`)。無い言語は標準ツリーを使う
  // 保存した値が検査を通らず、標準ツリーで開いている言語(rejectedPanels)は、介助者メニューの「使用準備」と
  // 「データ」タブに、直すまで出し続ける(その言語を保存し直すか、「パネル」タブで標準に戻すと消える)
  const initialPanels = loadSavedPanels()
  const [savedPanels, setSavedPanels] = createSignal<SavedPanels>(initialPanels.saved)
  const [rejectedPanels, setRejectedPanels] = createSignal<readonly Locale[]>(
    initialPanels.rejected,
  )

  // Issue #208: 言語。保存済みの選択があればそれ、無ければ端末の言語から決める。
  // 以後は設定の locale が変わるたびに追従する(介助者メニューの言語切替が updateSettings で保存する)
  setLocale(settings().locale ?? detectLocale())
  createEffect(() => {
    setLocale(settings().locale ?? detectLocale())
  })

  // Issue #3 追加指示: 表示テーマ(ライト/ダーク/OSの設定)。auto は端末の prefers-color-scheme に
  // 追従し、OS側の設定変更にも即座に反応する(matchMedia の change を購読)。
  const prefersDarkQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null
  const [systemPrefersDark, setSystemPrefersDark] = createSignal(prefersDarkQuery?.matches ?? false)
  onMount(() => {
    if (!prefersDarkQuery) return
    const onChange = () => setSystemPrefersDark(prefersDarkQuery.matches)
    prefersDarkQuery.addEventListener('change', onChange)
    onCleanup(() => prefersDarkQuery.removeEventListener('change', onChange))
  })
  const resolvedTheme = createMemo<'light' | 'dark'>(() => {
    const theme = settings().theme
    if (theme === 'auto') return systemPrefersDark() ? 'dark' : 'light'
    return theme
  })

  createEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme()
    document.documentElement.dataset.fontSize = settings().fontSize
    document.documentElement.dataset.highContrast = String(settings().highContrast)
    // PR#16 Opus レビュー nit: ブラウザ/OSのUI色(タブバー等)もテーマに追従させる
    const meta = document.querySelector('meta[name="theme-color"]')
    const token = getComputedStyle(document.documentElement).getPropertyValue('--message-bg').trim()
    if (meta && token) meta.setAttribute('content', token)
  })
  const scanConfig = createMemo<ScanConfig>(() => ({
    intervalMs: settings().intervalMs,
    // 倍率が 4/3 などのとき浮動小数の端数(2000.0000000000002)でタイマーが1拍ずれないよう、ms に丸める
    headHoldMs: Math.round(settings().intervalMs * settings().headHoldMultiplier),
    debounceMs: settings().debounceMs,
  }))

  // Issue #103: 伝達まわりの状態は lib/transmission.ts の TransmissionState が正本。
  // ここでは同じ内容を Solid のシグナル(描画用)と変数(描画しない分)に分けて持ち、
  // 遷移は純関数へ現在の状態を渡し、返ってきた状態と Effect をここで適用・実行する
  // 再読み込み・再起動後も、介助者が解除するまで緊急状態を復元する(requirements.md §4.3)
  const restoredEmergency = loadEmergencyState()
  const initialTx = initialTransmissionState(restoredEmergency)
  const [screen, setScreen] = createSignal<ScreenId>(initialTx.screen)
  const [emergencyActive, setEmergencyActive] = createSignal(initialTx.emergencyActive)
  // 緊急の詳細（苦しい/痛い等）は積み上げ式。緊急の再選択では消さない(S1)
  const [emergencyDetails, setEmergencyDetails] = createSignal<string[]>(initialTx.emergencyDetails)
  // 緊急状態は message へ入れず、専用の emergency-status に表示する。
  // 緊急中の後続伝達だけは、通常の選択結果と同じ message 領域へ明示的に分離して出す。
  const [message, setMessage] = createSignal(initialTx.message)
  const [messageTone, setMessageTone] = createSignal<Tone>(initialTx.messageTone)

  // Issue #120: 伝達の履歴(介助者が左右の矢印で振り返る)。端末のメモリ内だけに持ち、保存しない。
  // historyBack は「何件前を表示しているか」(0 = 最新)。新しい伝達・緊急で必ず 0 に戻し、
  // 過去の表示が本人の新しい伝達を隠さないようにする
  const [history, setHistory] = createSignal<HistoryEntry[]>(initialTx.history)
  const [historyBack, setHistoryBack] = createSignal(initialTx.historyBack)
  // もう一度伝えた回数。伝達欄(緊急の再伝達なら緊急の帯)を点滅させ、音声が無くても周囲に分かるようにする
  const [repeatPulse, setRepeatPulse] = createSignal(initialTx.repeatPulse)
  const [repeatedMessage, setRepeatedMessage] = createSignal(initialTx.repeatedMessage)
  const [repeatedEmergency, setRepeatedEmergency] = createSignal(initialTx.repeatedEmergency)
  // 「もう一度」の対象が、直前の伝達ではなく緊急(帯)か。raiseEmergency が詳細を足したときに立て、
  // 新しい通常の伝達・緊急の解除で下ろす(古い普通の伝達を伝え直さないため。#203)
  let repeatTargetsEmergency = initialTx.repeatTargetsEmergency
  // Issue #22/#131: 上部メッセージ(h1)を、1 行に収まるなら最大サイズの 1 行で、長ければ折り返しと
  // 文字の大きさで、高さが固定の伝達欄に全文収める。再計算はメッセージ変更・文を置く箱の大きさの変化・
  // 回転/リサイズ・Web フォント読み込み後だけ(h1 は文字サイズ設定の対象外)
  // (rAF でまとめる。毎フレームの DOM 測定はしない)
  let headingEl: HTMLHeadingElement | undefined
  let headingFitFrame: number | undefined
  const scheduleHeadingFit = () => {
    if (headingFitFrame !== undefined) return
    headingFitFrame = window.requestAnimationFrame(() => {
      headingFitFrame = undefined
      if (headingEl) applyHeadingFit(headingEl)
    })
  }
  createEffect(() => {
    displayedMessage()
    scheduleHeadingFit()
  })
  onMount(() => {
    // 文を置く箱の大きさは中身(h1)に左右されない(高さ固定の伝達欄の残り)ので、監視しても再計算が回らない。
    // 高さは見出しが折り返したときや画面の高さで変わる
    const box = headingEl?.parentElement
    let lastWidth = box?.clientWidth ?? 0
    let lastHeight = box?.clientHeight ?? 0
    const observer =
      box && typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            if (box.clientWidth === lastWidth && box.clientHeight === lastHeight) return
            lastWidth = box.clientWidth
            lastHeight = box.clientHeight
            scheduleHeadingFit()
          })
        : null
    if (box) observer?.observe(box)
    window.addEventListener('resize', scheduleHeadingFit)
    window.addEventListener('orientationchange', scheduleHeadingFit)
    const fonts = document.fonts
    let disposed = false
    void fonts?.ready.then(() => {
      if (!disposed) scheduleHeadingFit()
    })
    fonts?.addEventListener?.('loadingdone', scheduleHeadingFit)
    onCleanup(() => {
      disposed = true
      observer?.disconnect()
      window.removeEventListener('resize', scheduleHeadingFit)
      window.removeEventListener('orientationchange', scheduleHeadingFit)
      fonts?.removeEventListener?.('loadingdone', scheduleHeadingFit)
      if (headingFitFrame !== undefined) window.cancelAnimationFrame(headingFitFrame)
    })
  })
  // 緊急中に選ばれた直前の伝達。保存形式の互換性のため emergencyState の sub を使うが、
  // 表示は曖昧な「最新」ではなく、独立した「直前に伝えたこと」領域へ出す。
  // 色(tone)も一緒に持ち、再起動後も内容の色で表示する(Issue #135)
  const [emergencySub, setEmergencySub] = createSignal<{ text: string; tone: Tone } | null>(
    initialTx.emergencySub,
  )
  // 下位画面での無入力ステップ数(カーソルが進んだ項目数。Issue #76)。画面遷移・本人の入力・押下中で 0 に戻す
  let idleSteps = 0
  // 右下の円(Issue #139)が読む、最後に数え直した時刻
  let idleResetAt = Date.now()
  const resetIdleSteps = () => {
    idleSteps = 0
    idleResetAt = Date.now()
  }

  const [caregiverMenuOpen, setCaregiverMenuOpen] = createSignal(false)
  const [caregiverTab, setCaregiverTab] = createSignal<CaregiverTabId>('status')
  // Issue #7: 入力テスト(診断)。受けたキーを記録するだけで、スキャン・選択は実行しない
  const [inputTest, setInputTest] = createSignal(INITIAL_INPUT_TEST)
  const [pointerTest, setPointerTest] = createSignal(INITIAL_POINTER_TEST)
  const [letterText, setLetterText] = createSignal('')
  // パターン作文の途中の状態と、できた文を作った道(#239 段 4)
  const [pattern, setPattern] = createSignal<PatternState | null>(null)
  const [sentenceSource, setSentenceSource] = createSignal<SentenceSource>('letters')
  // 掲示板(#239 段 7): 押した入口と読んでいる板(遷移の状態)と、読んでいる板の投稿の状態(通信の結果)
  const [bbs, setBbs] = createSignal<BbsState | null>(null)
  const [bbsView, setBbsView] = createSignal<BbsView>({ status: 'loading' })
  // 掲示板に書いている途中か(#239 段 8)。書いている間は「書き込む」をもう一度押しても送らない
  const [bbsSending, setBbsSending] = createSignal(false)
  // 痛みの強さの画面で使う、直前に選んだ痛い場所(Issue #12)
  const [painChoice, setPainChoice] = createSignal<PainChoice | undefined>(undefined)
  // 文字盤の文字段階で表示している行(letterRows() の添字)
  const [letterRow, setLetterRow] = createSignal(0)
  // 言語で行数が変わる(日本語 10 行・英語 5 行)ので、切り替えで行の範囲外になったら
  // 最後の行へ寄せる(パンくずの行名が undefined になり、行メニューだけ先頭へ倒れる
  // 不一致を防ぐ。Issue #208)
  createEffect(() => {
    const rows = letterRows()
    if (letterRow() >= rows.length) setLetterRow(rows.length - 1)
  })
  /** 現在の伝達状態を TransmissionState として取り出す(遷移の純関数へ渡す) */
  const txState = (): TransmissionState => ({
    screen: screen(),
    message: message(),
    messageTone: messageTone(),
    history: history(),
    historyBack: historyBack(),
    emergencyActive: emergencyActive(),
    emergencyDetails: emergencyDetails(),
    emergencySub: emergencySub(),
    repeatTargetsEmergency,
    repeatedMessage: repeatedMessage(),
    repeatedEmergency: repeatedEmergency(),
    repeatPulse: repeatPulse(),
    letterText: letterText(),
    letterRow: letterRow(),
    painChoice: painChoice(),
    pattern: pattern(),
    sentenceSource: sentenceSource(),
    bbs: bbs(),
    idleSteps,
  })
  /** 遷移結果の状態をシグナル・変数へ戻す。変わっていない項目は触らない(効果の再実行を防ぐ) */
  const applyTxState = (next: TransmissionState) => {
    if (screen() !== next.screen) setScreen(next.screen)
    if (message() !== next.message) setMessage(next.message)
    if (messageTone() !== next.messageTone) setMessageTone(next.messageTone)
    if (history() !== next.history) setHistory(next.history)
    if (historyBack() !== next.historyBack) setHistoryBack(next.historyBack)
    if (emergencyActive() !== next.emergencyActive) setEmergencyActive(next.emergencyActive)
    if (emergencyDetails() !== next.emergencyDetails) setEmergencyDetails(next.emergencyDetails)
    if (emergencySub() !== next.emergencySub) setEmergencySub(next.emergencySub)
    repeatTargetsEmergency = next.repeatTargetsEmergency
    if (repeatedMessage() !== next.repeatedMessage) setRepeatedMessage(next.repeatedMessage)
    if (repeatedEmergency() !== next.repeatedEmergency) setRepeatedEmergency(next.repeatedEmergency)
    if (repeatPulse() !== next.repeatPulse) setRepeatPulse(next.repeatPulse)
    if (letterText() !== next.letterText) setLetterText(next.letterText)
    if (letterRow() !== next.letterRow) setLetterRow(next.letterRow)
    if (painChoice() !== next.painChoice) setPainChoice(next.painChoice)
    if (pattern() !== next.pattern) setPattern(next.pattern)
    if (sentenceSource() !== next.sentenceSource) setSentenceSource(next.sentenceSource)
    if (bbs() !== next.bbs) setBbs(next.bbs)
    idleSteps = next.idleSteps
  }
  // 最新の表示(message)に当たる履歴の位置。緊急の開始・解除で最新が空のときは -1
  const liveIndex = createMemo(() => liveIndexOf(txState()))
  /** いまの最新を除いた、振り返れる伝達(古い順) */
  const olderEntries = createMemo(() => olderEntriesOf(txState()))
  /** いまの最新より前にある伝達の件数(= 戻れる最大の件数) */
  const olderCount = createMemo(() => olderEntries().length)
  const pastEntry = createMemo(() => pastEntryOf(txState()))
  // 何も伝えていないとき(message が null)は、現在の言語の初期文を表示用に返す。
  // 状態に初期文の文字列を持たないので、言語を切り替えても初期文が追従する(Issue #208)
  const displayedMessage = createMemo(() => pastEntry()?.text ?? message() ?? defaultMessage())
  /** 伝達欄の背景色は、表示中の内容が持つ色で決める(Issue #135)。何も出していないときは通常の色 */
  const displayedTone = createMemo<Tone>(() => {
    const past = pastEntry()
    if (past) return past.tone
    return message() === null ? 'neutral' : messageTone()
  })
  createEffect(() => {
    document.documentElement.dataset.messageTone = displayedTone()
  })
  /** 「もう一度」で伝え直せるものがあるか(直前の伝達、または緊急の呼び出し) */
  const canRepeat = () => canRepeatState(txState())
  /** どちらかの側に振り返れる内容があるか(矢印が 1 つ以上出ている) */
  const hasHistoryNav = () => olderCount() > 0 || historyBack() > 0
  const historyGap = () => (
    <Show when={hasHistoryNav()}>
      <span class="history-gap" aria-hidden="true" />
    </Show>
  )
  const stepHistory = (delta: -1 | 1) => {
    // 介助者メニュー表示中は、背後の矢印を押しても動かさない(パンくずと同じガード)
    if (caregiverMenuOpen()) return
    applyTxState(stepHistoryTransition(txState(), delta))
  }

  // Issue #5: 画面スリープ防止の状態。介助者メニューに表示する
  const [wakeLockStatus, setWakeLockStatus] = createSignal<WakeLockStatus>('unsupported')
  // Issue #5 / PR#11 should-1: オフラインで動く準備(SWがこのページを制御しているか)
  const [offlineReadyStatus, setOfflineReadyStatus] = createSignal<OfflineReadyStatus>('not-ready')

  // 表示中メニューはここでしか作らない。スキャン状態・レンダリングの双方が
  // 必ずこの同じ配列を参照することで、カーソルと項目のずれを防ぐ。
  // 表示中のパネル定義(表示言語のもの)。画面の言葉・並び・「戻る」の行き先・題は、ここから決める
  const activeTree = createMemo(() => treeFor(savedPanels(), localeSignal()))
  const parentOf = (id: ScreenId) => parentScreen(id, activeTree(), localeSignal())
  /** 画面を組み立てるときの状態(表示中メニューと、遷移先の先頭項目の読み上げで同じものを使う) */
  const menuOptions = () => ({
    emergencyDetails: emergencyDetails(),
    letterRow: letterRow(),
    tree: activeTree(),
    locale: localeSignal(),
    morseEnabled: settings().morseEnabled,
    pain: painChoice(),
    patternTyping: pattern()?.typing ?? undefined,
    sentenceFromPattern: sentenceSource() === 'pattern',
    bbs: {
      boards: bbs()?.boards,
      view: bbsView(),
      pickAt: bbs()?.pickAt,
      draft: bbs()?.draft,
      sending: bbsSending(),
    },
  })
  const currentMenu = createMemo(() => buildMenu(screen(), menuOptions()))

  // 再起動で復元した緊急は、ブラウザが振動を許す(ユーザー操作を一度受ける)まで振動しない。
  // 案内の出し分け用。解除はブラウザ自身の判定(navigator.userActivation.hasBeenActive)に合わせ、
  // 非対応環境では最初の触れる/キー操作で解除する。音量キー等が操作として数えられない端末では、
  // 操作しても解除されず案内が残る(実際にまだ振動しないので正しい)
  const [awaitingFirstTouch, setAwaitingFirstTouch] = createSignal(restoredEmergency !== null)
  onMount(() => {
    if (!awaitingFirstTouch()) return
    const events = ['pointerdown', 'pointerup', 'click', 'keydown'] as const
    const stop = () => {
      for (const name of events) window.removeEventListener(name, check, true)
    }
    const check = () => {
      // 操作の種類によって activation が付くのは次のタスク。そこで判定する
      window.setTimeout(() => {
        const activation = (
          navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }
        ).userActivation
        if (activation && !activation.hasBeenActive) return
        setAwaitingFirstTouch(false)
        stop()
      }, 0)
    }
    for (const name of events) window.addEventListener(name, check, true)
    onCleanup(stop)
  })
  // 低い画面(高さ500px以下)か狭い画面(幅480px以下)では案内を短縮形にする。本人は画面をスクロールできず、
  // 帯が格子を押し潰さないため。出す・出さないは変えない
  const compactQuery =
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia(COMPACT_NOTES_QUERY)
      : null
  const [compactNotes, setCompactNotes] = createSignal(compactQuery?.matches === true)
  onMount(() => {
    if (!compactQuery) return
    const onChange = () => setCompactNotes(compactQuery.matches)
    compactQuery.addEventListener?.('change', onChange)
    onCleanup(() => compactQuery.removeEventListener?.('change', onChange))
  })
  // Issue #58/#79: 画面下の固定案内は緊急中の振動だけ。通常時は空で、帯ごと出さない
  const screenNotes = createMemo(() =>
    buildScreenNotes({
      emergencyActive: emergencyActive(),
      vibrationAwaitsTouch: awaitingFirstTouch(),
      canVibrate: canVibrate(),
      compact: compactNotes(),
      settings: settings(),
    }),
  )
  const behaviorNotes = createMemo(() => buildBehaviorNoteMap({ settings: settings() }))
  const currentScreenGuidance = createMemo(() => {
    if (screen() === 'painIntensity' && painChoice()) {
      return t('{label}の痛みの強さを選んでください。', { label: painChoice()?.label ?? '' })
    }
    return screenGuidance(screen(), activeTree(), localeSignal())
  })
  const screenBreadcrumb = createMemo(() =>
    buildScreenBreadcrumb(
      screen(),
      {
        painLabel: painChoice()?.label,
        painFrom: painChoice()?.from,
        letterRowLabel: letterRows()[letterRow()]?.name,
        sentenceFromPattern: sentenceSource() === 'pattern',
        patternTyping: pattern()?.typing ?? undefined,
        patternEntry: pattern()?.entry,
        bbsEntry: bbs()?.entry,
        bbsChooseBoard: (bbs()?.boards.length ?? 0) > 1,
        bbsWriteFrom: bbs()?.writeFrom,
      },
      activeTree(),
      localeSignal(),
    ),
  )

  // Issue #47: 通常画面の格子はビューポートの縦横だけで決まる固定格子(gridLayout.ts)。
  // grid-board 自身の実測サイズは、画面外へのスクロール追従(scrollIntoView)の再実行契機にだけ使う。
  let gridBoardEl: HTMLElement | undefined
  const [gridSize, setGridSize] = createSignal({ width: 0, height: 0 })
  const readViewport = () =>
    typeof window === 'undefined'
      ? { width: 0, height: 0 }
      : { width: window.innerWidth, height: window.innerHeight }
  const [viewportSize, setViewportSize] = createSignal(readViewport())
  const gridLayout = createMemo(() =>
    computeGridLayout(
      currentMenu().length,
      viewportSize().width,
      viewportSize().height,
      screen() === 'letters' ? 'letters' : 'standard',
    ),
  )
  // 固定格子の空きセル数(項目数が格子より少ないぶん。非操作のセルとして描く)
  const emptyCellCount = createMemo(() => {
    const layout = gridLayout()
    return layout.fill ? Math.max(0, layout.cols * layout.rows - currentMenu().length) : 0
  })

  /**
   * 画面上部に大きく出す文。文字盤では打った文、パターン作文の段のために開いた文字盤ではその段の言葉、
   * パターン作文の段と、パターン作文から来た できた文・登録する場所では、選んだ言葉でできていく文(#239 段 4)
   */
  const stripText = createMemo(() => {
    const current = screen()
    // 書く前に確かめる画面(#239 段 8)は、書く文(送る文そのもの)を出す
    if (current === BBS_WRITE_SCREEN) return bbs()?.draft ?? ''
    const p = pattern()
    if (p?.typing && (current === 'letters' || current === 'lettersRow')) {
      return p.typed || t('文字を選んでください。')
    }
    const fromPattern =
      patternSlotOf(current) !== undefined ||
      ((current === SENTENCE_SCREEN || current === SENTENCE_REGISTER_SCREEN) &&
        sentenceSource() === 'pattern')
    if (fromPattern) {
      return (
        composePatternSentence(p?.slots ?? {}, localeSignal()) ||
        t('選んだ言葉で、ここに文ができます。')
      )
    }
    return letterText() || t('文字を選んでください。')
  })
  // 入力途中の文字列は折り返して大きく出し、長くなっても直近の入力(末尾)が見えるようにする
  let letterOutputEl: HTMLOutputElement | undefined
  createEffect(() => {
    stripText()
    // 文字盤を離れると入力欄ごと破棄され、戻ると作り直されて先頭へ戻るので、画面遷移でも追う
    screen()
    if (letterOutputEl) letterOutputEl.scrollTop = letterOutputEl.scrollHeight
  })

  const [scanState, setScanState] = createSignal<ScanState>(startScan(Date.now(), scanConfig()))

  // PR#11 must-4: orientation:any(縦横両対応)のため、横向き小画面(例 844x390)では
  // 文字盤等の項目数が多い画面で下段のタイルがビューポート外に出ることがある。
  // touch-action:none で本人のスクロール操作自体は塞いでいるため、代わりにスキャン対象が
  // 変わるたびプログラム的に scrollIntoView して必ず画面内に入れる。scanState() 自体は
  // 毎tickで新しいオブジェクトになるため、index の値だけを createMemo で取り出して
  // 実際に index が変わったときだけ effect が走るようにする(不要な scrollIntoView 呼び出しを防ぐ)
  const scanIndex = createMemo(() => scanState().index)
  createEffect(() => {
    scanIndex()
    screen() // 画面遷移直後、遷移前と同じ index(例: どちらも先頭)でも再度スクロールする
    // PR#16 Opus レビュー nit: 画面サイズ変化(回転・キーボード開閉等)でタイル位置が
    // ずれた場合にも追従して再スクロールする
    gridSize()
    if (typeof document === 'undefined') return
    const el = document.querySelector('.tile.scanning')
    el?.scrollIntoView?.({ block: 'nearest' })
  })

  // Issue #101: 伝達の読み上げ(announce。showMessage 経由に限らず、緊急・緊急詳細・解除の文・
  // 「もう一度」も含む)は、スキャン項目の読み上げに決して打ち切られない。旧仕様(S-new-1)は
  // 「直後の1回だけ cancel しない」で、長い伝達(介助者が編集した定型文など)は先頭待機が
  // 明けた最初のカーソル移動の cancel で途中で切れていた。
  // 新しい保証: 伝達の utterance が終わる(onend / onerror)まで、スキャン読み上げは
  // cancel も speak もしない。カーソルの進行(タイミング)は変えず、読み上げだけを保留し、
  // 伝達が終わった時点で最新の保留項目を1つ読む(古い項目はカーソルがもう過ぎているので捨て、
  // 最新のものに差し替える)。保留の解除は utterance の終了イベントが正で、長さには依存しない。
  // 終了イベントが来ない端末・ブラウザ向けの保険としてだけ、十分に長い上限タイマーでも解除する
  // (transmissionGuardFallbackMs。これが無いとスキャン読み上げが永久に止まる)。
  let activeTransmission: SpeechSynthesisUtterance | null = null
  let transmissionGuardTimer: number | undefined
  // 伝達の発話中に保留したスキャン読み上げ(最新の項目名だけを持つ)
  let deferredScanLabel: string | null = null

  const clearTransmissionGuardTimer = () => {
    if (transmissionGuardTimer !== undefined) {
      window.clearTimeout(transmissionGuardTimer)
      transmissionGuardTimer = undefined
    }
  }

  /** スキャン項目を今すぐ読む(通常経路。読み上げ中の項目は cancel して差し替える) */
  const speakScanItemNow = (label: string) => {
    window.speechSynthesis?.cancel()
    const utterance = new SpeechSynthesisUtterance(label.replace(/\n/g, ' '))
    utterance.lang = speechLang()
    utterance.rate = 1.0
    window.speechSynthesis?.speak(utterance)
  }

  /** 伝達が終わった(または保険の上限に達した)ときに、保留した最新のスキャン読み上げを出す */
  const flushDeferredScanItem = () => {
    const label = deferredScanLabel
    deferredScanLabel = null
    // 読むかどうかは、切り替えた瞬間ではなく、この flush の時点で判定する。保留中に聴覚スキャンが
    // OFF になっていれば読まないが、OFF → ON と戻っていれば読む(設定変更は介助者メニューを
    // 開いている間に行われ、その間カーソルは止まっているので、保留中の項目名はまだ現在の項目と
    // 一致する。害はない)。介助者メニューを開いている間も読まない(メニュー表示中はスキャンの
    // 読み上げをしない原則と揃える)
    if (label === null || !settings().auditoryScan || caregiverMenuOpen()) return
    speakScanItemNow(label)
  }

  const releaseTransmissionGuard = (utterance: SpeechSynthesisUtterance) => {
    // 別の伝達に差し替わった後の古い utterance の終了イベントでは解除しない
    if (activeTransmission !== utterance) return
    activeTransmission = null
    clearTransmissionGuardTimer()
    flushDeferredScanItem()
  }

  // 伝達の読み上げ。読んでいる間は、聴覚スキャンの読み上げを保留する(Issue #101)
  const speakAsTransmission = (mode: Settings['voiceMode'], text: string, shortText: string) => {
    const utterance = speak(mode, text, shortText)
    // speak は先頭で cancel するので、この時点で前の伝達と保留中のスキャン読み上げは無効。
    // 2 回目の伝達(緊急の追加・解除など)が保留中に入っても、古い保留は持ち越さない
    clearTransmissionGuardTimer()
    activeTransmission = null
    deferredScanLabel = null
    if (!utterance) return
    activeTransmission = utterance
    utterance.onend = () => releaseTransmissionGuard(utterance)
    utterance.onerror = () => releaseTransmissionGuard(utterance)
    transmissionGuardTimer = window.setTimeout(
      () => releaseTransmissionGuard(utterance),
      transmissionGuardFallbackMs(utterance.text.length),
    )
  }
  const announce = (text: string, shortText = text) =>
    speakAsTransmission(settings().voiceMode, text, shortText)
  // #239 段 3: できた文の「読み上げる」。本人が自分で選んだ操作なので、読み上げの設定に依らず全文を読む。
  // 読んでいる間のスキャン読み上げの保留は、伝達の読み上げと同じ
  const readAloud = (text: string) => speakAsTransmission('full', text, text)

  const announceScanItem = (label: string) => {
    if (!settings().auditoryScan) return
    if (activeTransmission) {
      // Issue #101: 伝達の発話中は cancel しないのはもちろん、speak してキューにも積まない
      // (積むと伝達の後に古い項目がまとめて流れる)。最新の項目だけを保留し、伝達の終了後に読む
      deferredScanLabel = label
      return
    }
    speakScanItemNow(label)
  }

  // Issue #13・#219: 本人へのフィードバック(枠の移動の合図と緊急の振動)。パターンは
  // lib/feedback.ts に集約している。自分で選んだ操作への合図は出さない。
  // 緊急の振動(発生・解除)を最後に出した時刻と、本人が最後に入力した時刻。緊急中の周期の
  // 振動が、この直後に重なって緊急の振動を打ち消したり、入力の邪魔をしたりしないよう、
  // 周期の振動はこの直後には出さない
  let lastFeedbackAt = 0
  let lastInputAt = 0
  const feedback = (event: FeedbackEvent) => {
    if (event === 'emergency' || event === 'cleared') lastFeedbackAt = Date.now()
    playFeedback(event, {
      enabled: settings().hapticsEnabled,
      strength: settings().hapticsStrength,
      signal: settings().scanSignalMode,
    })
  }

  // Issue #14: モールス入力。確定済みの文字列は画面を出入りしても残す(伝達したら消す)
  const [morseText, setMorseText] = createSignal('')
  const [morseView, setMorseView] = createSignal<MorseState | null>(null)
  const [morseHold, setMorseHold] = createSignal<MorseSymbol | null>(null)
  const morseConfig = () => {
    const s = settings()
    // 押下時間の下限(#6)は雑音除去として効く。長押しの境目はそれより長くする。
    // 語の区切りが文字の確定より長いことは、設定の保存値で保証している(settings.ts)
    return {
      noiseMs: morseNoiseMs(s.minHoldMs),
      dashMs: effectiveDashMs(s.morseDashMs, s.minHoldMs),
      letterGapMs: s.morseLetterGapMs,
      wordGapMs: s.morseWordGapMs,
    }
  }
  const morseInput = createMorseInput({
    getConfig: morseConfig,
    // 介助者メニューを開いている間は、裏で文字が確定したり復帰したりしないよう時間を止める
    isPaused: caregiverMenuOpen,
    onHold: setMorseHold,
    onState: (state) => {
      const previous = morseText()
      setMorseView(state)
      setMorseText(state.text)
      // 確定した文字を、音声モードに応じて読む。濁点・半濁点で文字が変わったとき(か→が)も読む。
      // 1字消したときは読まない
      if (state.text !== previous && state.text.length >= previous.length) {
        const added = (
          state.text.length > previous.length
            ? state.text.slice(previous.length)
            : (Array.from(state.text).pop() ?? '')
        ).trim()
        if (added) announce(added, added)
      }
    },
    onEvent: (event) => {
      if (event.type === 'emergency') {
        // SOS(・・・－－－・・・)の連続9押下: 確定を待たず即緊急(モールス中でも緊急に届く)
        // 並び順に頼らず、緊急のアクションを直接実行する
        runAction({ id: 'emergency', label: t('緊急'), action: { type: 'emergency' } })
      } else if (event.type === 'exit') {
        goTo('home')
      } else {
        setMorseText('')
        completeTransmission(event.text, 'neutral')
      }
    },
  })

  // Issue #187: PWA 更新の自動再起動に「今 reload してよいか」を教える。reload で消えるメモリ上状態
  // (文字盤・モールスの未送信テキスト、押下中、階層の途中、入力テストなど)を守る。緊急は無期限に守る
  let lastUserInputAt = Number.NEGATIVE_INFINITY
  onMount(() => {
    const mark = () => {
      lastUserInputAt = Date.now()
    }
    // Gamepad・音声入力は無いので対象外（touchstart は pointer が来ない環境の保険）
    const events = ['keydown', 'pointerdown', 'touchstart'] as const
    for (const name of events) window.addEventListener(name, mark, true)
    const unregister = registerAppBusy({
      busy: () =>
        computeBusy({
          // パターン作文の段のために文字盤で打ちかけの言葉も、未送信の文として守る(#239 段 4)
          letterText: letterText() + (pattern()?.typed ?? ''),
          morseText: morseText(),
          morseCode: morseView()?.code ?? '',
          morseHolding: morseHold() !== null,
          holdProgressing: holdProgress() !== null,
          inputHeld: heldInputs.size > 0,
          caregiverMenuOpen: caregiverMenuOpen(),
          screen: screen(),
          sinceLastInputMs: Date.now() - lastUserInputAt,
          speaking: window.speechSynthesis?.speaking ?? false,
        }),
      emergency: () => emergencyActive() || awaitingFirstTouch(),
      sinceLastInputMs: () => Date.now() - lastUserInputAt,
    })
    onCleanup(() => {
      for (const name of events) window.removeEventListener(name, mark, true)
      unregister()
    })
  })

  // Issue #103: 遷移の純関数(lib/transmission.ts)が返した Effect を、並び順どおりに実行する。
  // 状態は Effect の実行より先に適用する(announceFirstItem が遷移後の状態から項目を引くため。
  // 従来の goTo が setScreen の後に先頭項目を読んでいたのと同じ)
  const executeEffects = (effects: TransmissionEffect[]) => {
    for (const effect of effects) {
      switch (effect.type) {
        case 'feedback':
          feedback(effect.event)
          break
        case 'announce':
          announce(effect.text, effect.shortText)
          break
        case 'morseStart':
          morseInput.start(morseText())
          break
        case 'morseStop':
          morseInput.stop()
          break
        case 'restartScan':
          setScanState((previous) => startScan(Date.now(), scanConfig(), previous.lastPressAt))
          break
        case 'readAloud':
          readAloud(effect.text)
          break
        case 'registerSentence':
          registerCurrentSentence(effect.screen, effect.text)
          break
        case 'bbsLoad':
          loadBoard(effect.board)
          break
        case 'bbsPost':
          postToBoard(effect.board, effect.text)
          break
        case 'announceFirstItem': {
          // S4: 聴覚スキャンON時、遷移直後の先頭項目(通常下位画面では戻る)も読む。
          // 伝達の発話中なら、その読み上げは保留され伝達の終了後に読まれる(Issue #101)
          if (settings().auditoryScan) {
            const first = buildMenu(effect.screen, menuOptions())[0]
            if (first) announceScanItem(first.label)
          }
          break
        }
      }
    }
  }

  // 掲示板の板を読む(#239 段 7)。読み込み中は「読み込んでいます」を出し、結果が来たら投稿を出す。
  // 前の読み込みは止める。投稿を読む画面を離れたら止め、止めた後の結果は出さない。
  // 失敗しても例外は出ず(loadBbs)、伝達・緊急・スキャンには触らない
  let bbsController: AbortController | null = null
  const stopBoardLoad = () => {
    bbsController?.abort()
    bbsController = null
  }
  const loadBoard = (board: BbsBoard) => {
    stopBoardLoad()
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    bbsController = controller
    setBbsView({ status: 'loading' })
    void loadBbs(board, controller?.signal).then((view) => {
      if (view === null || bbsController !== controller || screen() !== BBS_SCREEN) return
      bbsController = null
      setBbsView(view)
    })
  }
  createEffect(() => {
    if (screen() !== BBS_SCREEN) stopBoardLoad()
  })
  onCleanup(stopBoardLoad)

  // 掲示板に書く(#239 段 8。設計 §4.5)。本人が「書き込む」を選んだときだけ送る(確かめの 1 回)。
  // 書いている間は、もう一度押しても送らない(同じ投稿を 2 つにしないため)。画面を離れても、送った 1 回は
  // 最後まで待つ(止めると、届いたかどうか分からなくなるため。待つのは 8 秒まで)。
  // 結果は、書く前に確かめる画面にいるときだけ、画面の文の欄に出して読み上げる(ほかの画面へ移っていたら、
  // 伝達や緊急の読み上げに割り込まない)。失敗しても例外は出ず、伝達・緊急・スキャンには触らない。書く文は残る
  const [bbsNote, setBbsNote] = createSignal<string | null>(null)
  const postToBoard = (board: BbsBoard, text: string) => {
    if (bbsSending()) return
    setBbsSending(true)
    setBbsNote(null)
    void sendBbsPost(board, text).then((posted) => {
      setBbsSending(false)
      // 書いている間に書く文を変えていたら(別の文を書こうとしている)、結果は出さない。今の書く文は残る
      const same = txState().bbs?.draft === text
      const here = screen() === BBS_WRITE_SCREEN && same
      const note = bbsPostNote(posted)
      applyTransition(bbsPostDone(txState(), posted.status === 'ok', text))
      if (!here || note === null) return
      // 書けたときは投稿を読む画面へ移るので、結果の文は読み上げだけにする
      if (posted.status !== 'ok') setBbsNote(note)
      announce(note)
    })
  }
  // 書く前に確かめる画面に入ったとき: 前の結果の文を消し、端末で初めてなら注意を 1 回読み上げる(設計 §5 の 5)。
  // 注意は画面の文の欄にはいつも出す(読み上げるのは 1 回だけ)
  createEffect(() => {
    if (screen() !== BBS_WRITE_SCREEN) {
      setBbsNote(null)
      return
    }
    untrack(() => {
      if (bbsCautionHeard()) return
      markBbsCautionHeard()
      readAloud(bbsCautionText())
    })
  })

  /** 遷移結果を適用する。画面遷移を含む遷移は、無入力の数え直し時刻も従来の goTo と同じく更新する */
  const applyTransition = (transition: TransitionResult) => {
    applyTxState(transition.state)
    if (transition.screenChanged) idleResetAt = Date.now()
    executeEffects(transition.effects)
  }

  const goTo = (next: ScreenId) => {
    applyTransition(goToScreen(txState(), next))
  }

  // 通常の伝達完了。緊急状態は専用領域に残したまま、後続伝達を別の結果領域へ出す。
  const completeTransmission = (text: string, tone: Tone = 'neutral') => {
    applyTransition(completeTransmissionTransition(txState(), text, tone))
  }

  // Issue #8: 書き出した設定の取り込み。検証済みの設定で丸ごと置き換える。保存できなければ false で、今の設定を変えない
  const replaceSettings = (next: Settings): boolean => {
    if (!saveSettings(next)) return false
    setSettings(next)
    return true
  }

  // Issue #118: 利用回数(Nostalgic カウンター)。起動時に 1 回だけ取りに行く。オフライン・失敗は null のままで、
  // 伝達機能には一切影響させない(待たない・例外を出さない)
  const [usageCount, setUsageCount] = createSignal<number | null>(null)
  onMount(() => {
    let disposed = false
    void fetchUsageCount().then((count) => {
      if (!disposed) setUsageCount(count)
    })
    onCleanup(() => {
      disposed = true
    })
  })

  // Issue #122/#192: 案内欄の壁紙として「介助者用」ボタンの左に敷く、利用者の好きな画像。端末内だけに保存する
  const [photo, setPhoto] = createSignal<string | null>(loadPhoto())
  const [photoStatus, setPhotoStatus] = createSignal('')
  const choosePhoto = async (file: File | undefined) => {
    if (!file) return
    try {
      const dataUrl = await fileToPhotoDataUrl(file)
      if (!savePhoto(dataUrl)) {
        setPhotoStatus(t('保存できませんでした。もっと小さい画像を選んでください。'))
        return
      }
      setPhoto(dataUrl)
      setPhotoStatus(t('画像を設定しました。'))
    } catch {
      setPhotoStatus(t('この画像は読み込めませんでした。別の画像を選んでください。'))
    }
  }
  const removePhoto = () => {
    clearPhoto()
    setPhoto(null)
    setPhotoStatus(t('画像を消しました。'))
  }

  // Issue #117: 開いているタブの設定だけを初期値に戻す。ほかのタブの設定・緊急状態・スキャンには触れない
  const resetSection = (section: SettingsSection) => {
    const next = resetSettingsSection(settings(), section)
    saveSettings(next)
    setSettings(next)
  }

  // Issue #239 段 2: 利用者のパネル定義を、言語ごとに保存して反映する。保存できなければ false(今の定義は変わらない)。
  // doc が null なら、その言語の保存を消す(標準ツリーに戻す)。保存は、保存キーの生の値のその言語だけを
  // 書き換える(検査を通らずに使っていない、ほかの言語の値を消さない)
  // #239 段 5: 「パネル」タブの編集画面の、保存していない変更(言語ごと)。介助者メニューを閉じても
  // (60 秒で自動で閉じても)残し、もう一度開くと続きから直せる。アプリを読み込み直すと消える
  const [panelDrafts, setPanelDrafts] = createSignal<Partial<Record<Locale, MasumelDoc>>>({})
  const panelDraftStore = {
    get: () => panelDrafts()[localeSignal()] ?? null,
    set: (doc: MasumelDoc | null) =>
      setPanelDrafts((current) => {
        const next = { ...current }
        if (doc) next[localeSignal()] = doc
        else delete next[localeSignal()]
        return next
      }),
  }
  // 本人が登録した定型文を、保存していない変更に置けなかったので、変更を捨てたときの知らせ(言語ごと。登録した表示名)。
  // 「パネル」タブの編集画面の上に、介助者が「わかった」を押すまで出す
  const [droppedDrafts, setDroppedDrafts] = createSignal<Partial<Record<Locale, string[]>>>({})
  const droppedDraftNote = () => {
    const labels = droppedDrafts()[localeSignal()]
    if (!labels || labels.length === 0) return null
    return t('本人の登録（「{labels}」）を残すため、確定していない変更を捨てました', {
      labels: labels.join(localeSignal() === 'en' ? '", "' : '」「'),
    })
  }
  const dismissDroppedDraft = () =>
    setDroppedDrafts((current) => {
      const next = { ...current }
      delete next[localeSignal()]
      return next
    })
  const replacePanels = (loc: Locale, doc: MasumelDoc | null): boolean => {
    if (!saveSavedPanel(loc, doc)) return false
    const next: SavedPanels = { ...savedPanels() }
    if (doc) next[loc] = doc
    else delete next[loc]
    setSavedPanels(next)
    setRejectedPanels((current) => current.filter((l) => l !== loc))
    return true
  }
  // 読み込んだパネル定義で置き換える。その言語の確定していない変更は、上に重ねないよう捨てる
  const importPanels = (loc: Locale, doc: MasumelDoc): boolean => {
    if (!replacePanels(loc, doc)) return false
    setPanelDrafts((current) => {
      const next = { ...current }
      delete next[loc]
      return next
    })
    setDroppedDrafts((current) => ({ ...current, [loc]: [] }))
    return true
  }
  // #239 段 3: できた文を、選んだ画面の定型文に登録する。結果(登録した・しなかった理由)は、文の下の一行に出して
  // 読み上げる(音声モードに従う)。保存したパネル定義に誤りがあって標準ツリーで開いている言語では、介助者のデータを上書きしないよう
  // 登録しない
  const [sentenceNote, setSentenceNote] = createSignal<string | null>(null)
  // 結果の一行は、できた文の画面にいる間だけ出す(登録する場所の画面へ進み直したときに、前の結果を残さない)
  createEffect(() => {
    if (screen() !== SENTENCE_SCREEN) setSentenceNote(null)
  })
  const registerCurrentSentence = (screenId: ScreenId, text: string) => {
    const loc = localeSignal()
    const tree = activeTree()
    const screenName =
      registerTargets(tree).find((target) => target.screen === screenId)?.label ??
      findScreen(tree, screenId)?.title ??
      ''
    let note: string
    if (rejectedPanels().includes(loc)) {
      note = t('保存したパネルに誤りがあるので、登録できません。介助者に直してもらってください。')
    } else {
      const registered = registerSentence(tree, screenId, text)
      if (!registered.ok) note = describeRefusal(registered.reason, screenName)
      else if (!replacePanels(loc, registered.doc))
        note = t('端末に保存できなかったので、登録できませんでした。')
      else {
        note = t('「{label}」を{screen}に登録しました。', {
          label: registered.panel.label,
          screen: screenName,
        })
        // 「パネル」タブに保存していない変更があれば、そこにも同じ定型文を足す(保存したときに、登録した定型文を
        // 消さないため)。変更の中に置けない(画面が無い・空きが無い)ときは、変更を捨てて、介助者に知らせる。
        // 変更を残すと、介助者が保存したときに、本人が登録した定型文が黙って消えるため(本人の言葉を守るほうを選ぶ)
        const draft = panelDrafts()[loc]
        if (draft) {
          const merged = mergeRegistered(draft, screenId, registered.panel)
          setPanelDrafts((current) => {
            const next = { ...current }
            if (merged) next[loc] = merged
            else delete next[loc]
            return next
          })
          if (!merged) {
            const label = registered.panel.label
            setDroppedDrafts((current) => ({
              ...current,
              [loc]: [...(current[loc] ?? []), label],
            }))
          }
        }
      }
    }
    setSentenceNote(note)
    announce(note)
  }
  // 登録する場所を選ぶ画面に、置ける画面が 1 つも無いとき(すべての画面に空きが無い)の案内
  const registerScreenNote = createMemo(() =>
    screen() === SENTENCE_REGISTER_SCREEN && registerTargets(activeTree()).length === 0
      ? t('空きマスのある画面がありません。介助者に「パネル」タブで空きを作ってもらってください。')
      : null,
  )

  const updateSettings = (patch: Partial<Settings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch }
      saveSettings(next)
      return next
    })
  }

  // M3(a): 介助者メニュー内の操作が60秒ないと自動で閉じ、スキャンを再開する。
  // パネル内での操作(pointerdown)のたびに resetCaregiverIdleTimer を呼んで先延ばしする。
  let caregiverIdleTimer: number | undefined
  let caregiverIdleSince = Date.now()

  const resetCaregiverIdleTimer = () => {
    caregiverIdleSince = Date.now()
    if (caregiverIdleTimer !== undefined) window.clearTimeout(caregiverIdleTimer)
    caregiverIdleTimer = window.setTimeout(() => {
      closeCaregiverMenu()
    }, CAREGIVER_MENU_IDLE_TIMEOUT_MS)
  }

  const clearCaregiverIdleTimer = () => {
    if (caregiverIdleTimer !== undefined) {
      window.clearTimeout(caregiverIdleTimer)
      caregiverIdleTimer = undefined
    }
  }

  // 帯の解除ボタン(#203)の 2 回押し。1 回目で「もう一度押すと解除します」に変わり、5 秒たつと戻る
  const [clearArmed, setClearArmed] = createSignal(false)
  let clearArmedAt = 0
  let clearArmTimer: number | undefined
  const disarmClear = () => {
    if (clearArmTimer !== undefined) {
      window.clearTimeout(clearArmTimer)
      clearArmTimer = undefined
    }
    setClearArmed(false)
  }
  const pressClearButton = () => {
    // 窓の時刻は単調時計(端末の時刻の変更・補正に左右されない)
    const now = performance.now()
    if (clearArmed() && now - clearArmedAt <= CLEAR_CONFIRM_MAX_MS) {
      // 0.5 秒未満の 2 回目(手が当たった二度押し・タップの跳ね)は数えない。1 回目の状態は続く
      if (now - clearArmedAt < CLEAR_CONFIRM_MIN_MS) return
      disarmClear()
      clearEmergency()
      return
    }
    disarmClear()
    clearArmedAt = now
    setClearArmed(true)
    clearArmTimer = window.setTimeout(disarmClear, CLEAR_CONFIRM_MAX_MS)
  }
  // 画面の移動・介助者メニューを開く・詳細が足されたとき・緊急が終わったときは「解除」に戻す
  createEffect(() => {
    screen()
    caregiverMenuOpen()
    emergencyDetails()
    emergencyActive()
    disarmClear()
  })
  onCleanup(() => {
    if (clearArmTimer !== undefined) window.clearTimeout(clearArmTimer)
  })

  const clearEmergency = () => {
    applyTransition(clearEmergencyTransition(txState()))
  }

  const closeCaregiverMenu = () => {
    dispatch.setTabNavKeyCode(null)
    setCaregiverMenuOpen(false)
    clearCaregiverIdleTimer()
    goTo('home')
  }

  /**
   * 緊急の入口(#203)。ホームの緊急・緊急の詳細・SOS・赤い定型文・赤い痛みの強さが、全部ここを通る。
   * 遷移の本体は lib/transmission.ts の raiseEmergency(純関数)
   */
  const raiseEmergency = (rawDetail?: string) => {
    applyTransition(raiseEmergencyTransition(txState(), rawDetail))
  }

  const runAction = (item: ReturnType<typeof currentMenu>[number]) => {
    applyTransition(runMenuAction(txState(), item, parentOf))
  }

  const activateIndex = (index: number) => {
    const item = currentMenu()[index]
    if (!item) return
    runAction(item)
  }

  // Issue #6: 押している間の進捗(押下時間の下限があるときだけ値が入る)
  const [holdProgress, setHoldProgress] = createSignal<number | null>(null)

  const handleSwitchOn = (
    now: number,
    target?: { index: number; screen: ScreenId; itemId: string | undefined },
  ) => {
    if (caregiverMenuOpen()) return
    // 押しっぱなし中に画面が変わった、または同じ画面でも項目の並びが変わった場合、押し始めの
    // 項目はもう同じ位置にない。別の項目(特に緊急)を誤って実行しないよう無視する
    if (
      target &&
      (target.screen !== screen() || currentMenu()[target.index]?.id !== target.itemId)
    ) {
      return
    }
    const itemCount = currentMenu().length
    const resynced = resyncToMenu(scanState(), currentMenu())
    const result = press(resynced, itemCount, now, scanConfig(), target?.index)
    setScanState(result.state)
    if (result.activatedIndex === null) return
    // 入力した時刻を覚える。緊急中の周期の振動は、この直後には出さない(下の周期タイマー)
    lastInputAt = Date.now()
    // 入力が受理された合図(振動・効果音)は出さない。自分で選んだ操作だからである(Issue #219)
    activateIndex(result.activatedIndex)
  }

  // Issue #6: 押下時間の下限・離して決定。キー/タイルの直接タップ/ボタン以外の押下すべてここを通す。
  // 決定するのは押し始めの対象(キーはカーソルが乗っていた項目、タイルの直接タップは押したタイル)。
  const switchInput = createSwitchInput<{
    index: number
    screen: ScreenId
    itemId: string | undefined
  }>({
    getConfig: () => ({ minHoldMs: settings().minHoldMs, activateOn: settings().activateOn }),
    snapshot: () => {
      const index = resyncToMenu(scanState(), currentMenu()).index
      return { index, screen: screen(), itemId: currentMenu()[index]?.id }
    },
    onActivate: (target) => handleSwitchOn(Date.now(), target),
    onProgress: setHoldProgress,
  })

  // 緊急の呼び出し中は、一定周期で振動を繰り返し、まだ続いていることを本人が知れるようにする
  createEffect(() => {
    if (!emergencyActive()) return
    const id = window.setInterval(() => {
      if (Date.now() - Math.max(lastFeedbackAt, lastInputAt) < EMERGENCY_REPEAT_MS) return // 緊急の振動(発生・解除)や本人の入力の直後は出さない(重なって打ち消さないため)
      feedback('emergencyActive')
    }, EMERGENCY_REPEAT_MS)
    onCleanup(() => window.clearInterval(id))
  })

  // 本人のスイッチ入力の振り分け。モールス画面では押下の長さが符号になり、それ以外は
  // 従来のスキャン選択(switchInput)に渡す。解放・取り消しはどちらにも渡して取りこぼさない。
  const input = {
    down: (
      sourceId: string,
      tile?: { index: number; screen: ScreenId; itemId: string | undefined },
    ) => {
      if (screen() === 'morse') morseInput.down(sourceId)
      else switchInput.down(sourceId, tile)
    },
    up: (sourceId: string) => {
      switchInput.up(sourceId)
      morseInput.up(sourceId)
    },
    cancel: (sourceId: string) => {
      switchInput.cancel(sourceId)
      morseInput.cancel(sourceId)
    },
    cancelAll: () => {
      switchInput.cancelAll()
      morseInput.cancelAll()
    },
  }

  // 緊急状態の保存。有効な間は内容の変化ごとに保存し、解除されたら保存ごと消す。
  createEffect(() => {
    if (emergencyActive()) {
      const sub = emergencySub()
      saveEmergencyState({
        details: emergencyDetails(),
        sub: sub?.text ?? null,
        subTone: sub?.tone,
      })
    } else {
      clearEmergencyState()
    }
  })

  // grid-board の実測サイズとビューポートの縦横を追従する(回転・キーボード開閉・
  // 介助者設定変更後の再計算も自動で効く)
  onMount(() => {
    const onResize = () => setViewportSize(readViewport())
    window.addEventListener('resize', onResize)
    onCleanup(() => window.removeEventListener('resize', onResize))
    if (!gridBoardEl || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      const box = entry.contentBoxSize?.[0]
      const width = box ? box.inlineSize : entry.contentRect.width
      const height = box ? box.blockSize : entry.contentRect.height
      setGridSize({ width, height })
      setViewportSize(readViewport())
    })
    observer.observe(gridBoardEl)
    onCleanup(() => observer.disconnect())
  })

  // Issue #5: 画面スリープ防止。起動時に取得し、タブが再表示されたときに再取得する。
  // PR#11 must-2: 可視のまま error/released になった場合の再取得(スイッチ入力毎・
  // 30秒間隔タイマー)も initWakeLock 内でまとめて行う
  onMount(() => {
    const stopWakeLock = initWakeLock(setWakeLockStatus)
    onCleanup(stopWakeLock)
  })

  // PR#11 should-1: オフラインで動く準備(SWの制御下にあるか)を介助者メニューに表示する
  onMount(() => {
    const stopOfflineReadyWatch = initOfflineReadyWatch(setOfflineReadyStatus)
    onCleanup(stopOfflineReadyWatch)
  })

  // スキャンの進行ループ。setTimeout を自己再スケジュールし、次に進めるべき時刻に合わせる。
  // 毎回 currentMenu() から項目数を取り、表示中メニューとスキャン状態を同じ配列から導出する。
  onMount(() => {
    let timeoutId: number | undefined

    const schedule = (delay: number) => {
      timeoutId = window.setTimeout(step, Math.max(16, delay))
    }

    function step() {
      // モールス入力中は押下が符号になるので、スキャンのカーソルは動かさない
      if (!caregiverMenuOpen() && screen() !== 'morse') {
        const now = Date.now()
        const items = currentMenu()
        const previous = resyncToMenu(scanState(), items)
        // 空きマス(パネル定義の empty)は飛ばす(isScanStop)。周回も、枠が止まる項目の数で数える
        const next = tick(previous, items.length, now, scanConfig(), (i) =>
          items[i] ? isScanStop(items[i]) : false,
        )
        if (next !== scanState()) {
          setScanState(next)
        }
        if (next.index !== previous.index) {
          // Issue #219: 黄色い枠が次のパネルへ移るたびに、短い合図を出す(音が主、振動は音の代わり)。
          // 緊急の間は出さない。緊急には周期の振動という専用の合図があり、音も出さない(#43)
          if (!emergencyActive()) feedback('scanMove')
          // 下位画面で入力がないまま規定の周回数を回ったらホームへ戻す(ホーム・モールスは数えない)
          if (screen() !== 'home') {
            // 押している間は数えない(離して決定・押下時間の下限で押したままの操作を、復帰で捨てない)
            const lap = applyIdleLap(txState(), scanStopCount(items), heldInputs.size > 0)
            applyTransition(lap)
            if (lap.returnedHome) {
              // 遷移が先頭項目(ホームの緊急)の読み上げまで行う。古い画面の項目は読まない
              schedule(scanState().nextAdvanceAt - Date.now())
              return
            }
          }
          if (settings().auditoryScan) {
            const item = items[next.index]
            if (item) announceScanItem(item.label)
          }
        }
      }
      schedule(scanState().nextAdvanceAt - Date.now())
    }

    schedule(0)
    onCleanup(() => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
    })
  })

  // Issue #103: 本人の入力の振り分け(pointer / key / click の重複排除を含む)は
  // lib/inputDispatch.ts が持つ。ここでは状態と操作を渡して結ぶだけにする
  const dispatch = createInputDispatch({
    settings,
    screen,
    menuItemIdAt: (index) => currentMenu()[index]?.id,
    caregiverMenuOpen,
    caregiverTab,
    input,
    handleSwitchOn,
    activateIndex,
    showDevNumbers,
    disarmClear,
    resetIdleSteps,
    resetCaregiverIdleTimer,
    closeCaregiverMenu,
    setInputTest,
    setPointerTest,
    onDispose: () => {
      clearCaregiverIdleTimer()
      morseInput.stop()
    },
  })
  const heldInputs = dispatch.heldInputs

  // Issue #139: 右下の円。自動で起きる動きの判定と同じ状態から進み具合を出す
  const lapIdleProgress = () =>
    caregiverMenuOpen()
      ? 0
      : lapProgress({
          steps: idleSteps,
          itemCount: scanStopCount(currentMenu()),
          resetAt: idleResetAt,
          nextAdvanceAt: scanState().nextAdvanceAt,
          intervalMs: scanConfig().intervalMs,
          now: Date.now(),
          held: heldInputs.size > 0,
        })
  // モールス入力はスキャンと別の時計で、無操作が続くとスキャンへ戻る。押している間は進まない
  const morseIdleProgress = () => {
    const view = morseView()
    if (!view || morseHold() !== null || caregiverMenuOpen()) return 0
    return timeProgress(view.lastAt, MORSE_IDLE_EXIT_MS, Date.now())
  }
  const caregiverIdleProgress = () =>
    timeProgress(caregiverIdleSince, CAREGIVER_MENU_IDLE_TIMEOUT_MS, Date.now())

  /** タブを選ぶときの App 側の処理。入力テストを離れたら初期状態に戻す(表示範囲の調整は CaregiverMenu 側) */
  const handleCaregiverTabSelect = (id: CaregiverTabId) => {
    // 入力テストを離れたら初期状態に戻す。古い結果を残さない
    if (caregiverTab() === 'inputtest' && id !== 'inputtest') {
      setInputTest(INITIAL_INPUT_TEST)
      setPointerTest(INITIAL_POINTER_TEST)
    }
    setCaregiverTab(id)
  }

  const openCaregiverMenu = () => {
    if (caregiverMenuOpen()) return
    dispatch.setTabNavKeyCode(null)
    resetIdleSteps()
    input.cancelAll()
    setCaregiverTab('status')
    setInputTest(INITIAL_INPUT_TEST)
    setPointerTest(INITIAL_POINTER_TEST)
    // 開く前に数え直す(右下の円が、前に開いたときの時刻で描かれないように。Issue #139)
    resetCaregiverIdleTimer()
    setCaregiverMenuOpen(true)
    // PR#11 3巡目 should-A/should-B: 開くたびに再計算し(未完了表示が古いままにならない)、
    // 未完了ならSWの更新チェックも試みる(recheckOfflineReady内部で判定)
    void recheckOfflineReady(setOfflineReadyStatus)
  }

  return (
    <main
      class="app-shell"
      classList={{ 'is-morse': screen() === 'morse', 'has-idle-ring': screen() !== 'home' }}
    >
      <Show when={emergencyActive()}>
        <section
          class="emergency-status"
          classList={{
            'repeat-pulse-a': repeatedEmergency() && repeatPulse() % 2 === 1,
            'repeat-pulse-b': repeatedEmergency() && repeatPulse() % 2 === 0,
          }}
          role="status"
          aria-label={t('未解除の緊急状態')}
        >
          <p class="emergency-status-message">{emergencyMessage()}</p>
          <Show when={emergencyDetails().length > 0}>
            <div class="emergency-detail-status">
              <span class="emergency-detail-label">{t('伝えた状態: ')}</span>
              <ul class="emergency-details">
                <For each={emergencyDetails()}>{(label) => <li>{tx(label)}</li>}</For>
              </ul>
            </div>
          </Show>
          {/* #203: 帯の右端の 2 回押しの解除ボタン。スキャン対象ではなく、キーでは押せない(タップ / クリックだけ。
              data-caregiver-control は付けず、tabindex=-1 でフォーカスも来ない)。button なので押しても黄色を選ばない */}
          <button
            type="button"
            class="emergency-clear"
            classList={{ 'is-armed': clearArmed() }}
            tabindex="-1"
            onClick={pressClearButton}
          >
            {clearArmed() ? tx(CLEAR_BUTTON_ARMED_LABEL) : tx(CLEAR_BUTTON_LABEL)}
          </button>
        </section>
      </Show>

      {/* Issue #114: 「直前に伝えたこと」は現在地(パンくず)より上位の情報なので、案内欄より上に置く。
          Issue #131: 起動時から常に出し、高さは内容で変えない(globals.css) */}
      <section
        class="message-panel"
        classList={{
          'is-past': pastEntry() !== null,
          'repeat-pulse-a': repeatedMessage() && repeatPulse() % 2 === 1,
          'repeat-pulse-b': repeatedMessage() && repeatPulse() % 2 === 0,
        }}
        aria-live="polite"
        aria-label={t('直前に伝えたこと')}
      >
        {/* Issue #120/#129: 介助者が過去の伝達を振り返る矢印。その方向に内容があるときだけ出す。
            左右の枠は常に確保し、矢印の出入りで中央の文字を動かさない。スキャン対象ではない(タップ / クリックだけ)。
            data-caregiver-control は付けない: タップでフォーカスが残っても、続くキー(本人のスイッチ)は
            矢印を押さず、いつもどおりスキャン対象を実行する */}
        <div class="history-slot">
          <Show when={historyBack() < olderCount()} fallback={historyGap()}>
            <button
              type="button"
              class="history-nav"
              aria-label={t('前の伝達を表示')}
              onClick={() => stepHistory(1)}
            >
              <svg viewBox="0 0 20 24" aria-hidden="true">
                <path d="M15 3 L5 12 L15 21" />
              </svg>
            </button>
          </Show>
        </div>
        <div class="message-panel-body">
          <p class="message-panel-label">
            {pastEntry() !== null
              ? t('過去に伝えたこと　{count}件前', { count: historyBack() })
              : repeatedMessage()
                ? t('直前に伝えたこと　もう一度')
                : t('直前に伝えたこと')}
          </p>
          {/* 見出しの残りの高さ。h1 はこの箱に全文が収まる大きさにする(lib/fitHeading.ts) */}
          <div class="message-panel-text">
            {/* h1 は常に DOM に置く(大きさの再計算が h1 の親を監視するため)。最新が空のときだけ隠す */}
            <h1 ref={headingEl} hidden={pastEntry() === null && message() === null}>
              {displayedMessage()}
            </h1>
            <Show when={pastEntry() === null && message() === null}>
              <p class="message-panel-none">{t('まだ伝えたことはありません。')}</p>
            </Show>
          </div>
        </div>
        <div class="history-slot">
          <Show when={historyBack() > 0} fallback={historyGap()}>
            <button
              type="button"
              class="history-nav"
              aria-label={t('次の伝達を表示')}
              onClick={() => stepHistory(-1)}
            >
              <svg viewBox="0 0 20 24" aria-hidden="true">
                <path d="M5 3 L15 12 L5 21" />
              </svg>
            </button>
          </Show>
        </div>
      </section>

      <section class="screen-guide" aria-label={t('現在の画面')}>
        <div class="screen-guide-copy">
          <nav aria-label={t('現在地')}>
            <ol class="screen-breadcrumb">
              <For each={screenBreadcrumb()}>
                {(item, index) => (
                  <li
                    aria-current={
                      index() === screenBreadcrumb().length - 1 ? 'location' : undefined
                    }
                  >
                    <Show
                      when={item.screen}
                      fallback={
                        <span class="breadcrumb-current">
                          <Show when={index() === 0}>
                            <HomeIcon />
                          </Show>
                          {item.title}
                        </span>
                      }
                    >
                      {(target) => (
                        <button
                          type="button"
                          class="breadcrumb-link"
                          data-breadcrumb-control
                          onClick={() => {
                            // 介助者メニュー表示中は背後のパンくずを押しても遷移しない(タイルの onTileClick と同じガード。支援技術が背後のボタンを合成 click で押す経路への備え)
                            if (caregiverMenuOpen()) return
                            resetIdleSteps()
                            goTo(target())
                          }}
                        >
                          <Show when={index() === 0}>
                            <HomeIcon />
                          </Show>
                          {item.title}
                        </button>
                      )}
                    </Show>
                    {/* Issue #128: 区切りは文字の「›」でなく図形にする。字形の位置に左右されず上下中央に置ける */}
                    <Show when={index() < screenBreadcrumb().length - 1}>
                      <svg class="breadcrumb-separator" viewBox="0 0 10 16" aria-hidden="true">
                        <path d="M3 4 L7 8 L3 12" />
                      </svg>
                    </Show>
                  </li>
                )}
              </For>
            </ol>
          </nav>
          <div class="screen-guide-text">
            <h2>{currentScreenGuidance()}</h2>
            <p class="screen-guide-hint">
              {screen() === 'morse'
                ? settings().pressMode === 'anywhere'
                  ? tx(MORSE_PRESS_ANYWHERE_MODE_HINT)
                  : tx(MORSE_PRESS_ANYWHERE_HINT)
                : settings().pressMode === 'anywhere'
                  ? tx(PRESS_ANYWHERE_MODE_HINT)
                  : tx(PRESS_ANYWHERE_HINT)}
            </p>
          </div>
        </div>

        <div class="message-panel-controls">
          {/* Issue #122/#192: 介助者が選んだ好きな画像。案内欄の背景(レイアウトに参加しない。ボタンの左端から左へ敷く)。未設定なら何も出さない */}
          <Show when={photo()}>
            {(src) => <img class="guide-photo" src={src()} alt="" draggable={false} />}
          </Show>
          <button
            type="button"
            class="caregiver-button"
            data-caregiver-control
            onPointerDown={() => openCaregiverMenu()}
            onClick={() => openCaregiverMenu()}
            onContextMenu={(event) => event.preventDefault()}
            aria-label={t('介助者メニューを開く')}
          >
            {t('介助者用')}
          </button>
        </div>
      </section>

      <Show when={holdProgress() !== null}>
        <div class="hold-progress" role="progressbar" aria-label={t('押している間の進み具合')}>
          <div class="hold-progress-bar" style={{ width: `${(holdProgress() ?? 0) * 100}%` }} />
        </div>
      </Show>

      <Show when={LETTER_SCREENS.includes(screen())}>
        <section class="letter-strip">
          <output ref={letterOutputEl}>{stripText()}</output>
          <Show
            when={
              screen() === BBS_WRITE_SCREEN
                ? (bbsNote() ?? bbsCautionText())
                : (sentenceNote() ?? registerScreenNote())
            }
          >
            {(note) => (
              <p class="sentence-note" aria-live="polite">
                {note()}
              </p>
            )}
          </Show>
        </section>
      </Show>

      <Show when={screen() === 'morse'}>
        <section class="morse-panel" aria-label={t('モールス入力')}>
          <p class="morse-code" classList={{ holding: morseHold() !== null }}>
            {morseHold() !== null
              ? `${formatMorseCode(morseView()?.code ?? '')} ${morseHold() === '-' ? '－' : '・'}`.trim()
              : formatMorseCode(morseView()?.code ?? '') || '　'}
          </p>
          <p class="morse-text" aria-live="polite">
            <span>{morseText() || '　'}</span>
          </p>
          <Show
            when={localeSignal() === 'en'}
            fallback={
              <>
                <ul class="morse-legend" aria-label={t('モールスの操作と自動で起きること')}>
                  <li>
                    <Phrase>
                      <b>短く押す</b>＝短点「・」、
                    </Phrase>
                    <Phrase>
                      <b>{(morseConfig().dashMs / 1000).toFixed(1)}秒以上押す</b>＝長点「－」。
                    </Phrase>
                  </li>
                  <Show when={settings().minHoldMs > 0}>
                    <li>
                      <Phrase>
                        <b>{(settings().minHoldMs / 1000).toFixed(1)}秒未満</b>の
                      </Phrase>
                      <Phrase>短押しは</Phrase>
                      <Phrase>数えない。</Phrase>
                    </li>
                  </Show>
                  <li>
                    <Phrase>
                      <b>緊急</b>＝<b>SOS</b>
                      {'　'}
                    </Phrase>
                    <Phrase>・・・　－－－　・・・。</Phrase>
                    <Phrase>
                      <b>休まず続けて</b>
                    </Phrase>
                    <Phrase>打つと、</Phrase>
                    <Phrase>待たずに</Phrase>
                    <Phrase>すぐ緊急になる。</Phrase>
                    <Phrase>
                      <b>{(settings().morseLetterGapMs / 1000).toFixed(1)}秒</b>休むと、
                    </Phrase>
                    <Phrase>最初から</Phrase>
                    <Phrase>数え直す。</Phrase>
                  </li>
                  <li>
                    <Phrase>
                      <b>・・・・・</b>　・を5つ →
                    </Phrase>{' '}
                    <Phrase>
                      <b>待つと</b>
                    </Phrase>
                    <Phrase>パネルで</Phrase>
                    <Phrase>選ぶ画面へ</Phrase>
                    <Phrase>戻る。</Phrase>
                  </li>
                  <li>
                    <Phrase>
                      <b>・・・・・・</b>　・を6つ →
                    </Phrase>{' '}
                    <Phrase>
                      <b>待つと</b>
                    </Phrase>
                    <Phrase>1字消す。</Phrase>
                  </li>
                  <li>
                    <Phrase>
                      <b>・－・－・－</b> →
                    </Phrase>{' '}
                    <Phrase>
                      <b>待つと</b>
                    </Phrase>
                    <Phrase>確定して</Phrase>
                    <Phrase>伝える。</Phrase>
                  </li>
                  <li>
                    <Phrase>
                      <b>{(settings().morseLetterGapMs / 1000).toFixed(1)}秒</b>押さないと、
                    </Phrase>
                    <Phrase>1文字が</Phrase>
                    <Phrase>決まる。</Phrase>
                  </li>
                  <li>
                    <Phrase>
                      <b>{(settings().morseWordGapMs / 1000).toFixed(1)}秒</b>押さないと、
                    </Phrase>
                    <Phrase>語の区切りが</Phrase>
                    <Phrase>入る。</Phrase>
                  </li>
                  <li>
                    <Phrase>
                      <b>{MORSE_IDLE_EXIT_MS / 1000}秒</b>何も押さないと、
                    </Phrase>
                    <Phrase>パネルで</Phrase>
                    <Phrase>選ぶ画面へ</Phrase>
                    <Phrase>戻る。</Phrase>
                  </li>
                  <li>
                    <Phrase>
                      <b>{MORSE_MAX_HOLD_MS / 1000}秒を超えて</b>
                    </Phrase>
                    <Phrase>押しっぱなしの</Phrase>
                    <Phrase>入力は、</Phrase>
                    <Phrase>数えない。</Phrase>
                  </li>
                </ul>
              </>
            }
          >
            <ul class="morse-legend" aria-label={t('モールスの操作と自動で起きること')}>
              <li>
                <Phrase>
                  <b>Short press</b> = dot "・",
                </Phrase>
                <Phrase>
                  <b>press {(morseConfig().dashMs / 1000).toFixed(1)} seconds or more</b> = dash
                  "－".
                </Phrase>
              </li>
              <Show when={settings().minHoldMs > 0}>
                <li>
                  <Phrase>
                    Presses shorter than <b>{(settings().minHoldMs / 1000).toFixed(1)} seconds</b>
                  </Phrase>
                  <Phrase>do not count.</Phrase>
                </li>
              </Show>
              <li>
                <Phrase>
                  <b>Emergency</b> = <b>SOS</b>
                  {'　'}
                </Phrase>
                <Phrase>・・・　－－－　・・・.</Phrase>
                <Phrase>Press it</Phrase>
                <Phrase>
                  <b>without pausing</b>
                </Phrase>
                <Phrase>and it becomes</Phrase>
                <Phrase>an emergency right away.</Phrase>
                <Phrase>
                  If you pause <b>{(settings().morseLetterGapMs / 1000).toFixed(1)} seconds</b>,
                </Phrase>
                <Phrase>counting starts over.</Phrase>
              </li>
              <li>
                <Phrase>
                  <b>・・・・・・・・</b>　8 dots →
                </Phrase>{' '}
                <Phrase>
                  <b>wait</b>
                </Phrase>
                <Phrase>and you go back</Phrase>
                <Phrase>to the panel screen.</Phrase>
              </li>
              <li>
                <Phrase>
                  <b>・・・・・・</b>　6 dots →
                </Phrase>{' '}
                <Phrase>
                  <b>wait</b>
                </Phrase>
                <Phrase>and one letter</Phrase>
                <Phrase>is deleted.</Phrase>
              </li>
              <li>
                <Phrase>
                  <b>・－・－・－</b> →
                </Phrase>{' '}
                <Phrase>
                  <b>wait</b>
                </Phrase>
                <Phrase>and your message</Phrase>
                <Phrase>is sent.</Phrase>
              </li>
              <li>
                <Phrase>
                  No press for <b>{(settings().morseLetterGapMs / 1000).toFixed(1)} seconds</b>,
                </Phrase>
                <Phrase>and one letter</Phrase>
                <Phrase>is decided.</Phrase>
              </li>
              <li>
                <Phrase>
                  No press for <b>{(settings().morseWordGapMs / 1000).toFixed(1)} seconds</b>,
                </Phrase>
                <Phrase>and a word space</Phrase>
                <Phrase>is added.</Phrase>
              </li>
              <li>
                <Phrase>
                  No press for <b>{MORSE_IDLE_EXIT_MS / 1000} seconds</b>,
                </Phrase>
                <Phrase>and you go back</Phrase>
                <Phrase>to the panel screen.</Phrase>
              </li>
              <li>
                <Phrase>
                  Holding for <b>more than {MORSE_MAX_HOLD_MS / 1000} seconds</b>
                </Phrase>
                <Phrase>does not count.</Phrase>
              </li>
            </ul>
          </Show>
        </section>
      </Show>

      <section
        class="grid-board"
        classList={{
          'show-numbers': showDevNumbers,
          'grid-fill': gridLayout().fill,
          'grid-home': screen() === 'home',
          'grid-letters': screen() === 'letters',
          'is-hidden': screen() === 'morse',
        }}
        style={{
          '--cols': String(gridLayout().cols),
          '--rows': String(gridLayout().rows),
        }}
        aria-label={t('{title}のパネル', {
          title: screenTitle(screen(), activeTree(), localeSignal()),
        })}
        ref={(el) => {
          gridBoardEl = el
        }}
      >
        <For each={currentMenu()}>
          {(item, index) => (
            <div
              // tile-urgent は「押すと伝達欄が赤くなるパネル」。伝達欄と同じ transmissionTone から決める(#136)
              class={`tile tile-${transmissionTone(item.action)}`}
              classList={{
                scanning: scanState().index === index(),
                'tile-nav': item.action.type === 'navigate',
                'tile-emergency': item.action.type === 'emergency',
                // 掲示板の投稿のパネル(#239 段 7)。本文が長いので、文字を小さくして数行で切る
                'tile-post': item.id.startsWith('bbs-post-'),
                // Issue #123: もう一度伝えるものが無い間は薄く見せる(押しても何も伝えない)
                'tile-unavailable': item.action.type === 'repeat' && !canRepeat(),
              }}
              role="button"
              aria-label={item.label}
              aria-disabled={item.action.type === 'repeat' && !canRepeat() ? 'true' : undefined}
              onPointerDown={(event) => dispatch.onTilePointerDown(event, index())}
              onClick={() => dispatch.onTileClick(index())}
            >
              <span class="tile-number">{index() + 1}</span>
              <span class="tile-label">
                {/* Issue #115: ラベルの左にアイコンを併記する(同じ行。入りきらない幅ではアイコンが上の行に回る) */}
                <Show when={item.icon}>{(icon) => <TileIcon icon={icon()} />}</Show>
                {item.label}
              </span>
              <Show when={item.detail}>
                <span class="tile-detail">{item.detail}</span>
              </Show>
              {/* Issue #3 追加指示: 下位画面へ進むタイルは矢印文字ではなく、山形アイコン+
                  中身の予告(menus.ts で自動生成)で示す。読み上げはラベルのみ(記号は読まない) */}
              <Show when={item.action.type === 'navigate'}>
                <svg class="tile-chevron" viewBox="0 0 20 24" aria-hidden="true">
                  <path
                    d="M5 3 L15 12 L5 21"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="3.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                <Show when={item.preview}>
                  <TilePreview text={item.preview ?? ''} />
                </Show>
              </Show>
            </div>
          )}
        </For>
        {/* Issue #47: 固定格子の余りは非操作の空きセル。スキャン・クリック・読み上げの対象外 */}
        <For each={Array.from({ length: emptyCellCount() })}>
          {() => <div class="tile-empty" aria-hidden="true" />}
        </For>
      </section>

      <Show when={screenNotes().length > 0}>
        <section class="screen-notes" aria-label={t('操作と自動で起きること')}>
          <ul>
            <For each={screenNotes()}>{(note) => <li>{note}</li>}</For>
          </ul>
        </section>
      </Show>

      {/* Issue #139: 戻る動きがある画面だけに円を出す。案内の帯が出ているときは帯と同じ行(帯は円の分だけ
          右を空ける)。帯が無く、盤面の右下が空きマスなら、その中に置く。どちらも無ければ下端の行を確保する */}
      <Show when={screen() !== 'home'}>
        <IdleRing
          progress={screen() === 'morse' ? morseIdleProgress : lapIdleProgress}
          inEmptyCell={screen() !== 'morse' && screenNotes().length === 0 && emptyCellCount() > 0}
        />
      </Show>

      <Show when={caregiverMenuOpen()}>
        <CaregiverMenu
          settings={settings}
          updateSettings={updateSettings}
          resetSection={resetSection}
          replaceSettings={replaceSettings}
          panelTree={activeTree}
          panelTreeFor={(loc) => treeFor(savedPanels(), loc)}
          replacePanels={replacePanels}
          importPanels={importPanels}
          hasPanelDraft={(loc) => panelDrafts()[loc] !== undefined}
          panelDraft={panelDraftStore}
          droppedDraftNote={droppedDraftNote}
          onDismissDroppedDraft={dismissDroppedDraft}
          rejectedPanels={rejectedPanels}
          behaviorNotes={behaviorNotes}
          wakeLockStatus={wakeLockStatus}
          offlineReadyStatus={offlineReadyStatus}
          usageCount={usageCount}
          photo={photo}
          photoStatus={photoStatus}
          onPhotoFile={(file) => {
            void choosePhoto(file)
          }}
          onRemovePhoto={removePhoto}
          onResetDisplayTab={() => {
            resetSection('display')
            clearPhoto()
            setPhoto(null)
            setPhotoStatus('')
          }}
          inputTest={inputTest}
          pointerTest={pointerTest}
          onClearInputTest={() => {
            setInputTest(INITIAL_INPUT_TEST)
            setPointerTest(INITIAL_POINTER_TEST)
          }}
          caregiverTab={caregiverTab}
          onSelectTab={handleCaregiverTabSelect}
          onTabNavKey={(code) => dispatch.setTabNavKeyCode(code)}
          caregiverIdleProgress={caregiverIdleProgress}
          viewportSize={viewportSize}
          onClose={closeCaregiverMenu}
        />
      </Show>
    </main>
  )
}

/** パンくずの「ホーム」に付ける家アイコン(Issue #113)。文字と同じ色・大きさ。読み上げには含めない */
function HomeIcon() {
  return (
    <svg class="breadcrumb-home" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 11.5 12 4l9 7.5" />
      <path d="M5.5 10v10h13V10" />
      <path d="M10 20v-6h4v6" />
    </svg>
  )
}
