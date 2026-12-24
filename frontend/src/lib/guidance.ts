// 画面下の固定案内(.screen-notes: 緊急中の振動だけ)の文言。
// 正本: docs/requirements.md §4.1.2 の「常時案内」表 / Issue #58
//
// 方針: 暗黙の操作は作らない。ただし画面を見れば分かることは書かず、見ても分からない挙動だけを書く
// (本人画面は緊急中の振動だけ。介助者メニューに動作の説明は置かない。Issue #239)。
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

/**
 * 本人画面の下に常時出す案内。緊急中の周期振動まわりだけ(Issue #79)。
 * 順序は固定: 周期振動 → 再起動後は触れるまで振動なし / 振動できない端末。通常時は空配列(帯ごと出さない)。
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
