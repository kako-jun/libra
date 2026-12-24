// App を描画するテストの共通の道具(Issue #108〜#123 のテストで使う)。
// 端末の API(振動・読み上げ・音)を差し替え、本人の操作(タイルのタップ)と介助者の操作(メニュー)を短く書けるようにする。
import { expect, vi } from 'vitest'
import { cleanup, fireEvent } from '@solidjs/testing-library'
import * as offlineReadyModule from '../lib/offlineReady'

export const DEFAULT_MESSAGE = '選んだ内容がここに大きく出ます。'
export const EMERGENCY_MESSAGE = '緊急です。来てください。'
export const RELEASED_MESSAGE = '緊急を解除しました。'
/** 連打無視(既定 0.5 秒)を過ぎるまでの時間 */
const PAST_DEBOUNCE_MS = 600
const STEP_MS = 100

class MockAudioContext {
  state: 'running' | 'suspended' = 'running'
  currentTime = 0
  destination = {}
  resume = vi.fn().mockResolvedValue(undefined)
  createOscillator() {
    return {
      type: '',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }
  }
  createGain() {
    return {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }
  }
}

/** beforeEach で呼ぶ。偽の時計・端末 API の差し替え・保存値の消去 */
export function setupApp(): void {
  vi.useFakeTimers()
  vi.setSystemTime(0)
  window.localStorage.clear()
  window.history.replaceState({}, '', '/')
  ;(window as unknown as { AudioContext?: unknown }).AudioContext = MockAudioContext
  ;(navigator as unknown as { vibrate?: unknown }).vibrate = vi.fn()
  ;(window as unknown as { speechSynthesis?: unknown }).speechSynthesis = {
    cancel: vi.fn(),
    speak: vi.fn(),
  }
  ;(globalThis as unknown as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance =
    class {
      lang = ''
      rate = 1
      pitch = 1
      constructor(public text: string) {}
    }
  vi.spyOn(offlineReadyModule, 'recheckOfflineReady').mockResolvedValue(undefined)
  // 見出しのフィットが canvas を使う。jsdom は getContext 未実装なので「測れない」として黙らせる
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
}

/** afterEach で呼ぶ */
export function teardownApp(): void {
  cleanup()
  // テストが body へ直接足した要素(押下の宛先に使う要素等)を残さない。render の container は cleanup が外した後
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  window.localStorage.clear()
}

export const setSettings = (value: object) =>
  window.localStorage.setItem('libra', JSON.stringify(value))

// ---- 画面の読み取り ----

export const tileLabels = (c: HTMLElement): string[] =>
  Array.from(c.querySelectorAll('.grid-board .tile-label')).map((el) => el.textContent ?? '')

export const scanningLabel = (c: HTMLElement): string | null =>
  c.querySelector('.tile.scanning .tile-label')?.textContent ?? null

export const tile = (c: HTMLElement, label: string): HTMLElement => {
  const found = Array.from(c.querySelectorAll<HTMLElement>('.grid-board .tile')).find(
    (el) => el.querySelector('.tile-label')?.textContent === label,
  )
  expect(found, `タイル「${label}」`).toBeTruthy()
  return found as HTMLElement
}

export const breadcrumb = (c: HTMLElement): string[] =>
  Array.from(c.querySelectorAll('.screen-breadcrumb li')).map((el) => el.textContent ?? '')

export const isHome = (c: HTMLElement): boolean => breadcrumb(c).join('>') === 'ホーム'

export const emergencyBand = (c: HTMLElement): HTMLElement | null =>
  c.querySelector<HTMLElement>('.emergency-status')

export const isEmergency = (c: HTMLElement): boolean => emergencyBand(c) !== null

export const messagePanel = (c: HTMLElement): HTMLElement =>
  c.querySelector('.message-panel') as HTMLElement

/** 伝達欄の見出し(「直前に伝えたこと」など) */
export const panelLabel = (c: HTMLElement): string =>
  c.querySelector('.message-panel-label')?.textContent ?? ''

/** 伝達欄に見えている伝達文。最新が空で h1 を隠しているときは null */
export const shownMessage = (c: HTMLElement): string | null => {
  const h1 = c.querySelector('.message-panel h1') as HTMLElement | null
  if (!h1 || h1.hidden) return null
  return h1.textContent
}

// ---- 端末 API の呼び出しの読み取り ----

export const vibrateMock = () =>
  (navigator as unknown as { vibrate: ReturnType<typeof vi.fn> }).vibrate

export const vibrations = (): unknown[] => vibrateMock().mock.calls.map((call) => call[0])

export const lastVibration = (): unknown => vibrations().at(-1)

const speakMock = () =>
  (window as unknown as { speechSynthesis: { speak: ReturnType<typeof vi.fn> } }).speechSynthesis
    .speak

/** 読み上げた文(呼ばれた順) */
export const spoken = (): string[] =>
  speakMock().mock.calls.map((call) => (call[0] as { text: string }).text)

export const clearDeviceCalls = (): void => {
  vibrateMock().mockClear()
  speakMock().mockClear()
}

// ---- 本人の操作 ----

/** タイルを直接タップする(連打無視を過ぎてから)。押したタイルがそのまま実行される */
export function tap(c: HTMLElement, label: string, pointerId = 1): void {
  vi.advanceTimersByTime(PAST_DEBOUNCE_MS)
  const target = tile(c, label)
  fireEvent.pointerDown(target, { pointerId, pointerType: 'touch' })
  // 押下で画面が切り替わるとタイルは DOM から外れ、そこへ送った pointerup は window へ届かない
  // (押しっぱなし扱いになり、無入力周回が数えられなくなる)。実機では指の下の要素から届くので、
  // つながっていれば元のタイル、外れていれば body へ送る
  const releasedOn = target.isConnected ? target : document.body
  fireEvent.pointerUp(releasedOn, {
    pointerId,
    pointerType: 'touch',
  })
  // 実ブラウザは、同じポインターの click も続けて届ける。届けないと押下の記録が残り、次の操作の
  // click(pointerId の無いテスト上の click)がこの押下の続きと見なされる(Issue #134)
  pointerClick(releasedOn, pointerId)
}

/** カーソルが目的の項目に来るまで待って、スイッチ(キー)を押す */
export function selectByScan(c: HTMLElement, label: string): void {
  vi.advanceTimersByTime(PAST_DEBOUNCE_MS)
  for (let i = 0; i < 400 && scanningLabel(c) !== label; i += 1) vi.advanceTimersByTime(STEP_MS)
  expect(scanningLabel(c)).toBe(label)
  pressSwitch()
}

/** スイッチ(キー)を 1 回押して離す。カーソルのある項目が実行される */
export function pressSwitch(): void {
  fireEvent.keyDown(window, { key: ' ' })
  fireEvent.keyUp(window, { key: ' ' })
}

/**
 * カーソルが n 項目進む(=ラベルが n 回変わる)まで時間を進める。ホームへ戻ったら打ち切る。
 * 項目が 2 つの画面でもラベルは交互に変わるので数えられる。
 */
export function advanceSteps(c: HTMLElement, n: number): void {
  let done = 0
  let last = scanningLabel(c)
  for (let t = 0; t < 600_000 && done < n; t += STEP_MS) {
    vi.advanceTimersByTime(STEP_MS)
    if (isHome(c)) return
    const now = scanningLabel(c)
    if (now !== last) {
      done += 1
      last = now
    }
  }
}

// ---- 介助者の操作 ----

export const menuOpen = (c: HTMLElement): boolean => c.querySelector('.caregiver-overlay') !== null

/** 介助者メニューを開く(キーボード・支援技術の click 相当。押下を伴わない) */
export function openCaregiverMenu(c: HTMLElement): void {
  fireEvent.click(c.querySelector('.caregiver-button') as HTMLElement)
  expect(menuOpen(c)).toBe(true)
}

export function closeCaregiverMenu(c: HTMLElement): void {
  fireEvent.click(c.querySelector('.caregiver-close') as HTMLElement)
  expect(menuOpen(c)).toBe(false)
}

export function selectCaregiverTab(c: HTMLElement, label: string): HTMLElement {
  const tab = Array.from(c.querySelectorAll<HTMLElement>('[role="tab"]')).find(
    (t) => t.textContent === label,
  )
  expect(tab, `タブ「${label}」`).toBeTruthy()
  fireEvent.click(tab as HTMLElement)
  return c.querySelector('.caregiver-tabpanel') as HTMLElement
}

export function buttonByText(root: Element, text: string): HTMLElement {
  const found = Array.from(root.querySelectorAll<HTMLElement>('button')).find(
    (b) => b.textContent?.trim() === text,
  )
  expect(found, `ボタン「${text}」`).toBeTruthy()
  return found as HTMLElement
}

/**
 * 値を選ぶ欄とフレーズの編集先のラジオ(Issue #145・#148)を名前で探す。
 * 名前は aria-label(編集先は道順)があればそれ、無ければラベルの文字
 */
export function radioByName(root: Element, name: string): HTMLInputElement {
  const found = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="radio"]')).find(
    (r) => (r.getAttribute('aria-label') ?? r.closest('label')?.textContent?.trim()) === name,
  )
  expect(found, `ラジオ「${name}」`).toBeTruthy()
  return found as HTMLInputElement
}

export const chooseRadio = (root: Element, name: string): void => {
  fireEvent.click(radioByName(root, name))
}

/** click に pointerId を載せる(実ブラウザの click は PointerEvent で、押下と同じ pointerId を持つ) */
export const pointerClick = (el: Element, pointerId: number) =>
  fireEvent(el, new PointerEvent('click', { pointerId, bubbles: true, cancelable: true }))

// ---- 帯の解除ボタン(#203) ----

/** 緊急の帯の右端の解除ボタン */
export const bandClearButton = (c: HTMLElement): HTMLElement | null =>
  c.querySelector<HTMLElement>('.emergency-clear')

/** 帯の解除ボタンを 2 回押して解除する(2 回目は 1 回目から 0.5 秒以上・5 秒以内) */
export function clearByBandButton(c: HTMLElement): void {
  const button = bandClearButton(c)
  expect(button, '帯の解除ボタン').toBeTruthy()
  fireEvent.click(button as HTMLElement)
  vi.advanceTimersByTime(PAST_DEBOUNCE_MS)
  fireEvent.click(button as HTMLElement)
}

// ---- 「パネル」タブの編集画面(Issue #239 段 5。masumel の共通の部品) ----

/** 介助者メニューの「パネル」タブを開き、編集画面を返す(メニューは開いておく) */
export function openPanelEditor(c: HTMLElement): HTMLElement {
  selectCaregiverTab(c, 'パネル')
  const editor = c.querySelector('.mm-editor') as HTMLElement
  expect(editor, 'パネルの編集画面').toBeTruthy()
  return editor
}

const click = (editor: HTMLElement, selector: string): void => {
  const element = editor.querySelector(selector) as HTMLElement | null
  expect(element, selector).toBeTruthy()
  fireEvent.click(element as HTMLElement)
}

/** パネルを直す画面などから、マス目へ戻る(いる画面はそのまま) */
export function editorToGrid(editor: HTMLElement): void {
  const button = editor.querySelector<HTMLElement>('.mm-done, .mm-cancel')
  if (button) fireEvent.click(button)
  expect(editor.querySelector('.mm-grid'), 'マス目').toBeTruthy()
}

/** マス目のパネルのボタンのうち、表示名が label のもの */
const panelButton = (editor: HTMLElement, label: string): HTMLElement => {
  const button = Array.from(editor.querySelectorAll<HTMLElement>('.mm-panel-button')).find(
    (b) => b.querySelector('.mm-name')?.textContent === label,
  )
  expect(button, `パネル「${label}」`).toBeTruthy()
  return button as HTMLElement
}

/** ホームまで戻ってから、道順(例「要望 › その他」。ホームは「ホーム」)の画面へ中を進む */
export function editorOpenScreen(editor: HTMLElement, path: string): void {
  editorToGrid(editor)
  for (let i = 0; i < 6 && editor.querySelector('.mm-up'); i += 1) click(editor, '.mm-up')
  if (path === 'ホーム' || path === 'Home') return
  for (const label of path.split(' › ')) {
    const cell = panelButton(editor, label).closest('.mm-cell') as HTMLElement
    click(cell, '.mm-open-screen')
  }
}

/** 開いている画面のパネルの表示名(固定マスと変えられないパネルを除く、並び順) */
export function editorPanelLabels(editor: HTMLElement): string[] {
  editorToGrid(editor)
  return Array.from(editor.querySelectorAll('.mm-panel-button .mm-name')).map(
    (el) => el.textContent ?? '',
  )
}

/** 開いている画面の、表示名が label のパネルを開く */
export function editorOpenPanel(editor: HTMLElement, label: string): void {
  editorToGrid(editor)
  fireEvent.click(panelButton(editor, label))
}

/** 開いている画面にパネルを足して、そのパネルを開く(種類は既定で定型文) */
export function editorAddPanel(editor: HTMLElement, type = 'phrase'): void {
  editorToGrid(editor)
  click(editor, '.mm-add-here')
  click(editor, `.mm-type-button[data-type="${type}"]`)
}

/** 開いているパネルの表示名を変える */
export function editorSetLabel(editor: HTMLElement, value: string): void {
  fireEvent.input(editor.querySelector('.mm-label') as HTMLElement, { target: { value } })
}

/** 開いているパネルの伝える文を変える */
export function editorSetText(editor: HTMLElement, value: string): void {
  fireEvent.input(editor.querySelector('.mm-text') as HTMLElement, { target: { value } })
}

/** 「確定」を押す */
export function editorSave(editor: HTMLElement): void {
  editorToGrid(editor)
  click(editor, '.mm-save')
}

/**
 * 消す・取り消すは 2 回押し。標準に戻す(.mm-reset-screen / .mm-reset-all)は、
 * 戻した後のマス目を見て確かめる
 */
export function editorConfirm(editor: HTMLElement, selector: string): void {
  if (selector.startsWith('.mm-reset')) {
    editorToGrid(editor)
    click(editor, '.mm-reset')
    click(editor, selector)
    click(editor, '.mm-yes')
    return
  }
  // 2 回押し。1 回目の直後の押下は数えないので、少し時間を進めてから 2 回目を押す
  const wasFake = vi.isFakeTimers()
  if (!wasFake) vi.useFakeTimers()
  click(editor, selector)
  vi.advanceTimersByTime(500)
  click(editor, selector)
  if (!wasFake) vi.useRealTimers()
}

/** 開いている画面がいっぱいなら、最後の定型文を消して、空きを 1 つ作る */
export function editorMakeRoom(editor: HTMLElement): void {
  editorToGrid(editor)
  if (editor.querySelector('.mm-add-here')) return
  const labels = editorPanelLabels(editor)
  for (const label of labels.reverse()) {
    editorOpenPanel(editor, label)
    if (editor.querySelector('.mm-text')) {
      editorConfirm(editor, '.mm-remove')
      return
    }
    editorToGrid(editor)
  }
  expect.fail('消せる定型文がありません')
}
