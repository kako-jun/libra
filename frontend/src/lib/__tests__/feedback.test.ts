import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as toneModule from '../tone'
import {
  HAPTIC_PATTERNS,
  SCAN_SIGNAL_MODES,
  HAPTIC_STRENGTHS,
  feedbackPattern,
  playFeedback,
  type FeedbackEvent,
  type FeedbackOptions,
} from '../feedback'

const EVENTS = Object.keys(HAPTIC_PATTERNS) as FeedbackEvent[]

const base: FeedbackOptions = {
  enabled: true,
  strength: 'standard',
  signal: 'sound',
}

describe('フィードバックのパターン(Issue #219: 音が主、振動は音の代わり)', () => {
  it('イベントは枠の移動・緊急・緊急の呼び出し中・解除だけ(自分の操作への合図は無い)', () => {
    expect(EVENTS.sort()).toEqual(['cleared', 'emergency', 'emergencyActive', 'scanMove'])
  })

  it('どのイベントのパターンも互いに区別できる(重複がない)', () => {
    const keys = EVENTS.map((e) => JSON.stringify(HAPTIC_PATTERNS[e]))
    expect(new Set(keys).size).toBe(EVENTS.length)
  })

  it('緊急のパターンは従来どおり(長く3回・呼び出し中は小さく3回・解除は長い1回)', () => {
    expect(HAPTIC_PATTERNS.emergency).toEqual([300, 120, 300, 120, 300])
    expect(HAPTIC_PATTERNS.emergencyActive).toEqual([50, 60, 50, 60, 50])
    expect(HAPTIC_PATTERNS.cleared).toEqual([500])
  })

  it('枠の移動は短い単発', () => {
    expect(HAPTIC_PATTERNS.scanMove).toHaveLength(1)
    expect(HAPTIC_PATTERNS.scanMove[0]).toBeLessThan(HAPTIC_PATTERNS.cleared[0])
  })

  it('強さは振動する長さだけを伸縮し、合間は変えない', () => {
    expect(feedbackPattern('emergency', 'standard')).toEqual([300, 120, 300, 120, 300])
    const light = feedbackPattern('emergency', 'light')
    const strong = feedbackPattern('emergency', 'strong')
    expect(light[0]).toBeLessThan(300)
    expect(strong[0]).toBeGreaterThan(300)
    expect(light[1]).toBe(120)
    expect(strong[1]).toBe(120)
  })

  it('どの強さでも、パターンは区別できるまま(重複しない・最低20ms)', () => {
    for (const strength of HAPTIC_STRENGTHS) {
      const keys = EVENTS.map((e) => JSON.stringify(feedbackPattern(e, strength)))
      expect(new Set(keys).size).toBe(EVENTS.length)
      for (const e of EVENTS) {
        feedbackPattern(e, strength).forEach((ms, i) => {
          if (i % 2 === 0) expect(ms).toBeGreaterThanOrEqual(20)
        })
      }
    }
  })

  it('知らせ方の選択肢は sound・both・vibration・off の順', () => {
    expect(SCAN_SIGNAL_MODES).toEqual(['sound', 'both', 'vibration', 'off'])
  })
})

describe('playFeedback', () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'vibrate')
  let tone: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    tone = vi.spyOn(toneModule, 'playTonePattern').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    if (original) Object.defineProperty(navigator, 'vibrate', original)
    else delete (navigator as unknown as { vibrate?: unknown }).vibrate
  })

  function setVibrate(fn: unknown) {
    Object.defineProperty(navigator, 'vibrate', { configurable: true, writable: true, value: fn })
  }

  describe('枠の移動(scanMove)', () => {
    it('既定(音で知らせる): 音だけ出て、振動は出ない', () => {
      const vibrate = vi.fn()
      setVibrate(vibrate)
      playFeedback('scanMove', base)
      expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS.scanMove)
      expect(vibrate).not.toHaveBeenCalled()
    })

    it('音の代わりに振動: 振動だけ出て、音は出ない', () => {
      const vibrate = vi.fn()
      setVibrate(vibrate)
      playFeedback('scanMove', { ...base, signal: 'vibration' })
      expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.scanMove)
      expect(tone).not.toHaveBeenCalled()
    })

    it('音と振動: 両方出る', () => {
      const vibrate = vi.fn()
      setVibrate(vibrate)
      playFeedback('scanMove', { ...base, signal: 'both' })
      expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.scanMove)
      expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS.scanMove)
    })

    it('知らせない: 音も振動も出ない', () => {
      const vibrate = vi.fn()
      setVibrate(vibrate)
      playFeedback('scanMove', { ...base, signal: 'off' })
      expect(vibrate).not.toHaveBeenCalled()
      expect(tone).not.toHaveBeenCalled()
    })

    it('振動を選んでも、振動 OFF なら振動は出ない(音も出ない)', () => {
      const vibrate = vi.fn()
      setVibrate(vibrate)
      playFeedback('scanMove', { ...base, signal: 'vibration', enabled: false })
      expect(vibrate).not.toHaveBeenCalled()
      expect(tone).not.toHaveBeenCalled()
    })

    it('音と振動を選んで振動 OFF なら、音だけ出る', () => {
      const vibrate = vi.fn()
      setVibrate(vibrate)
      playFeedback('scanMove', { ...base, signal: 'both', enabled: false })
      expect(vibrate).not.toHaveBeenCalled()
      expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS.scanMove)
    })

    it('強さが振動のパターンに反映される', () => {
      const vibrate = vi.fn()
      setVibrate(vibrate)
      playFeedback('scanMove', { ...base, signal: 'vibration', strength: 'strong' })
      expect(vibrate).toHaveBeenCalledWith(feedbackPattern('scanMove', 'strong'))
    })

    describe('振動に非対応の端末(iOS Safari など)', () => {
      beforeEach(() => setVibrate(undefined))

      it('振動を選んでも、合図が消えないよう音で代替する', () => {
        playFeedback('scanMove', { ...base, signal: 'vibration' })
        expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS.scanMove)
      })

      it('音と振動を選んだときも音が出る', () => {
        playFeedback('scanMove', { ...base, signal: 'both' })
        expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS.scanMove)
      })

      it('知らせないでは音も出ない', () => {
        playFeedback('scanMove', { ...base, signal: 'off' })
        expect(tone).not.toHaveBeenCalled()
      })

      it('振動を選んでも「振動を使う」が OFF なら、音で代替せず静かにする', () => {
        playFeedback('scanMove', { ...base, signal: 'vibration', enabled: false })
        expect(tone).not.toHaveBeenCalled()
      })

      it('音と振動を選んで「振動を使う」が OFF なら、音だけ出る(代替ではなく音の選択分)', () => {
        playFeedback('scanMove', { ...base, signal: 'both', enabled: false })
        expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS.scanMove)
      })
    })
  })

  describe('緊急まわり(知らせ方の設定によらず、音は出さず振動だけ)', () => {
    it.each(['emergency', 'emergencyActive', 'cleared'] as const)(
      '%s: 定義したパターンが navigator.vibrate に渡り、音は出ない',
      (event) => {
        const vibrate = vi.fn()
        setVibrate(vibrate)
        playFeedback(event, { ...base, signal: 'sound' })
        expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS[event])
        expect(tone).not.toHaveBeenCalled()
      },
    )

    it.each(['sound', 'both', 'vibration', 'off'] as const)(
      '知らせ方が %s でも、緊急の振動は出る(音は出ない)',
      (signal) => {
        const vibrate = vi.fn()
        setVibrate(vibrate)
        playFeedback('emergency', { ...base, signal })
        playFeedback('emergencyActive', { ...base, signal })
        expect(vibrate).toHaveBeenCalledTimes(2)
        expect(tone).not.toHaveBeenCalled()
      },
    )

    it('振動 OFF なら緊急でも振動しない', () => {
      const vibrate = vi.fn()
      setVibrate(vibrate)
      playFeedback('emergency', { ...base, enabled: false })
      playFeedback('emergencyActive', { ...base, enabled: false })
      playFeedback('cleared', { ...base, enabled: false })
      expect(vibrate).not.toHaveBeenCalled()
      expect(tone).not.toHaveBeenCalled()
    })

    it('振動できない端末では、緊急は音でも代替しない(無音のまま。#43)', () => {
      setVibrate(undefined)
      playFeedback('emergency', { ...base, signal: 'sound' })
      playFeedback('emergencyActive', { ...base, signal: 'sound' })
      expect(tone).not.toHaveBeenCalled()
    })

    it('強さの設定が緊急のパターンに反映される', () => {
      const vibrate = vi.fn()
      setVibrate(vibrate)
      playFeedback('emergency', { ...base, strength: 'strong' })
      expect(vibrate).toHaveBeenCalledWith(feedbackPattern('emergency', 'strong'))
    })

    it('navigator.vibrate が例外を投げても落ちない', () => {
      setVibrate(() => {
        throw new Error('blocked')
      })
      expect(() => playFeedback('emergency', base)).not.toThrow()
      expect(() => playFeedback('scanMove', { ...base, signal: 'vibration' })).not.toThrow()
    })
  })
})
