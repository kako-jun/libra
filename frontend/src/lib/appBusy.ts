// PWA 更新の自動再起動（pwaUpdate.ts）が「今 reload してよいか」を問い合わせるための、アプリ状態の登録簿。
// App.tsx は本人入力のメモリ上状態（文字盤・モールスの未送信テキスト、押下中、階層の途中など）を持ち、
// reload すると消える。それを守るため、App が起動時に probe を登録し、pwaUpdate が定期的に読む（Issue #187）。

/** reload で失われるメモリ上状態の一覧（App.tsx のシグナルから作る）。 */
export interface BusyState {
  /** 文字盤の未送信テキスト（letterText） */
  letterText: string
  /** モールスの未送信テキスト（morseText） */
  morseText: string
  /** モールスの入力途中の符号（morseView.code。確定前の ・－ の並び） */
  morseCode: string
  /** モールスの長押し中（morseHold） */
  morseHolding: boolean
  /** 押下時間の下限の進捗中（holdProgress） */
  holdProgressing: boolean
  /** スイッチ・キー・ポインターを押している最中（heldInputs） */
  inputHeld: boolean
  /** 介助者用メニューが開いている（設定の編集・入力テストを含む） */
  caregiverMenuOpen: boolean
  /** 現在の画面。home 以外は痛み部位選択などの階層の途中 */
  screen: string
  /** 最後の入力からの経過ミリ秒（入力がまだ無ければ Infinity） */
  sinceLastInputMs: number
  /** 読み上げ中（speechSynthesis.speaking） */
  speaking: boolean
}

/**
 * busy の強さ。
 * - hard: 消えると本人の入力が失われる状態（未送信テキスト・入力途中の符号・押下中）。解除まで無期限に待つ
 * - soft: 消えても致命的でない状態（介助者メニュー・ホーム以外の画面・直近の入力・読み上げ中）。最大 defer 時間で打ち切る
 */
export type BusyLevel = 'none' | 'soft' | 'hard'

/** 最後の入力からこの時間以内は「操作の最中」とみなす（ミリ秒）。 */
export const RECENT_INPUT_MS = 30_000

/** 通常入力の busy 判定。hard が優先（reload を保留する強さを返す）。 */
export function computeBusy(s: BusyState): BusyLevel {
  if (
    s.letterText !== '' ||
    s.morseText !== '' ||
    s.morseCode !== '' ||
    s.morseHolding ||
    s.holdProgressing ||
    s.inputHeld
  ) {
    return 'hard'
  }
  if (
    s.caregiverMenuOpen ||
    s.screen !== 'home' ||
    s.sinceLastInputMs < RECENT_INPUT_MS ||
    s.speaking
  ) {
    return 'soft'
  }
  return 'none'
}

/** 直近の入力がこの時間以内なら、soft の経過カウントを進めない（pwaUpdate.ACTIVE_INPUT_EXTEND_MS と同値）。 */
export const ACTIVE_INPUT_MS = 5_000

interface Probes {
  busy: () => BusyLevel
  emergency: () => boolean
  /** 最後の入力からの経過ミリ秒（省略時は入力なし扱い） */
  sinceLastInputMs?: () => number
}

let probes: Probes | null = null

/** App が登録する。返り値は解除関数（アンマウント時に呼ぶ）。 */
export function registerAppBusy(next: Probes): () => void {
  probes = next
  return () => {
    if (probes === next) probes = null
  }
}

/** 通常入力で reload を保留すべき強さ。App 未登録なら 'none'。 */
export function isAppBusy(): BusyLevel {
  return probes?.busy() ?? 'none'
}

/** 緊急が成立中・復元中か（真の間は上限なしで reload・overlay を保留する）。 */
export function isEmergencyHeld(): boolean {
  return probes?.emergency() ?? false
}

/** 直近 ACTIVE_INPUT_MS 以内に本人の入力があったか。App 未登録なら false。 */
export function isInputActive(): boolean {
  const since = probes?.sinceLastInputMs?.()
  return since !== undefined && since < ACTIVE_INPUT_MS
}
