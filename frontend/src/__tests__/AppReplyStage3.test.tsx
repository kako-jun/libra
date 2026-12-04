// #203 段階 3(返事)のテスト設計に基づく App レベルの追加テスト(TC-14, TC-26/27, TC-31, TC-32)。
// 既存の App.test.tsx で満たされている観点は重複させない。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@solidjs/testing-library'
import App from '../App'
import { DEFAULT_PHRASES } from '../lib/phrases'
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

describe('TC-26/TC-27 (pin): 段階 3 以前に編集した要望は、そのまま残る(移行しない)', () => {
  // menu-tree §4.4「編集済みのまとまりは自動で書き換えない」の帰結として固定する。
  // 段階 3 以前に要望(moodRequest)を編集し、大丈夫(fine)を含む端末では、保存した一覧がそのまま
  // 要望に出る一方、返事 › その他 は(未編集なので)既定の大丈夫を含む。つまり大丈夫は両方の画面に出る。
  // これは移行しない仕様の帰結であり、製品コードで「直す」ことはしない。
  const legacyEdited = {
    phrases: {
      moodRequest: [
        { id: 'fine', label: '大丈夫', text: '大丈夫です。' },
        { id: 'x', label: 'テレビ', text: 'テレビを見たいです。' },
      ],
    },
  }

  it('要望は保存した一覧をそのまま(大丈夫・テレビ)示す', () => {
    setSettings(legacyEdited)
    const { container } = render(() => <App />)
    tap(container, '要望')
    expect(breadcrumb(container)).toEqual(['ホーム', '要望'])
    // 段階 4 で要望の末尾に「その他」への遷移項目が付いた。保存した一覧そのものは変わらない
    expect(tileLabels(container)).toEqual(['戻る', '緊急', '大丈夫', 'テレビ', 'その他'])
  })

  it('同じ端末で 返事 › その他 にも既定の大丈夫が出る(大丈夫が両画面に出ることを固定する)', () => {
    setSettings(legacyEdited)
    const { container } = render(() => <App />)
    tap(container, '要望')
    expect(tileLabels(container)).toContain('大丈夫')
    tap(container, '戻る')
    tap(container, '返事')
    tap(container, 'その他')
    expect(breadcrumb(container)).toEqual(['ホーム', '返事', 'その他'])
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      ...DEFAULT_PHRASES.replyMore.map((p) => p.label),
      'その他',
    ])
    expect(tileLabels(container)).toContain('大丈夫')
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
