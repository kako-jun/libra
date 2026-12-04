// 本人へのフィードバック(触覚出力)。入力の結果を、他人の反応なしに本人が知るための層。
// 正本: docs/requirements.md §7.1 / Issue #13
//
// パターンはここに集約する。Vibration API に非対応の端末(iOS Safari など)では、
// 同じパターンを短い効果音で代替できる。効果音を鳴らすかどうかは、介助者設定の
// 効果音の項目だけで決まる(振動の ON/OFF とも音声モードとも連動しない)。

import { playTonePattern } from './tone'

export type FeedbackEvent =
  /** 入力が受理された(項目を実行した) */
  | 'accepted'
  /** 伝達した(はい・いいえ・緊急以外) */
  | 'message'
  | 'yes'
  | 'no'
  /** 緊急色の伝達(痛い場所の「胸」、緊急の詳細など) */
  | 'urgentMessage'
  /** 緊急を呼び出した */
  | 'emergency'
  /** 緊急の呼び出し中。一定周期で繰り返し、まだ続いていることを知らせる */
  | 'emergencyActive'
  /** 介助者が緊急を解除した */
  | 'cleared'
  /** 伝達済み(介助者の応答を受信したとき。#9 で使う) */
  | 'delivered'

/** 振動の強さ。パターンの「振動する長さ」だけを伸縮する(合間は変えない) */
export type HapticStrength = 'light' | 'standard' | 'strong'

export const HAPTIC_STRENGTHS: HapticStrength[] = ['light', 'standard', 'strong']

/**
 * 効果音の鳴らし方。fallback=振動できない端末でだけ振動の代わりに鳴らす、
 * always=振動と一緒にいつも鳴らす、never=鳴らさない
 */
export type HapticSoundMode = 'fallback' | 'always' | 'never'

export const HAPTIC_SOUND_MODES: HapticSoundMode[] = ['fallback', 'always', 'never']

const STRENGTH_SCALE: Record<HapticStrength, number> = {
  light: 0.6,
  standard: 1,
  strong: 1.6,
}

/**
 * 標準の強さでのパターン(ms。振動・休止・振動…の順)。
 * 受理は軽く短く、はい=長め1回、いいえ=長め2回、緊急は長く3回、緊急の呼び出し中は小さく3回、
 * 解除は長い1回、のように
 * どれも互いに区別できるようにする(feedback.test.ts で重複がないことを確認)。
 */
export const HAPTIC_PATTERNS: Record<FeedbackEvent, number[]> = {
  accepted: [20],
  message: [40],
  yes: [120],
  no: [120, 100, 120],
  urgentMessage: [60, 40, 60],
  emergency: [300, 120, 300, 120, 300],
  emergencyActive: [50, 60, 50, 60, 50],
  cleared: [500],
  delivered: [100, 80, 100, 80, 100, 80, 100],
}

/** 強さに応じたパターン。振動する長さ(偶数番目)だけを伸縮し、最低 10ms を保つ */
export function feedbackPattern(event: FeedbackEvent, strength: HapticStrength): number[] {
  const scale = STRENGTH_SCALE[strength]
  return HAPTIC_PATTERNS[event].map((ms, index) =>
    index % 2 === 0 ? Math.max(20, Math.round(ms * scale)) : ms,
  )
}

export interface FeedbackOptions {
  enabled: boolean
  strength: HapticStrength
  /** 効果音の鳴らし方。振動の ON/OFF(enabled)とも音声モードとも連動しない */
  sound: HapticSoundMode
}

/** 緊急中の周期振動の間隔(ms)。App.tsx の振動タイマーと案内文(guidance.ts)の秒数を一致させる */
export const EMERGENCY_REPEAT_MS = 3000

/** 振動できる端末か。非対応(iOS Safari など)なら効果音で代替する */
export function canVibrate(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
}

/** 緊急は警告音を鳴らさない(#43)。静かな視覚表示と振動で伝え、効果音も重ねない */
const SILENT_TONE_EVENTS: FeedbackEvent[] = ['emergency', 'emergencyActive']

/** イベントに対応するフィードバックを出す。新しい呼び出しは直前の振動・効果音を置き換える。 */
export function playFeedback(event: FeedbackEvent, options: FeedbackOptions): void {
  const pattern = feedbackPattern(event, options.strength)
  const vibratable = canVibrate()
  // 振動は、介助者設定で振動が ON のときだけ出す
  if (options.enabled && vibratable) {
    try {
      navigator.vibrate(pattern)
    } catch {
      // 振動に失敗しても、表示など他の動作は続ける
    }
  }
  if (SILENT_TONE_EVENTS.includes(event)) return
  // 効果音: 鳴らすかどうかは効果音の項目だけで決まる。振動の ON/OFF とも
  // 音声モードとも連動しない。fallback は振動できない端末でだけ鳴らす
  if (options.sound === 'always' || (options.sound === 'fallback' && !vibratable)) {
    playTonePattern(pattern)
  }
}
