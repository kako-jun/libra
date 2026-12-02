// Issue #7: 介助者用メニュー「入力テスト」タブ(Bluetooth リモコン等のキーが届くかの診断)。
// 受けたキーを記録するだけで、メニューを閉じず、スキャン・選択・モールスなどは実行しない。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import {
  clearDeviceCalls,
  isHome,
  menuOpen,
  openCaregiverMenu,
  selectCaregiverTab,
  setSettings,
  setupApp,
  shownMessage,
  spoken,
  tap,
  teardownApp,
  vibrations,
} from './appTestKit'

beforeEach(setupApp)
afterEach(teardownApp)

const IDLE_MS = 60000

function openInputTest() {
  const view = render(() => <App />)
  openCaregiverMenu(view.container)
  selectCaregiverTab(view.container, '入力テスト')
  return view.container
}
const text = (c: HTMLElement, id: string) => c.querySelector(`#${id}`)?.textContent ?? null
const isEmpty = (c: HTMLElement) => c.querySelector('#input-test-empty') !== null
const selectedLabel = (c: HTMLElement) =>
  Array.from(c.querySelectorAll('[role="tab"]')).find(
    (t) => t.getAttribute('aria-selected') === 'true',
  )?.textContent
const keyDown = (init: KeyboardEventInit) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  window.dispatchEvent(event)
  return event
}
const keyUp = (init: KeyboardEventInit) => {
  window.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, cancelable: true, ...init }))
}

describe('Issue #7: 入力テストタブの表示', () => {
  it('タブは「モールス」と「データ」の間にあり、開くと「まだ何も受けていません」', () => {
    const c = openInputTest()
    const labels = Array.from(c.querySelectorAll('[role="tab"]')).map((t) => t.textContent)
    expect(labels.indexOf('入力テスト')).toBe(labels.indexOf('モールス') + 1)
    expect(labels.indexOf('データ')).toBe(labels.indexOf('入力テスト') + 1)
    expect(selectedLabel(c)).toBe('入力テスト')
    expect(isEmpty(c)).toBe(true)
    expect(c.querySelector('.caregiver-tabpanel')?.getAttribute('aria-labelledby')).toBe(
      'caregiver-tab-inputtest',
    )
  })

  it('keydown で key・code・回数が出て、keyup で押してから離すまでの時間が出る', () => {
    const c = openInputTest()
    vi.advanceTimersByTime(1000)
    keyDown({ key: 'Enter', code: 'Enter' })
    expect(isEmpty(c)).toBe(false)
    expect(text(c, 'input-test-key')).toBe('Enter')
    expect(text(c, 'input-test-code')).toBe('Enter')
    expect(text(c, 'input-test-hold')).toBe('押している間')
    expect(text(c, 'input-test-repeat')).toBe('なし')
    expect(text(c, 'input-test-count')).toBe('1 回')
    vi.advanceTimersByTime(300)
    keyUp({ key: 'Enter', code: 'Enter' })
    expect(text(c, 'input-test-hold')).toBe('300 ms')
    expect(text(c, 'input-test-count')).toBe('1 回')
  })

  it('押しっぱなしの繰り返しは回数を増やさず「繰り返し: あり」になる', () => {
    const c = openInputTest()
    keyDown({ key: 'a', code: 'KeyA' })
    vi.advanceTimersByTime(500)
    keyDown({ key: 'a', code: 'KeyA', repeat: true })
    keyDown({ key: 'a', code: 'KeyA', repeat: true })
    expect(text(c, 'input-test-count')).toBe('1 回')
    expect(text(c, 'input-test-repeat')).toBe('あり')
    vi.advanceTimersByTime(500)
    keyUp({ key: 'a', code: 'KeyA' })
    expect(text(c, 'input-test-hold')).toBe('1000 ms')
  })

  it('2 回押すと 2 回、空白キーは Space と表示される', () => {
    const c = openInputTest()
    keyDown({ key: ' ', code: 'Space' })
    keyUp({ key: ' ', code: 'Space' })
    keyDown({ key: ' ', code: 'Space' })
    expect(text(c, 'input-test-key')).toBe('Space')
    expect(text(c, 'input-test-code')).toBe('Space')
    expect(text(c, 'input-test-count')).toBe('2 回')
  })

  it('keydown が無く keyup だけ届いたときも表示する(押した時間は「不明」)', () => {
    const c = openInputTest()
    keyUp({ key: 'F5', code: 'F5' })
    expect(isEmpty(c)).toBe(false)
    expect(text(c, 'input-test-key')).toBe('F5')
    expect(text(c, 'input-test-hold')).toBe('不明')
    expect(text(c, 'input-test-count')).toBe('0 回')
  })

  it('メニューが閉じているとき・他のタブのときの keyup は記録しない', () => {
    const c = openInputTest()
    selectCaregiverTab(c, '表示')
    keyDown({ key: 'q', code: 'KeyQ' }) // 閉じる(他のタブ)
    expect(menuOpen(c)).toBe(false)
    keyUp({ key: 'q', code: 'KeyQ' })
    openCaregiverMenu(c)
    selectCaregiverTab(c, '入力テスト')
    expect(isEmpty(c)).toBe(true)
  })
})

describe('Issue #7: 入力テスト表示中のキーの扱い', () => {
  it('keydown してもメニューは閉じず、既定動作は止める(Space・Enter・音量キー等)', () => {
    const c = openInputTest()
    for (const key of [' ', 'Enter', 'AudioVolumeUp', 'a', 'Escape']) {
      const event = keyDown({ key, code: key })
      expect(event.defaultPrevented, key).toBe(true)
      expect(menuOpen(c), key).toBe(true)
    }
    expect(selectedLabel(c)).toBe('入力テスト')
  })

  it('Tab は preventDefault されない(フォーカス移動に残す)が、記録はされ、メニューは閉じない', () => {
    const c = openInputTest()
    const event = keyDown({ key: 'Tab', code: 'Tab' })
    expect(event.defaultPrevented).toBe(false)
    expect(menuOpen(c)).toBe(true)
    expect(text(c, 'input-test-key')).toBe('Tab')
  })

  it('他のタブでは従来どおり、キーでメニューが閉じて何も記録されない', () => {
    const c = openInputTest()
    selectCaregiverTab(c, 'モールス')
    const event = keyDown({ key: 'a', code: 'KeyA' })
    expect(event.defaultPrevented).toBe(true)
    expect(menuOpen(c)).toBe(false)
  })

  it('入力テスト以外へ移ると従来どおり閉じる(使用準備タブでも)', () => {
    const c = openInputTest()
    selectCaregiverTab(c, '使用準備')
    keyDown({ key: ' ', code: 'Space' })
    expect(menuOpen(c)).toBe(false)
  })

  it('スキャンの選択・読み上げ・振動は走らない(押してもホームのまま、伝達欄も変わらない)', () => {
    const c = render(() => <App />).container
    const before = shownMessage(c)
    openCaregiverMenu(c)
    selectCaregiverTab(c, '入力テスト')
    clearDeviceCalls()
    // 先頭(緊急)にカーソルがある間に何度スイッチを押しても、実行されない
    for (let i = 0; i < 5; i += 1) {
      vi.advanceTimersByTime(700)
      keyDown({ key: ' ', code: 'Space' })
      keyUp({ key: ' ', code: 'Space' })
    }
    expect(menuOpen(c)).toBe(true)
    expect(spoken()).toEqual([])
    expect(vibrations()).toEqual([])
    expect(text(c, 'input-test-count')).toBe('5 回')
    // 閉じたあとも、緊急や選択は起きていない
    fireEvent.click(c.querySelector('.caregiver-close') as HTMLElement)
    expect(isHome(c)).toBe(true)
    expect(c.querySelector('.emergency-status')).toBeNull()
    expect(shownMessage(c)).toBe(before)
  })

  it('モールス入力中でも、入力テスト表示中のキーはモールスに入らない(SOS でも緊急にならない)', () => {
    setSettings({ morseEnabled: true })
    const { container: c } = render(() => <App />)
    tap(c, 'モールス')
    expect(c.querySelector('.morse-panel')).not.toBeNull()
    openCaregiverMenu(c)
    selectCaregiverTab(c, '入力テスト')
    const send = (ms: number) => {
      keyDown({ key: ' ', code: 'Space' })
      vi.advanceTimersByTime(ms)
      keyUp({ key: ' ', code: 'Space' })
      vi.advanceTimersByTime(150)
    }
    for (const ms of [100, 100, 100, 700, 700, 700, 100, 100, 100]) send(ms) // SOS
    expect(menuOpen(c)).toBe(true)
    expect(c.querySelector('.emergency-status')).toBeNull()
    expect(text(c, 'input-test-count')).toBe('9 回')
    fireEvent.click(c.querySelector('.caregiver-close') as HTMLElement)
    expect(c.querySelector('.emergency-status')).toBeNull()
    expect(shownMessage(c)).not.toBe('緊急です。来てください。')
    expect(c.querySelector('.morse-text')?.textContent ?? '').toBe('') // 何も入力されていない
  })
})

describe('Issue #7: タブ移動・リセット・保持・自動クローズ', () => {
  it('タブにフォーカスがあるときの ←→ は従来どおりタブ移動で、記録されない', () => {
    const c = openInputTest()
    const tab = Array.from(c.querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (t) => t.textContent === '入力テスト',
    ) as HTMLElement
    tab.focus()
    fireEvent.keyDown(tab, { key: 'ArrowRight' })
    expect(selectedLabel(c)).toBe('データ')
    expect(menuOpen(c)).toBe(true)
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowLeft' })
    expect(selectedLabel(c)).toBe('入力テスト')
    expect(isEmpty(c)).toBe(true)
  })

  it('「表示を消す」で初期表示(まだ何も受けていません)に戻り、次の押下は 1 回から数え直す', () => {
    const c = openInputTest()
    keyDown({ key: 'a', code: 'KeyA' })
    keyUp({ key: 'a', code: 'KeyA' })
    keyDown({ key: 'a', code: 'KeyA' })
    expect(text(c, 'input-test-count')).toBe('2 回')
    const clear = Array.from(c.querySelectorAll('button')).find(
      (b) => b.textContent === '表示を消す',
    ) as HTMLElement
    fireEvent.click(clear)
    expect(isEmpty(c)).toBe(true)
    expect(menuOpen(c)).toBe(true)
    keyDown({ key: 'b', code: 'KeyB' })
    expect(text(c, 'input-test-count')).toBe('1 回')
    expect(text(c, 'input-test-key')).toBe('b')
  })

  it('別のタブへ移って戻っても表示は残る(現状の仕様)', () => {
    const c = openInputTest()
    keyDown({ key: 'z', code: 'KeyZ' })
    keyUp({ key: 'z', code: 'KeyZ' })
    selectCaregiverTab(c, 'データ')
    selectCaregiverTab(c, '入力テスト')
    expect(text(c, 'input-test-key')).toBe('z')
    expect(text(c, 'input-test-count')).toBe('1 回')
  })

  it('メニューを閉じて開き直すと「使用準備」から始まる(入力テストのまま残らない)', () => {
    const c = openInputTest()
    keyDown({ key: 'z', code: 'KeyZ' })
    fireEvent.click(c.querySelector('.caregiver-close') as HTMLElement)
    openCaregiverMenu(c)
    expect(selectedLabel(c)).toBe('使用準備')
  })

  it('60 秒の自動クローズは、キー入力では延びない(最後の pointerdown から 60 秒で閉じる)', () => {
    const c = openInputTest()
    vi.advanceTimersByTime(20000)
    fireEvent.pointerDown(c.querySelector('.caregiver-panel') as HTMLElement) // 最後の延長(t=20s)
    for (let i = 0; i < 5; i += 1) {
      vi.advanceTimersByTime(10000)
      keyDown({ key: ' ', code: 'Space' })
      keyUp({ key: ' ', code: 'Space' })
    }
    expect(menuOpen(c)).toBe(true) // 50 秒時点
    vi.advanceTimersByTime(IDLE_MS - 50000 - 1)
    expect(menuOpen(c)).toBe(true)
    vi.advanceTimersByTime(1)
    expect(menuOpen(c)).toBe(false) // キー入力で延びていれば 110 秒後
  })
})
