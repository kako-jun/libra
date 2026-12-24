// Issue #210: 「データ」タブの取り込みを App につないだ結合テスト。
// App の replaceSettings が保存の失敗を伝える配線(失敗なら成功扱いにせず、設定も変えない)を縛る。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import { RELOAD_DELAY_MS } from '../DataSection'
import { loadSettings } from '../lib/settings'
import {
  buttonByText,
  openCaregiverMenu,
  selectCaregiverTab,
  setupApp,
  setSettings,
  teardownApp,
} from './appTestKit'

async function chooseFile(c: HTMLElement, content: string) {
  const input = c.querySelector('.data-file-input') as HTMLInputElement
  const file = new File([content], 'libra-2026-12-03.json', { type: 'application/json' })
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(content) })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  fireEvent.change(input)
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

const FILE = JSON.stringify({ app: 'libra', version: 1, headHoldMultiplier: 4 })

describe('Issue #210: 設定の保存タブの取り込み(App)', () => {
  beforeEach(() => {
    setupApp()
    setSettings({ intervalMs: 3000 })
  })
  afterEach(teardownApp)

  const open = () => {
    const view = render(() => <App />)
    openCaregiverMenu(view.container)
    selectCaregiverTab(view.container, '設定の保存')
    return view.container
  }
  const status = (c: HTMLElement) => c.querySelector('#data-status') as HTMLElement

  it('保存できなければ、成功扱いにせず・読み直さず・失敗の文を出し、設定は変わらない', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const c = open()
    const before = window.localStorage.getItem('libra')
    await chooseFile(c, FILE)
    expect(status(c).textContent).toContain('libra-2026-12-03.json')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    fireEvent.click(c.querySelector('.data-confirm-yes') as HTMLElement)
    await Promise.resolve()
    expect(status(c).textContent).toContain('保存できませんでした')
    expect(status(c).textContent).not.toContain('読み込みました')
    expect(status(c).classList.contains('warn')).toBe(true)
    expect(document.activeElement).toBe(status(c))
    expect((buttonByText(c, '保存') as HTMLButtonElement).disabled).toBe(false)
    vi.advanceTimersByTime(RELOAD_DELAY_MS * 2)
    expect(consoleError.mock.calls.flat().join(' ')).not.toContain('Not implemented')
    vi.restoreAllMocks()
    expect(window.localStorage.getItem('libra')).toBe(before)
    expect(loadSettings().intervalMs).toBe(3000)
    expect(loadSettings().headHoldMultiplier).not.toBe(4)
  })
})
