import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EMERGENCY_STORAGE_KEY,
  clearEmergencyState,
  loadEmergencyState,
  normalizeEmergencyState,
  saveEmergencyState,
} from '../emergencyState'

describe('emergencyState', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('保存→読み出しで復元でき、解除で消える', () => {
    saveEmergencyState({ details: ['苦しい'], sub: 'はい' })
    expect(loadEmergencyState()).toEqual({ active: true, details: ['苦しい'], sub: 'はい' })
    clearEmergencyState()
    expect(loadEmergencyState()).toBeNull()
  })

  it('不正 JSON・型違いは null で例外を出さない', () => {
    window.localStorage.setItem(EMERGENCY_STORAGE_KEY, '{broken')
    expect(loadEmergencyState()).toBeNull()
    expect(normalizeEmergencyState({ active: 'yes' })).toBeNull()
    expect(normalizeEmergencyState(null)).toBeNull()
    expect(
      normalizeEmergencyState({ active: true, details: [1, '痛い', '痛い', 'ふめい'], sub: 3 }),
    ).toEqual({
      active: true,
      details: ['痛い', 'ふめい'],
      sub: null,
    })
  })

  it('details は固定の緊急の詳細に限らず、空でない文字列を 40 文字まで・30 件まで・重なりなしで受け入れる(#203)', () => {
    expect(
      normalizeEmergencyState({
        active: true,
        details: ['苦しい', '', '胸がとても痛い', '来てほしい', '苦しい', 3, 'あ'.repeat(41)],
        sub: null,
      })?.details,
    ).toEqual(['苦しい', '胸がとても痛い', '来てほしい'])
    expect(
      normalizeEmergencyState({ active: true, details: ['あ'.repeat(40)], sub: null })?.details,
    ).toEqual(['あ'.repeat(40)])
    const many = Array.from({ length: 40 }, (_, i) => `言葉${i}`)
    expect(normalizeEmergencyState({ active: true, details: many, sub: null })?.details).toEqual(
      many.slice(0, 30),
    )
  })

  it('保存形式は libra:emergency に {active:true, details, sub} で、設定キー libra とは別', () => {
    saveEmergencyState({ details: ['痛い'], sub: null })
    expect(EMERGENCY_STORAGE_KEY).toBe('libra:emergency')
    expect(JSON.parse(window.localStorage.getItem('libra:emergency') as string)).toEqual({
      active: true,
      details: ['痛い'],
      sub: null,
    })
    expect(window.localStorage.getItem('libra')).toBeNull()
  })

  it('空・object でない JSON・active が true 以外は通常起動、details が配列でなければ空に丸める', () => {
    expect(loadEmergencyState()).toBeNull()
    for (const v of ['[]', '"x"', '123', 'null', '{"active":false}', '{"active":"true"}', '{}']) {
      window.localStorage.setItem(EMERGENCY_STORAGE_KEY, v)
      expect(loadEmergencyState()).toBeNull()
    }
    window.localStorage.setItem(EMERGENCY_STORAGE_KEY, '{"active":true,"details":"x","sub":"はい"}')
    expect(loadEmergencyState()).toEqual({ active: true, details: [], sub: 'はい' })
  })

  it('Issue #135: 直前の伝達が赤のときだけ subTone を保存し、復元する', () => {
    saveEmergencyState({ details: [], sub: '胸がとても痛いです。', subTone: 'urgent' })
    expect(loadEmergencyState()?.subTone).toBe('urgent')
    saveEmergencyState({ details: [], sub: 'はい。', subTone: 'neutral' })
    expect(loadEmergencyState()).toEqual({ active: true, details: [], sub: 'はい。' })
    // sub が無い・未知の値は通常の色
    for (const raw of [
      { active: true, details: [], sub: null, subTone: 'urgent' },
      { active: true, details: [], sub: 'a', subTone: 'calm' },
    ]) {
      expect(normalizeEmergencyState(raw)?.subTone).toBeUndefined()
    }
  })

  it('localStorage の get/set/remove が例外を投げても握りつぶす', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(loadEmergencyState()).toBeNull()
    expect(() => saveEmergencyState({ details: [], sub: null })).not.toThrow()
    expect(() => clearEmergencyState()).not.toThrow()
  })

  it('複数回保存しても最新の内容だけが残り、解除の二重実行も安全', () => {
    saveEmergencyState({ details: ['苦しい'], sub: null })
    saveEmergencyState({ details: ['苦しい', '痛い'], sub: 'はい' })
    expect(loadEmergencyState()).toEqual({
      active: true,
      details: ['苦しい', '痛い'],
      sub: 'はい',
    })
    clearEmergencyState()
    expect(() => clearEmergencyState()).not.toThrow()
    expect(loadEmergencyState()).toBeNull()
  })
})
