// #203 段階 7(アイコンの仕組み)の App レベルの追加テスト。
// TileIcon の描画(採用済みの絵だけ出す・読み上げ対象外)と、パネルの編集画面の規則
// (アイコン付きの言葉の注意・ラベルを変えると外れる)を固定する。
// 割り当てとレジストリの中身は lib/__tests__/stage7Icons.test.ts が見る。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import { savedPhrases as savedPanelPhrases } from '../lib/__tests__/panelKit'
import TileIcon from '../TileIcon'
import type { TileIconKey } from '../lib/iconKeys'
import {
  editorOpenPanel,
  editorOpenScreen,
  editorPanelLabels,
  editorSave,
  editorSetLabel,
  editorSetText,
  openCaregiverMenu,
  openPanelEditor,
  setupApp,
  teardownApp,
} from './appTestKit'

beforeEach(setupApp)
afterEach(teardownApp)

describe('S7-05: TileIcon は採用済みの絵だけを picture/img で出し、読み上げの対象にしない', () => {
  it('採用済みのキー(緊急)は picture と img(data URL)を出し、alt="" で aria-hidden', () => {
    const { container } = render(() => <TileIcon icon="emergency" />)
    const picture = container.querySelector('picture.tile-icon')
    expect(picture).not.toBeNull()
    expect(picture?.getAttribute('aria-hidden')).toBe('true')
    const source = picture?.querySelector('source')
    expect(source?.getAttribute('type')).toBe('image/webp')
    expect(source?.getAttribute('srcset')).toMatch(/^data:image\/webp;base64,/)
    const img = picture?.querySelector('img')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('src')).toMatch(/^data:image\/png;base64,/)
    expect(img?.getAttribute('alt')).toBe('')
    expect(img?.getAttribute('aria-hidden')).toBe('true')
  })

  it('キーはあるが絵が未採用のキー(reply・more)は何も出さない', () => {
    for (const key of ['reply', 'more', 'part-head-part', 'toilet'] as TileIconKey[]) {
      const { container, unmount } = render(() => <TileIcon icon={key} />)
      expect(container.querySelector('picture, img'), key).toBeNull()
      expect(container.textContent, key).toBe('')
      unmount()
    }
  })

  it('未知のキーでは何も出さない', () => {
    const { container } = render(() => <TileIcon icon={'bogus' as TileIconKey} />)
    expect(container.querySelector('picture, img')).toBeNull()
    expect(container.textContent).toBe('')
  })
})

// ---- パネルの編集画面(介助者メニューの「パネル」タブ。#239 段 5) ----

const ICON_NOTE = '絵が付いています。表示名を変えると外れます。'

const openEditor = (container: HTMLElement): HTMLElement => {
  openCaregiverMenu(container)
  return openPanelEditor(container)
}

/** 開いている画面の、表示名が label のパネルを開き、パネルの編集の文を返す(一覧へ戻る) */
const panelText = (editor: HTMLElement, label: string): string => {
  editorOpenPanel(editor, label)
  const text = editor.querySelector('.mm-panel')?.textContent ?? ''
  fireEvent.click(editor.querySelector('.mm-back') as HTMLElement)
  return text
}

const savedPhrases = (group: string): { id: string; label: string; icon?: string }[] =>
  savedPanelPhrases(group) ?? []

describe('S7-06: 編集画面のアイコンの注意は、アイコンの付いたパネルにだけ出る', () => {
  it('要望: トイレ・おむつ・眠りたい にだけ注意が出て、赤い言葉(来てほしい・助けて)には出ない', () => {
    const { container } = render(() => <App />)
    const editor = openEditor(container)
    editorOpenScreen(editor, '要望')
    for (const label of ['トイレ', 'おむつを替えてほしい', '眠りたい']) {
      expect(panelText(editor, label), label).toContain(ICON_NOTE)
    }
    for (const label of ['来てほしい', '助けて']) {
      expect(panelText(editor, label), label).not.toContain(ICON_NOTE)
    }
  })

  it('気持ちの定型文には注意が出ない(アイコンの無いまとまり。「その他」は下の画面へ進むパネルで絵がある)', () => {
    const { container } = render(() => <App />)
    const editor = openEditor(container)
    editorOpenScreen(editor, 'その他 › 気持ち')
    for (const label of editorPanelLabels(editor).filter((l) => l !== 'その他')) {
      expect(panelText(editor, label), label).not.toContain(ICON_NOTE)
    }
  })
})

describe('S7-07: 表示名を変えるとアイコンが外れ、文だけの変更では外れない', () => {
  it('トイレ の表示名を書き換えて保存すると、保存値から icon が消えて注意も消える', () => {
    const { container } = render(() => <App />)
    const editor = openEditor(container)
    editorOpenScreen(editor, '要望')
    editorOpenPanel(editor, 'トイレ')
    editorSetLabel(editor, 'トイレへ行きたい')
    expect(editor.querySelector('.mm-panel')?.textContent).not.toContain(ICON_NOTE)
    editorSave(editor)
    const saved = savedPhrases('moodRequest').find((p) => p.id === 'toilet')
    expect(saved?.label).toBe('トイレへ行きたい')
    expect(saved?.icon).toBeUndefined()
  })

  it('トイレ の文だけを書き換えて保存すると、保存値に icon が残り、注意も残る', () => {
    const { container } = render(() => <App />)
    const editor = openEditor(container)
    editorOpenScreen(editor, '要望')
    editorOpenPanel(editor, 'トイレ')
    editorSetText(editor, 'トイレへ連れて行ってください。')
    expect(editor.querySelector('.mm-panel')?.textContent).toContain(ICON_NOTE)
    editorSave(editor)
    const saved = savedPhrases('moodRequest').find((p) => p.id === 'toilet')
    expect(saved?.icon).toBe('toilet')
  })
})
