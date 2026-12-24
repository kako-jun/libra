// 「パネル」タブの、パネルのファイルの保存と読み込み(Issue #239)。
// 部品の動き(マス目の確認・色付け・ページ送り)は masumel のテストが見る。ここは libra の配線を見る
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, waitFor } from '@solidjs/testing-library'
import { serializeMasumel, type MasumelDoc } from 'masumel'
import App from '../App'
import { PANELS_STORAGE_KEY, standardTree } from '../lib/panelTree'
import { withEditablePhrases } from '../lib/__tests__/panelKit'
import { openCaregiverMenu, openPanelEditor, setupApp, teardownApp } from './appTestKit'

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
