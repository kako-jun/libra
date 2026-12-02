import { describe, expect, it } from 'vitest'
import {
  RECENT_INPUT_MS,
  computeBusy,
  isAppBusy,
  isEmergencyHeld,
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
}

describe('computeBusy', () => {
  it('何も無ければ busy でない', () => {
    expect(computeBusy(IDLE)).toBe(false)
  })

  it.each<[string, Partial<BusyState>]>([
    ['文字盤の未送信テキスト', { letterText: 'あ' }],
    ['モールスの未送信テキスト', { morseText: 'あ' }],
    ['モールスの入力途中の符号', { morseCode: '・－' }],
    ['モールスの長押し中', { morseHolding: true }],
    ['長押しの進捗中', { holdProgressing: true }],
    ['スイッチ押下中', { inputHeld: true }],
    ['介助者メニュー(入力テスト含む)', { caregiverMenuOpen: true }],
    ['痛み部位選択など階層の途中', { screen: 'painIntensity' }],
    ['直近の入力', { sinceLastInputMs: RECENT_INPUT_MS - 1 }],
  ])('%s の間は busy', (_name, patch) => {
    expect(computeBusy({ ...IDLE, ...patch })).toBe(true)
  })

  it('直近の入力から時間が経てば busy でない', () => {
    expect(computeBusy({ ...IDLE, sinceLastInputMs: RECENT_INPUT_MS })).toBe(false)
  })
})

describe('registerAppBusy', () => {
  it('未登録は false、登録後は probe の値、解除で false に戻る', () => {
    expect(isAppBusy()).toBe(false)
    expect(isEmergencyHeld()).toBe(false)
    const off = registerAppBusy({ busy: () => true, emergency: () => true })
    expect(isAppBusy()).toBe(true)
    expect(isEmergencyHeld()).toBe(true)
    off()
    expect(isAppBusy()).toBe(false)
    expect(isEmergencyHeld()).toBe(false)
  })
})
