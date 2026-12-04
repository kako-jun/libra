// Issue #187: PWA 更新の自動再起動に、App が「今 reload してよいか」を正しく伝える配線のテスト。
// 正本: docs/architecture.md「更新の自動再起動」
//   ホームで無入力が続く            | busy でない・緊急でない
//   直近 30 秒以内に入力した        | busy
//   文字盤など階層の途中            | busy
//   緊急が成立中                    | emergency(上限なしで reload・overlay を保留)
//   緊急解除後                      | emergency でない
//   アンマウント                    | 登録が外れる
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import { RECENT_INPUT_MS, isAppBusy, isEmergencyHeld } from '../lib/appBusy'
import {
  breadcrumb,
  openCaregiverMenu,
  closeCaregiverMenu,
  scanningLabel,
  setupApp,
  tap,
  teardownApp,
  tileLabels,
} from './appTestKit'

beforeEach(setupApp)
afterEach(teardownApp)

describe('App と appBusy の配線', () => {
  it('ホームで無入力が続けば busy でも緊急でもない。入力直後は busy', () => {
    const { container } = render(() => <App />)
    vi.advanceTimersByTime(RECENT_INPUT_MS + 1000)
    expect(isAppBusy()).toBe('none')
    expect(isEmergencyHeld()).toBe(false)
    // 任意のキー押しはスキャンで光っているタイルを実行するため、押すタイルは遷移しない「はい」に固定する(App.tsx/appBusy.ts は段階 3 では無変更。これはテストの hermetic 化であり製品の修正ではない)
    const labelsBefore = tileLabels(container)
    const breadcrumbBefore = breadcrumb(container)
    for (let i = 0; i < 400 && scanningLabel(container) !== 'はい'; i += 1) {
      vi.advanceTimersByTime(100)
    }
    expect(scanningLabel(container)).toBe('はい')
    fireEvent.keyDown(window, { key: 'x', code: 'KeyX' })
    fireEvent.keyUp(window, { key: 'x', code: 'KeyX' })
    expect(breadcrumb(container)).toEqual(breadcrumbBefore)
    expect(tileLabels(container)).toEqual(labelsBefore)
    expect(isAppBusy()).toBe('soft')
    vi.advanceTimersByTime(RECENT_INPUT_MS + 1000)
    expect(isAppBusy()).toBe('none')
  })

  it('文字盤など階層の途中は busy', () => {
    const { container } = render(() => <App />)
    vi.advanceTimersByTime(RECENT_INPUT_MS + 1000)
    tap(container, 'その他')
    tap(container, '文字盤')
    vi.advanceTimersByTime(RECENT_INPUT_MS + 1000)
    expect(isAppBusy()).toBe('soft')
  })

  it('介助者メニューを開いている間は busy', () => {
    const view = render(() => <App />)
    vi.advanceTimersByTime(RECENT_INPUT_MS + 1000)
    openCaregiverMenu(view.container)
    vi.advanceTimersByTime(RECENT_INPUT_MS + 1000)
    expect(isAppBusy()).toBe('soft')
    closeCaregiverMenu(view.container)
    vi.advanceTimersByTime(RECENT_INPUT_MS + 1000)
    expect(isAppBusy()).toBe('none')
  })

  it('緊急が成立中は emergency、保存から復元した起動でも emergency', () => {
    const first = render(() => <App />)
    tap(first.container, '緊急')
    expect(isEmergencyHeld()).toBe(true)
    cleanup()
    expect(isEmergencyHeld()).toBe(false)
    // localStorage に緊急が残ったまま再起動した状態
    render(() => <App />)
    expect(isEmergencyHeld()).toBe(true)
  })
})
