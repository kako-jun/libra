// Issue #58/#79: 常時案内(guidance.ts)の表引きテスト。
//
// 本人画面の常時案内 buildScreenNotes は「緊急中の周期振動まわり」だけ(通常時は空配列=帯ごと出さない)。
//   緊急 | 振動設定 | 端末 | 触れる前 | 出る行
//    -   |   -      |  -   |   -      | なし
//    o   |  ON      | 可   |   -      | V 周期振動
//    o   |  ON      | 可   |   o      | V T(再起動後は触れるまで振動なし)
//    o   |  ON      | 不可 |   -      | 「この端末は振動できません」(T は出ない)
//    o   |  OFF     |  -   |   -      | なし
//    -   |  -       |  -   |   o      | T は出ない(緊急でない)
//   compact は同じ行を短縮文言で出す(出る/出ないは不変)。画面(morse を含む)によらず同一(画面は引数に取らない)。
//
import { describe, expect, it } from 'vitest'
import { PATIENT_SCREEN_IDS, type ScreenId } from '../menus'
import { DEFAULT_SETTINGS } from '../settings'
import { EMERGENCY_REPEAT_MS } from '../feedback'
import { buildScreenNotes, type ScreenNotesContext } from '../guidance'

const NO_VIBRATE = 'この端末は振動できません。'
const VIBRATION = '緊急中は3秒ごとに振動します。'
const AWAIT_TOUCH = '画面に触れるかキーを押すと、振動を再開します。'

type SettingsOverride = Partial<typeof DEFAULT_SETTINGS>

// 画面は案内の文言に影響しない(全画面共通)ことを、画面ごとの呼び出しで確かめるための引数
function notes(
  _screen: ScreenId,
  state: Partial<Omit<ScreenNotesContext, 'settings'>> = {},
  settings: SettingsOverride = {},
): string[] {
  return buildScreenNotes({
    emergencyActive: false,
    ...state,
    settings: { ...DEFAULT_SETTINGS, ...settings },
  })
}

const SPEAKING = { auditoryScan: true, voiceMode: 'short' as const }

describe('buildScreenNotes: 状態の表引き', () => {
  it('通常時(緊急なし)は、どの画面でも空(帯ごと出さない)', () => {
    for (const screen of PATIENT_SCREEN_IDS) expect(notes(screen)).toEqual([])
  })

  it('既定設定以外(連打無視・押し方・聴覚スキャン)でも、通常時は空', () => {
    for (const screen of PATIENT_SCREEN_IDS) {
      expect(
        notes(screen, {}, { ...SPEAKING, debounceMs: 1000, minHoldMs: 500, activateOn: 'release' }),
      ).toEqual([])
    }
  })

  it('緊急中は周期振動の1行だけ(押し方・先頭待機は出ない。呼び出し継続・入力直後の補足も書かない)。全画面共通', () => {
    for (const screen of PATIENT_SCREEN_IDS) {
      expect(notes(screen, { emergencyActive: true })).toEqual([VIBRATION])
    }
  })

  it('緊急中かつ振動OFFなら何も出ない', () => {
    expect(notes('home', { emergencyActive: true }, { hapticsEnabled: false })).toEqual([])
  })

  it('緊急復元(触れる前)かつ振動ONのときだけ、再起動後の振動注意が振動の直後に出る', () => {
    expect(notes('home', { emergencyActive: true, vibrationAwaitsTouch: true })).toEqual([
      VIBRATION,
      AWAIT_TOUCH,
    ])
    expect(
      notes(
        'home',
        { emergencyActive: true, vibrationAwaitsTouch: true },
        { hapticsEnabled: false },
      ),
    ).toEqual([])
    expect(notes('home', { emergencyActive: true, vibrationAwaitsTouch: false })).toEqual([
      VIBRATION,
    ])
  })

  it('緊急でなければ「触れる前」でも再起動後の振動注意は出ない', () => {
    expect(notes('home', { vibrationAwaitsTouch: true })).toEqual([])
  })

  it('緊急の振動間隔は EMERGENCY_REPEAT_MS(秒数)と一致する', () => {
    expect(EMERGENCY_REPEAT_MS).toBe(3000)
    expect(notes('home', { emergencyActive: true })).toContain(
      `緊急中は${EMERGENCY_REPEAT_MS / 1000}秒ごとに振動します。`,
    )
  })

  it('どの組み合わせでも絵文字・空文字を含まない', () => {
    const emoji = /\p{Extended_Pictographic}/u
    for (const screen of PATIENT_SCREEN_IDS) {
      for (const emergencyActive of [false, true]) {
        for (const canVibrate of [false, true]) {
          for (const compact of [false, true]) {
            for (const note of notes(screen, {
              emergencyActive,
              canVibrate,
              compact,
              vibrationAwaitsTouch: true,
            })) {
              expect(note.length).toBeGreaterThan(0)
              expect(emoji.test(note)).toBe(false)
            }
          }
        }
      }
    }
  })
})

describe('buildScreenNotes: 低い画面の短縮形・振動できない端末', () => {
  it('compact でも出る行の数と順序は同じで、文言だけが短い', () => {
    const state = { emergencyActive: true, vibrationAwaitsTouch: true }
    const full = notes('home', state)
    const compact = notes('home', { ...state, compact: true })
    expect(compact).toHaveLength(full.length)
    expect(compact).toHaveLength(2)
    for (let i = 0; i < full.length; i += 1) expect(compact[i].length).toBeLessThan(full[i].length)
    expect(compact.join('\n')).toContain('3秒ごと')
    expect(compact.join('\n')).toContain('タッチかキーで振動を再開')
    // 操作に要らない補足は、通常形にも短縮形にも書かない(Issue #110)
    expect(`${full.join('')}${compact.join('')}`).not.toMatch(/入力直後|呼び出し継続/)
  })

  it('振動できない端末では、緊急中の振動案内を出さず「振動できません」という事実を出す', () => {
    const result = notes('home', {
      emergencyActive: true,
      canVibrate: false,
      vibrationAwaitsTouch: true,
    })
    expect(result).toEqual([NO_VIBRATE])
    expect(
      notes('home', { emergencyActive: true, canVibrate: false }, { hapticsEnabled: false }),
    ).toEqual([])
  })
})
