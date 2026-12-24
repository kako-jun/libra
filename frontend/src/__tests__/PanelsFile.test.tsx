// 「パネル」タブの、パネルのファイルの保存と読み込み(Issue #239)。
// 部品の動き(マス目の確認・色付け・ページ送り)は masumel のテストが見る。ここは libra の配線を見る
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, waitFor } from '@solidjs/testing-library'
import { serializeMasumel, type MasumelDoc } from 'masumel'
import App from '../App'
import { PANELS_MAX_BYTES } from '../lib/panelFile'
import { PANELS_STORAGE_KEY, standardTree } from '../lib/panelTree'
import { withEditablePhrases } from '../lib/__tests__/panelKit'
import {
  chooseRadio,
  closeCaregiverMenu,
  openCaregiverMenu,
  openPanelEditor,
  selectCaregiverTab,
  setSettings,
  setupApp,
  teardownApp,
  tileLabels,
} from './appTestKit'

beforeEach(setupApp)
afterEach(teardownApp)

async function load(editor: HTMLElement, content: string) {
  const input = editor.querySelector('.mm-file-input') as HTMLInputElement
  const file = new File([content], 'panels.yaml')
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(content) })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  fireEvent.change(input)
  // YAML の部品は後から読み込むので、偽の時計のまま待つ
  vi.useRealTimers()
  await waitFor(() => expect(editor.querySelector('.mm-preview, .mm-status')).not.toBeNull())
}

const open = () => {
  const view = render(() => <App />)
  openCaregiverMenu(view.container)
  return openPanelEditor(view.container)
}

const changed = (): MasumelDoc =>
  withEditablePhrases(standardTree('ja'), 'requests', [
    { type: 'phrase', id: 'c1', label: 'テレビ', text: 'テレビをつけてください。' },
  ])

describe('パネルのファイル', () => {
  it('読み込む後のマス目を見てから「読み込む」と、その言語の分として保存する', async () => {
    const editor = open()
    await load(editor, serializeMasumel(changed()))
    expect(editor.querySelector('.mm-preview .mm-changed')).not.toBeNull()
    expect(window.localStorage.getItem(PANELS_STORAGE_KEY)).toBeNull()
    fireEvent.click(editor.querySelector('.mm-yes') as HTMLElement)
    expect(window.localStorage.getItem(PANELS_STORAGE_KEY)).toContain('テレビ')
  })

  it('「やめる」なら何も変えない', async () => {
    const editor = open()
    await load(editor, serializeMasumel(changed()))
    fireEvent.click(editor.querySelector('.mm-preview .mm-cancel') as HTMLElement)
    expect(window.localStorage.getItem(PANELS_STORAGE_KEY)).toBeNull()
  })

  it.each([
    ['', 'ファイルが空です'],
    ['a: [', '行目を読めません'],
  ])('読めないファイル %j は理由を短く出す', async (content, reason) => {
    const editor = open()
    await load(editor, content)
    expect(editor.querySelector('.mm-status')?.textContent).toContain(reason)
    expect(editor.querySelector('.mm-preview')).toBeNull()
  })
})

const stored = () => window.localStorage.getItem(PANELS_STORAGE_KEY)
const storedByLocale = () => JSON.parse(stored() ?? '{}') as Record<string, MasumelDoc>
const store = (docs: Record<string, MasumelDoc>) =>
  window.localStorage.setItem(PANELS_STORAGE_KEY, JSON.stringify(docs))

const englishChanged = (label = 'TV'): MasumelDoc =>
  withEditablePhrases(standardTree('en'), 'requests', [
    { type: 'phrase', id: 'c1', label, text: 'Please turn on the TV.' },
  ])

const click = (root: Element, selector: string) =>
  fireEvent.click(root.querySelector(selector) as HTMLElement)

const failSetItem = () =>
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('quota')
  })

/** 英語で開いて画面の名前を書きかけにし、日本語へ切り替えて「パネル」タブを返す */
function japaneseWithEnglishDraft() {
  setSettings({ locale: 'en' })
  const view = render(() => <App />)
  const c = view.container
  openCaregiverMenu(c)
  const editor = () => c.querySelector('.mm-editor') as HTMLElement
  const panelsTab = (name: string) => selectCaregiverTab(c, name)
  panelsTab('Panels')
  fireEvent.input(editor().querySelector('.mm-screen-title') as HTMLElement, {
    target: { value: 'Draft title' },
  })
  chooseRadio(panelsTab('Display'), '日本語')
  panelsTab('パネル')
  const backToEnglishTitle = () => {
    chooseRadio(panelsTab('表示'), 'English')
    panelsTab('Panels')
    return (editor().querySelector('.mm-screen-title') as HTMLInputElement).value
  }
  return { editor: editor(), backToEnglishTitle }
}

describe('パネルのファイル: 表示中と違う言語', () => {
  it('その言語の今のパネルと比べる', async () => {
    store({ en: englishChanged() })
    const editor = open()
    await load(editor, serializeMasumel(englishChanged()))
    expect(editor.querySelector('.mm-preview .mm-heading')?.textContent).toContain('（英語）')
    expect(editor.querySelector('.mm-preview .mm-changed')).toBeNull()
  })

  it('その言語に下書きがあると消えると出し、その言語に保存して下書きを捨てる', async () => {
    store({ ja: changed() })
    const { editor, backToEnglishTitle } = japaneseWithEnglishDraft()
    await load(editor, serializeMasumel(englishChanged()))
    expect(editor.querySelector('.mm-preview')?.textContent).toContain(
      '確定していない変更は消えます',
    )
    click(editor, '.mm-yes')
    expect(JSON.stringify(storedByLocale().en)).toContain('Please turn on the TV.')
    expect(storedByLocale().ja).toEqual(changed())
    expect(backToEnglishTitle()).not.toBe('Draft title')
  })

  it('保存できなければ、その言語の下書きも保存値も残る', async () => {
    store({ en: englishChanged('Radio') })
    const { editor, backToEnglishTitle } = japaneseWithEnglishDraft()
    await load(editor, serializeMasumel(englishChanged()))
    const before = stored()
    const spy = failSetItem()
    click(editor, '.mm-yes')
    expect(editor.querySelector('[role="alert"]')?.textContent).toBe('保存できませんでした')
    expect(stored()).toBe(before)
    spy.mockRestore()
    expect(backToEnglishTitle()).toBe('Draft title')
  })
})

describe('パネルのファイル: 断るとき・保存できないとき', () => {
  it('同じ言語で保存できなければ、本人の画面は変わらない', async () => {
    const next = structuredClone(standardTree('ja'))
    const home = next.screens.find((s) => s.id === 'home')!
    const panel = home.panels.find((p) => p.type === 'screen')!
    if (panel.type !== 'screen') throw new Error('screen')
    const before = panel.label
    panel.label = 'おねがい'
    const view = render(() => <App />)
    const boardBefore = tileLabels(view.container)
    openCaregiverMenu(view.container)
    const editor = openPanelEditor(view.container)
    await load(editor, serializeMasumel(next))
    failSetItem()
    click(editor, '.mm-yes')
    expect(editor.querySelector('[role="alert"]')?.textContent).toBe('保存できませんでした')
    expect(stored()).toBeNull()
    closeCaregiverMenu(view.container)
    expect(boardBefore).toContain(before)
    expect(tileLabels(view.container)).toEqual(boardBefore)
  })

  const invalid = () => {
    const doc = changed()
    const phrase = doc.screens.find((s) => s.id === 'requests')!.panels[0]
    if (phrase.type === 'phrase') phrase.text = ''
    return doc
  }
  const esuna: MasumelDoc = {
    format: 'masumel/1',
    app: 'esuna',
    base: 'esuna-standard/1',
    locale: 'ja',
    screens: [{ id: 'main', title: 'メインメニュー', kind: 'MAIN', panels: [] }],
  }

  it.each([
    ['検査でエラーになる', invalid()],
    ['esuna の', esuna],
  ])('%s ファイルは断り、保存値は変わらない', async (_name, doc) => {
    store({ ja: changed() })
    const before = stored()
    const editor = open()
    await load(editor, serializeMasumel(doc))
    expect(editor.querySelector('[role="alert"]')).not.toBeNull()
    expect(editor.querySelector('.mm-preview')).toBeNull()
    expect(stored()).toBe(before)
  })

  /** YAML のコメントで埋めて、ちょうど bytes バイトにする */
  const padded = (bytes: number) => {
    const yaml = `${serializeMasumel(changed())}#`
    return yaml + 'x'.repeat(bytes - new TextEncoder().encode(yaml).length)
  }

  it('1MB ちょうどは読み込める', async () => {
    const editor = open()
    await load(editor, padded(PANELS_MAX_BYTES))
    expect(editor.querySelector('.mm-preview')).not.toBeNull()
  })

  it('1MB を 1 バイトでも超えると断る', async () => {
    const editor = open()
    await load(editor, padded(PANELS_MAX_BYTES + 1))
    expect(editor.querySelector('[role="alert"]')?.textContent).toBe('ファイルが大きすぎます')
    expect(stored()).toBeNull()
  })
})
