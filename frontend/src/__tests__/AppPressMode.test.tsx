// Issue #181: どのボタンでもオン・画面を押したときの扱い(押した場所のパネル / どこを押しても黄色)。
//
// デシジョンテーブル(押した場所 × 設定 → 起きること。1回の押下で操作は1つ)
//   場所                  | 押す物(ボタン)            | tile(既定)             | anywhere
//   背景                  | 左・中央・右・戻る・進む・ペン | 黄色(どのボタンでも)   | 黄色
//   パネル上              | 同上                      | 押したパネル            | 黄色(押したパネルは選ばない)
//   介助者用・パンくず等のボタン | 左                  | そのボタンの操作だけ    | そのボタンの操作だけ
//   タッチ(背景・パネル上) | -                         | 従来どおり              | 背景は黄色・パネル上も黄色
//   先頭待機中の押下       | -                         | 緊急(背景)             | 緊急(パネル上も)
//   入力テスト表示中       | -                         | 記録だけ                | 記録だけ(何も選ばない)
//   モールス画面          | 背景・パネル上             | 符号                    | 符号
//   下限・離して決定・連打 | -                         | 両モードとも同じ判定
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import {
  breadcrumb,
  isEmergency,
  menuOpen,
  openCaregiverMenu,
  pointerClick,
  scanningLabel,
  selectCaregiverTab,
  setSettings,
  setupApp,
  shownMessage,
  teardownApp,
  tile,
} from './appTestKit'

const HEAD_HOLD_MS = 2000
const INTERVAL_MS = 1500
const BUTTONS = [
  ['左', 0],
  ['中央', 1],
  ['右', 2],
  ['戻る', 3],
  ['進む', 4],
  ['ペンの消しゴム', 5],
] as const

const $ = (c: HTMLElement, selector: string): HTMLElement => {
  const found = c.querySelector<HTMLElement>(selector)
  expect(found, selector).not.toBeNull()
  return found as HTMLElement
}

function scanToYes(c: HTMLElement) {
  vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS)
  expect(scanningLabel(c)).toBe('はい')
}

/** 1 回の押下(pointerdown → pointerup → click)。button・pointerType を指定できる */
function press(el: Element, init: PointerEventInit = {}) {
  const pointerId = init.pointerId ?? 1
  fireEvent.pointerDown(el, { pointerId, ...init })
  const releasedOn = el.isConnected ? el : document.body
  fireEvent.pointerUp(releasedOn, { pointerId, ...init })
  // 左以外のボタンの click は実ブラウザでは出ない(auxclick)
  if (!init.button) pointerClick(releasedOn, pointerId)
}

describe('Issue #181: どのボタンでもオン(既定: 押した場所のパネルを選ぶ)', () => {
  beforeEach(setupApp)
  afterEach(teardownApp)

  it.each(BUTTONS)('背景: %sボタン(button=%i)で黄色を選ぶ', (_n, button) => {
    const { container } = render(() => <App />)
    scanToYes(container)
    press($(container, '.grid-board'), { button, pointerType: 'mouse' })
    expect(shownMessage(container)).toBe('はい。')
  })

  it.each(BUTTONS)('パネル上: %sボタン(button=%i)で押したパネルを選ぶ', (_n, button) => {
    const { container } = render(() => <App />)
    scanToYes(container) // 黄色は「はい」。押すのは別のパネル
    press(tile(container, 'いいえ'), { button, pointerType: 'mouse' })
    expect(shownMessage(container)).toBe('いいえ。')
  })

  it.each(['pen', 'touch'])(
    '%s の通常の押下は従来どおり(背景は黄色・パネル上は押したパネル)',
    (pointerType) => {
      const { container } = render(() => <App />)
      scanToYes(container)
      press($(container, '.grid-board'), { pointerType })
      expect(shownMessage(container)).toBe('はい。')
      vi.advanceTimersByTime(600)
      press(tile(container, 'いいえ'), { pointerType, pointerId: 2 })
      expect(shownMessage(container)).toBe('いいえ。')
    },
  )

  it('ボタンは、どのボタンで押してもその操作だけで、黄色は選ばない', () => {
    const { container } = render(() => <App />)
    scanToYes(container)
    fireEvent.pointerDown($(container, '.caregiver-button'), { pointerId: 1, button: 2 })
    fireEvent.pointerUp(document.body, { pointerId: 1, button: 2 })
    expect(shownMessage(container)).toBeNull()
  })
})

describe('Issue #181: どこを押しても黄色を選ぶモード', () => {
  beforeEach(() => {
    setupApp()
    setSettings({ pressMode: 'anywhere' })
  })
  afterEach(teardownApp)

  it.each(BUTTONS)(
    'パネル上: %sボタン(button=%i)でも黄色を選び、押したパネルは選ばない',
    (_n, button) => {
      const { container } = render(() => <App />)
      scanToYes(container)
      press(tile(container, 'いいえ'), { button, pointerType: 'mouse' })
      expect(shownMessage(container)).toBe('はい。')
    },
  )

  it.each(BUTTONS)('背景: %sボタン(button=%i)で黄色を選ぶ', (_n, button) => {
    const { container } = render(() => <App />)
    scanToYes(container)
    press($(container, '.grid-board'), { button, pointerType: 'mouse' })
    expect(shownMessage(container)).toBe('はい。')
  })

  it.each(['pen', 'touch'])('%s: パネル上の押下も黄色を選ぶ', (pointerType) => {
    const { container } = render(() => <App />)
    scanToYes(container)
    press(tile(container, 'いいえ'), { pointerType })
    expect(shownMessage(container)).toBe('はい。')
  })

  it('1 回の押下で 1 回だけ実行する(押下と click で二重にならない)', () => {
    const { container } = render(() => <App />)
    scanToYes(container)
    press(tile(container, 'いいえ'), { pointerType: 'mouse' })
    expect(shownMessage(container)).toBe('はい。')
    // 連打無視の間の 2 回目は数えない(黄色は緊急)
    press(tile(container, 'いいえ'), { pointerType: 'mouse', pointerId: 2 })
    expect(isEmergency(container)).toBe(false)
  })

  it('ナビゲーションのパネルも、押した場所ではなく黄色のパネルの動作をする', () => {
    const { container } = render(() => <App />)
    // 黄色を「不快」(下位画面へ進むパネル)に合わせ、別のパネル(はい)を押す
    for (let i = 0; i < 400 && scanningLabel(container) !== '不快'; i += 1)
      vi.advanceTimersByTime(100)
    press(tile(container, 'はい'), { pointerType: 'mouse' })
    expect(breadcrumb(container)).toEqual(['ホーム', '不快'])
    expect(shownMessage(container)).toBeNull()
  })

  it('先頭待機中の押下は緊急を選ぶ(パネル上でも)', () => {
    const { container } = render(() => <App />)
    expect(scanningLabel(container)).toBe('緊急')
    press(tile(container, 'はい'), { pointerType: 'mouse' })
    expect(isEmergency(container)).toBe(true)
  })

  it('操作ボタン(介助者用)は普通に押せて、黄色は選ばない', () => {
    const { container } = render(() => <App />)
    scanToYes(container)
    press($(container, '.caregiver-button'), { pointerType: 'mouse' })
    expect(menuOpen(container)).toBe(true)
    expect(shownMessage(container)).toBeNull()
  })

  it('パンくずの祖先ボタンは、その画面へ移動するだけ', () => {
    const { container } = render(() => <App />)
    for (let i = 0; i < 400 && scanningLabel(container) !== '不快'; i += 1)
      vi.advanceTimersByTime(100)
    press($(container, '.grid-board'), { pointerType: 'mouse' })
    expect(breadcrumb(container)).toEqual(['ホーム', '不快'])
    vi.advanceTimersByTime(600)
    press($(container, '.breadcrumb-link'), { pointerType: 'mouse', pointerId: 2 })
    expect(breadcrumb(container)).toEqual(['ホーム'])
  })

  it('押下時間の下限が効く(下限未満はパネル上でも選ばない)', () => {
    setSettings({ pressMode: 'anywhere', minHoldMs: 500 })
    const { container } = render(() => <App />)
    scanToYes(container)
    const target = tile(container, 'いいえ')
    fireEvent.pointerDown(target, { pointerId: 1, pointerType: 'mouse' })
    vi.advanceTimersByTime(499)
    fireEvent.pointerUp(target, { pointerId: 1, pointerType: 'mouse' })
    vi.advanceTimersByTime(1000)
    expect(shownMessage(container)).toBeNull()
  })

  it('離して決定が効く(離すまで選ばず、離したら押し始めの黄色)', () => {
    setSettings({ pressMode: 'anywhere', activateOn: 'release' })
    const { container } = render(() => <App />)
    scanToYes(container)
    const target = tile(container, 'いいえ')
    fireEvent.pointerDown(target, { pointerId: 1, pointerType: 'mouse' })
    vi.advanceTimersByTime(INTERVAL_MS)
    expect(shownMessage(container)).toBeNull()
    fireEvent.pointerUp(target, { pointerId: 1, pointerType: 'mouse' })
    pointerClick(target, 1)
    expect(shownMessage(container)).toBe('はい。')
  })

  it('支援技術が合成した click(押下を伴わない)は、押したパネルを実行する(従来どおり)', () => {
    const { container } = render(() => <App />)
    fireEvent.click(tile(container, 'いいえ'))
    expect(shownMessage(container)).toBe('いいえ。')
  })

  it('モールス画面: どのボタンの押下も符号になる(短押しは短点)', () => {
    setSettings({ pressMode: 'anywhere', morseEnabled: true })
    const { container } = render(() => <App />)
    // モールスは #239 段 3 で「その他」› 文字盤 の中へ移ったので、まず「その他」、次に「文字盤」を選ぶ
    for (let i = 0; i < 400 && scanningLabel(container) !== 'その他'; i += 1)
      vi.advanceTimersByTime(100)
    press($(container, '.grid-board'), { pointerType: 'mouse' })
    for (let i = 0; i < 400 && scanningLabel(container) !== '文字盤'; i += 1)
      vi.advanceTimersByTime(100)
    press($(container, '.grid-board'), { pointerType: 'mouse' })
    for (let i = 0; i < 400 && scanningLabel(container) !== 'モールス'; i += 1)
      vi.advanceTimersByTime(100)
    press($(container, '.grid-board'), { pointerType: 'mouse' })
    const panel = $(container, '.morse-panel')
    vi.advanceTimersByTime(600)
    fireEvent.pointerDown(panel, { pointerId: 2, pointerType: 'mouse', button: 2 })
    vi.advanceTimersByTime(100)
    fireEvent.pointerUp(panel, { pointerId: 2, pointerType: 'mouse', button: 2 })
    vi.advanceTimersByTime(100)
    expect($(container, '.morse-code').textContent?.trim()).toBe('・')
  })

  describe('入力テスト表示中は記録だけで、何も選ばない(Issue #180 のまま)', () => {
    it('パネル上・背景の各ボタンの押下で、選択も画面の移動も起きない', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      selectCaregiverTab(container, '入力テスト')
      for (const [, button] of BUTTONS) {
        press($(container, '.caregiver-panel'), { button, pointerType: 'mouse' })
        vi.advanceTimersByTime(600)
      }
      expect(menuOpen(container)).toBe(true)
      expect(shownMessage(container)).toBeNull()
    })
  })
})

describe('Issue #181: 指示文は設定で出し分ける', () => {
  beforeEach(setupApp)
  afterEach(teardownApp)

  it.each([
    ['tile', 'ボタン以外を押すと、黄色を選びます', 'ボタン以外を押すと、符号を入力します'],
    ['anywhere', 'どこを押しても、黄色を選びます', 'どこを押しても、符号を入力します'],
  ])('%s', (pressMode, hint, morseHint) => {
    setSettings({ pressMode, morseEnabled: true })
    const { container } = render(() => <App />)
    const text = () => $(container, '.screen-guide-hint').textContent
    expect(text()).toBe(hint)
    for (const t of [hint, morseHint]) expect(t).not.toMatch(/[()（）]/)
    // モールス画面へ(黄色を合わせてから、パネルなら押したもの・背景なら黄色)
    // モールスは #239 段 3 で「その他」› 文字盤 の中へ移ったので、まず「その他」、次に「文字盤」を選ぶ
    for (let i = 0; i < 400 && scanningLabel(container) !== 'その他'; i += 1)
      vi.advanceTimersByTime(100)
    press($(container, '.grid-board'), { pointerType: 'mouse' })
    for (let i = 0; i < 400 && scanningLabel(container) !== '文字盤'; i += 1)
      vi.advanceTimersByTime(100)
    press($(container, '.grid-board'), { pointerType: 'mouse' })
    for (let i = 0; i < 400 && scanningLabel(container) !== 'モールス'; i += 1)
      vi.advanceTimersByTime(100)
    press($(container, '.grid-board'), { pointerType: 'mouse' })
    expect(container.querySelector('.morse-panel')).not.toBeNull()
    expect(text()).toBe(morseHint)
  })
})
