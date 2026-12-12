// 画面下の固定案内(.screen-notes: 緊急中の振動だけ)と、介助者メニュー「選び方」タブの
// 原因の設定の下に出す動作の説明の文言。
// 正本: docs/requirements.md §4.1.2 の「常時案内」表 / Issue #58
//
// 方針: 暗黙の操作は作らない。ただし画面を見れば分かることは書かず、見ても分からない挙動だけを書く
// (本人画面は緊急中の振動、介助者メニューは設定に応じた動作の説明。上部の固定帯は Issue #138 で削除した)。
// 本人や介助者が任意に隠せる操作は設けない。副作用なし(テストしやすいよう文字列だけ返す)。
// compact は低い画面(高さ500px以下)か狭い画面(幅480px以下)用の短縮形。出す・出さないは変えず、
// 省くのは「理由」の語だけ。操作に関わる事実(何が起きるか・何をしても反応しない条件)は短縮形でも残す
// (本人は画面をスクロールできないため、帯が格子を押し潰さないようにする)。

import { EMERGENCY_REPEAT_MS } from './feedback'
import { t } from './i18n'
import type { Settings } from './settings'

export interface ScreenNotesContext {
  emergencyActive: boolean
  /** 再起動で復元した緊急で、ブラウザがまだ振動を許していない(画面に一度も触れていない)状態 */
  vibrationAwaitsTouch?: boolean
  /** 端末が振動できるか(navigator.vibrate の有無)。省略時は振動できるものとして扱う */
  canVibrate?: boolean
  /** 低い画面(高さ500px以下)・狭い画面(幅480px以下)用の短縮文言。理由は省くが、操作と条件の事実は残す */
  compact?: boolean
  settings: Pick<Settings, 'hapticsEnabled'>
}

/** 見ても分からない設定依存の挙動を、介助者メニューに出すための文脈 */
export interface BehaviorNotesContext {
  settings: Pick<Settings, 'debounceMs' | 'minHoldMs' | 'activateOn' | 'auditoryScan' | 'voiceMode'>
}

/**
 * 秒数の表示。100ms 刻みは小数1桁、それ以外(0.05 秒刻みなど)は小数2桁にして、
 * 丸めで実際の設定値とずれないようにする(0.05 秒が「0.1秒」と出ない)。
 */
export function formatSeconds(ms: number): string {
  const rounded = Math.round(ms)
  if (rounded > 0 && rounded < 10) return t('0.01秒未満')
  return t('{value}秒', { value: (rounded / 1000).toFixed(rounded % 100 === 0 ? 1 : 2) })
}

// 連打無視・押し方はモールス入力には当てはまらない(モールスの凡例に独自の規則がある)
const screenChangeNote = () =>
  t(
    '押している間に画面やパネルの並びが変わると、その押し方は数えません。モールス入力には当てはまりません。',
  )

/**
 * 本人画面の下に常時出す案内。緊急中の周期振動まわりだけ(Issue #79)。
 * 順序は固定: 周期振動 → 再起動後は触れるまで振動なし / 振動できない端末。通常時は空配列(帯ごと出さない)。
 * 設定の細かい説明は buildBehaviorNotes で介助者メニューへ出す。
 */
export function buildScreenNotes(context: ScreenNotesContext): string[] {
  const { emergencyActive, vibrationAwaitsTouch, settings } = context
  const compact = context.compact === true
  const canVibrate = context.canVibrate !== false
  const notes: string[] = []

  if (emergencyActive && settings.hapticsEnabled) {
    if (canVibrate) {
      // Issue #110: 操作に要らない補足(呼び出し継続の合図・入力直後は休む)は書かない
      const interval = EMERGENCY_REPEAT_MS / 1000
      notes.push(
        compact
          ? t('緊急中は{interval}秒ごとに振動。', { interval })
          : t('緊急中は{interval}秒ごとに振動します。', { interval }),
      )
      if (vibrationAwaitsTouch) {
        // 再起動後に振動を再開するための操作。これは必要なので残す
        notes.push(
          compact
            ? t('タッチかキーで振動を再開。')
            : t('画面に触れるかキーを押すと、振動を再開します。'),
        )
      }
    } else {
      notes.push(t('この端末は振動できません。'))
    }
  }
  return notes
}

/** 設定に応じた挙動の説明を、原因の設定ごとに分けたもの。該当しない項目は持たない */
export interface BehaviorNoteMap {
  /** 連打を数えない時間(「選び方」タブの「連打を数えない時間」の下) */
  debounce?: string
  /** 押し方(「押す時間の下限」「決定のタイミング」の下) */
  hold?: string
  /** 読み上げの割り込み(「枠が移るたびに読み上げる」の下) */
  speech?: string
}

/**
 * 見ても分からない、設定に応じた挙動の説明。介助者メニューでは、原因の設定のすぐ下に出す(Issue #111。
 * 以前は旧「状態」タブの「いまの動作」にまとめていた)。スクロールできるので短縮形は持たない。
 */
export function buildBehaviorNoteMap(context: BehaviorNotesContext): BehaviorNoteMap {
  const { settings } = context
  const map: BehaviorNoteMap = {}

  if (settings.debounceMs > 0) {
    const s = formatSeconds(settings.debounceMs)
    map.debounce = t(
      '{s}以内に続けて押しても数えません。うっかり二度押しするのを防ぐためです。画面が切り替わった直後も同じです。モールス入力には当てはまりません。',
      { s },
    )
  }
  if (settings.minHoldMs > 0) {
    const s = formatSeconds(settings.minHoldMs)
    map.hold =
      settings.activateOn === 'release'
        ? `${t('{s}以上押し続けて離すと決まります。短く押しただけでは数えません。', { s })}${screenChangeNote()}`
        : `${t('{s}以上押し続けると決まります。短く押しただけでは数えません。', { s })}${screenChangeNote()}`
  } else if (settings.activateOn === 'release') {
    map.hold = `${t('押して離すと決まります。押した瞬間は決まりません。')}${screenChangeNote()}`
  }
  // 伝達の読み上げは、スキャン読み上げに割り込まれて途中で切れることはない(Issue #101。
  // App.tsx の伝達ガード)。ただし保険の上限タイマーで解除されると切れることがあるので、
  // その例外は平易に添える(仕組みの詳細は requirements §7)。読み上げ自体が出るのは
  // 音声モードが「短く/全部」のときだけ
  if (settings.auditoryScan && (settings.voiceMode === 'short' || settings.voiceMode === 'full')) {
    map.speech = t(
      '伝えたことの読み上げは、途中で切れません。枠が移るたびの読み上げは、伝えたことの読み上げが終わってから始まります。ただし、読み上げがとても長く続くときは、安全のため、途中で終わることがあります。',
    )
  }
  return map
}

/** buildBehaviorNoteMap を固定順(連打無視 → 押し方 → 読み上げの割り込み)の配列にしたもの。該当しなければ空配列 */
export function buildBehaviorNotes(context: BehaviorNotesContext): string[] {
  const map = buildBehaviorNoteMap(context)
  return [map.debounce, map.hold, map.speech].filter((note): note is string => note !== undefined)
}
