// 入力テスト(Issue #7)の記録と整形。時刻は引数なので、偽の時計は要らない。
import { describe, expect, it } from 'vitest'
import {
  INITIAL_INPUT_TEST,
  formatHold,
  formatKeyName,
  recordKeyDown,
  isInputTestIgnoredKey,
  recordKeyUp,
  releaseInputTest,
  INITIAL_POINTER_TEST,
  formatPointerButton,
  formatPointerHold,
  formatPointerType,
  isPointerPressing,
  recordPointerCancel,
  recordPointerDown,
  recordPointerUp,
  releasePointerTest,
} from '../inputTest'

const down = (key: string, code = key, repeat = false) => ({ key, code, repeat })
const up = (key: string, code = key) => ({ key, code })

describe('Issue #7: recordKeyDown', () => {
  it('初回の keydown は count 1・holdMs null・downAt に時刻が入る', () => {
    const s = recordKeyDown(INITIAL_INPUT_TEST, down('a', 'KeyA'), 1000)
    expect(s.last).toEqual({ key: 'a', code: 'KeyA', repeat: false, holdMs: null, count: 1 })
    expect(s.downAt).toBe(1000)
  })

  it('押しっぱなしの繰り返し(repeat)は count も downAt も変えず、repeat だけ true になる', () => {
    const first = recordKeyDown(INITIAL_INPUT_TEST, down('a', 'KeyA'), 1000)
    const rep = recordKeyDown(first, down('a', 'KeyA', true), 1500)
    expect(rep.last?.count).toBe(1)
    expect(rep.downAt).toBe(1000)
    expect(rep.last?.repeat).toBe(true)
    const rep2 = recordKeyDown(rep, down('a', 'KeyA', true), 2000)
    expect(rep2.last?.count).toBe(1)
    expect(rep2.downAt).toBe(1000)
  })

  it('離さずに別のキーを押しても、repeat でなければ新しい押下として数える', () => {
    const first = recordKeyDown(INITIAL_INPUT_TEST, down('a', 'KeyA'), 1000)
    const second = recordKeyDown(first, down('b', 'KeyB'), 1200)
    expect(second.last?.key).toBe('b')
    expect(second.last?.count).toBe(2)
    expect(second.downAt).toBe(1200)
  })

  it('keydown を受けていない状態の repeat は、新しい押下として数える(downAt が無いので)', () => {
    const s = recordKeyDown(INITIAL_INPUT_TEST, down('a', 'KeyA', true), 300)
    expect(s.last?.count).toBe(1)
    expect(s.downAt).toBe(300)
  })

  it('入力の状態を書き換えない(新しい値を返す)', () => {
    const before = recordKeyDown(INITIAL_INPUT_TEST, down('a', 'KeyA'), 1000)
    const snapshot = JSON.stringify(before)
    recordKeyDown(before, down('b', 'KeyB'), 2000)
    expect(JSON.stringify(before)).toBe(snapshot)
    expect(INITIAL_INPUT_TEST).toEqual({ last: null, downAt: null })
  })
})

describe('Issue #7: recordKeyUp', () => {
  it('keyup で holdMs = 現在時刻 - downAt(四捨五入)になり、downAt は null に戻る', () => {
    const pressed = recordKeyDown(INITIAL_INPUT_TEST, down('a', 'KeyA'), 1000.2)
    const released = recordKeyUp(pressed, up('a', 'KeyA'), 1350.9)
    expect(released.last?.holdMs).toBe(351) // 350.7 → 351
    expect(released.downAt).toBeNull()
    expect(released.last?.count).toBe(1)
  })

  it('繰り返しのあとの keyup は、最初の押下からの時間になる', () => {
    let s = recordKeyDown(INITIAL_INPUT_TEST, down('a', 'KeyA'), 1000)
    s = recordKeyDown(s, down('a', 'KeyA', true), 1500)
    s = recordKeyUp(s, up('a', 'KeyA'), 2500)
    expect(s.last?.holdMs).toBe(1500)
    expect(s.last?.repeat).toBe(true)
  })

  it('keydown を受けずに keyup だけ届いた場合も記録する(holdMs は null、count は 0)', () => {
    const s = recordKeyUp(INITIAL_INPUT_TEST, up('x', 'KeyX'), 500)
    expect(s.last).toEqual({ key: 'x', code: 'KeyX', repeat: false, holdMs: null, count: 0 })
    expect(s.downAt).toBeNull()
  })

  it('押下済みの記録がある状態で downAt が無い keyup(離しが 2 回)は holdMs null になる', () => {
    let s = recordKeyDown(INITIAL_INPUT_TEST, down('a', 'KeyA'), 1000)
    s = recordKeyUp(s, up('a', 'KeyA'), 1100)
    s = recordKeyUp(s, up('a', 'KeyA'), 1200)
    expect(s.last?.holdMs).toBeNull()
    expect(s.last?.count).toBe(1)
  })

  it('時計が戻っても holdMs は負にならない', () => {
    let s = recordKeyDown(INITIAL_INPUT_TEST, down('a', 'KeyA'), 1000)
    s = recordKeyUp(s, up('a', 'KeyA'), 900)
    expect(s.last?.holdMs).toBe(0)
  })

  it('2 回押すと count は 2 になり、2 回目の押下中は holdMs が null に戻る', () => {
    let s = recordKeyDown(INITIAL_INPUT_TEST, down('a', 'KeyA'), 1000)
    s = recordKeyUp(s, up('a', 'KeyA'), 1100)
    expect(s.last?.holdMs).toBe(100)
    s = recordKeyDown(s, down('a', 'KeyA'), 2000)
    expect(s.last?.count).toBe(2)
    expect(s.last?.holdMs).toBeNull()
    expect(s.downAt).toBe(2000)
    s = recordKeyUp(s, up('a', 'KeyA'), 2250)
    expect(s.last?.count).toBe(2)
    expect(s.last?.holdMs).toBe(250)
  })
})

describe('Issue #7: formatKeyName / formatHold', () => {
  it('空文字は「(なし)」、空白は「Space」、それ以外はそのまま', () => {
    expect(formatKeyName('')).toBe('(なし)')
    expect(formatKeyName(' ')).toBe('Space')
    expect(formatKeyName('a')).toBe('a')
    expect(formatKeyName('Enter')).toBe('Enter')
    expect(formatKeyName('AudioVolumeUp')).toBe('AudioVolumeUp')
  })

  it('formatHold は 値あり・押下中・不明の 3 通り', () => {
    expect(formatHold(351, false)).toBe('351 ms')
    expect(formatHold(0, true)).toBe('0 ms') // 値があれば押下中の印より優先
    expect(formatHold(null, true)).toBe('押している間')
    expect(formatHold(null, false)).toBe('不明')
  })
})

describe('Issue #7: 別 code の keyup・解放・Tab', () => {
  it('別の code の keyup は記録するが holdMs は null', () => {
    const d = recordKeyDown(INITIAL_INPUT_TEST, down('a', 'KeyA'), 1000)
    const u = recordKeyUp(d, up('b', 'KeyB'), 1300)
    expect(u.last?.key).toBe('b')
    expect(u.last?.holdMs).toBeNull()
    expect(u.downAt).toBeNull()
  })

  it('releaseInputTest は downAt だけを null にし、結果は残す', () => {
    const d = recordKeyDown(INITIAL_INPUT_TEST, down('a', 'KeyA'), 1000)
    const r = releaseInputTest(d)
    expect(r.downAt).toBeNull()
    expect(r.last).toEqual(d.last)
    expect(releaseInputTest(INITIAL_INPUT_TEST)).toBe(INITIAL_INPUT_TEST)
  })

  it('Tab だけが記録の対象外', () => {
    expect(isInputTestIgnoredKey('Tab')).toBe(true)
    expect(isInputTestIgnoredKey('ArrowRight')).toBe(false)
  })
})

describe('Issue #180: ポインターの記録', () => {
  const ev = (button: number, pointerType = 'mouse', pointerId = 1) => ({
    pointerId,
    button,
    pointerType,
  })

  it('押下で count 1・押している間、離すと押下時間(ms)が出る', () => {
    const d = recordPointerDown(INITIAL_POINTER_TEST, ev(0), 1000)
    expect(d.last).toMatchObject({ button: 0, pointerType: 'mouse', holdMs: null, count: 1 })
    expect(isPointerPressing(d)).toBe(true)
    const u = recordPointerUp(d, ev(0), 1350)
    expect(u.last?.holdMs).toBe(350)
    expect(u.last?.count).toBe(1)
    expect(isPointerPressing(u)).toBe(false)
  })

  it('押すたびに回数が増える(右・中央・戻る・進むも同じ)', () => {
    let s = INITIAL_POINTER_TEST
    for (const b of [0, 1, 2, 3, 4]) {
      s = recordPointerDown(s, ev(b), 0)
      s = recordPointerUp(s, ev(b), 10)
    }
    expect(s.last?.count).toBe(5)
    expect(s.last?.button).toBe(4)
  })

  it('同時押し(別のポインター)は取り違えず、それぞれの時間を出す', () => {
    let s = recordPointerDown(INITIAL_POINTER_TEST, ev(0, 'touch', 1), 1000)
    s = recordPointerDown(s, ev(0, 'touch', 2), 1100)
    s = recordPointerUp(s, ev(0, 'touch', 2), 1500)
    expect(s.last?.holdMs).toBe(400)
    expect(Object.keys(s.downs)).toEqual(['1:0']) // 1 本目はまだ押している
    s = recordPointerUp(s, ev(0, 'touch', 1), 2000)
    expect(s.last?.holdMs).toBe(1000)
    expect(isPointerPressing(s)).toBe(false)
  })

  it('マウスの左右同時押しは、ボタンごとに時間を出す。見つからない解放は同じポインターの押下で補う', () => {
    let s = recordPointerDown(INITIAL_POINTER_TEST, ev(0), 0)
    s = recordPointerDown(s, ev(2), 100)
    s = recordPointerUp(s, ev(2), 300)
    expect(s.last?.holdMs).toBe(200)
    s = recordPointerUp(s, ev(2), 500) // 残りの左の解放がボタン 2 で届いた場合
    expect(s.last?.holdMs).toBe(500)
    expect(isPointerPressing(s)).toBe(false)
  })

  it('押下を受けずに離しだけ届いたときは時間 null・回数 0', () => {
    const u = recordPointerUp(INITIAL_POINTER_TEST, ev(1), 500)
    expect(u.last).toMatchObject({ button: 1, holdMs: null, count: 0, canceled: false })
  })

  it('pointercancel は取り消しとして残り、押下中を解放し、button -1 でも直前のボタンを使う', () => {
    let s = recordPointerDown(INITIAL_POINTER_TEST, ev(2, 'pen'), 0)
    s = recordPointerCancel(s, ev(-1, 'pen'))
    expect(s.last).toMatchObject({ button: 2, canceled: true, holdMs: null, count: 1 })
    expect(isPointerPressing(s)).toBe(false)
    expect(formatPointerHold(s.last!, false)).toBe('取り消し')
  })

  it('取り消しは別のポインターの押下を残す', () => {
    let s = recordPointerDown(INITIAL_POINTER_TEST, ev(0, 'touch', 1), 0)
    s = recordPointerDown(s, ev(0, 'touch', 2), 0)
    s = recordPointerCancel(s, ev(0, 'touch', 2))
    expect(Object.keys(s.downs)).toEqual(['1:0'])
  })

  it('releasePointerTest は押下中だけ解放し、結果は残す', () => {
    const d = recordPointerDown(INITIAL_POINTER_TEST, ev(0), 0)
    const r = releasePointerTest(d)
    expect(isPointerPressing(r)).toBe(false)
    expect(r.last).toEqual(d.last)
    expect(releasePointerTest(INITIAL_POINTER_TEST)).toBe(INITIAL_POINTER_TEST)
  })

  it('入力の state を書き換えない', () => {
    const before = recordPointerDown(INITIAL_POINTER_TEST, ev(0), 0)
    const snapshot = JSON.stringify(before)
    recordPointerUp(before, ev(0), 10)
    recordPointerCancel(before, ev(0))
    expect(JSON.stringify(before)).toBe(snapshot)
  })

  it('整形: ボタン名・種別・押している間', () => {
    expect(formatPointerButton(0, 'mouse')).toBe('左')
    expect(formatPointerButton(1, 'mouse')).toBe('中央')
    expect(formatPointerButton(2, 'mouse')).toBe('右')
    expect(formatPointerButton(3, 'mouse')).toBe('戻る')
    expect(formatPointerButton(4, 'mouse')).toBe('進む')
    expect(formatPointerButton(0, 'touch')).toBe('タッチ')
    expect(formatPointerButton(0, 'pen')).toBe('ペン先')
    expect(formatPointerButton(2, 'pen')).toBe('右（ペンのボタン）')
    expect(formatPointerButton(5, 'pen')).toBe('ペンの消しゴム')
    expect(formatPointerButton(7, 'mouse')).toBe('その他（button 7）')
    expect(formatPointerType('touch')).toBe('タッチ（touch）')
    expect(formatPointerType('')).toBe('(なし)')
    const rec = recordPointerDown(INITIAL_POINTER_TEST, ev(0), 0).last!
    expect(formatPointerHold(rec, true)).toBe('押している間')
    expect(formatPointerHold(rec, false)).toBe('不明')
  })
})

describe('Issue #180: レビュー指摘', () => {
  const ev = (button: number, pointerType = 'mouse', pointerId = 1) => ({
    pointerId,
    button,
    pointerType,
  })

  it('複数ポインターで、取り消されたポインターのボタンを downs から復元する', () => {
    let s = recordPointerDown(INITIAL_POINTER_TEST, ev(2, 'pen', 1), 0)
    s = recordPointerDown(s, ev(0, 'touch', 2), 10) // last は別のポインター
    s = recordPointerCancel(s, ev(-1, 'pen', 1))
    expect(s.last).toMatchObject({ pointerId: 1, button: 2, canceled: true })
    expect(isPointerPressing(s)).toBe(false) // 取り消された 1 は押していない(2 は押しているが表示対象ではない)
  })

  it('isPointerPressing は表示中のポインターが押されているときだけ true', () => {
    let s = recordPointerDown(INITIAL_POINTER_TEST, ev(0, 'touch', 1), 0)
    s = recordPointerUp(s, ev(0, 'touch', 2), 5) // 離しだけ(last は pointerId 2)
    expect(s.last).toMatchObject({ pointerId: 2, holdMs: null, count: 1 })
    expect(isPointerPressing(s)).toBe(false) // 1 は押しているが、表示中は 2
    expect(isPointerPressing(INITIAL_POINTER_TEST)).toBe(false)
    const only = recordPointerUp(INITIAL_POINTER_TEST, ev(0), 5)
    expect(isPointerPressing(only)).toBe(false)
  })

  it('同じ pointerId の再 pointerdown は押下時刻を更新し、回数を数える', () => {
    let s = recordPointerDown(INITIAL_POINTER_TEST, ev(0), 0)
    s = recordPointerDown(s, ev(0), 5000)
    s = recordPointerUp(s, ev(0), 5200)
    expect(s.last).toMatchObject({ holdMs: 200, count: 2 })
  })
})
