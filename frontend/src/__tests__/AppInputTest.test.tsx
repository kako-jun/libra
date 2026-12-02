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
    // keydown を数えていないので「受けた回数」は行ごと出さない
    expect(c.querySelector('#input-test-count')).toBeNull()
    expect(c.textContent).not.toContain('0 回')
  })

  it('別の code の keyup は記録するが、押してから離すまでの時間は出さない', () => {
    const c = openInputTest()
    keyDown({ key: 'a', code: 'KeyA' })
    vi.advanceTimersByTime(400)
    keyUp({ key: 'b', code: 'KeyB' })
    expect(text(c, 'input-test-key')).toBe('b')
    expect(text(c, 'input-test-hold')).toBe('不明')
  })

  it('window の blur / 非表示で、押下中は解放される(「押している間」が出続けない)', () => {
    const c = openInputTest()
    keyDown({ key: 'a', code: 'KeyA' })
    expect(text(c, 'input-test-hold')).toBe('押している間')
    window.dispatchEvent(new Event('blur'))
    expect(text(c, 'input-test-hold')).toBe('不明')
    expect(text(c, 'input-test-key')).toBe('a') // 結果は残る
    keyDown({ key: 'b', code: 'KeyB' })
    expect(text(c, 'input-test-hold')).toBe('押している間')
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    hidden.mockRestore()
    expect(text(c, 'input-test-hold')).toBe('不明')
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

  it('Tab は記録も preventDefault もされない(フォーカス移動に残す)。メニューは閉じない', () => {
    const c = openInputTest()
    const event = keyDown({ key: 'Tab', code: 'Tab' })
    expect(event.defaultPrevented).toBe(false)
    const up = new KeyboardEvent('keyup', {
      key: 'Tab',
      code: 'Tab',
      bubbles: true,
      cancelable: true,
    })
    window.dispatchEvent(up)
    expect(up.defaultPrevented).toBe(false)
    expect(menuOpen(c)).toBe(true)
    expect(isEmpty(c)).toBe(true)
  })

  it('keyup も preventDefault する(「表示を消す」にフォーカスがあっても Space の keyup で消えない)', () => {
    const c = openInputTest()
    const clear = Array.from(c.querySelectorAll('button')).find(
      (b) => b.textContent === '表示を消す',
    ) as HTMLElement
    clear.focus()
    keyDown({ key: ' ', code: 'Space' })
    const up = new KeyboardEvent('keyup', {
      key: ' ',
      code: 'Space',
      bubbles: true,
      cancelable: true,
    })
    clear.dispatchEvent(up)
    expect(up.defaultPrevented).toBe(true)
    expect(text(c, 'input-test-key')).toBe('Space')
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
  it('入力テストタブ表示中は、タブにフォーカスがあっても ←/→/Home/End を記録し、タブ移動しない', () => {
    const c = openInputTest()
    const tab = Array.from(c.querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (t) => t.textContent === '入力テスト',
    ) as HTMLElement
    tab.focus()
    for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
      const event = new KeyboardEvent('keydown', {
        key,
        code: key,
        bubbles: true,
        cancelable: true,
      })
      tab.dispatchEvent(event)
      expect(event.defaultPrevented, key).toBe(true)
      expect(selectedLabel(c), key).toBe('入力テスト')
      expect(text(c, 'input-test-key'), key).toBe(key)
      expect(menuOpen(c), key).toBe(true)
    }
    expect(text(c, 'input-test-count')).toBe('4 回')
    tab.dispatchEvent(
      new KeyboardEvent('keyup', { key: 'End', code: 'End', bubbles: true, cancelable: true }),
    )
    expect(text(c, 'input-test-key')).toBe('End')
    expect(selectedLabel(c)).toBe('入力テスト')
  })

  it('ほかのタブでは従来どおり ←/→ でタブ移動する(入力テストへ入っても、その後は記録に切り替わる)', () => {
    const c = openInputTest()
    selectCaregiverTab(c, 'モールス')
    const tab = Array.from(c.querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (t) => t.textContent === 'モールス',
    ) as HTMLElement
    tab.focus()
    fireEvent.keyDown(tab, { key: 'ArrowRight', code: 'ArrowRight' })
    expect(selectedLabel(c)).toBe('入力テスト')
    expect(isEmpty(c)).toBe(true) // 移動に使った押下は記録しない
    keyUp({ key: 'ArrowRight', code: 'ArrowRight' })
    expect(isEmpty(c)).toBe(true) // その keyup も
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight' })
    expect(selectedLabel(c)).toBe('入力テスト') // 記録に切り替わる
    expect(text(c, 'input-test-key')).toBe('ArrowRight')
  })

  it('他のタブから → を押し続けて入力テストへ着いても、リピートは記録されず「押している間」で固定されない', () => {
    const c = openInputTest()
    selectCaregiverTab(c, 'モールス')
    const tab = Array.from(c.querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (t) => t.textContent === 'モールス',
    ) as HTMLElement
    tab.focus()
    fireEvent.keyDown(tab, { key: 'ArrowRight', code: 'ArrowRight' })
    expect(selectedLabel(c)).toBe('入力テスト')
    const active = document.activeElement as HTMLElement
    for (let i = 0; i < 3; i++) {
      const notPrevented = fireEvent.keyDown(active, {
        key: 'ArrowRight',
        code: 'ArrowRight',
        repeat: true,
      })
      expect(notPrevented).toBe(false) // 既定動作は止める
    }
    expect(isEmpty(c)).toBe(true) // リピートも記録しない
    expect(c.textContent).not.toContain('押している間')
    keyUp({ key: 'ArrowRight', code: 'ArrowRight' })
    expect(isEmpty(c)).toBe(true)
    expect(c.textContent).not.toContain('押している間')
    // その後の通常のキーは正常に記録される(1 回目、押下中 → 離して時間が出る)
    keyDown({ key: 'a', code: 'KeyA' })
    expect(text(c, 'input-test-count')).toBe('1 回')
    expect(text(c, 'input-test-repeat')).toBe('なし')
    vi.advanceTimersByTime(300)
    keyUp({ key: 'a', code: 'KeyA' })
    expect(text(c, 'input-test-hold')).toBe('300 ms')
    expect(c.textContent).not.toContain('押している間')
    // 同じ → をもう一度押せば、今度は記録される
    keyDown({ key: 'ArrowRight', code: 'ArrowRight' })
    expect(text(c, 'input-test-key')).toBe('ArrowRight')
    expect(text(c, 'input-test-count')).toBe('2 回')
  })

  const arriveByArrowRightWithoutKeyUp = (c: HTMLElement) => {
    selectCaregiverTab(c, 'モールス')
    const tab = Array.from(c.querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (t) => t.textContent === 'モールス',
    ) as HTMLElement
    tab.focus()
    fireEvent.keyDown(tab, { key: 'ArrowRight', code: 'ArrowRight' })
    expect(selectedLabel(c)).toBe('入力テスト')
    // keyup は届かないまま
  }

  it('タブ移動の → の keyup を取りこぼして blur しても、入力テストでの次の → は新規押下として 1 回記録される', () => {
    const c = openInputTest()
    arriveByArrowRightWithoutKeyUp(c)
    window.dispatchEvent(new Event('blur'))
    keyDown({ key: 'ArrowRight', code: 'ArrowRight' })
    expect(text(c, 'input-test-key')).toBe('ArrowRight')
    expect(text(c, 'input-test-count')).toBe('1 回')
    vi.advanceTimersByTime(200)
    keyUp({ key: 'ArrowRight', code: 'ArrowRight' })
    expect(text(c, 'input-test-hold')).toBe('200 ms')
  })

  it('タブ移動の → の keyup を取りこぼして非表示になっても、次の新規の → は記録される', () => {
    const c = openInputTest()
    arriveByArrowRightWithoutKeyUp(c)
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    hidden.mockRestore()
    keyDown({ key: 'ArrowRight', code: 'ArrowRight' })
    expect(text(c, 'input-test-count')).toBe('1 回')
    keyUp({ key: 'ArrowRight', code: 'ArrowRight' })
    expect(text(c, 'input-test-hold')).not.toBeNull()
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

  it('別のタブへ移って戻ると、表示は初期化されている', () => {
    const c = openInputTest()
    keyDown({ key: 'z', code: 'KeyZ' })
    keyUp({ key: 'z', code: 'KeyZ' })
    selectCaregiverTab(c, 'データ')
    selectCaregiverTab(c, '入力テスト')
    expect(isEmpty(c)).toBe(true)
  })

  it('メニューを閉じて開き直すと、入力テストの表示も初期化されている', () => {
    const c = openInputTest()
    keyDown({ key: 'z', code: 'KeyZ' })
    fireEvent.click(c.querySelector('.caregiver-close') as HTMLElement)
    openCaregiverMenu(c)
    selectCaregiverTab(c, '入力テスト')
    expect(isEmpty(c)).toBe(true)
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

describe('Issue #180: ポインター(マウス・ペン・タッチ)の押下の表示', () => {
  const pText = (c: HTMLElement, id: string) => text(c, `input-test-pointer-${id}`)
  const bg = () => document.body
  const down = (el: Element, init: PointerEventInit) =>
    fireEvent.pointerDown(el, { pointerId: 1, pointerType: 'mouse', ...init })
  const up = (el: Element, init: PointerEventInit) =>
    fireEvent.pointerUp(el, { pointerId: 1, pointerType: 'mouse', ...init })

  it('最初は「まだ何も受けていません」', () => {
    const c = openInputTest()
    expect(c.querySelector('#input-test-pointer-empty')).not.toBeNull()
  })

  it('戻る・進むボタン(3・4)の mouseup は既定動作(履歴移動)を止める。左ボタンと文字を入れる欄の上では止めない。他のタブでも止める(Issue #181)', () => {
    const c = openInputTest()
    const mouseUp = (button: number) => {
      const e = new MouseEvent('mouseup', { button, bubbles: true, cancelable: true })
      document.body.dispatchEvent(e)
      return e.defaultPrevented
    }
    expect(mouseUp(3)).toBe(true)
    expect(mouseUp(4)).toBe(true)
    expect(mouseUp(0)).toBe(false)
    selectCaregiverTab(c, 'モールス')
    expect(mouseUp(3)).toBe(true)
    const field = document.body.appendChild(document.createElement('input'))
    const onField = new MouseEvent('mouseup', { button: 3, bubbles: true, cancelable: true })
    field.dispatchEvent(onField)
    expect(onField.defaultPrevented).toBe(false)
  })

  it('マウスの左・中央・右・戻る・進むの押下が、ボタン・種別・時間・回数で出る', () => {
    const c = openInputTest()
    const panel = c.querySelector('.caregiver-tabpanel') as HTMLElement
    const names = ['左', '中央', '右', '戻る', '進む']
    names.forEach((name, button) => {
      down(panel, { button })
      expect(pText(c, 'hold')).toBe('押している間')
      vi.advanceTimersByTime(250)
      up(panel, { button })
      expect(pText(c, 'button')).toBe(name)
      expect(pText(c, 'type')).toBe('マウス（mouse）')
      expect(pText(c, 'hold')).toBe('250 ms')
      expect(pText(c, 'count')).toBe(`${button + 1} 回`)
    })
    expect(menuOpen(c)).toBe(true)
  })

  it('タッチとペンが種別付きで出る。ペンのバレルボタンは右', () => {
    const c = openInputTest()
    const panel = c.querySelector('.caregiver-tabpanel') as HTMLElement
    down(panel, { button: 0, pointerType: 'touch', pointerId: 5 })
    up(panel, { button: 0, pointerType: 'touch', pointerId: 5 })
    expect(pText(c, 'button')).toBe('タッチ')
    expect(pText(c, 'type')).toBe('タッチ（touch）')
    down(panel, { button: 0, pointerType: 'pen', pointerId: 6 })
    up(panel, { button: 0, pointerType: 'pen', pointerId: 6 })
    expect(pText(c, 'button')).toBe('ペン先')
    expect(pText(c, 'type')).toBe('ペン（pen）')
    down(panel, { button: 2, pointerType: 'pen', pointerId: 6 })
    expect(pText(c, 'button')).toBe('右（ペンのボタン）')
    expect(pText(c, 'count')).toBe('3 回')
  })

  it('pointercancel は「取り消し」と出て、押している間のままにならない', () => {
    const c = openInputTest()
    const panel = c.querySelector('.caregiver-tabpanel') as HTMLElement
    down(panel, { button: 0, pointerType: 'touch' })
    fireEvent.pointerCancel(panel, { pointerId: 1, pointerType: 'touch' })
    expect(pText(c, 'hold')).toBe('取り消し')
    expect(pText(c, 'count')).toBe('1 回')
  })

  it('window の blur で押下中は解放される。結果は残る', () => {
    const c = openInputTest()
    down(c.querySelector('.caregiver-tabpanel') as Element, { button: 0 })
    window.dispatchEvent(new Event('blur'))
    expect(pText(c, 'hold')).toBe('不明')
    expect(pText(c, 'button')).toBe('左')
  })

  it('キーの表示とは独立している(キーを押してもポインターは変わらず、逆も同じ)', () => {
    const c = openInputTest()
    keyDown({ key: 'a', code: 'KeyA' })
    expect(c.querySelector('#input-test-pointer-empty')).not.toBeNull()
    down(c.querySelector('.caregiver-tabpanel') as Element, { button: 2 })
    expect(text(c, 'input-test-key')).toBe('a')
    expect(pText(c, 'button')).toBe('右')
  })

  it('背景(パネル外)の押下でもメニューは閉じず、記録される', () => {
    const c = openInputTest()
    down(bg(), { button: 0 })
    up(bg(), { button: 0 })
    expect(menuOpen(c)).toBe(true)
    expect(pText(c, 'button')).toBe('左')
  })

  it('押下では選択・スキャン・読み上げ・振動が起きない(緊急にもならない)', () => {
    const c = render(() => <App />).container
    const before = shownMessage(c)
    openCaregiverMenu(c)
    selectCaregiverTab(c, '入力テスト')
    clearDeviceCalls()
    for (let i = 0; i < 4; i += 1) {
      vi.advanceTimersByTime(700)
      down(bg(), { button: 0 })
      up(bg(), { button: 0 })
    }
    expect(menuOpen(c)).toBe(true)
    expect(spoken()).toEqual([])
    expect(vibrations()).toEqual([])
    expect(pText(c, 'count')).toBe('4 回')
    fireEvent.click(c.querySelector('.caregiver-close') as HTMLElement)
    expect(isHome(c)).toBe(true)
    expect(c.querySelector('.emergency-status')).toBeNull()
    expect(shownMessage(c)).toBe(before)
  })

  it('タブ内のボタンは従来どおり動く(表示を消す・別のタブ・閉じる)', () => {
    const c = openInputTest()
    const clear = Array.from(c.querySelectorAll('button')).find(
      (b) => b.textContent === '表示を消す',
    ) as HTMLElement
    down(clear, { button: 0 })
    up(clear, { button: 0 })
    fireEvent.click(clear)
    expect(c.querySelector('#input-test-pointer-empty')).not.toBeNull()
    down(bg(), { button: 0 })
    expect(c.querySelector('#input-test-pointer-empty')).toBeNull()
    const tab = Array.from(c.querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (t) => t.textContent === 'モールス',
    ) as HTMLElement
    down(tab, { button: 0 })
    up(tab, { button: 0 })
    fireEvent.click(tab)
    expect(selectedLabel(c)).toBe('モールス')
    selectCaregiverTab(c, '入力テスト')
    expect(c.querySelector('#input-test-pointer-empty')).not.toBeNull() // 離れると消える
    const close = c.querySelector('.caregiver-close') as HTMLElement
    down(close, { button: 0 })
    up(close, { button: 0 })
    fireEvent.click(close)
    expect(menuOpen(c)).toBe(false)
  })

  it('メニューを開き直すと表示は初期化される', () => {
    const c = openInputTest()
    down(bg(), { button: 0 })
    fireEvent.click(c.querySelector('.caregiver-close') as HTMLElement)
    openCaregiverMenu(c)
    selectCaregiverTab(c, '入力テスト')
    expect(c.querySelector('#input-test-pointer-empty')).not.toBeNull()
  })

  it('他のタブでは記録されず、従来どおり背景の押下でメニューが閉じる', () => {
    const c = openInputTest()
    selectCaregiverTab(c, 'モールス')
    down(bg(), { button: 0 })
    expect(menuOpen(c)).toBe(false)
    openCaregiverMenu(c)
    selectCaregiverTab(c, '入力テスト')
    expect(c.querySelector('#input-test-pointer-empty')).not.toBeNull()
  })

  it('メニューが閉じているとき、通常の背景押下・パネルのタップの挙動は変わらない', () => {
    const c = render(() => <App />).container
    const before = shownMessage(c)
    tap(c, 'はい')
    expect(shownMessage(c)).not.toBe(before)
  })
})

describe('Issue #180: ポインター記録のレビュー指摘', () => {
  const pText = (c: HTMLElement, id: string) => text(c, `input-test-pointer-${id}`)
  const ptr = (type: 'pointerDown' | 'pointerUp' | 'pointerCancel', el: Element, init: object) =>
    fireEvent[type](el, { pointerType: 'touch', button: 0, ...init })

  it('複数の指で、取り消された指のボタンは「ボタンなし」にならず元のボタンで出る', () => {
    const c = openInputTest()
    const panel = c.querySelector('.caregiver-tabpanel') as HTMLElement
    ptr('pointerDown', panel, { pointerId: 1, pointerType: 'pen', button: 2 })
    ptr('pointerDown', panel, { pointerId: 2, pointerType: 'touch' }) // last は 2 本目
    ptr('pointerCancel', panel, { pointerId: 1, pointerType: 'pen', button: -1 })
    expect(pText(c, 'button')).toBe('右（ペンのボタン）')
    expect(pText(c, 'hold')).toBe('取り消し')
  })

  it('離しだけが届いても「押している間」と出ない。別の指が押されているだけでも出ない', () => {
    const c = openInputTest()
    const panel = c.querySelector('.caregiver-tabpanel') as HTMLElement
    ptr('pointerDown', panel, { pointerId: 1 })
    ptr('pointerUp', panel, { pointerId: 2 }) // 2 本目は離しだけ
    expect(pText(c, 'hold')).toBe('不明')
    expect(c.querySelector('#input-test-pointer-count')?.textContent).toBe('1 回')
  })

  it('ペンの消しゴム(button 5)が出る。戻る・進む(3・4)の押下も他のタブでは記録しない', () => {
    const c = openInputTest()
    const panel = c.querySelector('.caregiver-tabpanel') as HTMLElement
    ptr('pointerDown', panel, { pointerId: 3, pointerType: 'pen', button: 5 })
    expect(pText(c, 'button')).toBe('ペンの消しゴム')
    selectCaregiverTab(c, 'モールス')
    for (const button of [3, 4]) {
      ptr('pointerDown', document.body, { pointerId: 9, pointerType: 'mouse', button })
    }
    expect(menuOpen(c)).toBe(false) // 従来どおり、パネル外の押下で閉じる
  })

  it('visibilitychange の非表示で押下中は解放される', () => {
    const c = openInputTest()
    ptr('pointerDown', c.querySelector('.caregiver-tabpanel') as Element, { pointerId: 1 })
    expect(pText(c, 'hold')).toBe('押している間')
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    hidden.mockRestore()
    expect(pText(c, 'hold')).toBe('不明')
  })

  it('同じ pointerId の再 pointerdown(離しの取りこぼし)は、新しい押下として数え直す', () => {
    const c = openInputTest()
    const panel = c.querySelector('.caregiver-tabpanel') as HTMLElement
    ptr('pointerDown', panel, { pointerId: 1 })
    vi.advanceTimersByTime(5000)
    ptr('pointerDown', panel, { pointerId: 1 })
    vi.advanceTimersByTime(200)
    ptr('pointerUp', panel, { pointerId: 1 })
    expect(pText(c, 'count')).toBe('2 回')
    expect(pText(c, 'hold')).toBe('200 ms')
  })

  it('60 秒の自動クローズ: パネル内の押下で延び、パネル外(背景)の押下では延びない', () => {
    const c = openInputTest()
    vi.advanceTimersByTime(30000)
    ptr('pointerDown', document.body, { pointerId: 1, pointerType: 'mouse' }) // 背景
    vi.advanceTimersByTime(30000)
    expect(menuOpen(c)).toBe(false) // 背景では延びず、開いてから 60 秒で閉じる
    const d = openInputTest()
    vi.advanceTimersByTime(30000)
    ptr('pointerDown', d.querySelector('.caregiver-panel') as Element, { pointerId: 1 })
    vi.advanceTimersByTime(59000)
    expect(menuOpen(d)).toBe(true) // パネル内の押下で延びた
    vi.advanceTimersByTime(1000)
    expect(menuOpen(d)).toBe(false)
  })

  it('中央ボタンの mousedown は既定動作(オートスクロール)を止める。左ボタンと文字を入れる欄の上では止めない。他のタブでも止める(Issue #181)', () => {
    const c = openInputTest()
    const mouseDown = (button: number) => {
      const e = new MouseEvent('mousedown', { button, bubbles: true, cancelable: true })
      document.body.dispatchEvent(e)
      return e.defaultPrevented
    }
    expect(mouseDown(1)).toBe(true)
    expect(mouseDown(0)).toBe(false)
    selectCaregiverTab(c, 'モールス')
    expect(mouseDown(1)).toBe(true)
    const field = document.body.appendChild(document.createElement('textarea'))
    const onField = new MouseEvent('mousedown', { button: 1, bubbles: true, cancelable: true })
    field.dispatchEvent(onField)
    expect(onField.defaultPrevented).toBe(false)
  })

  it('「介助者用」ボタンの離しだけが届いても記録しない', () => {
    const c = openInputTest()
    ptr('pointerUp', c.querySelector('.caregiver-button') as Element, { pointerId: 1 })
    expect(c.querySelector('#input-test-pointer-empty')).not.toBeNull()
  })
})

describe('Issue #181: 通常画面での既定動作の抑止の範囲', () => {
  const fire = (el: Element, type: 'mousedown' | 'mouseup', button: number) => {
    const e = new MouseEvent(type, { button, bubbles: true, cancelable: true })
    el.dispatchEvent(e)
    return e.defaultPrevented
  }
  const append = (tag: string, attrs: Record<string, string> = {}) => {
    const el = document.body.appendChild(document.createElement(tag))
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    return el
  }

  it('通常画面: 中央は止め、除外(文字を入れる欄・select・contenteditable・リンク)では止めない', () => {
    render(() => <App />)
    expect(fire(document.body, 'mousedown', 1)).toBe(true)
    for (const el of [
      append('input'),
      append('textarea'),
      append('select'),
      append('div', { contenteditable: 'true' }),
      append('a', { href: '#x' }),
    ]) {
      expect(fire(el, 'mousedown', 1), el.tagName).toBe(false)
      el.remove()
    }
    expect(fire(append('a'), 'mousedown', 1)).toBe(true) // href の無い a は対象
  })

  it('通常画面: 戻る・進むは止め、文字を入れる欄・select・contenteditable の上だけ止めない', () => {
    render(() => <App />)
    for (const b of [3, 4]) expect(fire(document.body, 'mouseup', b)).toBe(true)
    expect(fire(append('a', { href: '#x' }), 'mouseup', 3)).toBe(true)
    for (const el of [
      append('input'),
      append('textarea'),
      append('select'),
      append('div', { contenteditable: 'true' }),
    ]) {
      expect(fire(el, 'mouseup', 3), el.tagName).toBe(false)
      el.remove()
    }
  })

  it('介助者用パネル内(入力テスト以外): 中央は止めず(オートスクロール)、戻る・進むは止める', () => {
    const c = render(() => <App />).container
    openCaregiverMenu(c)
    const panel = c.querySelector('.caregiver-panel') as Element
    expect(fire(panel, 'mousedown', 1)).toBe(false)
    expect(fire(panel, 'mouseup', 3)).toBe(true)
    expect(fire(panel, 'mouseup', 4)).toBe(true)
  })

  it('入力テスト表示中: パネル内でも中央を止めて記録する(従来どおり)', () => {
    const c = render(() => <App />).container
    openCaregiverMenu(c)
    selectCaregiverTab(c, '入力テスト')
    const panel = c.querySelector('.caregiver-panel') as Element
    expect(fire(panel, 'mousedown', 1)).toBe(true)
    expect(fire(panel, 'mouseup', 3)).toBe(true)
    expect(fire(append('input'), 'mousedown', 1)).toBe(false)
  })
})
