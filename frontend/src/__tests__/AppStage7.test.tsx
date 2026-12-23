// #203 段階 7(アイコンの仕組み)の App レベルの追加テスト。
// TileIcon の描画(採用済みの絵だけ出す・読み上げ対象外)と、PhraseEditor の規則
// (アイコン付きの言葉の注意・ラベルを変えると外れる)を固定する。
// 割り当てとレジストリの中身は lib/__tests__/stage7Icons.test.ts が見る。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import { savedPhrases as savedPanelPhrases } from '../lib/__tests__/panelKit'
import TileIcon from '../TileIcon'
import type { TileIconKey } from '../lib/iconKeys'
import {
  chooseRadio,
  openCaregiverMenu,
  selectCaregiverTab,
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

// ---- フレーズ編集(介助者メニュー) ----

const ICON_NOTE = '絵が付いています。ラベルを変えると外れます。'

const openEditor = (container: HTMLElement): HTMLElement => {
  openCaregiverMenu(container)
  selectCaregiverTab(container, 'フレーズ')
  return container.querySelector('.phrase-editor') as HTMLElement
}

const rowByLabel = (editor: HTMLElement, label: string): HTMLElement =>
  Array.from(editor.querySelectorAll('.phrase-row')).find(
    (r) => (r.querySelector('input') as HTMLInputElement).value === label,
  ) as HTMLElement

const savedPhrases = (group: string): { id: string; label: string; icon?: string }[] =>
  savedPanelPhrases(group) ?? []

describe('S7-06: 編集画面のアイコンの注意は、アイコンの付いた言葉の行にだけ出る', () => {
  it('要望: トイレ・おむつ・眠りたい の行にだけ注意が出て、赤い言葉(来てほしい・助けて)には出ない', () => {
    const { container } = render(() => <App />)
    const editor = openEditor(container)
    chooseRadio(editor, '要望')
    for (const label of ['トイレ', 'おむつを替えてほしい', '眠りたい']) {
      expect(rowByLabel(editor, label).textContent, label).toContain(ICON_NOTE)
    }
    for (const label of ['来てほしい', '助けて']) {
      expect(rowByLabel(editor, label).textContent, label).not.toContain(ICON_NOTE)
    }
  })

  it('気持ちの行には注意が出ない(アイコンの無いまとまり)', () => {
    const { container } = render(() => <App />)
    const editor = openEditor(container)
    chooseRadio(editor, 'その他 › 気持ち')
    for (const row of Array.from(editor.querySelectorAll('.phrase-row'))) {
      expect(row.textContent).not.toContain(ICON_NOTE)
    }
  })
})

describe('S7-07: ラベルを変えるとアイコンが外れ、文だけの変更では外れない', () => {
  it('トイレ のラベルを書き換えると、保存値から icon が消えて注意も消える', () => {
    const { container } = render(() => <App />)
    const editor = openEditor(container)
    chooseRadio(editor, '要望')
    const row = rowByLabel(editor, 'トイレ')
    fireEvent.input(row.querySelector('input') as HTMLInputElement, {
      target: { value: 'トイレへ行きたい' },
    })
    const saved = savedPhrases('moodRequest').find((p) => p.id === 'toilet')
    expect(saved?.label).toBe('トイレへ行きたい')
    expect(saved?.icon).toBeUndefined()
    expect(rowByLabel(editor, 'トイレへ行きたい').textContent).not.toContain(ICON_NOTE)
  })

  it('トイレ の文だけを書き換えると、保存値に icon が残り、注意も残る', () => {
    const { container } = render(() => <App />)
    const editor = openEditor(container)
    chooseRadio(editor, '要望')
    const row = rowByLabel(editor, 'トイレ')
    const inputs = row.querySelectorAll('input')
    fireEvent.input(inputs[1] as HTMLInputElement, {
      target: { value: 'トイレへ連れて行ってください。' },
    })
    const saved = savedPhrases('moodRequest').find((p) => p.id === 'toilet')
    expect(saved?.icon).toBe('toilet')
    expect(rowByLabel(editor, 'トイレ').textContent).toContain(ICON_NOTE)
  })
})
