// Issue #208: 多言語化の描画側の観点(C9・C10・D13)。
// C9: 介助者メニュー「表示」タブの言語セレクタが実効 locale を示し、選ぶと {locale} だけが保存される。
// C10: 起動時の言語は「保存済み locale → 端末の言語検出」の順で、初回描画から決まる。
// D13: 読み上げ(伝達・聴覚スキャン)の utterance.lang が言語に従う。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@solidjs/testing-library'
import App from '../App'
import { setLocale } from '../lib/i18n'
import {
  chooseRadio,
  closeCaregiverMenu,
  openCaregiverMenu,
  panelLabel,
  radioByName,
  selectCaregiverTab,
  setSettings,
  setupApp,
  shownMessage,
  spoken,
  tap,
  teardownApp,
  tileLabels,
} from './appTestKit'

function setNavigatorLanguage(language: string): void {
  Object.defineProperty(window.navigator, 'language', { value: language, configurable: true })
  Object.defineProperty(window.navigator, 'languages', { value: [language], configurable: true })
}

function savedSettings(): Record<string, unknown> {
  return JSON.parse(window.localStorage.getItem('libra') ?? '{}') as Record<string, unknown>
}

interface UtteranceLike {
  text: string
  lang: string
}

function utterances(): UtteranceLike[] {
  const speak = (window as unknown as { speechSynthesis: { speak: ReturnType<typeof vi.fn> } })
    .speechSynthesis.speak
  return speak.mock.calls.map((call) => call[0] as UtteranceLike)
}

beforeEach(() => {
  setupApp()
})

afterEach(() => {
  teardownApp()
  setLocale('ja')
  // test-setup.ts の既定(ja-JP)へ戻す
  setNavigatorLanguage('ja-JP')
})

describe('C10: 起動時の言語', () => {
  it('保存済み ja + 端末 en-US では日本語で描画される', () => {
    setSettings({ locale: 'ja' })
    setNavigatorLanguage('en-US')
    const { container } = render(() => <App />)
    expect(tileLabels(container)).toContain('緊急')
    expect(tileLabels(container)).toContain('はい')
    expect(document.documentElement.lang).toBe('ja')
  })

  it('保存済み en + 端末 ja-JP では英語で描画される', () => {
    setSettings({ locale: 'en' })
    setNavigatorLanguage('ja-JP')
    const { container } = render(() => <App />)
    expect(tileLabels(container)).toContain('Emergency')
    expect(tileLabels(container)).toContain('Yes')
    expect(tileLabels(container)).not.toContain('はい')
    expect(document.documentElement.lang).toBe('en')
  })

  it('保存が無く端末 en-US では、初回描画から英語', () => {
    setNavigatorLanguage('en-US')
    const { container } = render(() => <App />)
    expect(tileLabels(container)).toContain('Emergency')
    expect(tileLabels(container)).toContain('Yes')
  })

  it('保存が無く端末 ja-JP では日本語(従来どおり)', () => {
    setNavigatorLanguage('ja-JP')
    const { container } = render(() => <App />)
    expect(tileLabels(container)).toContain('緊急')
  })
})

describe('C9: 介助者メニューの言語セレクタ', () => {
  it('保存が無いときは検出した言語(端末 ja-JP なら日本語)が選ばれている', () => {
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    const panel = selectCaregiverTab(container, '表示')
    expect(radioByName(panel, '日本語').checked).toBe(true)
    expect(radioByName(panel, 'English').checked).toBe(false)
  })

  it('English を選ぶと locale だけが en で保存され、日本語に戻すと ja で保存される', () => {
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    const panel = selectCaregiverTab(container, '表示')
    chooseRadio(panel, 'English')
    expect(savedSettings().locale).toBe('en')
    // 言語を切り替えたので、以降のタブ・ラジオは英語で探す
    const enPanel = selectCaregiverTab(container, 'Display')
    expect(radioByName(enPanel, 'English').checked).toBe(true)
    chooseRadio(enPanel, '日本語')
    expect(savedSettings().locale).toBe('ja')
  })

  it('保存済み en では、端末が日本語でも English が選ばれている', () => {
    setSettings({ locale: 'en' })
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    const panel = selectCaregiverTab(container, 'Display')
    expect(radioByName(panel, 'English').checked).toBe(true)
    expect(radioByName(panel, '日本語').checked).toBe(false)
  })
})

describe('言語切り替えと伝達欄(Issue #208 レビュー)', () => {
  it('何も伝えていない欄は切り替え先の言語の案内になり、「もう一度」は何もしない', () => {
    setSettings({ locale: 'ja', voiceMode: 'full' })
    const { container } = render(() => <App />)
    const noneText = () => container.querySelector('.message-panel-none')?.textContent ?? null
    expect(noneText()).toBe('まだ伝えたことはありません。')
    expect(shownMessage(container)).toBeNull()

    openCaregiverMenu(container)
    const panel = selectCaregiverTab(container, '表示')
    chooseRadio(panel, 'English')
    closeCaregiverMenu(container)

    // 欄は英語の案内になり、初期文が英語で隠れて出る(日本語の初期文が残らない)
    expect(noneText()).toBe('Nothing has been said yet.')
    expect(shownMessage(container)).toBeNull()
    expect(container.querySelector('.message-panel h1')?.textContent).toBe(
      'What you choose will appear here in large letters.',
    )

    // 「もう一度」は切り替え前と同じく何もしない(初期文を伝達として読み上げない・印を付けない)
    const before = spoken().length
    tap(container, 'Say mine again')
    const added = spoken().slice(before)
    expect(added).not.toContain('What you choose will appear here in large letters.')
    expect(panelLabel(container)).toBe('What you just said')
    expect(noneText()).toBe('Nothing has been said yet.')
    expect(shownMessage(container)).toBeNull()
  })

  it('文字盤の行は、言語を切り替えるとその言語の行の範囲に収まる', () => {
    const { container } = render(() => <App />)
    tap(container, 'その他')
    tap(container, '文字盤')
    tap(container, 'わ行')
    const breadcrumb = () =>
      container.querySelector('.screen-breadcrumb')?.textContent?.replace(/\s+/g, ' ') ?? ''
    expect(breadcrumb()).toContain('わ行')
    expect(tileLabels(container)).toContain('わ')

    // 日本語 10 行の最後(添字 9)は英語 5 行の範囲外。切り替えで最後の行(U-Z)へ寄る
    setLocale('en')
    expect(breadcrumb()).toContain('U-Z')
    expect(tileLabels(container)).toContain('U')
    expect(tileLabels(container)).toContain('Z')
  })
})

describe('D13: 読み上げの言語', () => {
  it('英語: 伝達の読み上げも聴覚スキャンの読み上げも en-US', () => {
    setSettings({ locale: 'en', voiceMode: 'full', auditoryScan: true })
    const { container } = render(() => <App />)

    // 聴覚スキャン: カーソルが進むたびに項目名を読む(1 周して先頭の緊急まで進める)
    vi.advanceTimersByTime(30_000)
    const scanUtterances = utterances()
    expect(scanUtterances.length).toBeGreaterThan(0)
    expect(scanUtterances.every((u) => u.lang === 'en-US')).toBe(true)
    expect(scanUtterances.map((u) => u.text)).toContain('Emergency')

    // 伝達: タイルを選ぶと伝達文を読む
    tap(container, 'Yes')
    const all = utterances()
    const transmission = all[all.length - 1]
    expect(transmission.text).toBe('Yes.')
    expect(transmission.lang).toBe('en-US')
  })

  it('日本語: 伝達の読み上げも聴覚スキャンの読み上げも ja-JP', () => {
    setSettings({ locale: 'ja', voiceMode: 'full', auditoryScan: true })
    const { container } = render(() => <App />)

    vi.advanceTimersByTime(30_000)
    const scanUtterances = utterances()
    expect(scanUtterances.length).toBeGreaterThan(0)
    expect(scanUtterances.every((u) => u.lang === 'ja-JP')).toBe(true)
    expect(spoken()).toContain('緊急')

    tap(container, 'はい')
    const all = utterances()
    const transmission = all[all.length - 1]
    expect(transmission.text).toBe('はい。')
    expect(transmission.lang).toBe('ja-JP')
  })
})
