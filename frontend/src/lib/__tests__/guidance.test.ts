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
// 設定依存の挙動 buildBehaviorNotes / buildBehaviorNoteMap(介助者メニューの各設定の下に出す説明。Issue #111)。順序: D → H → A
//   連打無視 0 / >0      | D は >0 のときだけ
//   押下下限 0, press    | H なし
//   押下下限 0, release  | H=「押して離すと決まります」
//   押下下限>0, press    | H=「◯秒以上押し続けると」(いずれの H も末尾に「押している間に画面やタイルの並びが変わると、その押し方は数えません。モールス入力には当てはまりません。」。D も末尾に「モールス入力には当てはまりません」)
//   これらは介助者メニュー(スクロールできる)に出すので短縮形を持たない
//   押下下限>0, release  | H=「◯秒以上押し続けて離すと」
//   聴覚スキャン ON/OFF  | A は ON かつ音声モード short/full のときだけ(off/tone なら出ない)
//   先頭待機は、見れば分かるのでどこにも書かない
import { describe, expect, it } from 'vitest'
import { PATIENT_SCREEN_IDS, type ScreenId } from '../menus'
import { DEFAULT_SETTINGS } from '../settings'
import { EMERGENCY_REPEAT_MS } from '../feedback'
import {
  buildBehaviorNoteMap,
  buildBehaviorNotes,
  buildScreenNotes,
  formatSeconds,
  type BehaviorNotesContext,
  type ScreenNotesContext,
} from '../guidance'

const NO_VIBRATE = 'この端末は振動できません。'
const VIBRATION = '緊急中は3秒ごとに振動します。'
const AWAIT_TOUCH = '画面に触れるかキーを押すと、振動を再開します。'
const DEBOUNCE_DEFAULT =
  '0.5秒以内に続けて押しても数えません。うっかり二度押しするのを防ぐためです。画面が切り替わった直後も同じです。モールス入力には当てはまりません。'
const AUDITORY =
  '伝えたことの読み上げは、途中で切れません。枠が移るたびの読み上げは、伝えたことの読み上げが終わってから始まります。ただし、読み上げがとても長く続くときは、安全のため、途中で終わることがあります。'
const SCREEN_CHANGE = '押している間に画面やタイルの並びが変わると、その押し方は数えません。モールス入力には当てはまりません。'

type SettingsOverride = Partial<ScreenNotesContext['settings'] & BehaviorNotesContext['settings']>
type BehaviorOverride = Partial<BehaviorNotesContext['settings']>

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

function behavior(settings: BehaviorOverride = {}): string[] {
  return buildBehaviorNotes({ settings: { ...DEFAULT_SETTINGS, ...settings } })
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

describe('buildBehaviorNotes: 設定の表引き', () => {
  it('既定設定は連打無視の1行だけ', () => {
    expect(behavior()).toEqual([DEBOUNCE_DEFAULT])
  })

  it('連打無視 0 なら出ず、>0 なら秒数に追従する(0.05 秒刻みも丸めない)', () => {
    expect(behavior({ debounceMs: 0 })).toEqual([])
    expect(behavior({ debounceMs: 1200 })[0]).toBe(
      '1.2秒以内に続けて押しても数えません。うっかり二度押しするのを防ぐためです。画面が切り替わった直後も同じです。モールス入力には当てはまりません。',
    )
    expect(behavior({ debounceMs: 1 })[0]).toContain('0.01秒未満以内')
    expect(behavior({ debounceMs: 50 })[0]).toContain('0.05秒以内')
    expect(behavior({ debounceMs: 250 })[0]).toContain('0.25秒以内')
  })

  const holdCases: Array<[number, 'press' | 'release', string | null]> = [
    [0, 'press', null],
    [0, 'release', `押して離すと決まります。押した瞬間は決まりません。${SCREEN_CHANGE}`],
    [500, 'press', `0.5秒以上押し続けると決まります。短く押しただけでは数えません。${SCREEN_CHANGE}`],
    [
      500,
      'release',
      `0.5秒以上押し続けて離すと決まります。短く押しただけでは数えません。${SCREEN_CHANGE}`,
    ],
    [
      2000,
      'release',
      `2.0秒以上押し続けて離すと決まります。短く押しただけでは数えません。${SCREEN_CHANGE}`,
    ],
    [1, 'press', `0.01秒未満以上押し続けると決まります。短く押しただけでは数えません。${SCREEN_CHANGE}`],
  ]
  for (const [minHoldMs, activateOn, expected] of holdCases) {
    it(`押下下限 ${minHoldMs}ms × ${activateOn}: ${expected ?? '行なし'}`, () => {
      expect(behavior({ debounceMs: 0, minHoldMs, activateOn })).toEqual(expected ? [expected] : [])
    })
  }

  it('聴覚スキャンONのときだけ読み上げ割り込み抑止の案内が出る', () => {
    expect(behavior({ debounceMs: 0, ...SPEAKING })).toEqual([AUDITORY])
    expect(behavior({ debounceMs: 0, auditoryScan: true, voiceMode: 'full' })).toEqual([AUDITORY])
    expect(behavior({ auditoryScan: false, voiceMode: 'short' })).not.toContain(AUDITORY)
  })

  it('音声モードが OFF・効果音だけのときは、聴覚スキャン ON でも読み上げ案内は出ない(読み上げが無いため)', () => {
    for (const voiceMode of ['off', 'tone'] as const) {
      expect(behavior({ auditoryScan: true, voiceMode })).not.toContain(AUDITORY)
    }
  })

  it('先頭待機は、どの設定でも書かない', () => {
    const all = behavior({ debounceMs: 300, minHoldMs: 400, activateOn: 'release', ...SPEAKING })
    expect(all.join('')).not.toContain('先頭')
  })

  it('全部入りの順序: 連打 → 押し方 → 聴覚', () => {
    expect(
      behavior({ debounceMs: 300, minHoldMs: 400, activateOn: 'release', ...SPEAKING }),
    ).toEqual([
      '0.3秒以内に続けて押しても数えません。うっかり二度押しするのを防ぐためです。画面が切り替わった直後も同じです。モールス入力には当てはまりません。',
      `0.4秒以上押し続けて離すと決まります。短く押しただけでは数えません。${SCREEN_CHANGE}`,
      AUDITORY,
    ])
  })

  it('連打無視・押し方の行にはモールス入力に当てはまらない旨が付き、読み上げの行には付かない', () => {
    const all = behavior({ minHoldMs: 800, activateOn: 'release', ...SPEAKING })
    expect(all).toHaveLength(3)
    expect(all[0]).toContain('モールス入力には当てはまりません')
    expect(all[1]).toContain('モールス入力には当てはまりません')
    expect(all[2]).not.toContain('モールス')
    expect(behavior({ debounceMs: 0, activateOn: 'release' })[0]).toContain('モールス入力には当てはまりません')
  })

  it('buildBehaviorNoteMap は原因の設定ごとに分けて持ち、該当しない項目は持たない(Issue #111)', () => {
    const ctx = (o: BehaviorOverride) => ({ settings: { ...DEFAULT_SETTINGS, ...o } })
    expect(buildBehaviorNoteMap(ctx({ debounceMs: 0, minHoldMs: 0, activateOn: 'press' }))).toEqual(
      {},
    )
    expect(
      buildBehaviorNoteMap(
        ctx({ debounceMs: 300, minHoldMs: 400, activateOn: 'release', ...SPEAKING }),
      ),
    ).toEqual({
      debounce: '0.3秒以内に続けて押しても数えません。うっかり二度押しするのを防ぐためです。画面が切り替わった直後も同じです。モールス入力には当てはまりません。',
      hold: `0.4秒以上押し続けて離すと決まります。短く押しただけでは数えません。${SCREEN_CHANGE}`,
      speech: AUDITORY,
    })
  })

  it('スクロールできる介助者メニュー用なので短縮形を持たない(理由の語も残る)', () => {
    expect(behavior()[0]).toContain('防ぐため')
  })
})

describe('formatSeconds', () => {
  it('100ms 刻みは小数1桁、それ以外は小数2桁で丸めない', () => {
    expect(formatSeconds(500)).toBe('0.5秒')
    expect(formatSeconds(2000)).toBe('2.0秒')
    expect(formatSeconds(50)).toBe('0.05秒')
    expect(formatSeconds(1050)).toBe('1.05秒')
    expect(formatSeconds(0)).toBe('0.0秒')
    expect(formatSeconds(5)).toBe('0.01秒未満')
  })
})
