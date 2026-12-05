import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from 'solid-js'
import {
  buildMenu,
  buildScreenBreadcrumb,
  LETTER_ROWS,
  PARENT_SCREEN,
  SCREEN_GUIDANCE,
  SCREEN_TITLES,
  type PainChoice,
  type ScreenId,
  transmissionTone,
  type Tone,
} from './lib/menus'
import { advanceIdleSteps } from './lib/idleLaps'
import { computeBusy, registerAppBusy } from './lib/appBusy'
import { press, resync, startScan, tick, type ScanConfig, type ScanState } from './lib/scan'
import {
  DEBOUNCE_MS_MIN,
  MORSE_WORD_GAP_MARGIN_MS,
  loadSettings,
  resetSettingsSection,
  saveSettings,
  type Settings,
  type SettingsSection,
} from './lib/settings'
import { initToneVisibilityResume, resumeToneAudioContext } from './lib/tone'
import { initWakeLock, type WakeLockStatus } from './lib/wakeLock'
import {
  initOfflineReadyWatch,
  recheckOfflineReady,
  type OfflineReadyStatus,
} from './lib/offlineReady'
import { computeGridLayout } from './lib/gridLayout'
import { applyHeadingFit } from './lib/fitHeading'
import PhraseEditor from './PhraseEditor'
import { DataSection } from './DataSection'
import TileIcon from './TileIcon'
import TilePreview from './TilePreview'
import RangeField from './RangeField'
import ChoiceField from './ChoiceField'
import InstallSection from './InstallSection'
import IdleRing from './IdleRing'
import { lapProgress, timeProgress } from './lib/idleProgress'
import { clearPhoto, fileToPhotoDataUrl, loadPhoto, savePhoto } from './lib/photo'
import {
  APP_RELEASE_DATE,
  AUTHOR_SITE_URL,
  FEEDBACK_BBS_URL,
  FONT_LICENSE_URL,
  USER_GUIDE_URL,
  fetchUsageCount,
} from './lib/appInfo'
import { createSwitchInput } from './lib/switchInput'
import { EMERGENCY_MESSAGE, PHRASE_GROUPS, PHRASE_GROUP_LABELS } from './lib/phrases'
import {
  EMERGENCY_REPEAT_MS,
  HAPTIC_SOUND_MODES,
  HAPTIC_STRENGTHS,
  canVibrate,
  playFeedback,
  type FeedbackEvent,
} from './lib/feedback'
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
import {
  INITIAL_INPUT_TEST,
  isInputTestIgnoredKey,
  recordKeyDown,
  recordKeyUp,
  releaseInputTest,
  INITIAL_POINTER_TEST,
  recordPointerCancel,
  recordPointerDown,
  recordPointerUp,
  releasePointerTest,
} from './lib/inputTest'
import CaregiverInputTestPanel from './CaregiverInputTestPanel'
import {
  EMERGENCY_DETAIL_MAX_LENGTH,
  EMERGENCY_DETAILS_MAX_COUNT,
  clearEmergencyState,
  loadEmergencyState,
  saveEmergencyState,
} from './lib/emergencyState'

/** 案内を短縮形にする画面(globals.css の低い/狭い画面のブレークポイントと同じ) */
const COMPACT_NOTES_QUERY = '(max-height: 500px), (max-width: 480px)'
const DEFAULT_MESSAGE = '選んだ内容がここに大きく出ます。'
/** 本人が緊急を解除したときに伝達欄へ出す文(Issue #108) */
const EMERGENCY_RELEASED_MESSAGE = '緊急を解除しました。'
/**
 * 本人が緊急を解除したときの伝達文。選んだ詳細があれば文に含め、解除した後も緊急の中身が分かるようにする
 * (例「緊急（息ができない・痛い）を解除しました。」)。詳細が無ければ「緊急を解除しました。」
 */
export const emergencyReleasedMessage = (details: readonly string[]) =>
  details.length === 0
    ? EMERGENCY_RELEASED_MESSAGE
    : `緊急（${details.join('・')}）を解除しました。`
/** 帯の解除ボタン(#203): 1 回目の後の文。2 回目は 1 回目から CLEAR_CONFIRM_MIN_MS 以上・CLEAR_CONFIRM_MAX_MS 以内だけ解除する */
const CLEAR_BUTTON_LABEL = '解除'
const CLEAR_BUTTON_ARMED_LABEL = 'もう一度押すと解除します'
export const CLEAR_CONFIRM_MIN_MS = 500
export const CLEAR_CONFIRM_MAX_MS = 5000
/** 緊急の詳細を伝達履歴に積むときの文(読み上げと同じ、緊急の主文(EMERGENCY_MESSAGE)＋詳細) */
const emergencyDetailHistoryText = (label: string) => `${EMERGENCY_MESSAGE}${label}`
/** 語の区切りのスライダーで選べる下限。文字の確定より余白ぶん長い値を、100ms の目盛りへ切り上げる */
const wordGapFloor = (letterGapMs: number) =>
  Math.max(1500, Math.ceil((letterGapMs + MORSE_WORD_GAP_MARGIN_MS) / 100) * 100)
/** 振り返れる伝達の件数の上限(Issue #120)。古いものから捨てる */
const HISTORY_MAX = 50
/** 介助者メニューのカテゴリタブ(Issue #31)。重要なものほど左、関係の近いものは隣(Issue #140)。矢印キーの移動順もこの並び */
const CAREGIVER_TABS = [
  { id: 'status', label: '使用準備' },
  { id: 'scan', label: '選び方' },
  { id: 'feedback', label: '音と振動' },
  { id: 'display', label: '表示' },
  { id: 'phrases', label: 'フレーズ' },
  { id: 'input', label: 'モールス' },
  { id: 'inputtest', label: '入力テスト' },
  { id: 'backup', label: 'データ' },
  { id: 'credits', label: 'クレジット' },
  { id: 'about', label: 'このアプリ' },
] as const
const CAREGIVER_TAB_NAV_KEYS = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
/** タブ移動に使うキーか。Ctrl/Alt/Meta 付きはブラウザ/OS のショートカット(Alt+←=戻る等)なので対象外 */
function isCaregiverTabNavKey(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.altKey || event.metaKey) return false
  return CAREGIVER_TAB_NAV_KEYS.includes(event.key)
}
type CaregiverTabId = (typeof CAREGIVER_TABS)[number]['id']

/**
 * それ自身の操作だけをする要素(パネル・ボタン・矢印・パンくずのリンク等)。ここ以外の場所の押下は、
 * 黄色のパネルを選ぶ(Issue #134)。押せない状態のボタンもボタンなので、ここに含める
 */
// .history-gap は、反対側の矢印が出ている間の「矢印が無い側」の場所(何も描かない)。矢印を続けて押して
// 端に着いた直後の押下で黄色が選ばれないように、押しても何も起きない(Issue #129 と #134)
const OWN_OPERATION_SELECTOR =
  'button, a[href], input, select, textarea, label, summary, [role="button"], [role="tab"], .history-gap'
const ownOperationElement = (target: EventTarget | null): Element | null =>
  target instanceof Element ? target.closest(OWN_OPERATION_SELECTOR) : null

/** 本人画面の指示文の近くに常に出す、パネル以外の押し方の案内(Issue #134) */
const PRESS_ANYWHERE_HINT = 'ボタン以外を押すと、黄色を選びます'
/** モールス画面には黄色のパネルが無く、同じ押し方は符号になる */
const MORSE_PRESS_ANYWHERE_HINT = 'ボタン以外を押すと、符号を入力します'
/** Issue #181: 「どこを押しても黄色を選ぶ」モードでは、パネル上を含めどこを押しても同じ */
const PRESS_ANYWHERE_MODE_HINT = 'どこを押しても、黄色を選びます'
const MORSE_PRESS_ANYWHERE_MODE_HINT = 'どこを押しても、符号を入力します'

/** 介助者メニュー内の操作が途絶えたときに自動で閉じるまでの時間(requirements.md §6) */
const CAREGIVER_MENU_IDLE_TIMEOUT_MS = 60000

const VOICE_LABELS: Record<Settings['voiceMode'], string> = {
  off: '読まない',
  tone: '効果音だけ',
  short: '短く読む',
  full: '全部読む',
}

const VOICE_MODES: Settings['voiceMode'][] = ['off', 'tone', 'short', 'full']

// Issue #5: 画面スリープ防止(Wake Lock)の状態を介助者メニューに表示する文言。
// 'active' 以外は本人の入力が届かなくなる恐れがあるため、端末側の自動ロック解除を促す。
export const WAKE_LOCK_LABELS: Record<WakeLockStatus, string> = {
  active: '画面を消さない設定: できています',
  unsupported:
    '画面を消さない設定: できていません — 端末の設定で、画面が自動で消えないようにしてください。',
  error:
    '画面を消さない設定: できていません — 端末の設定で、画面が自動で消えないようにしてください。',
  released:
    '画面を消さない設定: できていません — 端末の設定で、画面が自動で消えないようにしてください。',
}

// PR #11 レビュー対応(should-1): オフラインで動く準備(Service Worker がこのページを
// 制御しているか)を Wake Lock と同じ扱いで介助者メニューに表示する。
export const OFFLINE_READY_LABELS: Record<OfflineReadyStatus, string> = {
  ready: '通信なしで使える準備: できています',
  'not-ready':
    '通信なしで使える準備: できていません — 通信できる場所で、このページを開き直してください。',
}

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
  legacyVibrate = false,
): SpeechSynthesisUtterance | null {
  window.speechSynthesis?.cancel()
  if (mode === 'off') return null
  if (mode === 'tone') {
    // 効果音だけ(バイブ)。触覚フィードバック(#13)が有効なら、そちらの区別できるパターンを
    // 打ち消さないよう、ここでは振動しない。触覚が OFF のときだけ従来の短い振動を出す
    if (legacyVibrate) navigator.vibrate?.(35)
    return null
  }
  if (!window.speechSynthesis) return null
  const utterance = new SpeechSynthesisUtterance(mode === 'short' ? shortText : text)
  utterance.lang = 'ja-JP'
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

const HAPTIC_STRENGTH_LABELS: Record<Settings['hapticsStrength'], string> = {
  light: '弱',
  standard: '標準',
  strong: '強',
}

const HAPTIC_SOUND_LABELS: Record<Settings['hapticSoundMode'], string> = {
  fallback: '振動の代わりにだけ鳴らす',
  always: 'いつも鳴らす',
  never: '鳴らさない',
}

const FONT_SIZE_LABELS: Record<Settings['fontSize'], string> = {
  standard: '標準',
  large: '大',
  xlarge: '特大',
}

const FONT_SIZES: Settings['fontSize'][] = ['standard', 'large', 'xlarge']

const THEME_LABELS: Record<Settings['theme'], string> = {
  light: '明るい',
  dark: '暗い',
  auto: '端末の設定に合わせる',
}

/** 文字を入力する input の種類。これと textarea だけが「文字を入力する欄」 */
const TEXT_INPUT_TYPES = ['text', 'search', 'url', 'email', 'tel', 'password', 'number']
const SLIDER_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']

/**
 * 介助者メニューの中で、閉じずにその部品の操作として扱う打鍵か(requirements.md §6)。
 * 文字を入力する欄の文字入力・編集のキーと、スライダーの矢印キーだけ。ラジオ・チェックボックスなど
 * ほかの部品にフォーカスが残っていても、本人のスイッチとして扱う(値を変えずに閉じる)
 */
function isFieldEditingKey(event: KeyboardEvent): boolean {
  const el = event.target
  if (el instanceof HTMLTextAreaElement) return isTextEditingKey(event)
  if (!(el instanceof HTMLInputElement)) return false
  if (el.type === 'range') return SLIDER_KEYS.includes(event.key)
  return TEXT_INPUT_TYPES.includes(el.type) && isTextEditingKey(event)
}

/** 入力欄で文字を打つ・編集するキーか。Enter・Space(変換中以外)・Tab・メディア/音量キー等は含めない */
function isTextEditingKey(event: KeyboardEvent): boolean {
  if (event.isComposing || event.key === 'Process') return true
  if (event.key.length === 1) return event.key !== ' '
  return [
    'Backspace',
    'Delete',
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
    'Home',
    'End',
  ].includes(event.key)
}

const LETTER_SCREENS: ScreenId[] = ['letters', 'lettersRow']

const ACTIVATE_ON_LABELS: Record<Settings['activateOn'], string> = {
  press: '押した瞬間',
  release: '離した瞬間',
}

const ACTIVATE_ONS: Settings['activateOn'][] = ['press', 'release']

const PRESS_MODE_LABELS: Record<Settings['pressMode'], string> = {
  tile: '押した場所のパネルを選ぶ',
  anywhere: 'どこを押しても黄色を選ぶ',
}

const PRESS_MODES: Settings['pressMode'][] = ['tile', 'anywhere']

const THEMES: Settings['theme'][] = ['light', 'dark', 'auto']

// PR#16 Opus レビュー nit: <meta name="theme-color"> をテーマに追従させる。
// 正本は globals.css の --message-bg(通常時)。実行時に computed style から読み、
// 読めなかったときだけこの表に落ちる(値を目視で揃える運用はしない)
const THEME_COLOR: Record<'light' | 'dark', string> = {
  light: '#0f5132',
  dark: '#0a2318',
}

/**
 * 伝達履歴の1件。tone はその内容が持つ色で、過去を表示するときの背景色になる(Issue #135)。
 * emergency は緊急の呼び出し・詳細の記録(緊急中は帯に同じ中身が出ている)
 */
type HistoryEntry = { text: string; tone: Tone; emergency: boolean }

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
    if (meta) meta.setAttribute('content', token || THEME_COLOR[resolvedTheme()])
  })
  const scanConfig = createMemo<ScanConfig>(() => ({
    intervalMs: settings().intervalMs,
    // 倍率が 4/3 などのとき浮動小数の端数(2000.0000000000002)でタイマーが1拍ずれないよう、ms に丸める
    headHoldMs: Math.round(settings().intervalMs * settings().headHoldMultiplier),
    debounceMs: settings().debounceMs,
  }))

  const [screen, setScreen] = createSignal<ScreenId>('home')
  // 再読み込み・再起動後も、介助者が解除するまで緊急状態を復元する(requirements.md §4.3)
  const restoredEmergency = loadEmergencyState()
  const [emergencyActive, setEmergencyActive] = createSignal(restoredEmergency !== null)
  // 緊急の詳細（苦しい/痛い等）は積み上げ式。緊急の再選択では消さない(S1)
  const [emergencyDetails, setEmergencyDetails] = createSignal<string[]>(
    restoredEmergency?.details ?? [],
  )
  // 緊急状態は message へ入れず、専用の emergency-status に表示する。
  // 緊急中の後続伝達だけは、通常の選択結果と同じ message 領域へ明示的に分離して出す。
  const [message, setMessage] = createSignal(restoredEmergency?.sub ?? DEFAULT_MESSAGE)
  const [messageTone, setMessageTone] = createSignal<Tone>(restoredEmergency?.subTone ?? 'neutral')

  // Issue #120: 伝達の履歴(介助者が左右の矢印で振り返る)。端末のメモリ内だけに持ち、保存しない。
  // historyBack は「何件前を表示しているか」(0 = 最新)。新しい伝達・緊急で必ず 0 に戻し、
  // 過去の表示が本人の新しい伝達を隠さないようにする
  // emergency: 緊急の呼び出し・詳細の記録(緊急中は帯に同じ中身が出ている)。伝達欄の「最新」にはならない
  const [history, setHistory] = createSignal<HistoryEntry[]>(
    restoredEmergency?.sub
      ? [
          {
            text: restoredEmergency.sub,
            tone: restoredEmergency.subTone ?? 'neutral',
            emergency: false,
          },
        ]
      : [],
  )
  const [historyBack, setHistoryBack] = createSignal(0)
  // Issue #123: 「もう一度」。直前の伝達の振動パターン(はい/いいえ等)を覚えておき、同じものを出し直す
  let lastMessageEvent: FeedbackEvent = 'message'
  // もう一度伝えた回数。伝達欄(緊急の再伝達なら緊急の帯)を点滅させ、音声が無くても周囲に分かるようにする
  const [repeatPulse, setRepeatPulse] = createSignal(0)
  const [repeatedMessage, setRepeatedMessage] = createSignal(false)
  const [repeatedEmergency, setRepeatedEmergency] = createSignal(false)
  // 「もう一度」の対象が、直前の伝達ではなく緊急(帯)か。raiseEmergency が詳細を足したときに立て、
  // 新しい通常の伝達・緊急の解除で下ろす(古い普通の伝達を伝え直さないため。#203)
  let repeatTargetsEmergency = false
  const clearRepeatMarks = () => {
    setRepeatedMessage(false)
    setRepeatedEmergency(false)
  }
  const pushHistory = (text: string, tone: Tone, emergency = false) => {
    setHistory((items) => [...items, { text, tone, emergency }].slice(-HISTORY_MAX))
    setHistoryBack(0)
  }
  // 最新の表示(message)に当たる履歴の位置。緊急の開始・解除で最新が空のときは -1。
  // 最新は緊急の記録ではない最後の伝達(緊急中は、直前の伝達の後に詳細の記録が続くことがある)
  const liveIndex = createMemo(() =>
    message() === DEFAULT_MESSAGE ? -1 : history().findLastIndex((entry) => !entry.emergency),
  )
  /** いまの最新を除いた、振り返れる伝達(古い順) */
  const olderEntries = createMemo(() => history().filter((_, index) => index !== liveIndex()))
  /** いまの最新より前にある伝達の件数(= 戻れる最大の件数) */
  const olderCount = createMemo(() => olderEntries().length)
  const pastEntry = createMemo(() => {
    const back = historyBack()
    if (back <= 0) return null
    const items = olderEntries()
    return items[items.length - back] ?? null
  })
  const displayedMessage = createMemo(() => pastEntry()?.text ?? message())
  /** 伝達欄の背景色は、表示中の内容が持つ色で決める(Issue #135)。何も出していないときは通常の色 */
  const displayedTone = createMemo<Tone>(() => {
    const past = pastEntry()
    if (past) return past.tone
    return message() === DEFAULT_MESSAGE ? 'neutral' : messageTone()
  })
  createEffect(() => {
    document.documentElement.dataset.messageTone = displayedTone()
  })
  /** 「もう一度」で伝え直せるものがあるか(直前の伝達、または緊急の呼び出し) */
  const canRepeat = () => message() !== DEFAULT_MESSAGE || emergencyActive()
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
    setHistoryBack((back) => Math.min(olderCount(), Math.max(0, back + delta)))
  }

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
    restoredEmergency?.sub
      ? { text: restoredEmergency.sub, tone: restoredEmergency.subTone ?? 'neutral' }
      : null,
  )
  // 下位画面での無入力ステップ数(カーソルが進んだ項目数。Issue #76)。画面遷移・本人の入力・押下中で 0 に戻す
  let idleSteps = 0
  // 右下の円(Issue #139)が読む、最後に数え直した時刻
  let idleResetAt = Date.now()
  const resetIdleSteps = () => {
    idleSteps = 0
    idleResetAt = Date.now()
  }
  // 押している最中の入力元(キー・ポインター)。押している間は無入力として数えない(Issue #76)。
  // ポインターは終わりの通知を取りこぼしても、次の pointerdown で contacts と一緒に古いものを捨てる(Issue #169)。
  // キーは keyup の取りこぼしを時間で捨てない(同じキーの再押下・blur で解ける。長押し中の捨てを避ける)
  const heldInputs = new Set<string>()

  const [caregiverMenuOpen, setCaregiverMenuOpen] = createSignal(false)
  const [caregiverTab, setCaregiverTab] = createSignal<CaregiverTabId>('status')
  // Issue #7: 入力テスト(診断)。受けたキーを記録するだけで、スキャン・選択は実行しない
  const [inputTest, setInputTest] = createSignal(INITIAL_INPUT_TEST)
  const [pointerTest, setPointerTest] = createSignal(INITIAL_POINTER_TEST)
  // 他のタブから矢印キーで入力テストへ移ったとき、その押下(の keyup)は記録しない。移動のためのキーなので
  let tabNavKeyCode: string | null = null
  const [letterText, setLetterText] = createSignal('')
  // 痛みの強さの画面で使う、直前に選んだ痛い場所(Issue #12)
  const [painChoice, setPainChoice] = createSignal<PainChoice | undefined>(undefined)
  // 文字盤の文字段階で表示している行(LETTER_ROWS の添字)
  const [letterRow, setLetterRow] = createSignal(0)
  // Issue #5: 画面スリープ防止の状態。介助者メニューに表示する
  const [wakeLockStatus, setWakeLockStatus] = createSignal<WakeLockStatus>('unsupported')
  // Issue #5 / PR#11 should-1: オフラインで動く準備(SWがこのページを制御しているか)
  const [offlineReadyStatus, setOfflineReadyStatus] = createSignal<OfflineReadyStatus>('not-ready')

  // 表示中メニューはここでしか作らない。スキャン状態・レンダリングの双方が
  // 必ずこの同じ配列を参照することで、カーソルと項目のずれを防ぐ。
  const currentMenu = createMemo(() =>
    buildMenu(screen(), {
      emergencyDetails: emergencyDetails(),
      letterRow: letterRow(),
      phrases: settings().phrases,
      morseEnabled: settings().morseEnabled,
      pain: painChoice(),
    }),
  )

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
      return `${painChoice()?.label}の痛みの強さを選んでください。`
    }
    return SCREEN_GUIDANCE[screen()]
  })
  const screenBreadcrumb = createMemo(() =>
    buildScreenBreadcrumb(screen(), {
      painLabel: painChoice()?.label,
      painFrom: painChoice()?.from,
      letterRowLabel: LETTER_ROWS[letterRow()]?.name,
    }),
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

  // 入力途中の文字列は折り返して大きく出し、長くなっても直近の入力(末尾)が見えるようにする
  let letterOutputEl: HTMLOutputElement | undefined
  createEffect(() => {
    letterText()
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
    utterance.lang = 'ja-JP'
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

  const announce = (text: string, shortText = text) => {
    const utterance = speak(settings().voiceMode, text, shortText, !settings().hapticsEnabled)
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

  // Issue #13: 本人への触覚フィードバック。パターンは lib/feedback.ts に集約している
  // 本人の入力へのフィードバックを最後に出した時刻。緊急中の周期の振動が、直後に重なって
  // はい/いいえなどの振動を打ち消さないよう、周期の振動はこの直後には出さない
  let lastFeedbackAt = 0
  const feedback = (event: FeedbackEvent) => {
    if (event !== 'emergencyActive') lastFeedbackAt = Date.now()
    playFeedback(event, {
      enabled: settings().hapticsEnabled,
      strength: settings().hapticsStrength,
      sound: settings().hapticSoundMode,
    })
  }

  const showMessage = (text: string, tone: Tone = 'neutral', event?: FeedbackEvent) => {
    setMessage(text)
    setMessageTone(tone)
    feedback(event ?? (tone === 'urgent' ? 'urgentMessage' : 'message'))
    announce(text)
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
        runAction({ id: 'emergency', label: '緊急', action: { type: 'emergency' } })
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
          letterText: letterText(),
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

  const goTo = (next: ScreenId) => {
    if (next === 'morse') morseInput.start(morseText())
    else morseInput.stop()
    resetIdleSteps()
    setScreen(next)
    setScanState((previous) => startScan(Date.now(), scanConfig(), previous.lastPressAt))
    // S4: 聴覚スキャンON時、遷移直後の先頭項目(通常下位画面では戻る)も読む。
    // 伝達の発話中なら、その読み上げは保留され伝達の終了後に読まれる(Issue #101)
    if (settings().auditoryScan) {
      const first = buildMenu(next, {
        emergencyDetails: emergencyDetails(),
        letterRow: letterRow(),
        phrases: settings().phrases,
        morseEnabled: settings().morseEnabled,
        pain: painChoice(),
      })[0]
      if (first) announceScanItem(first.label)
    }
  }

  // 通常の伝達完了。緊急状態は専用領域に残したまま、後続伝達を別の結果領域へ出す。
  const completeTransmission = (text: string, tone: Tone = 'neutral', event?: FeedbackEvent) => {
    pushHistory(text, tone)
    clearRepeatMarks()
    repeatTargetsEmergency = false
    lastMessageEvent = event ?? (tone === 'urgent' ? 'urgentMessage' : 'message')
    if (emergencyActive()) {
      setEmergencySub({ text, tone })
      setMessage(text)
      setMessageTone(tone)
      feedback(event ?? 'message')
      announce(text)
      goTo('home')
      return
    }
    showMessage(text, tone, event)
    goTo('home')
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
  let photoInputEl: HTMLInputElement | undefined
  const choosePhoto = async (file: File | undefined) => {
    if (!file) return
    try {
      const dataUrl = await fileToPhotoDataUrl(file)
      if (!savePhoto(dataUrl)) {
        setPhotoStatus('保存できませんでした。もっと小さい画像を選んでください。')
        return
      }
      setPhoto(dataUrl)
      setPhotoStatus('画像を設定しました。')
    } catch {
      setPhotoStatus('この画像は読み込めませんでした。別の画像を選んでください。')
    }
  }
  const removePhoto = () => {
    clearPhoto()
    setPhoto(null)
    setPhotoStatus('画像を消しました。')
  }

  // Issue #117: 開いているタブの設定だけを初期値に戻す。ほかのタブの設定・緊急状態・スキャンには触れない
  const resetSection = (section: SettingsSection) => {
    const next = resetSettingsSection(settings(), section)
    saveSettings(next)
    setSettings(next)
  }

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
    repeatTargetsEmergency = false
    setEmergencyActive(false)
    setEmergencyDetails([])
    setEmergencySub(null)
    feedback('cleared')
    clearRepeatMarks()
    setHistoryBack(0)
    setMessage(DEFAULT_MESSAGE)
    setMessageTone('neutral')
  }

  const closeCaregiverMenu = () => {
    tabNavKeyCode = null
    setCaregiverMenuOpen(false)
    clearCaregiverIdleTimer()
    goTo('home')
  }

  /**
   * 緊急の入口(#203)。ホームの緊急・緊急の詳細・SOS・赤い定型文・赤い痛みの強さが、全部ここを通る。
   * detail が無いとき(ホームの緊急・SOS)は緊急の詳細の画面へ、あるとき(詳細・赤い定型文)はホームへ移る
   * (何が起きたかはもう伝わっているので、ホームなら 0 秒で緊急・2.0 秒でもう一度に届く)
   */
  const raiseEmergency = (rawDetail?: string) => {
    const detail = rawDetail?.slice(0, EMERGENCY_DETAIL_MAX_LENGTH)
    // S1: 緊急の再選択は詳細を消さない。緊急主文は専用領域に立てる
    const alreadyActive = emergencyActive()
    // 新しい緊急の振動は、周期の振動の起点(緊急が有効になった時点で始まる 3 秒の間隔)より先に出す。
    // 後に出すと最初の周期の振動が、直前の本人の振動を打ち消さない規則で飛ばされ、次が 6 秒後になる
    if (!alreadyActive) feedback('emergency')
    setEmergencyActive(true)
    setHistoryBack(0)
    clearRepeatMarks()
    if (!alreadyActive) {
      // 緊急の呼び出しを伝達履歴に積む。本人が後で解除しても、後から来た介助者が矢印で振り返れる
      pushHistory(EMERGENCY_MESSAGE, 'urgent', true)
      setEmergencyDetails([])
      setEmergencySub(null)
      setMessage(DEFAULT_MESSAGE)
      setMessageTone('neutral')
      // 詳細つきで立つときは、主文と詳細を 1 つの文で読む(2 回に分けると後の読み上げが前を切る)
      announce(detail === undefined ? EMERGENCY_MESSAGE : `${EMERGENCY_MESSAGE}${detail}`, EMERGENCY_MESSAGE)
    } else if (detail === undefined) {
      feedback('emergency')
    } else {
      feedback('urgentMessage')
      announce(`${EMERGENCY_MESSAGE}${detail}`, detail)
    }
    if (detail === undefined) {
      goTo('urgentDetail')
      return
    }
    // S1: 見出しは変えず、詳細を積み上げ式(重複なし)で見出し下に表示する。同じ言葉は二重に積まない
    if (
      !emergencyDetails().includes(detail) &&
      emergencyDetails().length < EMERGENCY_DETAILS_MAX_COUNT
    ) {
      setEmergencyDetails((details) => [...details, detail])
      // 詳細も伝達履歴に積む(解除の後でも、何が起きたかを介助者が振り返れる)
      pushHistory(emergencyDetailHistoryText(detail), 'urgent', true)
    }
    // 「もう一度」は帯(緊急＋詳細)を伝え直す。詳細が既出・上限で積まれなかったときも、緊急の伝え直しになる(仕様)
    repeatTargetsEmergency = true
    goTo('home')
  }

  const runAction = (item: ReturnType<typeof currentMenu>[number]) => {
    const action = item.action
    switch (action.type) {
      case 'emergency': {
        raiseEmergency()
        return
      }
      case 'emergencyDetail': {
        raiseEmergency(action.label)
        return
      }
      case 'emergencyRelease': {
        // Issue #108: 本人による緊急の解除。緊急 → 緊急を解除 → 解除する の明示操作でだけ届く。
        // 緊急の帯・保存状態・周期の振動を介助者の解除と同じ処理(clearEmergency)で止め、解除したことを
        // 伝達欄と読み上げで本人と周囲に知らせる(緊急に戻すには緊急を選び直す)
        if (!emergencyActive()) {
          goTo('home')
          return
        }
        // 解除の文に選んだ詳細を含める(帯が消えても、何の緊急だったかが伝達欄と履歴に残る)
        const releasedMessage = emergencyReleasedMessage(emergencyDetails())
        clearEmergency()
        pushHistory(releasedMessage, 'neutral')
        lastMessageEvent = 'message'
        setMessage(releasedMessage)
        announce(releasedMessage)
        goTo('home')
        return
      }
      case 'repeat': {
        // Issue #123: 直前の伝達をもう一度伝える。新しい伝達ではないので、履歴は変えない。
        // 伝達が無く緊急中なら、緊急の呼び出しをもう一度伝える。どちらも無ければ何も伝えない
        setHistoryBack(0)
        if (message() !== DEFAULT_MESSAGE && !(emergencyActive() && repeatTargetsEmergency)) {
          feedback(lastMessageEvent)
          announce(message())
          setRepeatedMessage(true)
          setRepeatedEmergency(false)
          setRepeatPulse((n) => n + 1)
        } else if (emergencyActive()) {
          const details = emergencyDetails()
          feedback('emergency')
          announce(`${EMERGENCY_MESSAGE}${details.join('、')}`, EMERGENCY_MESSAGE)
          setRepeatedEmergency(true)
          setRepeatPulse((n) => n + 1)
        }
        goTo('home')
        return
      }
      case 'back': {
        const current = screen()
        // 痛みの強さは、場所を選んだ画面へ戻る(胸なら痛い場所、細かい部位ならまとまりの画面。
        // #203 段階 5)。選んだ画面が分からないときは静的な親へ戻る
        const painFrom = current === 'painIntensity' ? painChoice()?.from : undefined
        const parent = current === 'home' ? 'home' : (painFrom ?? PARENT_SCREEN[current])
        goTo(parent)
        return
      }
      case 'navigate': {
        goTo(action.screen)
        return
      }
      case 'message': {
        // 赤い定型文(tone: 'urgent')は、押すと緊急に合流する(#203)。伝達欄は変えない
        if (action.tone === 'urgent') {
          raiseEmergency(action.detail ?? item.label)
          return
        }
        // はい・いいえは、本人が他人の反応なしに区別できる専用の振動パターンで返す
        const event: FeedbackEvent = item.id === 'yes' ? 'yes' : item.id === 'no' ? 'no' : 'message'
        completeTransmission(action.text, transmissionTone(action), event)
        return
      }
      case 'painLocation': {
        // 痛い場所を選んだら、強さ(場所だけ/少し/かなり/とても)を選ぶ画面へ。
        // 強さの画面の「戻る」で戻れるよう、いまの画面(選んだ画面)を一緒に覚える(#203 段階 5)
        setPainChoice({ label: action.label, text: action.text, tone: action.tone, from: screen() })
        goTo('painIntensity')
        return
      }
      case 'letterRow': {
        setLetterRow(action.row)
        goTo('lettersRow')
        return
      }
      case 'letterAppend': {
        setLetterText((text) => text + action.char)
        announce(action.char, action.char)
        // 1字入れたら行段階へ戻る(次の文字も 行 → 文字 の2段階で選ぶ)
        goTo('letters')
        return
      }
      case 'letterBackspace': {
        setLetterText((text) => text.slice(0, -1))
        return
      }
      case 'letterCommit': {
        const text = letterText().trim()
        setLetterText('')
        if (!text) {
          goTo('letters')
          return
        }
        completeTransmission(text, 'neutral')
        return
      }
    }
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
    const resynced = resync(scanState(), itemCount)
    const result = press(resynced, itemCount, now, scanConfig(), target?.index)
    setScanState(result.state)
    if (result.activatedIndex === null) return
    // 入力が受理されたことを、まず軽い振動で返す。この後の伝達・緊急のパターンが置き換える。
    // 押せない(伝えるものが無い)「もう一度」では振動させない(受け付けたと誤解させない)
    const activated = currentMenu()[result.activatedIndex]
    if (!(activated?.action.type === 'repeat' && !canRepeat())) feedback('accepted')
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
      const index = resync(scanState(), currentMenu().length).index
      return { index, screen: screen(), itemId: currentMenu()[index]?.id }
    },
    onActivate: (target) => handleSwitchOn(Date.now(), target),
    onProgress: setHoldProgress,
  })

  // 緊急の呼び出し中は、一定周期で振動を繰り返し、まだ続いていることを本人が知れるようにする
  createEffect(() => {
    if (!emergencyActive()) return
    const id = window.setInterval(() => {
      if (Date.now() - lastFeedbackAt < EMERGENCY_REPEAT_MS) return // 本人の直前の振動を打ち消さない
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
        const previous = resync(scanState(), items.length)
        const next = tick(previous, items.length, now, scanConfig())
        if (next !== scanState()) {
          setScanState(next)
        }
        if (next.index !== previous.index) {
          // 下位画面で入力がないまま規定の周回数を回ったらホームへ戻す(ホーム・モールスは数えない)
          if (screen() !== 'home') {
            // 押している間は数えない(離して決定・押下時間の下限で押したままの操作を、復帰で捨てない)
            const lap =
              heldInputs.size > 0
                ? { steps: 0, returnHome: false }
                : advanceIdleSteps(idleSteps, items.length)
            idleSteps = lap.steps
            if (lap.returnHome) {
              // goTo が先頭項目(ホームの緊急)の読み上げまで行う。古い画面の項目は読まない
              goTo('home')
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

  // 本人の入力は2経路。①パネルの直接タップ/クリック(押したパネルを実行。onTilePointerDown)
  // ②黄色のパネル(現在のスキャン対象)を実行する「オン」。任意キーと、
  // パネル・ボタン・リンク以外の場所の押下(Issue #134)がこれに当たる。介助者メニュー表示中は働かない。
  // pointerdown を見たポインターの記録(ポインター単位)。続く click は同じ操作の一部なのでパネルは実行しない。
  // pointerdown を伴わない click だけを支援技術の合成として実行する。背景・オーバーレイ・介助者
  // メニューの押下も記録し、メニューを閉じた押下の click が下のパネルへ届いても実行されないようにする。
  // control: 押し始めた、それ自身の操作を持つ要素(背景なら null)。タッチでは、押した瞬間に画面が変わると、
  // 同じタップの click が指の下に現れた別のボタンへ届く(Issue #112: 開いた直後の「閉じる」)。
  // そのため click は押し始めた要素にだけ届け、別のボタンへは届けない(1回の押下で操作は1つ)
  // downAt: pointerdown の時刻 / upAt: pointerup の時刻(押下中は null) / x, y: 押した位置、離した後は離した位置
  type PointerRecord = {
    downAt: number
    upAt: number | null
    control: Element | null
    x: number
    y: number
  }
  const pointerSeen = new Map<number, PointerRecord>()
  // いま画面に触れているポインター(指・ペン・押したままのマウス)。手のひらや 2 本の指が同時に触れても、
  // 背景の分で操作が重ならないようにする(はい → 緊急 のように続けて選ばれると危ない)。
  // selectsByBackground: 背景の押下として受け付けたもの
  const contacts = new Map<number, { type: string; downAt: number; selectsByBackground: boolean }>()
  const POINTER_CLICK_WINDOW_MS = 1000 // pointerup 後、click を待つ上限(取りこぼし記録の破棄)
  const POINTER_STALE_MS = 10000 // pointerup/pointercancel が届かなかった記録の破棄(保険)
  // click の pointerId が pointerdown と違う環境で、同じタップの click とみなす範囲(離してからの時間と距離)
  const SAME_TAP_CLICK_MS = 700
  const SAME_TAP_CLICK_DISTANCE_PX = 25
  // 直近の click(capture で判定)が pointerdown に裏付けられていたか。タイルの click が読む
  let clickBackedByPointer = false
  // PointerEvent はスプレッドできない(getter)ので、記録に要るフィールドだけを取り出す
  const pointerFields = (event: PointerEvent) => ({
    pointerId: event.pointerId,
    button: event.button,
    pointerType: event.pointerType,
  })
  onMount(() => {
    const onPointerDownCapture = (event: PointerEvent) => {
      const now = Date.now()
      // 帯のボタン以外の本人の入力(背景・パネル)は、解除の 1 回目を「解除」へ戻す
      if (!(event.target instanceof Element && event.target.closest('.emergency-clear'))) {
        disarmClear()
      }
      const control = ownOperationElement(event.target)
      pointerSeen.set(event.pointerId, {
        downAt: now,
        upAt: null,
        control,
        x: event.clientX,
        y: event.clientY,
      })
      // 離した通知を取りこぼした接触が残ると、背景の押下が効かなくなる。同じ種類の最初の接触(isPrimary)が
      // 始まったら、その種類の古い接触はもう無い。時間でも捨てる
      for (const [id, contact] of contacts) {
        const gone = event.isPrimary && contact.type === event.pointerType
        if (id === event.pointerId || gone || now - contact.downAt > POINTER_STALE_MS) {
          contacts.delete(id)
          // 押している最中の扱い(下位画面の無入力3周の数えを止める)も同じ接触の分なので一緒に捨てる(Issue #169)。
          // 捨てるのは新しい pointerdown が来たときだけ。押している最中に時間で勝手に捨てない
          heldInputs.delete(`pointer:${id}`)
        }
      }
      contacts.set(event.pointerId, {
        type: event.pointerType,
        downAt: now,
        // Issue #181: マウス・ペンのボタンは区別しない(どのボタンでもオン)。「どこを押しても黄色を選ぶ」モードでは、
        // パネル(押し始めの要素が .tile)も背景と同じ扱いにする。操作ボタン・パンくず等は従来どおりそれ自身の操作
        selectsByBackground:
          (control === null || (settings().pressMode === 'anywhere' && control.matches('.tile'))) &&
          contacts.size === 0,
      })
      heldInputs.add(`pointer:${event.pointerId}`)
      resetIdleSteps()
    }
    const onClickCapture = (event: MouseEvent) => {
      const now = Date.now()
      const pointerId = (event as PointerEvent).pointerId
      // 判定: click の pointerId が数値なら、その記録があれば同じ操作の click(消費)、無ければ
      // pointerdown を伴わない合成 click(実行)。pointerId が無い(undefined)環境だけは、
      // 記録済みの押下を先頭から1つ消費する。TalkBack / Switch Access が合成する click の
      // pointerId が実際にどうなるかは未確認で、実機確認事項(Issue #38)。
      // 一致する記録は、期限切れの判定より先に探して消費する(メインスレッドが1秒以上止まっても、
      // その押下の click を合成扱いして二重実行しないため)
      let consumed = typeof pointerId === 'number' ? pointerSeen.get(pointerId) : undefined
      if (typeof pointerId === 'number') pointerSeen.delete(pointerId)
      // click の pointerId が pointerdown と違う環境への備え: 位置を持つ実際の押下の click(detail が 1 以上。
      // キー操作・プログラムの click は 0)が、離したばかりの押下と同じ位置なら、その押下の続きとみなす
      if (!consumed && typeof pointerId === 'number' && event.detail > 0) {
        let match: [number, PointerRecord] | undefined
        for (const entry of pointerSeen) {
          const rec = entry[1]
          if (rec.upAt === null || now - rec.upAt > SAME_TAP_CLICK_MS) continue
          const distance = Math.hypot(event.clientX - rec.x, event.clientY - rec.y)
          if (distance > SAME_TAP_CLICK_DISTANCE_PX) continue
          if (!match || rec.upAt >= (match[1].upAt as number)) match = entry
        }
        if (match) {
          pointerSeen.delete(match[0])
          consumed = match[1]
        }
      }
      // 期限切れの記録は、消費した記録以外だけを対象に破棄する
      for (const [id, rec] of pointerSeen) {
        const expired =
          rec.upAt !== null
            ? now - rec.upAt > POINTER_CLICK_WINDOW_MS
            : now - rec.downAt > POINTER_STALE_MS
        if (expired) pointerSeen.delete(id)
      }
      if (consumed === undefined && typeof pointerId !== 'number') {
        // click は離した直後に届くので、いちばん新しく離した押下のもの。それより前に離した記録は、
        // click が出なかった押下(iOS は押せない場所のタップに click を出さないことがある)なので、
        // 次の click を誤って止めないように捨てる。離した記録が無ければ、先頭の記録を使う
        const released = [...pointerSeen]
          .filter(([, rec]) => rec.upAt !== null)
          .sort((a, b) => (a[1].upAt as number) - (b[1].upAt as number))
        const latest = released.at(-1)
        const picked = latest ?? [...pointerSeen][0]
        if (picked) {
          consumed = picked[1]
          pointerSeen.delete(picked[0])
          for (const [id] of released) pointerSeen.delete(id)
        }
      }
      clickBackedByPointer = consumed !== undefined
      // pointerId の無い click は記録を推定で消費しているので、まだ押している記録は元の押下とみなさない
      // (click は離した後に届く)
      if (!consumed || (typeof pointerId !== 'number' && consumed.upAt === null)) return
      const clicked = ownOperationElement(event.target)
      if (clicked && clicked !== consumed.control) {
        event.stopPropagation()
        event.preventDefault()
        // タッチでは、同じタップの mousedown で指の下のボタンへフォーカスが移ることがある。残すと、
        // 次のキー(本人のスイッチ)の Enter / Space がそのボタンを押してしまうので外す
        if (clicked instanceof HTMLElement && document.activeElement === clicked) clicked.blur()
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      // M2: タッチでは pointerdown にユーザーアクティベーションが伴わないことがあるため、
      // 介助者ボタン除外より前に resume を試みる(効果音を取りこぼさないため)
      resumeToneAudioContext()
      const target = event.target as HTMLElement | null

      // 通常タップで開く介助者ボタン自身の pointerdown は、ボタンのハンドラだけで
      // 処理する。メニューを開いた直後にウィンドウ側が「パネル外タップ」として
      // 閉じないよう、介助者メニュー表示中かどうかより先に除外する。
      if (target?.closest('.caregiver-button')) return

      if (caregiverMenuOpen()) {
        // Issue #180: 入力テスト表示中は、ポインターの押下を記録するだけ。パネル外の押下でもメニューを閉じない
        // (無線マウスのどのボタンが届くかを診断する。タブ・ボタンの操作は、それぞれの click が従来どおり行う)
        if (caregiverTab() === 'inputtest') {
          setPointerTest((s) => recordPointerDown(s, pointerFields(event), performance.now()))
          if (target?.closest('.caregiver-panel')) resetCaregiverIdleTimer()
          return
        }
        // M3(b): パネル内のタップは通常の介助者操作。パネル外(オーバーレイ背景)へのタップは
        // メニューを閉じてスキャンをホーム先頭から再開する。この押下自体では項目を実行しない。
        // 全画面パネル化(#68)後は実ブラウザでパネル外が存在せず到達しない。合成イベント/支援技術への防御として残す
        if (target?.closest('.caregiver-panel')) {
          resetCaregiverIdleTimer()
          return
        }
        closeCaregiverMenu()
        return
      }

      // パネル・ボタン・リンクはそれ自身の操作だけをする(パネルは onTilePointerDown が処理する)。
      // それ以外の場所の押下は、キーと同じ「オン」: 押し始めに黄色だったパネルを実行する(モールス画面では
      // 符号になる)。マウス・ペンのボタンは区別しない(Issue #181)。判定は capture で取った押し始めの要素を使う
      // (パネルの押下で画面が切り替わると、ここへ来た時点で target は DOM から外れている)
      // 別の指などが触れたままの背景の押下は、記録だけして何もしない(1回の接触で操作を重ねない)
      if (!contacts.get(event.pointerId)?.selectsByBackground) return
      input.down(`pointer:${event.pointerId}`)
    }

    const onPointerUp = (event: PointerEvent) => {
      // 「介助者用」ボタンは、メニュー表示中は全画面のメニューに覆われて押せない(pointerdown を記録しない)ので、
      // その離しも記録しない(離しだけの記録にならないように)
      if (
        caregiverMenuOpen() &&
        caregiverTab() === 'inputtest' &&
        !(event.target as Element | null)?.closest?.('.caregiver-button')
      ) {
        setPointerTest((s) => recordPointerUp(s, pointerFields(event), performance.now()))
      }
      const rec = pointerSeen.get(event.pointerId)
      if (rec) {
        rec.upAt = Date.now()
        rec.x = event.clientX
        rec.y = event.clientY
      }
      contacts.delete(event.pointerId)
      heldInputs.delete(`pointer:${event.pointerId}`)
      resetIdleSteps() // 離した時点から数え直す
      input.up(`pointer:${event.pointerId}`)
    }
    // 取り消された押下は決定しない(離して決定でも実行しない)。他の入力元の押下は残す
    const onPointerCancel = (event: PointerEvent) => {
      if (caregiverMenuOpen() && caregiverTab() === 'inputtest') {
        setPointerTest((s) => recordPointerCancel(s, pointerFields(event)))
      }
      pointerSeen.delete(event.pointerId) // 他のポインターの記録は残す
      contacts.delete(event.pointerId)
      heldInputs.delete(`pointer:${event.pointerId}`)
      resetIdleSteps()
      input.cancel(`pointer:${event.pointerId}`)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      disarmClear() // 本人のスイッチ入力(キー)は解除の 1 回目を「解除」へ戻す
      resetIdleSteps() // キーは(連打無視・長押しの繰り返しも)本人の入力
      heldInputs.add(`key:${event.code || event.key}`)
      if (!event.repeat) resumeToneAudioContext()

      // メニュー表示中の判定は、押しっぱなしのリピートも通す。リピートを素通しにすると、ブラウザの
      // 既定の動作(ラジオの値の移動・フォーカスしたボタンの実行)が本人のスイッチで起き、
      // 2 回押しの確認も通ってしまう(requirements.md §6)
      if (caregiverMenuOpen()) {
        // Issue #8: 文字を入力する欄での「文字を打つキー」と、スライダーの矢印キーでは閉じない。欄に
        // フォーカスが残ったまま本人がスイッチ(Enter・音量キー・Space 等)を押しても、従来どおり閉じて
        // 本人が取り残されないよう、その部品の操作に使うキーだけを例外にする。無操作 60 秒の
        // 自動クローズ(§6)は打鍵では延ばさない(入力欄のタップ・フォーカスで延びる)
        const target = event.target as HTMLElement | null
        if (target?.closest?.('.caregiver-panel') && isFieldEditingKey(event)) return
        // Issue #31: カテゴリタブにフォーカスがあるときの左右/Home/End だけは、タブ移動(ARIA tablist)に使う。
        // Enter/Space など他のキーは従来どおり本人のスイッチ入力として扱い、閉じてスキャンへ戻す
        const onTab = (event.target as HTMLElement | null)?.closest?.('.caregiver-tab')
        // 無操作 60 秒タイマーは延ばさない(タブにフォーカスが残ったまま本人が矢印/Home/End の
        // スイッチを押し続けても、メニューが永久に開いたまま取り残されないようにする)
        // Issue #7: 入力テスト表示中は、キーを記録するだけ。閉じない・スキャンも選択もしない。
        // ←/→/Home/End もタブ移動に使わず他のキーと同様に記録する(ページめくり型リモコンは矢印を送る機種が多い)。
        // タブの切り替えはタップ/クリックで行う
        if (caregiverTab() === 'inputtest') {
          // タブ移動(onCaregiverTabKeyDown)で今この押下により入力テストへ着いたときは、その押下は記録しない
          if (event.defaultPrevented && onTab && isCaregiverTabNavKey(event)) return
          // 同じキーを押し続けた OS リピートも記録しない(最初の押下を skip したのに、リピートだけ
          // 記録すると keyup が skip されて「押している間」で固定される)
          // リピートだけを無視する(新規押下は、stale な tabNavKeyCode が残っていても記録する)
          if (event.repeat && tabNavKeyCode !== null && event.code === tabNavKeyCode) {
            event.preventDefault()
            return
          }
          tabNavKeyCode = null
          // Tab はフォーカス移動に残す(記録も preventDefault もしない)
          if (!isInputTestIgnoredKey(event.key)) {
            event.preventDefault()
            setInputTest((s) => recordKeyDown(s, event, performance.now()))
          }
          return
        }
        if (onTab && isCaregiverTabNavKey(event)) return
        // M3(b): 介助者はタッチで操作する想定。メニュー表示中の keydown は閉じて
        // ホーム先頭から再開する(その押下では項目を実行しない)
        event.preventDefault()
        closeCaregiverMenu()
        return
      }

      // 本人画面ではリピートで何も実行しない。既定の動作も止める(「介助者用」などにフォーカスがあると、
      // Enter のリピートのたびにボタンが実行される。メニューが開閉を繰り返す)
      if (event.repeat) {
        event.preventDefault()
        return
      }

      // 介助者ボタンへフォーカスしている間の Enter / Space だけは、ブラウザ標準の
      // button activation に任せる。ほかの任意キーは本人のスイッチ入力として扱う。
      const caregiverControl = (event.target as HTMLElement | null)?.closest?.(
        '[data-caregiver-control]',
      )
      if (caregiverControl && (event.key === 'Enter' || event.key === ' ')) return
      // パンくずの祖先ボタンも同様。Enter / Space はボタン標準の click に任せ、本人のスイッチ入力にしない
      const breadcrumbControl = (event.target as HTMLElement | null)?.closest?.(
        '[data-breadcrumb-control]',
      )
      if (breadcrumbControl && (event.key === 'Enter' || event.key === ' ')) return
      if (showDevNumbers && /^[1-9]$/.test(event.key)) {
        // 開発補助(?dev限定): 数字キーで先頭9項目を直接実行する。スイッチ扱いより先に処理し二重実行しない
        event.preventDefault()
        activateIndex(Number(event.key) - 1)
        return
      }
      event.preventDefault()
      input.down(`key:${event.code || event.key}`)
    }

    const onKeyUp = (event: KeyboardEvent) => {
      const navCode = tabNavKeyCode
      if (navCode === null || navCode === event.code) tabNavKeyCode = null
      if (
        caregiverMenuOpen() &&
        caregiverTab() === 'inputtest' &&
        !(navCode !== null && navCode === event.code) &&
        !isInputTestIgnoredKey(event.key)
      ) {
        // 「表示を消す」にフォーカスがあるとき、Space の keyup でクリックになる(Firefox)のを止める
        event.preventDefault()
        setInputTest((s) => recordKeyUp(s, event, performance.now()))
      }
      heldInputs.delete(`key:${event.code || event.key}`)
      resetIdleSteps() // 離した時点から数え直す
      input.up(`key:${event.code || event.key}`)
    }
    // 画面が見えなくなった・フォーカスを失った押下は、離す動作を取りこぼすので取り消す
    const releaseAll = () => {
      heldInputs.clear()
      contacts.clear()
      resetIdleSteps()
      input.cancelAll()
      setInputTest(releaseInputTest) // 入力テストの押下中も解放する(keyup の取りこぼし)
      setPointerTest(releasePointerTest) // ポインターも同じ(pointerup の取りこぼし)
      tabNavKeyCode = null // タブ移動の押下も keyup を取りこぼすので忘れる
    }
    const onBlur = () => releaseAll()
    const onVisibilityHidden = () => {
      if (document.visibilityState === 'hidden') releaseAll()
    }

    // M2: タッチ端末では pointerdown だけでは AudioContext の resume が保証されないため、
    // pointerup/touchend/click(capture) でも試す。介助者ボタンを含め常に呼んでよい。
    const onUserActivation = () => resumeToneAudioContext()

    // 右クリック等でコンテキストメニューを出さない(介助者ボタンの誤操作対策 S3含む)
    const onContextMenu = (event: Event) => event.preventDefault()
    // Issue #180・#181: マウスの「戻る」「進む」ボタン(3・4)でブラウザの履歴移動をさせない
    // (どのボタンでもオンになるので、押すたびにアプリを離れては使えない)。mouseup の既定動作を止める
    // 中央ボタン(1)の mousedown も止める(Windows のブラウザはオートスクロールを始めることがある)。
    // 戻る・進むは除外なし(離脱の害が大きい)。中央の除外: 文字を入れる欄(貼り付け等を残す)、リンクの中クリックと、縦にスクロールする介助者用
    // パネル(オートスクロールを残す)も除外する。入力テスト表示中は、パネル内でも中央を止めて記録する
    const within = (target: EventTarget | null, selector: string) =>
      target instanceof Element && target.closest(selector) !== null
    const TEXT_ENTRY = 'input, textarea, select, [contenteditable]'
    const onMouseDownMiddle = (event: MouseEvent) => {
      if (event.button !== 1) return
      const inputTest = caregiverMenuOpen() && caregiverTab() === 'inputtest'
      const exempt =
        within(event.target, TEXT_ENTRY) ||
        (!inputTest && within(event.target, 'a[href], .caregiver-panel'))
      if (!exempt) event.preventDefault()
    }
    const onMouseUpHistoryButtons = (event: MouseEvent) => {
      if (event.button >= 3) event.preventDefault()
    }

    window.addEventListener('pointerdown', onPointerDownCapture, true)
    window.addEventListener('click', onClickCapture, true)
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onVisibilityHidden)
    window.addEventListener('pointerup', onUserActivation, true)
    window.addEventListener('touchend', onUserActivation, true)
    window.addEventListener('click', onUserActivation, true)
    window.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('mouseup', onMouseUpHistoryButtons)
    window.addEventListener('mousedown', onMouseDownMiddle)
    const stopVisibilityResume = initToneVisibilityResume()

    onCleanup(() => {
      window.removeEventListener('pointerdown', onPointerDownCapture, true)
      window.removeEventListener('click', onClickCapture, true)
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVisibilityHidden)
      input.cancelAll()
      window.removeEventListener('pointerup', onUserActivation, true)
      window.removeEventListener('touchend', onUserActivation, true)
      window.removeEventListener('click', onUserActivation, true)
      window.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('mouseup', onMouseUpHistoryButtons)
      window.removeEventListener('mousedown', onMouseDownMiddle)
      stopVisibilityResume()
      clearCaregiverIdleTimer()
      morseInput.stop()
    })
  })

  // タイルの直接タップ/クリック。押したタイルを実行する(スキャン位置とは無関係)。
  // 実行は pointerdown で行い、続く click は無視して二重実行を防ぐ(判定は window の capture)。
  // 支援技術が合成する click(pointerdown を伴わない)だけは、フォールバックとして実行する。
  const onTilePointerDown = (event: PointerEvent, index: number) => {
    // Issue #181: どのボタンでもオン(マウス・ペンのボタンは区別しない)。
    // 「どこを押しても黄色を選ぶ」モードでは押したパネルを選ばない(window の pointerdown が黄色を選ぶ)
    if (settings().pressMode === 'anywhere') return
    if (caregiverMenuOpen()) return
    // 背景の押下が続いている間に触れたパネルは実行しない(手のひらや 2 本の指が同時に触れたとき)
    for (const [id, contact] of contacts) {
      if (id !== event.pointerId && contact.selectsByBackground) return
    }
    resetIdleSteps()
    resumeToneAudioContext()
    input.down(`pointer:${event.pointerId}`, {
      index,
      screen: screen(),
      itemId: currentMenu()[index]?.id,
    })
  }
  const onTileClick = (index: number) => {
    if (clickBackedByPointer) return
    if (caregiverMenuOpen()) return
    resetIdleSteps()
    handleSwitchOn(Date.now(), {
      index,
      screen: screen(),
      itemId: currentMenu()[index]?.id,
    })
  }

  // ARIA tablist: フォーカスを動かすと同時に選択する(自動アクティベーション)
  const onCaregiverTabKeyDown = (event: KeyboardEvent) => {
    if (!isCaregiverTabNavKey(event)) return
    if (caregiverTab() === 'inputtest') return // 入力テストでは矢印も記録する(window の keydown 側)
    const last = CAREGIVER_TABS.length - 1
    const current = CAREGIVER_TABS.findIndex((tab) => tab.id === caregiverTab())
    let next = current
    if (event.key === 'ArrowRight') next = current >= last ? 0 : current + 1
    else if (event.key === 'ArrowLeft') next = current <= 0 ? last : current - 1
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    event.preventDefault()
    tabNavKeyCode = event.code
    selectCaregiverTab(CAREGIVER_TABS[next].id)
    // フォーカスによるブラウザ任せのスクロールはさせず、見える位置への移動は revealSelectedTab だけが行う
    document
      .getElementById(`caregiver-tab-${CAREGIVER_TABS[next].id}`)
      ?.focus({ preventScroll: true })
  }

  // Issue #111: タブ列が横に続くとき、続きがある側の矢印だけを出す
  let tablistEl: HTMLDivElement | undefined
  const [tabScroll, setTabScroll] = createSignal({ left: false, right: false })
  const updateTabScroll = () => {
    const el = tablistEl
    if (!el) return
    const max = el.scrollWidth - el.clientWidth
    // 端数(DPR・小数スクロール)で矢印が残らないよう 2px の余裕を見る
    setTabScroll({ left: el.scrollLeft > 2, right: el.scrollLeft < max - 2 })
  }
  /** タブ列の表示範囲を、選択中のタブ全体が入る位置へ動かす */
  const scrollSelectedTabIntoList = () => {
    const el = tablistEl
    const tab = el?.querySelector('[aria-selected="true"]')
    if (!el || !tab) return
    const list = el.getBoundingClientRect()
    const box = tab.getBoundingClientRect()
    // 端数で 1px 欠けないよう、外側へ切り上げて動かす
    if (box.left < list.left) el.scrollLeft -= Math.ceil(list.left - box.left)
    else if (box.right > list.right) el.scrollLeft += Math.ceil(box.right - list.right)
  }
  /**
   * 選択中のタブを全部見せる。矢印は出入りするとタブ列の幅が変わる(出た矢印の分だけ右端が欠ける)ので、
   * 矢印の出し分けを反映してからもう一度合わせる。矢印は左右の 2 つなので、3 回で落ち着く。
   * 矢印で表示範囲を動かす操作からは呼ばない(呼ぶと選択中のタブへ引き戻される)
   */
  const revealSelectedTab = () => {
    for (let pass = 0; pass < 3; pass += 1) {
      scrollSelectedTabIntoList()
      updateTabScroll()
    }
  }
  /** タブを選ぶ。選択済みのタブ(矢印で一部だけ見えている状態)を押したときも全部見せる */
  const selectCaregiverTab = (id: CaregiverTabId) => {
    // 入力テストを離れたら初期状態に戻す。古い結果を残さない
    if (caregiverTab() === 'inputtest' && id !== 'inputtest') {
      setInputTest(INITIAL_INPUT_TEST)
      setPointerTest(INITIAL_POINTER_TEST)
    }
    setCaregiverTab(id)
    revealSelectedTab()
  }
  const scrollCaregiverTabs = (direction: -1 | 1) => {
    const el = tablistEl
    if (!el) return
    const left = el.scrollLeft + direction * Math.max(120, el.clientWidth * 0.7)
    if (typeof el.scrollTo === 'function') el.scrollTo({ left, behavior: 'smooth' })
    else el.scrollLeft = left
    updateTabScroll()
  }
  createEffect(() => {
    if (!caregiverMenuOpen()) return
    viewportSize() // 画面の大きさ・向きが変わると、タブ列の幅が変わる
    // 開いた直後は DOM がまだ無いので、描画の後に合わせる
    queueMicrotask(revealSelectedTab)
  })

  // Issue #139: 右下の円。自動で起きる動きの判定と同じ状態から進み具合を出す
  const lapIdleProgress = () =>
    caregiverMenuOpen()
      ? 0
      : lapProgress({
          steps: idleSteps,
          itemCount: currentMenu().length,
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

  const openCaregiverMenu = () => {
    if (caregiverMenuOpen()) return
    tabNavKeyCode = null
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
          aria-label="未解除の緊急状態"
        >
          <p class="emergency-status-message">{EMERGENCY_MESSAGE}</p>
          <Show when={emergencyDetails().length > 0}>
            <div class="emergency-detail-status">
              <span class="emergency-detail-label">伝えた状態: </span>
              <ul class="emergency-details">
                <For each={emergencyDetails()}>{(label) => <li>{label}</li>}</For>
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
            {clearArmed() ? CLEAR_BUTTON_ARMED_LABEL : CLEAR_BUTTON_LABEL}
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
        aria-label="直前に伝えたこと"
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
              aria-label="前の伝達を表示"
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
              ? `過去に伝えたこと　${historyBack()}件前`
              : repeatedMessage()
                ? '直前に伝えたこと　もう一度'
                : '直前に伝えたこと'}
          </p>
          {/* 見出しの残りの高さ。h1 はこの箱に全文が収まる大きさにする(lib/fitHeading.ts) */}
          <div class="message-panel-text">
            {/* h1 は常に DOM に置く(大きさの再計算が h1 の親を監視するため)。最新が空のときだけ隠す */}
            <h1 ref={headingEl} hidden={pastEntry() === null && message() === DEFAULT_MESSAGE}>
              {displayedMessage()}
            </h1>
            <Show when={pastEntry() === null && message() === DEFAULT_MESSAGE}>
              <p class="message-panel-none">まだ伝えたことはありません。</p>
            </Show>
          </div>
        </div>
        <div class="history-slot">
          <Show when={historyBack() > 0} fallback={historyGap()}>
            <button
              type="button"
              class="history-nav"
              aria-label="次の伝達を表示"
              onClick={() => stepHistory(-1)}
            >
              <svg viewBox="0 0 20 24" aria-hidden="true">
                <path d="M5 3 L15 12 L5 21" />
              </svg>
            </button>
          </Show>
        </div>
      </section>

      <section class="screen-guide" aria-label="現在の画面">
        <div class="screen-guide-copy">
          <nav aria-label="現在地">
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
                  ? MORSE_PRESS_ANYWHERE_MODE_HINT
                  : MORSE_PRESS_ANYWHERE_HINT
                : settings().pressMode === 'anywhere'
                  ? PRESS_ANYWHERE_MODE_HINT
                  : PRESS_ANYWHERE_HINT}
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
            aria-label="介助者メニューを開く"
          >
            介助者用
          </button>
        </div>
      </section>

      <Show when={holdProgress() !== null}>
        <div class="hold-progress" role="progressbar" aria-label="押している間の進み具合">
          <div class="hold-progress-bar" style={{ width: `${(holdProgress() ?? 0) * 100}%` }} />
        </div>
      </Show>

      <Show when={LETTER_SCREENS.includes(screen())}>
        <section class="letter-strip">
          <output ref={letterOutputEl}>{letterText() || '文字を選んでください。'}</output>
        </section>
      </Show>

      <Show when={screen() === 'morse'}>
        <section class="morse-panel" aria-label="モールス入力">
          <p class="morse-code" classList={{ holding: morseHold() !== null }}>
            {morseHold() !== null
              ? `${formatMorseCode(morseView()?.code ?? '')} ${morseHold() === '-' ? '－' : '・'}`.trim()
              : formatMorseCode(morseView()?.code ?? '') || '　'}
          </p>
          <p class="morse-text" aria-live="polite">
            <span>{morseText() || '　'}</span>
          </p>
          <ul class="morse-legend" aria-label="モールスの操作と自動で起きること">
            <li>
              <Phrase>
                <b>短く押す</b>＝短点（・）、
              </Phrase>
              <Phrase>
                <b>{(morseConfig().dashMs / 1000).toFixed(1)}秒以上押す</b>＝長点（－）。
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
                <b>・・・・・</b>（・を5つ）→
              </Phrase>{' '}
              <Phrase>
                <b>待つと</b>
              </Phrase>
              <Phrase>タイルで</Phrase>
              <Phrase>選ぶ画面へ</Phrase>
              <Phrase>戻る。</Phrase>
            </li>
            <li>
              <Phrase>
                <b>・・・・・・</b>（・を6つ）→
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
              <Phrase>タイルで</Phrase>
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
        aria-label={`${SCREEN_TITLES[screen()]}のタイル`}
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
                // Issue #123: もう一度伝えるものが無い間は薄く見せる(押しても何も伝えない)
                'tile-unavailable': item.action.type === 'repeat' && !canRepeat(),
              }}
              role="button"
              aria-label={item.label}
              aria-disabled={item.action.type === 'repeat' && !canRepeat() ? 'true' : undefined}
              onPointerDown={(event) => onTilePointerDown(event, index())}
              onClick={() => onTileClick(index())}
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
        <section class="screen-notes" aria-label="操作と自動で起きること">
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
        <div class="caregiver-overlay" data-caregiver-control>
          <div class="caregiver-panel">
            <div class="caregiver-header">
              <div class="caregiver-header-grid">
                <h2>介助者メニュー</h2>
                <button
                  type="button"
                  class="caregiver-action caregiver-close"
                  onClick={closeCaregiverMenu}
                >
                  閉じる
                </button>
              </div>
            </div>

            {/* Issue #111: タブが横に続くときは、続きがある側にだけ矢印を出す。タップで表示範囲を動かす */}
            <div class="caregiver-tabs">
              <button
                type="button"
                class="caregiver-tab-scroll"
                aria-label="前のタブを表示"
                hidden={!tabScroll().left}
                onClick={() => scrollCaregiverTabs(-1)}
              >
                <svg viewBox="0 0 20 24" aria-hidden="true">
                  <path d="M15 3 L5 12 L15 21" />
                </svg>
              </button>
              <div
                class="caregiver-tablist"
                role="tablist"
                aria-label="設定カテゴリ"
                ref={(el) => {
                  tablistEl = el
                }}
                onScroll={updateTabScroll}
              >
                <For each={CAREGIVER_TABS}>
                  {(tab) => (
                    <button
                      type="button"
                      role="tab"
                      class="caregiver-tab"
                      id={`caregiver-tab-${tab.id}`}
                      aria-selected={caregiverTab() === tab.id}
                      aria-controls="caregiver-tabpanel"
                      tabindex={caregiverTab() === tab.id ? 0 : -1}
                      classList={{ active: caregiverTab() === tab.id }}
                      onClick={() => selectCaregiverTab(tab.id)}
                      onKeyDown={onCaregiverTabKeyDown}
                    >
                      {tab.label}
                    </button>
                  )}
                </For>
              </div>
              <button
                type="button"
                class="caregiver-tab-scroll"
                aria-label="次のタブを表示"
                hidden={!tabScroll().right}
                onClick={() => scrollCaregiverTabs(1)}
              >
                <svg viewBox="0 0 20 24" aria-hidden="true">
                  <path d="M5 3 L15 12 L5 21" />
                </svg>
              </button>
            </div>

            <Show when={caregiverTab() === 'status'}>
              <div
                class="caregiver-tabpanel"
                role="tabpanel"
                id="caregiver-tabpanel"
                aria-labelledby="caregiver-tab-status"
                tabindex="0"
              >
                {/* Issue #111: 状態の表示は、ボタンに見える囲みにしない。変えられる設定は無い。
                    このタブの操作はインストール(Issue #158)だけ */}
                <p class="caregiver-lead">
                  この端末で使う準備ができているかを表示します。ここで変える設定はありません。
                </p>
                <StatusRow
                  label={WAKE_LOCK_LABELS[wakeLockStatus()]}
                  ok={wakeLockStatus() === 'active'}
                />
                <StatusRow
                  label={OFFLINE_READY_LABELS[offlineReadyStatus()]}
                  ok={offlineReadyStatus() === 'ready'}
                />
                <InstallSection />
              </div>
            </Show>

            <Show when={caregiverTab() === 'scan'}>
              <div
                class="caregiver-tabpanel"
                role="tabpanel"
                id="caregiver-tabpanel"
                aria-labelledby="caregiver-tab-scan"
                tabindex="0"
              >
                <RangeField
                  name="枠が移る間隔"
                  min={500}
                  max={5000}
                  step={100}
                  value={settings().intervalMs}
                  onValue={(intervalMs) => updateSettings({ intervalMs })}
                >
                  枠が移る間隔: {(settings().intervalMs / 1000).toFixed(1)} 秒
                </RangeField>

                {/* 倍率は 1/3 刻み（既定 4/3 を丸めずに選べる）。値は整数（3倍した値）で扱う */}
                <RangeField
                  name="最初のタイルの長さ"
                  min={3}
                  max={15}
                  step={1}
                  value={Math.round(settings().headHoldMultiplier * 3)}
                  onValue={(thirds) => updateSettings({ headHoldMultiplier: thirds / 3 })}
                >
                  最初のタイルの長さ: 間隔の {Number(settings().headHoldMultiplier.toFixed(1))}{' '}
                  倍（約
                  {((settings().intervalMs * settings().headHoldMultiplier) / 1000).toFixed(1)}
                  秒）
                </RangeField>

                <div class="caregiver-item">
                  <RangeField
                    name="連打を数えない時間"
                    min={DEBOUNCE_MS_MIN}
                    max={3000}
                    step={100}
                    value={settings().debounceMs}
                    onValue={(debounceMs) => updateSettings({ debounceMs })}
                  >
                    連打を数えない時間: {(settings().debounceMs / 1000).toFixed(1)} 秒
                  </RangeField>
                  <Show when={behaviorNotes().debounce}>
                    {(note) => <p class="caregiver-hint caregiver-behavior">{note()}</p>}
                  </Show>
                </div>

                <div class="caregiver-item">
                  <RangeField
                    name="押したと数える長さ"
                    min={0}
                    max={2000}
                    step={100}
                    value={settings().minHoldMs}
                    onValue={(minHoldMs) => updateSettings({ minHoldMs })}
                  >
                    押したと数える長さ: {(settings().minHoldMs / 1000).toFixed(1)} 秒
                  </RangeField>

                  <ChoiceField
                    label="決まるタイミング"
                    options={ACTIVATE_ONS}
                    labels={ACTIVATE_ON_LABELS}
                    value={settings().activateOn}
                    onSelect={(activateOn) => updateSettings({ activateOn })}
                  />
                  <Show when={behaviorNotes().hold}>
                    {(note) => <p class="caregiver-hint caregiver-behavior">{note()}</p>}
                  </Show>
                </div>

                <div class="caregiver-item">
                  <ChoiceField
                    label="画面を押したとき"
                    layout="stack"
                    options={PRESS_MODES}
                    labels={PRESS_MODE_LABELS}
                    value={settings().pressMode}
                    onSelect={(pressMode) => updateSettings({ pressMode })}
                  />
                  <p class="caregiver-hint">
                    マウス・ペンは、どのボタンでも押したことになります。「どこを押しても黄色を選ぶ」では、パネルの上を押しても黄色を選びます。ボタン(介助者用・前へ・次へ・パンくず)は別で、押した場所の操作をします。
                  </p>
                </div>

                <div class="caregiver-item">
                  <label class="caregiver-field caregiver-checkbox">
                    <input
                      type="checkbox"
                      checked={settings().auditoryScan}
                      onChange={(event) =>
                        updateSettings({ auditoryScan: event.currentTarget.checked })
                      }
                    />
                    <span>枠が移るたびに読み上げる</span>
                  </label>
                  <p class="caregiver-hint">
                    黄色の枠が次のタイルへ移るたびに、そのタイルの名前を読み上げます。
                  </p>
                  <Show when={behaviorNotes().speech}>
                    {(note) => <p class="caregiver-hint caregiver-behavior">{note()}</p>}
                  </Show>
                </div>

                <TabReset
                  tabLabel="選び方"
                  targets="枠が移る間隔・最初のタイルの長さ・連打を数えない時間・押したと数える長さ・決まるタイミング・画面を押したとき・枠が移るたびに読み上げる"
                  onReset={() => resetSection('scan')}
                />
              </div>
            </Show>

            <Show when={caregiverTab() === 'input'}>
              <div
                class="caregiver-tabpanel"
                role="tabpanel"
                id="caregiver-tabpanel"
                aria-labelledby="caregiver-tab-input"
                tabindex="0"
              >
                <div class="caregiver-item">
                  <label class="caregiver-field caregiver-checkbox">
                    <input
                      type="checkbox"
                      checked={settings().morseEnabled}
                      onChange={(event) =>
                        updateSettings({ morseEnabled: event.currentTarget.checked })
                      }
                    />
                    <span>モールス入力を使う</span>
                  </label>
                  <p class="caregiver-hint">
                    短く押す・長く押すの組み合わせで、文字を伝える方法です。
                  </p>
                  <p class="caregiver-hint">
                    押すことと離すことを同時に送るシャッターでは、長押しが使えず、緊急のSOSも出せません。
                  </p>
                </div>

                <Show when={settings().morseEnabled}>
                  <div class="caregiver-sub">
                    <RangeField
                      name="長押しの境目"
                      min={150}
                      max={1500}
                      step={50}
                      value={settings().morseDashMs}
                      onValue={(morseDashMs) => updateSettings({ morseDashMs })}
                    >
                      長押しの境目: {(settings().morseDashMs / 1000).toFixed(1)} 秒
                    </RangeField>
                    <Show
                      when={
                        effectiveDashMs(settings().morseDashMs, settings().minHoldMs) >
                        settings().morseDashMs
                      }
                    >
                      <p class="caregiver-hint">
                        押したと数える長さが設定されているため、実際は{' '}
                        {(
                          effectiveDashMs(settings().morseDashMs, settings().minHoldMs) / 1000
                        ).toFixed(1)}{' '}
                        秒です。
                      </p>
                    </Show>
                    <RangeField
                      name="文字が決まるまでの間隔"
                      min={500}
                      max={3000}
                      step={100}
                      value={settings().morseLetterGapMs}
                      onValue={(letterGap) =>
                        // 語の区切りは文字の確定より常に長くする。足りなければ一緒に延ばす
                        updateSettings({
                          morseLetterGapMs: letterGap,
                          morseWordGapMs: Math.max(
                            settings().morseWordGapMs,
                            letterGap + MORSE_WORD_GAP_MARGIN_MS,
                          ),
                        })
                      }
                    >
                      文字が決まるまでの間隔: {(settings().morseLetterGapMs / 1000).toFixed(1)} 秒
                    </RangeField>
                    <RangeField
                      name="語の区切りまでの間隔"
                      min={1500}
                      max={8000}
                      step={100}
                      floor={wordGapFloor(settings().morseLetterGapMs)}
                      value={settings().morseWordGapMs}
                      onValue={(morseWordGapMs) => updateSettings({ morseWordGapMs })}
                    >
                      語の区切りまでの間隔: {(settings().morseWordGapMs / 1000).toFixed(1)} 秒
                    </RangeField>
                  </div>
                </Show>

                <TabReset
                  tabLabel="モールス"
                  targets="モールス入力・長押しの境目・文字が決まるまでの間隔・語の区切りまでの間隔"
                  onReset={() => resetSection('input')}
                />
              </div>
            </Show>

            <Show when={caregiverTab() === 'inputtest'}>
              <CaregiverInputTestPanel
                state={inputTest()}
                pointerState={pointerTest()}
                onClear={() => {
                  setInputTest(INITIAL_INPUT_TEST)
                  setPointerTest(INITIAL_POINTER_TEST)
                }}
              />
            </Show>

            <Show when={caregiverTab() === 'feedback'}>
              <div
                class="caregiver-tabpanel"
                role="tabpanel"
                id="caregiver-tabpanel"
                aria-labelledby="caregiver-tab-feedback"
                tabindex="0"
              >
                <div class="caregiver-group">
                  <h3 class="caregiver-group-title">声で知らせる</h3>
                  <ChoiceField
                    label="音声モード"
                    options={VOICE_MODES}
                    labels={VOICE_LABELS}
                    value={settings().voiceMode}
                    onSelect={(voiceMode) => updateSettings({ voiceMode })}
                  />
                </div>

                <div class="caregiver-group">
                  <h3 class="caregiver-group-title">振動で知らせる</h3>
                  <div class="caregiver-item">
                    <label class="caregiver-field caregiver-checkbox">
                      <input
                        type="checkbox"
                        checked={settings().hapticsEnabled}
                        onChange={(event) =>
                          updateSettings({ hapticsEnabled: event.currentTarget.checked })
                        }
                      />
                      <span>本人に振動で知らせる</span>
                    </label>
                    <p class="caregiver-hint">
                      押したとき・はい/いいえを伝えたとき・緊急のときに振動します。
                    </p>
                  </div>

                  <Show when={settings().hapticsEnabled}>
                    <div class="caregiver-sub">
                      <ChoiceField
                        label="振動の強さ"
                        options={HAPTIC_STRENGTHS}
                        labels={HAPTIC_STRENGTH_LABELS}
                        value={settings().hapticsStrength}
                        onSelect={(hapticsStrength) => updateSettings({ hapticsStrength })}
                      />
                    </div>
                  </Show>
                </div>

                <div class="caregiver-group">
                  <h3 class="caregiver-group-title">効果音で知らせる</h3>
                  <ChoiceField
                    label="効果音"
                    layout="stack"
                    options={HAPTIC_SOUND_MODES}
                    labels={HAPTIC_SOUND_LABELS}
                    value={settings().hapticSoundMode}
                    onSelect={(hapticSoundMode) => updateSettings({ hapticSoundMode })}
                  />
                  <p class="caregiver-hint">
                    『振動の代わりにだけ鳴らす』では、振動できない端末で、振動の代わりに短い音が鳴ります。『いつも鳴らす』では、振動できる端末でも振動と一緒に音が鳴ります。『鳴らさない』では音は鳴りません。緊急のときは、どの選び方でも音は鳴りません。
                  </p>
                </div>

                <TabReset
                  tabLabel="音と振動"
                  targets="音声モード・本人に振動で知らせる・振動の強さ・効果音"
                  onReset={() => resetSection('feedback')}
                />
              </div>
            </Show>

            <Show when={caregiverTab() === 'display'}>
              <div
                class="caregiver-tabpanel"
                role="tabpanel"
                id="caregiver-tabpanel"
                aria-labelledby="caregiver-tab-display"
                tabindex="0"
              >
                <div class="caregiver-item">
                  <ChoiceField
                    label="文字サイズ"
                    options={FONT_SIZES}
                    labels={FONT_SIZE_LABELS}
                    value={settings().fontSize}
                    onSelect={(fontSize) => updateSettings({ fontSize })}
                  />
                  {/* Issue #111: 文字サイズも明るさと同じくその場で分かるよう、本人画面のタイルと同じ式で描くサンプル */}
                  <div class="font-size-sample" role="img" aria-label="文字サイズのサンプル">
                    <span class="tile-label">はい</span>
                  </div>
                </div>

                <ChoiceField
                  label="明るさ"
                  options={THEMES}
                  labels={THEME_LABELS}
                  columns="content"
                  value={settings().theme}
                  onSelect={(theme) => updateSettings({ theme })}
                />

                <label class="caregiver-field caregiver-checkbox">
                  <input
                    type="checkbox"
                    checked={settings().highContrast}
                    onChange={(event) =>
                      updateSettings({ highContrast: event.currentTarget.checked })
                    }
                  />
                  <span>色をはっきりさせる</span>
                </label>

                <div class="caregiver-item">
                  <div class="caregiver-field">
                    <span>好きな画像</span>
                    <div class="phrase-actions">
                      <button
                        type="button"
                        class="caregiver-action"
                        onClick={() => photoInputEl?.click()}
                      >
                        {photo() ? '画像を変える' : '画像を選ぶ'}
                      </button>
                      <Show when={photo()}>
                        <button type="button" class="caregiver-action" onClick={removePhoto}>
                          画像を消す
                        </button>
                      </Show>
                    </div>
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    class="photo-input"
                    hidden
                    ref={(el) => {
                      photoInputEl = el
                    }}
                    onChange={(event) => {
                      const input = event.currentTarget
                      void choosePhoto(input.files?.[0])
                      // 同じファイルを選び直しても change が出るようにする
                      input.value = ''
                    }}
                  />
                  <Show when={photo()}>
                    {(src) => <img class="photo-preview" src={src()} alt="いまの画像" />}
                  </Show>
                  <p class="caregiver-hint">
                    本人画面の案内欄に、「介助者用」ボタンの左へ壁紙のように敷かれます（左側は透けて消え、枠に合わせて切り抜かれます）。画像はこの端末の中だけに保存します。外へは送りません。設定の書き出しには含まれません。
                  </p>
                  <Show when={photoStatus()}>
                    <p class="caregiver-status" role="status">
                      <span class="caregiver-status-text">{photoStatus()}</span>
                    </p>
                  </Show>
                </div>

                <TabReset
                  tabLabel="表示"
                  targets="文字サイズ・明るさ・色をはっきりさせる・好きな画像"
                  onReset={() => {
                    resetSection('display')
                    clearPhoto()
                    setPhoto(null)
                    setPhotoStatus('')
                  }}
                />
              </div>
            </Show>

            <Show when={caregiverTab() === 'phrases'}>
              <div
                class="caregiver-tabpanel"
                role="tabpanel"
                id="caregiver-tabpanel"
                aria-labelledby="caregiver-tab-phrases"
                tabindex="0"
              >
                <PhraseEditor settings={settings()} updateSettings={updateSettings} />

                <TabReset
                  tabLabel="フレーズ"
                  targets={`${PHRASE_GROUPS.map((g) => PHRASE_GROUP_LABELS[g]).join('、')} のフレーズ`}
                  onReset={() => resetSection('phrases')}
                />
              </div>
            </Show>

            <Show when={caregiverTab() === 'backup'}>
              <div
                class="caregiver-tabpanel"
                role="tabpanel"
                id="caregiver-tabpanel"
                aria-labelledby="caregiver-tab-backup"
                tabindex="0"
              >
                <DataSection settings={settings()} applySettings={replaceSettings} />
              </div>
            </Show>

            <Show when={caregiverTab() === 'credits'}>
              <div
                class="caregiver-tabpanel"
                role="tabpanel"
                id="caregiver-tabpanel"
                aria-labelledby="caregiver-tab-credits"
                tabindex="0"
              >
                {/* Issue #191: フォントのライセンスなどクレジット類を置く、「このアプリ」から分けた専用タブ。オフラインでも開ける */}
                <dl class="app-info">
                  <div>
                    <dt>
                      <a href={FONT_LICENSE_URL} target="_blank" rel="noopener noreferrer">
                        フォントのライセンス
                      </a>
                    </dt>
                    <dd>画面に使っているフォントのライセンスを開きます。</dd>
                  </div>
                </dl>
              </div>
            </Show>

            <Show when={caregiverTab() === 'about'}>
              <div
                class="caregiver-tabpanel"
                role="tabpanel"
                id="caregiver-tabpanel"
                aria-labelledby="caregiver-tab-about"
                tabindex="0"
              >
                {/* Issue #118・#149: 利用ガイド・掲示板・作者サイト・利用回数・バージョン(フォントのライセンスは「クレジット」タブ)。
                    使い方の本文は置かず、利用ガイドへのリンクだけにする。外部リンクはオフラインでは開けないだけで、
                    伝達機能には影響しない */}
                {/* Issue #191: 各項目は「見出し + 一段インデントした説明文」の縦並び(枠・背景・右寄せなし) */}
                <dl class="app-info">
                  <div>
                    <dt>
                      <a href={USER_GUIDE_URL} target="_blank" rel="noopener noreferrer">
                        利用ガイド
                      </a>
                    </dt>
                    <dd>使い方を説明したページを開きます。</dd>
                  </div>
                  <div>
                    <dt>
                      <a href={FEEDBACK_BBS_URL} target="_blank" rel="noopener noreferrer">
                        ご意見・ご感想の掲示板
                      </a>
                    </dt>
                    <dd>ご意見やご感想を書き込める掲示板を開きます。</dd>
                  </div>
                  <div>
                    <dt>
                      <a href={AUTHOR_SITE_URL} target="_blank" rel="noopener noreferrer">
                        作者サイト
                      </a>
                    </dt>
                    <dd>作者の公式サイトを開きます。</dd>
                  </div>
                  <div class="app-facts-start">
                    <dt>利用回数</dt>
                    <dd class="app-usage-count">
                      {usageCount() === null
                        ? '取得できませんでした'
                        : `${usageCount()?.toLocaleString('ja-JP')} 回`}
                    </dd>
                  </div>
                  <div>
                    <dt>バージョン</dt>
                    <dd class="app-version">{APP_RELEASE_DATE}</dd>
                  </div>
                </dl>
              </div>
            </Show>
            {/* Issue #139: 自動で閉じるまでの円。パネルの中なので、ここのタップでも数え直す */}
            <IdleRing
              progress={caregiverIdleProgress}
              caption={['操作しないまま', '60秒たつと、', 'ホームに戻ります。']}
            />
          </div>
        </div>
      </Show>
    </main>
  )
}

/** 介助者メニュー「使用準備」の1行。操作できない状態表示なので、ボタンに見える囲みにしない(Issue #111) */
function StatusRow(props: { label: string; ok: boolean }) {
  // 「項目: 値 — 必要な対応」を、状態と対応に分けて出す
  const parts = () => props.label.split(' — ')
  return (
    <p class="caregiver-status" classList={{ warn: !props.ok }}>
      <span class="caregiver-status-mark" aria-hidden="true">
        {props.ok ? '✓' : '!'}
      </span>
      <span class="caregiver-status-text">
        <span>{parts()[0]}</span>
        <Show when={parts()[1]}>
          <span class="caregiver-status-todo">{parts()[1]}</span>
        </Show>
      </span>
    </p>
  )
}

/**
 * タブごとの「初期値に戻す」(Issue #117)。2 回押しで実行する。1 回目は、どのタブの何が戻るかを表示するだけ。
 * タブ切替・メニューを閉じるとこのコンポーネントごと消えるので、確認状態も解除される。
 */
function TabReset(props: { tabLabel: string; targets: string; onReset: () => void }) {
  const [armed, setArmed] = createSignal(false)
  const [done, setDone] = createSignal(false)
  const press = () => {
    if (!armed()) {
      setDone(false)
      setArmed(true)
      return
    }
    setArmed(false)
    props.onReset()
    setDone(true)
  }
  return (
    <div class="caregiver-reset">
      <Show when={armed()}>
        <p class="caregiver-status warn" role="status">
          <span class="caregiver-status-text">
            「{props.tabLabel}」タブの設定が初期値に戻ります。対象は{props.targets}
            です。元に戻せません。ほかのタブの設定は変わりません。よければもう一度押してください。
          </span>
        </p>
      </Show>
      <Show when={done()}>
        <p class="caregiver-status" role="status">
          <span class="caregiver-status-text">
            「{props.tabLabel}」タブの設定を初期値に戻しました。
          </span>
        </p>
      </Show>
      <div class="phrase-actions">
        <Show when={armed()}>
          <button
            type="button"
            class="caregiver-action caregiver-reset-cancel"
            onClick={() => setArmed(false)}
          >
            やめる
          </button>
        </Show>
        <button type="button" class="caregiver-action caregiver-reset-button" onClick={press}>
          {armed() ? 'もう一度押すと初期値に戻す' : `「${props.tabLabel}」タブの設定を初期値に戻す`}
        </button>
      </div>
    </div>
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
