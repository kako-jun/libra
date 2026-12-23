// #203 段階 3(返事)のテスト設計に基づく App レベルの追加テスト(TC-14, TC-26/27, TC-31, TC-32)。
// 既存の App.test.tsx で満たされている観点は重複させない。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@solidjs/testing-library'
import App from '../App'
import {
  breadcrumb,
  isEmergency,
  isHome,
  pressSwitch,
  scanningLabel,
  selectByScan,
  setSettings,
  setupApp,
  shownMessage,
  tap,
  teardownApp,
  tileLabels,
} from './appTestKit'

beforeEach(setupApp)
afterEach(teardownApp)

describe('TC-14: ホームの不変条件(先頭 4 項目)', () => {
  it('伝達(はい をタップ)してホームへ戻ったあとも、添字 0〜3 は 緊急・もう一度・はい・いいえ', () => {
    const { container } = render(() => <App />)
    tap(container, 'はい')
    expect(shownMessage(container)).toBe('はい。')
    expect(isHome(container)).toBe(true)
    expect(tileLabels(container).slice(0, 4)).toEqual(['緊急', 'もう一度', 'はい', 'いいえ'])
  })

  it('モールス有効でも添字 0〜3 は変わらず、基本の時間(0・2.0・3.5・5.0 秒)も変わらない', () => {
    setSettings({ morseEnabled: true })
    const { container } = render(() => <App />)
    expect(tileLabels(container).slice(0, 4)).toEqual(['緊急', 'もう一度', 'はい', 'いいえ'])
    // EmergencyMerge の「基本の時間の検査」と同じ確かめ方
    const advance: Record<string, number> = { 緊急: 0, もう一度: 2000, はい: 3500, いいえ: 5000 }
    let elapsed = 0
    for (const [label, at] of Object.entries(advance)) {
      vi.advanceTimersByTime(at - elapsed)
      elapsed = at
      expect(scanningLabel(container), `${at}ms`).toBe(label)
    }
  })
})

describe('TC-31: 返事 3 画面の既定の言葉は、ホームからのタップで §2 の文が伝わりホームへ戻る', () => {
  const cases: { path: string[]; label: string; text: string }[] = [
    // 返事(固定の 続けて・やめて・変えて を含む)
    { path: ['返事'], label: '続けて', text: '続けてください。' },
    { path: ['返事'], label: 'やめて', text: 'やめてください。' },
    { path: ['返事'], label: '変えて', text: '変えてください。' },
    { path: ['返事'], label: '待って', text: '待ってください。' },
    { path: ['返事'], label: 'わからない', text: 'わかりません。' },
    // 返事 › その他
    { path: ['返事', 'その他'], label: 'まちがえた', text: 'いまのは間違いです。' },
    { path: ['返事', 'その他'], label: '大丈夫', text: '大丈夫です。' },
    { path: ['返事', 'その他'], label: 'もう一度言って', text: 'もう一度言ってください。' },
    { path: ['返事', 'その他'], label: 'ゆっくり話して', text: 'ゆっくり話してください。' },
    { path: ['返事', 'その他'], label: '聞き方を変えて', text: 'ほかの聞き方をしてください。' },
    // 返事 › その他 › その他
    { path: ['返事', 'その他', 'その他'], label: 'あとで', text: 'あとでお願いします。' },
    { path: ['返事', 'その他', 'その他'], label: 'どちらでもない', text: 'どちらでもありません。' },
    { path: ['返事', 'その他', 'その他'], label: '任せる', text: 'お任せします。' },
    { path: ['返事', 'その他', 'その他'], label: '考えさせて', text: '考えさせてください。' },
    { path: ['返事', 'その他', 'その他'], label: '少し', text: '少しです。' },
    { path: ['返事', 'その他', 'その他'], label: 'たくさん', text: 'たくさんです。' },
  ]

  it.each(cases)('$path › $label → $text', ({ path, label, text }) => {
    const { container } = render(() => <App />)
    for (const step of path) tap(container, step)
    tap(container, label)
    expect(shownMessage(container)).toBe(text)
    expect(isHome(container)).toBe(true)
    expect(isEmergency(container)).toBe(false)
  })

  it('大丈夫の主張を明示する: 返事 › その他 › 大丈夫 は「大丈夫です。」で、緊急帯は出ない', () => {
    const { container } = render(() => <App />)
    tap(container, '返事')
    tap(container, 'その他')
    tap(container, '大丈夫')
    expect(shownMessage(container)).toBe('大丈夫です。')
    expect(isEmergency(container)).toBe(false)
    expect(isHome(container)).toBe(true)
  })
})

describe('TC-32: スキャン経路でも「待って」が伝わる', () => {
  it('ホーム →(スキャン) 返事 →(スキャン) 待って で「待ってください。」', () => {
    const { container } = render(() => <App />)
    selectByScan(container, '返事')
    selectByScan(container, '待って')
    expect(shownMessage(container)).toBe('待ってください。')
    expect(isHome(container)).toBe(true)
    expect(isEmergency(container)).toBe(false)
  })
})

describe('TC-06: menu-tree §2 の時間窓(返事 3 画面)', () => {
  it('返事は 6.5 秒・言葉は 10.0〜16.0 秒、その他は 17.5 秒。以後の画面も §2 の窓どおり', () => {
    const { container } = render(() => <App />)
    let t = 0
    // 100ms ずつ進め、目的のラベルが光った時刻(ms)を返す
    const reach = (label: string): number => {
      for (let i = 0; i < 1000 && scanningLabel(container) !== label; i += 1) {
        vi.advanceTimersByTime(100)
        t += 100
      }
      expect(scanningLabel(container), label).toBe(label)
      return t
    }
    expect(reach('返事')).toBe(6500)
    pressSwitch()
    expect(reach('続けて')).toBe(10000)
    expect(reach('わからない')).toBe(16000)
    expect(reach('その他')).toBe(17500)
    pressSwitch()
    expect(reach('まちがえた')).toBe(21000)
    expect(reach('聞き方を変えて')).toBe(27000)
    expect(reach('その他')).toBe(28500)
    pressSwitch()
    expect(reach('あとで')).toBe(32000)
    expect(reach('たくさん')).toBe(39500)
    pressSwitch()
    expect(shownMessage(container)).toBe('たくさんです。')
    expect(isHome(container)).toBe(true)
  })
})
