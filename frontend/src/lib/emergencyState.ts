// 緊急状態の localStorage 保存・復元。再読み込み・再起動後も介助者の解除まで残すため。
// 正本: docs/requirements.md §4.3
// 設定用のルートキー `libra`（settings.ts）とは別キー。設定のリセット・検証と混ぜない。
// 有効期限は設けない（誤報の害より見逃しの害が大きい）。

import type { Tone } from './menus'

export interface EmergencyState {
  /** 緊急が有効か。保存されるのは true のときだけ */
  active: true
  /** 緊急の詳細（苦しい/痛い等）。積み上げ式・重複なし */
  details: string[]
  /** 緊急中に選ばれた直前の通常伝達（保存形式互換のためキー名は sub のまま） */
  sub: string | null
  /** sub の色が赤のときだけ持つ(Issue #135。再起動後も内容の色で表示する) */
  subTone?: 'urgent'
}

/** 詳細 1 件の長さの上限(文字数)と、積める件数の上限。保存・復元と raiseEmergency が共有する */
export const EMERGENCY_DETAIL_MAX_LENGTH = 40
export const EMERGENCY_DETAILS_MAX_COUNT = 30

export const EMERGENCY_STORAGE_KEY = 'libra:emergency'

/** 未知の値を EmergencyState へ丸める。active が true でない・型違いは null（通常起動）。 */
export function normalizeEmergencyState(input: unknown): EmergencyState | null {
  if (typeof input !== 'object' || input === null) return null
  const raw = input as Record<string, unknown>
  if (raw.active !== true) return null
  // 詳細は固定の緊急の詳細に限らない(赤い定型文のラベルや痛みの文も入る。介助者が編集したラベルも
  // 再読み込みの後に帯へ残す)。空でない文字列を、1 件 40 文字まで・30 件まで・重なりなしで受け入れる
  const details = (Array.isArray(raw.details) ? raw.details : [])
    .filter(
      (d): d is string =>
        typeof d === 'string' && d.length > 0 && d.length <= EMERGENCY_DETAIL_MAX_LENGTH,
    )
    .filter((d, i, all) => all.indexOf(d) === i)
    .slice(0, EMERGENCY_DETAILS_MAX_COUNT)
  const sub = typeof raw.sub === 'string' ? raw.sub : null
  return {
    active: true,
    details,
    sub,
    ...(sub !== null && raw.subTone === 'urgent' ? { subTone: 'urgent' as const } : {}),
  }
}

/** 保存された緊急状態を読む。無い・壊れている・localStorage が使えない場合は null。 */
export function loadEmergencyState(): EmergencyState | null {
  try {
    const raw = window.localStorage.getItem(EMERGENCY_STORAGE_KEY)
    if (!raw) return null
    return normalizeEmergencyState(JSON.parse(raw))
  } catch {
    return null
  }
}

/** 緊急状態を保存する。例外は握りつぶす。 */
export function saveEmergencyState(state: {
  details: string[]
  sub: string | null
  subTone?: Tone
}): void {
  try {
    const value: EmergencyState = {
      active: true,
      details: state.details,
      sub: state.sub,
      ...(state.subTone === 'urgent' ? { subTone: 'urgent' as const } : {}),
    }
    window.localStorage.setItem(EMERGENCY_STORAGE_KEY, JSON.stringify(value))
  } catch {
    // 保存できなくても緊急表示は動き続ける
  }
}

/** 保存された緊急状態を消す。緊急解除で呼ぶ。例外は握りつぶす。 */
export function clearEmergencyState(): void {
  try {
    window.localStorage.removeItem(EMERGENCY_STORAGE_KEY)
  } catch {
    // 消せなくても通常動作を続ける
  }
}
