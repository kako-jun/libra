import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as toneModule from '../tone'
import {
  HAPTIC_PATTERNS,
  HAPTIC_SOUND_MODES,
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
  sound: 'fallback',
}

describe('フィードバックのパターン', () => {
  it('どのイベントのパターンも互いに区別できる(重複がない)', () => {
    const keys = EVENTS.map((e) => JSON.stringify(HAPTIC_PATTERNS[e]))
    expect(new Set(keys).size).toBe(EVENTS.length)
  })

  it('はい=長め1回、いいえ=長め2回で、受理(軽く短い)とも区別できる', () => {
    expect(HAPTIC_PATTERNS.yes).toHaveLength(1)
    expect(HAPTIC_PATTERNS.no).toHaveLength(3)
    expect(HAPTIC_PATTERNS.yes[0]).toBeGreaterThan(HAPTIC_PATTERNS.accepted[0])
  })

  it('緊急・緊急の呼び出し中・解除・伝達済みはそれぞれ別パターン', () => {
    const set = new Set(
      (['emergency', 'emergencyActive', 'cleared', 'delivered'] as const).map((e) =>
        JSON.stringify(HAPTIC_PATTERNS[e]),
      ),
    )
    expect(set.size).toBe(4)
  })

  it('強さは振動する長さだけを伸縮し、合間は変えない', () => {
    expect(feedbackPattern('no', 'standard')).toEqual([120, 100, 120])
    const light = feedbackPattern('no', 'light')
    const strong = feedbackPattern('no', 'strong')
    expect(light[0]).toBeLessThan(120)
    expect(strong[0]).toBeGreaterThan(120)
    expect(light[1]).toBe(100)
    expect(strong[1]).toBe(100)
  })

  it('どの強さでも、パターンは区別できるまま(弱でも重複しない・最低20ms)', () => {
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

  it('効果音の選択肢は fallback・always・never の順', () => {
    expect(HAPTIC_SOUND_MODES).toEqual(['fallback', 'always', 'never'])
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

  it.each(EVENTS)('%s: 定義したパターンが navigator.vibrate に渡る', (event) => {
    const vibrate = vi.fn()
    setVibrate(vibrate)
    playFeedback(event, base)
    expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS[event])
    expect(tone).not.toHaveBeenCalled()
  })

  it('強さの設定がパターンに反映される', () => {
    const vibrate = vi.fn()
    setVibrate(vibrate)
    playFeedback('yes', { ...base, strength: 'strong' })
    expect(vibrate).toHaveBeenCalledWith(feedbackPattern('yes', 'strong'))
  })

  it('振動 OFF・効果音「鳴らさない」のときは振動も効果音も出さない', () => {
    const vibrate = vi.fn()
    setVibrate(vibrate)
    playFeedback('yes', { ...base, enabled: false, sound: 'never' })
    expect(vibrate).not.toHaveBeenCalled()
    expect(tone).not.toHaveBeenCalled()
  })

  it('振動 OFF でも効果音「いつも鳴らす」なら効果音だけ出す(振動は出さない)', () => {
    const vibrate = vi.fn()
    setVibrate(vibrate)
    playFeedback('yes', { ...base, enabled: false, sound: 'always' })
    expect(vibrate).not.toHaveBeenCalled()
    expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS.yes)
  })

  it('振動できる端末でも「いつも鳴らす」を選べば、振動と効果音の両方を出す', () => {
    const vibrate = vi.fn()
    setVibrate(vibrate)
    playFeedback('yes', { ...base, sound: 'always' })
    expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.yes)
    expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS.yes)
    tone.mockClear()
    playFeedback('yes', base)
    expect(tone).not.toHaveBeenCalled()
  })

  it('「いつも鳴らす」では、効果音にも振動にも強さが反映されたパターンが渡る', () => {
    const vibrate = vi.fn()
    setVibrate(vibrate)
    playFeedback('yes', { ...base, sound: 'always', strength: 'strong' })
    expect(vibrate).toHaveBeenCalledWith(feedbackPattern('yes', 'strong'))
    expect(tone).toHaveBeenCalledWith(feedbackPattern('yes', 'strong'))
  })

  it('緊急・緊急の呼び出し中は、効果音を重ねない(振動は出す)', () => {
    const vibrate = vi.fn()
    setVibrate(vibrate)
    playFeedback('emergency', { ...base, sound: 'always' })
    playFeedback('emergencyActive', { ...base, sound: 'always' })
    expect(vibrate).toHaveBeenCalledTimes(2)
    expect(tone).not.toHaveBeenCalled()
  })

  it('緊急・振動 OFF・「いつも鳴らす」でも、振動も効果音も出さない', () => {
    const vibrate = vi.fn()
    setVibrate(vibrate)
    playFeedback('emergency', { ...base, enabled: false, sound: 'always' })
    expect(vibrate).not.toHaveBeenCalled()
    expect(tone).not.toHaveBeenCalled()
  })

  it('navigator.vibrate が例外を投げても落ちない', () => {
    setVibrate(() => {
      throw new Error('blocked')
    })
    expect(() => playFeedback('cleared', base)).not.toThrow()
  })

  it('navigator.vibrate が例外を投げても、「いつも鳴らす」の効果音は鳴る', () => {
    setVibrate(() => {
      throw new Error('blocked')
    })
    expect(() => playFeedback('yes', { ...base, sound: 'always' })).not.toThrow()
    expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS.yes)
  })

  describe('振動できる端末での効果音の条件(2×3 の振動できる側)', () => {
    beforeEach(() => setVibrate(vi.fn()))

    it.each(['fallback', 'never'] as const)('sound=%s では効果音を出さない', (sound) => {
      playFeedback('yes', { ...base, sound })
      expect(tone).not.toHaveBeenCalled()
    })

    it('sound=always では効果音を出す', () => {
      playFeedback('yes', { ...base, sound: 'always' })
      expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS.yes)
    })

    it('振動 OFF・fallback では、振動できる端末なので効果音も出さない', () => {
      playFeedback('yes', { ...base, enabled: false, sound: 'fallback' })
      expect(tone).not.toHaveBeenCalled()
    })
  })

  describe('振動に非対応の端末(iOS Safari など)', () => {
    beforeEach(() => setVibrate(undefined))

    it('同じパターンを効果音で代替する', () => {
      playFeedback('no', base)
      expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS.no)
    })

    it.each(['fallback', 'always'] as const)(
      'sound=%s では効果音を出す(音声モードとも連動しない)',
      (sound) => {
        playFeedback('yes', { ...base, sound })
        expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS.yes)
      },
    )

    it('sound=never では効果音を出さない', () => {
      playFeedback('yes', { ...base, sound: 'never' })
      expect(tone).not.toHaveBeenCalled()
    })

    it('振動 OFF でも fallback なら効果音を出す', () => {
      playFeedback('yes', { ...base, enabled: false, sound: 'fallback' })
      expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS.yes)
    })

    it('振動 OFF・never では効果音を出さない', () => {
      playFeedback('yes', { ...base, enabled: false, sound: 'never' })
      expect(tone).not.toHaveBeenCalled()
    })

    it.each(['emergency', 'emergencyActive'] as const)(
      '%s は「いつも鳴らす」でも fallback でも効果音を出さない',
      (event) => {
        playFeedback(event, { ...base, sound: 'always' })
        playFeedback(event, { ...base, sound: 'fallback' })
        expect(tone).not.toHaveBeenCalled()
      },
    )

    it.each([
      'accepted',
      'message',
      'yes',
      'no',
      'urgentMessage',
      'cleared',
      'delivered',
    ] as const)('%s: fallback で効果音が出る(無音にしすぎない)', (event) => {
      playFeedback(event, base)
      expect(tone).toHaveBeenCalledWith(HAPTIC_PATTERNS[event])
    })
  })
})
