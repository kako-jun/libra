// #239 段 4: パターン作文(設計 §4.3)の App レベルのテスト。
// 文の組み立てと状態の遷移の規則そのものは lib/__tests__/pattern.test.ts が固定する。
// ここでは、入口から段を選んで できた文 へ進み、伝わる・登録できること、画面の上に出る文、
// 1 つのスイッチ(スキャン)だけで選べること、その段だけの文字盤、英語の流れを見る。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from '@solidjs/testing-library'
import App from '../App'
import { PANELS_STORAGE_KEY } from '../lib/panelTree'
import {
  breadcrumb,
  clearDeviceCalls,
  isHome,
  selectByScan,
  setSettings,
  setupApp,
  shownMessage,
  spoken,
  tap,
  teardownApp,
  tileLabels,
} from './appTestKit'

beforeEach(setupApp)
afterEach(teardownApp)

const strip = (c: HTMLElement) => c.querySelector('.letter-strip output')?.textContent ?? null
const savedJaMyPhrases = () =>
  (
    JSON.parse(window.localStorage.getItem(PANELS_STORAGE_KEY) ?? '{}') as Record<
      string,
      { screens: { id: string; panels: Record<string, unknown>[] }[] } | undefined
    >
  ).ja?.screens.find((s) => s.id === 'myPhrases')?.panels

/** その他 › 私の言葉 › 文を作る まで進む */
function openPattern(c: HTMLElement) {
  tap(c, 'その他')
  tap(c, '私の言葉')
  tap(c, '文を作る')
}

describe('パターン作文の流れ', () => {
  it('入口は その他 › 私の言葉 の最後。段は 何を → どうしたい → どれだけ で、どれも 8 マス', () => {
    const { container } = render(() => <App />)
    tap(container, 'その他')
    tap(container, '私の言葉')
    // 私の言葉 の最後は、パターン作文の入口と、その後ろの掲示板の入口(#239 段 7)
    expect(tileLabels(container)).toEqual(['戻る', '緊急', '文を作る', '掲示板'])
    tap(container, '文を作る')
    expect(breadcrumb(container)).toEqual(['ホーム', 'その他', '私の言葉', '何を'])
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      '水',
      '枕',
      'ベッド',
      'テレビ',
      '飛ばす',
      '文字盤で書く',
    ])
    expect(strip(container)).toBe('選んだ言葉で、ここに文ができます。')
    tap(container, '水')
    expect(breadcrumb(container).at(-1)).toBe('どうしたい')
    expect(strip(container)).toBe('水。')
    tap(container, 'ください')
    expect(breadcrumb(container).at(-1)).toBe('どれだけ')
    expect(strip(container)).toBe('水をください。')
    tap(container, '少し')
    expect(breadcrumb(container)).toEqual([
      'ホーム',
      'その他',
      '私の言葉',
      '何を',
      'どうしたい',
      'どれだけ',
      'できた文',
    ])
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      '伝える',
      '定型文に登録',
      'BBS に書く',
      '読み上げる',
      'いつを足す',
      'どこを足す',
    ])
    expect(strip(container)).toBe('水を少しください。')
    expect(shownMessage(container)).toBeNull()
  })

  it('伝えるで伝わり、ホームへ戻る。もう一度入ると最初から', () => {
    setSettings({ voiceMode: 'full' })
    const { container } = render(() => <App />)
    openPattern(container)
    tap(container, 'ベッド')
    tap(container, '上げて')
    tap(container, '飛ばす')
    clearDeviceCalls()
    tap(container, '伝える')
    expect(shownMessage(container)).toBe('ベッドを上げてください。')
    expect(spoken()).toContain('ベッドを上げてください。')
    expect(isHome(container)).toBe(true)
    openPattern(container)
    expect(strip(container)).toBe('選んだ言葉で、ここに文ができます。')
  })

  it('いつを足す・どこを足す で足した言葉が文に入る', () => {
    const { container } = render(() => <App />)
    openPattern(container)
    tap(container, '水')
    tap(container, 'ください')
    tap(container, '少し')
    tap(container, 'いつを足す')
    expect(breadcrumb(container).at(-1)).toBe('いつ')
    tap(container, 'あとで')
    tap(container, 'どこを足す')
    tap(container, '手もと')
    expect(breadcrumb(container).at(-1)).toBe('できた文')
    expect(strip(container)).toBe('あとで、手もとに水を少し置いてください。')
  })

  it('定型文に登録すると、私の言葉 の 文を作る の前に入り、次からは 1 回で伝わる', () => {
    const { container } = render(() => <App />)
    openPattern(container)
    tap(container, 'テレビ')
    tap(container, '止めて・消して')
    tap(container, '飛ばす')
    tap(container, '定型文に登録')
    tap(container, '私の言葉')
    expect(savedJaMyPhrases()).toEqual([
      {
        type: 'phrase',
        id: 'custom-1',
        label: 'テレビを消してください。',
        text: 'テレビを消してください。',
      },
      { type: 'pattern', label: '文を作る' },
      { type: 'bbs', label: '掲示板', boards: [{ id: 'github-9731ab06', name: '雑談' }] },
    ])
    tap(container, '伝える')
    tap(container, 'その他')
    tap(container, '私の言葉')
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      'テレビを消してください。',
      '文を作る',
      '掲示板',
    ])
    tap(container, 'テレビを消してください。')
    expect(shownMessage(container)).toBe('テレビを消してください。')
  })

  it('1 つのスイッチ(スキャン)だけで、入口から できた文 の 伝える まで選べる', () => {
    const { container } = render(() => <App />)
    selectByScan(container, 'その他')
    selectByScan(container, '私の言葉')
    selectByScan(container, '文を作る')
    selectByScan(container, 'ベッド')
    selectByScan(container, '下げて')
    selectByScan(container, 'もう少し')
    expect(strip(container)).toBe('ベッドをもう少し下げてください。')
    selectByScan(container, '伝える')
    expect(shownMessage(container)).toBe('ベッドをもう少し下げてください。')
  })
})

describe('その段だけの文字盤(文字盤で書く)', () => {
  it('打った言葉がその段に入り、次の段へ進む。普段の文字盤の書きかけは残る', () => {
    const { container } = render(() => <App />)
    // 普段の文字盤で書きかけを作っておく
    tap(container, 'その他')
    tap(container, '文字盤')
    tap(container, 'あ行')
    tap(container, 'あ')
    tap(container, '戻る')
    tap(container, '私の言葉')
    tap(container, '文を作る')
    tap(container, '文字盤で書く')
    expect(breadcrumb(container)).toEqual(['ホーム', 'その他', '私の言葉', '何を', '文字盤'])
    expect(strip(container)).toBe('文字を選んでください。')
    tap(container, 'ま行')
    tap(container, 'み')
    tap(container, 'さ行')
    tap(container, 'す')
    expect(strip(container)).toBe('みす')
    tap(container, '確定')
    expect(breadcrumb(container).at(-1)).toBe('どうしたい')
    expect(strip(container)).toBe('みす。')
    tap(container, 'ください')
    tap(container, '飛ばす')
    expect(strip(container)).toBe('みすをください。')
    // 普段の文字盤の書きかけは残っている
    tap(container, '伝える')
    tap(container, 'その他')
    tap(container, '文字盤')
    expect(strip(container)).toBe('あ')
  })

  it('モールスを使う設定でも、その段だけの文字盤にはモールスの入口を出さない', () => {
    setSettings({ morseEnabled: true })
    const { container } = render(() => <App />)
    openPattern(container)
    tap(container, '文字盤で書く')
    expect(tileLabels(container)).not.toContain('モールス')
    tap(container, '戻る')
    expect(breadcrumb(container).at(-1)).toBe('何を')
    tap(container, '戻る')
    tap(container, '戻る')
    tap(container, '文字盤')
    expect(tileLabels(container)).toContain('モールス')
  })
})

describe('英語', () => {
  it('英語の選択肢と型で文を作る', () => {
    setSettings({ locale: 'en' })
    const { container } = render(() => <App />)
    tap(container, 'More')
    tap(container, 'My words')
    expect(tileLabels(container)).toEqual([
      'Back',
      'Emergency',
      'Build a sentence',
      'Message board',
    ])
    tap(container, 'Build a sentence')
    tap(container, 'Water')
    tap(container, 'Give me')
    tap(container, 'A little')
    expect(strip(container)).toBe('Please give me a little water.')
    tap(container, 'Add where')
    tap(container, 'Within reach')
    expect(strip(container)).toBe('Please put a little water within reach.')
    tap(container, 'Tell')
    expect(shownMessage(container)).toBe('Please put a little water within reach.')
  })
})
