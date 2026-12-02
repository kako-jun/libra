import { describe, expect, it } from 'vitest'
import {
  RECENT_INPUT_MS,
  computeBusy,
  isAppBusy,
  isEmergencyHeld,
  isInputActive,
  registerAppBusy,
  type BusyState,
} from '../appBusy'

const IDLE: BusyState = {
  letterText: '',
  morseText: '',
  morseCode: '',
  morseHolding: false,
  holdProgressing: false,
  inputHeld: false,
  caregiverMenuOpen: false,
  screen: 'home',
  sinceLastInputMs: Number.POSITIVE_INFINITY,
  speaking: false,
}

describe('computeBusy', () => {
  it('何も無ければ none', () => {
    expect(computeBusy(IDLE)).toBe('none')
  })

  it.each<[string, Partial<BusyState>]>([
    ['文字盤の未送信テキスト', { letterText: 'あ' }],
    ['モールスの未送信テキスト', { morseText: 'あ' }],
    ['モールスの入力途中の符号', { morseCode: '・－' }],
    ['モールスの長押し中', { morseHolding: true }],
    ['長押しの進捗中', { holdProgressing: true }],
    ['スイッチ押下中', { inputHeld: true }],
  ])('%s は hard（上限なしで待つ）', (_name, patch) => {
    expect(computeBusy({ ...IDLE, ...patch })).toBe('hard')
  })

  it.each<[string, Partial<BusyState>]>([
    ['介助者メニュー(入力テスト含む)', { caregiverMenuOpen: true }],
    ['痛み部位選択など階層の途中', { screen: 'painIntensity' }],
    ['直近の入力', { sinceLastInputMs: RECENT_INPUT_MS - 1 }],
    ['読み上げ中', { speaking: true }],
  ])('%s は soft（上限つきで待つ）', (_name, patch) => {
    expect(computeBusy({ ...IDLE, ...patch })).toBe('soft')
  })

  it('hard と soft が重なれば hard', () => {
    expect(computeBusy({ ...IDLE, letterText: 'あ', screen: 'letters' })).toBe('hard')
  })

  it('直近の入力から時間が経てば none', () => {
    expect(computeBusy({ ...IDLE, sinceLastInputMs: RECENT_INPUT_MS })).toBe('none')
  })
})

describe('registerAppBusy', () => {
  it('未登録は none/false、登録後は probe の値、解除で false に戻る', () => {
    expect(isAppBusy()).toBe('none')
    expect(isEmergencyHeld()).toBe(false)
    const off = registerAppBusy({ busy: () => 'soft', emergency: () => true })
    expect(isAppBusy()).toBe('soft')
    expect(isEmergencyHeld()).toBe(true)
    off()
    expect(isAppBusy()).toBe('none')
    expect(isEmergencyHeld()).toBe(false)
  })
})

describe('isInputActive', () => {
  it('直近 5 秒以内の入力だけ true。未登録・probe 省略は false', () => {
    expect(isInputActive()).toBe(false)
    let since = 1000
    const off = registerAppBusy({
      busy: () => 'none',
      emergency: () => false,
      sinceLastInputMs: () => since,
    })
    expect(isInputActive()).toBe(true)
    since = 5000
    expect(isInputActive()).toBe(false)
    off()
    const off2 = registerAppBusy({ busy: () => 'none', emergency: () => false })
    expect(isInputActive()).toBe(false)
    off2()
  })
})
