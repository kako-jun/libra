// 本人へのフィードバック(音と振動)。スキャンの黄色い枠の動きと緊急を、本人が知るための層。
// 正本: docs/requirements.md §7.1 / Issue #13・#219
//
// 音が主で、振動は音の代わり(Issue #219)。中心の合図は「黄色い枠が次のパネルへ移る」ときで、
// 枠が移るたびに短い合図を出す。音でリズムを伝え、音が聞こえない人には振動で同じ合図を出す。
// 自分で選んだ操作(はい・いいえ・入力の受け付けなど)への合図は出さない(選んだ本人には
// 分かっていることなので、振動も効果音も出さない)。
// 緊急だけは別で、音は出さず振動で伝える(Issue #43)。緊急の間は枠移動の合図も止め、
// 緊急の周期の振動だけを出す(合図が重なって緊急の振動を打ち消さないため)。

import { playTonePattern } from './tone'

export type FeedbackEvent =
  /** 黄色い枠が次のパネルへ移った */
  | 'scanMove'
  /** 緊急を呼び出した */
  | 'emergency'
  /** 緊急の呼び出し中。一定周期で繰り返し、まだ続いていることを知らせる */
  | 'emergencyActive'
  /** 緊急が解除された(帯の解除ボタン=介助者による解除だけ。本人による解除は自分で
   * 選んだ操作なので合図は出さない。§4.3・Issue #219) */
  | 'cleared'

/** 振動の強さ。パターンの「振動する長さ」だけを伸縮する(合間は変えない) */
export type HapticStrength = 'light' | 'standard' | 'strong'

export const HAPTIC_STRENGTHS: HapticStrength[] = ['light', 'standard', 'strong']

/**
 * 黄色い枠が移るときの知らせ方。音が主で、振動は音の代わり。
 * sound=音で知らせる(既定)、both=音と振動で知らせる、
 * vibration=音の代わりに振動で知らせる、off=知らせない
 */
export type ScanSignalMode = 'sound' | 'both' | 'vibration' | 'off'

export const SCAN_SIGNAL_MODES: ScanSignalMode[] = ['sound', 'both', 'vibration', 'off']

const STRENGTH_SCALE: Record<HapticStrength, number> = {
  light: 0.6,
  standard: 1,
  strong: 1.6,
}

/**
 * 標準の強さでのパターン(ms。振動・休止・振動…の順)。
 * 枠の移動は短く軽く、緊急は長く3回、緊急の呼び出し中は小さく3回、解除は長い1回。
 * どれも互いに区別できるようにする(feedback.test.ts で重複がないことを確認)。
 * 音で出すときも、同じ長さ・合間をそのまま音の長さ・合間にする。
 */
export const HAPTIC_PATTERNS: Record<FeedbackEvent, number[]> = {
  scanMove: [40],
  emergency: [300, 120, 300, 120, 300],
  emergencyActive: [50, 60, 50, 60, 50],
  cleared: [500],
}

/** 強さに応じたパターン。振動する長さ(偶数番目)だけを伸縮し、最低 20ms を保つ */
export function feedbackPattern(event: FeedbackEvent, strength: HapticStrength): number[] {
  const scale = STRENGTH_SCALE[strength]
  return HAPTIC_PATTERNS[event].map((ms, index) =>
    index % 2 === 0 ? Math.max(20, Math.round(ms * scale)) : ms,
  )
}

export interface FeedbackOptions {
  /** 振動を使うか(介助者設定の振動の ON/OFF)。緊急の振動と、知らせ方で振動を選んだときの枠移動の振動に効く */
  enabled: boolean
  strength: HapticStrength
  /** 黄色い枠が移るときの知らせ方。緊急の振動には効かない(緊急は常に振動だけ) */
  signal: ScanSignalMode
}

/** 緊急中の周期振動の間隔(ms)。App.tsx の振動タイマーと案内文(guidance.ts)の秒数を一致させる */
export const EMERGENCY_REPEAT_MS = 3000

/** 振動できる端末か。非対応(iOS Safari など)では振動の合図を音で代替する */
export function canVibrate(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
}

function vibrate(pattern: number[]): void {
  try {
    navigator.vibrate(pattern)
  } catch {
    // 振動に失敗しても、表示など他の動作は続ける
  }
}

/**
 * イベントに対応するフィードバックを出す。新しい呼び出しは直前の振動・効果音を置き換える。
 * - scanMove: 知らせ方に従う。音が主で、振動は音の代わり。振動を選んでも振動できない
 *   端末では、合図が消えないよう音で代替する(「振動を使う」が OFF のときは代替せず静かにする)
 * - emergency / emergencyActive / cleared: 音は出さず、振動だけ出す(緊急は警告音を
 *   鳴らさない。Issue #43。机の上の端末が震えると、近くの人が気づく)
 */
export function playFeedback(event: FeedbackEvent, options: FeedbackOptions): void {
  const pattern = feedbackPattern(event, options.strength)
  if (event !== 'scanMove') {
    if (options.enabled && canVibrate()) vibrate(pattern)
    return
  }
  if (options.signal === 'off') return
  const wantsSound = options.signal === 'sound' || options.signal === 'both'
  const wantsVibration = options.signal === 'vibration' || options.signal === 'both'
  const vibratable = canVibrate()
  if (wantsVibration && options.enabled && vibratable) vibrate(pattern)
  // 振動できない端末で振動を選んだときは、音で代替する(合図が消えないように)。
  // ただし「振動を使う」が OFF のときは代替しない(OFF は介助者が振動を止めた意思なので、
  // 音でも出さず静かにする)
  if (wantsSound || (wantsVibration && options.enabled && !vibratable)) {
    playTonePattern(pattern)
  }
}
