// #239 段 3: 文字盤で作った文の出口(できた文の画面)と、定型文への登録の App レベルのテスト。
// 登録の規則そのもの(置き場所・置く位置・断る理由)は lib/__tests__/sentenceRegister.test.ts が固定する。
// ここでは画面の並び・伝わる文・保存・登録した定型文の呼び出し・結果の一行と読み上げを見る。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import { DROPPED_NOTE_DELAY_MS } from '../PanelsTab'
import { PANELS_STORAGE_KEY, standardTree } from '../lib/panelTree'
import {
  breadcrumb,
  clearDeviceCalls,
  closeCaregiverMenu,
  editorConfirm,
  editorOpenPanel,
  editorOpenScreen,
  editorPanelLabels,
  editorSave,
  editorSetLabel,
  openCaregiverMenu,
  openPanelEditor,
  isHome,
  selectByScan,
  setSettings,
  setupApp,
  shownMessage,
  spoken,
  tap,
  teardownApp,
  tileLabels,
} from './appTestKit'

beforeEach(setupApp)
afterEach(teardownApp)

const letterOutput = (c: HTMLElement) => c.querySelector('.letter-strip output')?.textContent ?? ''
const sentenceNote = (c: HTMLElement) => c.querySelector('.sentence-note')?.textContent ?? null
const savedJa = () =>
  (JSON.parse(window.localStorage.getItem(PANELS_STORAGE_KEY) ?? '{}') as Record<string, unknown>)
    .ja as { screens: { id: string; panels: Record<string, unknown>[] }[] } | undefined

/** その他 › 文字盤 で、行と文字をタップして文を打ち、「確定」まで押す */
function typeAndCommit(c: HTMLElement, pairs: [string, string][]) {
  tap(c, 'その他')
  tap(c, '文字盤')
  for (const [row, char] of pairs) {
    tap(c, row)
    tap(c, char)
  }
  tap(c, '確定')
}

const MIZU: [string, string][] = [
  ['ま行', 'み'],
  ['さ行', 'す'],
]

describe('できた文の画面(設計 §4.2)', () => {
  it('確定ではまだ伝えず、できた文の画面へ進む。並びは 戻る・緊急・伝える・定型文に登録・BBS に書く・読み上げる', () => {
    const { container } = render(() => <App />)
    typeAndCommit(container, MIZU)
    expect(breadcrumb(container)).toEqual(['ホーム', 'その他', '文字盤', 'できた文'])
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      '伝える',
      '定型文に登録',
      'BBS に書く',
      '読み上げる',
    ])
    expect(letterOutput(container)).toBe('みす')
    expect(shownMessage(container)).toBeNull()
  })

  it('伝えるで、今までの確定と同じく伝わり、文は消えてホームへ戻る', () => {
    setSettings({ voiceMode: 'full' })
    const { container } = render(() => <App />)
    typeAndCommit(container, MIZU)
    clearDeviceCalls()
    tap(container, '伝える')
    expect(shownMessage(container)).toBe('みす')
    expect(spoken()).toContain('みす')
    expect(isHome(container)).toBe(true)
    tap(container, 'その他')
    tap(container, '文字盤')
    expect(letterOutput(container)).toBe('文字を選んでください。')
  })

  it('戻るで文字盤の行へ戻り、打った文は残るので、直してもう一度確定できる', () => {
    const { container } = render(() => <App />)
    typeAndCommit(container, MIZU)
    tap(container, '戻る')
    expect(breadcrumb(container)).toEqual(['ホーム', 'その他', '文字盤'])
    expect(letterOutput(container)).toBe('みす')
    tap(container, '1字消す')
    tap(container, 'さ行')
    tap(container, 'そ')
    tap(container, '確定')
    tap(container, '伝える')
    expect(shownMessage(container)).toBe('みそ')
  })

  it('読み上げるは、読み上げの設定が「なし」でも全文を読み、伝達欄・画面・文は変えない', () => {
    // 既定の読み上げは「なし」(voiceMode: off)
    const { container } = render(() => <App />)
    typeAndCommit(container, MIZU)
    clearDeviceCalls()
    tap(container, '読み上げる')
    expect(spoken()).toEqual(['みす'])
    expect(shownMessage(container)).toBeNull()
    expect(breadcrumb(container).at(-1)).toBe('できた文')
    expect(letterOutput(container)).toBe('みす')
  })

  it('スイッチだけでも、確定 → 伝える で伝わる(1 回押すだけ増える)', () => {
    const { container } = render(() => <App />)
    selectByScan(container, 'その他')
    selectByScan(container, '文字盤')
    selectByScan(container, 'あ行')
    selectByScan(container, 'い')
    selectByScan(container, '確定')
    selectByScan(container, '伝える')
    expect(shownMessage(container)).toBe('い')
  })

  it('緊急は、できた文の画面でも 2 番目にある', () => {
    const { container } = render(() => <App />)
    typeAndCommit(container, MIZU)
    tap(container, '緊急')
    expect(container.querySelector('.emergency-status')).not.toBeNull()
  })
})

describe('定型文に登録(設計 §4.2.1)', () => {
  it('登録する場所に 私の言葉 が出て、選ぶと保存し、結果を一行と読み上げで知らせる。文は残る', () => {
    const { container } = render(() => <App />)
    typeAndCommit(container, MIZU)
    tap(container, '定型文に登録')
    expect(breadcrumb(container)).toEqual([
      'ホーム',
      'その他',
      '文字盤',
      'できた文',
      '登録する場所',
    ])
    expect(tileLabels(container)).toEqual(['戻る', '緊急', '私の言葉'])
    clearDeviceCalls()
    tap(container, '私の言葉')
    expect(breadcrumb(container).at(-1)).toBe('できた文')
    expect(sentenceNote(container)).toBe('「みす」を私の言葉に登録しました。')
    // 本人が自分で選んだ操作の結果なので、読み上げの設定(既定は「なし」)に従う
    expect(spoken()).toEqual([])
    expect(letterOutput(container)).toBe('みす')
    const myPhrases = savedJa()?.screens.find((s) => s.id === 'myPhrases')
    // 私の言葉 の最後はパターン作文の入口(#239 段 4)と掲示板の入口(#239 段 7)。登録した定型文はその前に入る
    expect(myPhrases?.panels).toEqual([
      { type: 'phrase', id: 'custom-1', label: 'みす', text: 'みす' },
      { type: 'pattern', label: '文を作る' },
      { type: 'bbs', label: '掲示板', boards: [{ id: 'github-9731ab06', name: '雑談' }] },
    ])
    // 赤フラグは付けない
    expect(myPhrases?.panels[0]).not.toHaveProperty('urgent')
  })

  it('読み上げの設定があれば、結果を読み上げる', () => {
    setSettings({ voiceMode: 'full' })
    const { container } = render(() => <App />)
    typeAndCommit(container, MIZU)
    tap(container, '定型文に登録')
    clearDeviceCalls()
    tap(container, '私の言葉')
    expect(spoken()).toContain('「みす」を私の言葉に登録しました。')
  })

  it('登録した定型文は、その他 › 私の言葉 から 1 回で伝えられる', () => {
    const { container } = render(() => <App />)
    typeAndCommit(container, MIZU)
    tap(container, '定型文に登録')
    tap(container, '私の言葉')
    tap(container, '伝える')
    expect(shownMessage(container)).toBe('みす')
    tap(container, 'はい')
    tap(container, 'その他')
    tap(container, '私の言葉')
    expect(tileLabels(container)).toEqual(['戻る', '緊急', 'みす', '文を作る', '掲示板'])
    tap(container, 'みす')
    expect(shownMessage(container)).toBe('みす')
    expect(isHome(container)).toBe(true)
  })

  it('同じ文をもう一度登録しようとすると、登録せずに理由を出す', () => {
    const { container } = render(() => <App />)
    typeAndCommit(container, MIZU)
    tap(container, '定型文に登録')
    tap(container, '私の言葉')
    tap(container, '定型文に登録')
    tap(container, '私の言葉')
    expect(sentenceNote(container)).toBe('同じ文が私の言葉にもうあるので、登録しません。')
    expect(savedJa()?.screens.find((s) => s.id === 'myPhrases')?.panels).toHaveLength(3)
  })

  it('「はい」は、固定マスと取り違えるので登録しない', () => {
    const { container } = render(() => <App />)
    typeAndCommit(container, [
      ['は行', 'は'],
      ['あ行', 'い'],
    ])
    tap(container, '定型文に登録')
    tap(container, '私の言葉')
    expect(sentenceNote(container)).toBe(
      '「はい」「いいえ」「戻る」と取り違えるので、この文は登録できません。',
    )
    expect(window.localStorage.getItem(PANELS_STORAGE_KEY)).toBeNull()
  })

  it('私の言葉 がいっぱいなら、登録する場所に何も出ず、案内を出す', () => {
    const tree = standardTree('ja')
    const full = {
      ...tree,
      screens: tree.screens.map((s) =>
        s.id === 'myPhrases'
          ? {
              ...s,
              panels: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({
                type: 'phrase',
                id,
                label: id,
                text: `${id}。`,
              })),
            }
          : s,
      ),
    }
    window.localStorage.setItem(PANELS_STORAGE_KEY, JSON.stringify({ ja: full }))
    const { container } = render(() => <App />)
    typeAndCommit(container, MIZU)
    tap(container, '定型文に登録')
    expect(tileLabels(container)).toEqual(['戻る', '緊急'])
    expect(sentenceNote(container)).toBe(
      '空きマスのある画面がありません。介助者に「パネル」タブで空きを作ってもらってください。',
    )
  })

  it('保存したパネル定義に誤りがある言語では、介助者のデータを上書きせず、登録しない', () => {
    const broken = JSON.stringify({ ja: { format: 'panel-grid/1' } })
    window.localStorage.setItem(PANELS_STORAGE_KEY, broken)
    const { container } = render(() => <App />)
    typeAndCommit(container, MIZU)
    tap(container, '定型文に登録')
    tap(container, '私の言葉')
    expect(sentenceNote(container)).toBe(
      '保存したパネルに誤りがあるので、登録できません。介助者に直してもらってください。',
    )
    expect(window.localStorage.getItem(PANELS_STORAGE_KEY)).toBe(broken)
  })

  it('結果の一行は、できた文の画面にいる間だけ出る', () => {
    const { container } = render(() => <App />)
    typeAndCommit(container, MIZU)
    tap(container, '定型文に登録')
    tap(container, '私の言葉')
    expect(sentenceNote(container)).not.toBeNull()
    // 登録する場所へ進み直しても、前の結果は出さない
    tap(container, '定型文に登録')
    expect(sentenceNote(container)).toBeNull()
    tap(container, '戻る')
    expect(sentenceNote(container)).toBeNull()
    tap(container, '定型文に登録')
    tap(container, '私の言葉')
    expect(sentenceNote(container)).not.toBeNull()
    tap(container, '戻る')
    expect(sentenceNote(container)).toBeNull()
    tap(container, '確定')
    expect(sentenceNote(container)).toBeNull()
  })

  it('英語でも同じ流れで、英語のパネル定義の My words に登録する', () => {
    setSettings({ locale: 'en' })
    const { container } = render(() => <App />)
    tap(container, 'More')
    tap(container, 'Letter board')
    tap(container, 'K-O')
    tap(container, 'O')
    tap(container, 'K-O')
    tap(container, 'K')
    tap(container, 'Done')
    expect(tileLabels(container)).toEqual([
      'Back',
      'Emergency',
      'Tell',
      'Save as a phrase',
      'Write on the board',
      'Read aloud',
    ])
    tap(container, 'Save as a phrase')
    tap(container, 'My words')
    expect(sentenceNote(container)).toBe('Saved "OK" to My words.')
    const en = (
      JSON.parse(window.localStorage.getItem(PANELS_STORAGE_KEY) ?? '{}') as Record<
        string,
        { screens: { id: string; panels: unknown[] }[] }
      >
    ).en
    expect(en.screens.find((s) => s.id === 'myPhrases')?.panels).toHaveLength(3)
  })
})

describe('定型文に登録と、「パネル」タブの保存していない変更(#239 段 5)', () => {
  /** 介助者が「パネル」タブで、保存せずに変更を残してメニューを閉じる */
  function leaveDraft(c: HTMLElement, change: (editor: HTMLElement) => void) {
    openCaregiverMenu(c)
    const editor = openPanelEditor(c)
    change(editor)
    expect(editor.textContent).toContain('保存していない変更があります。')
    closeCaregiverMenu(c)
  }

  it('変更に置ける場所があれば、登録した定型文を変更にも足す。介助者が保存しても消えない', () => {
    const { container } = render(() => <App />)
    leaveDraft(container, (editor) => {
      editorOpenScreen(editor, '要望')
      editorOpenPanel(editor, 'トイレ')
      editorSetLabel(editor, 'お手洗い')
    })
    typeAndCommit(container, MIZU)
    tap(container, '定型文に登録')
    tap(container, '私の言葉')
    expect(sentenceNote(container)).toBe('「みす」を私の言葉に登録しました。')
    openCaregiverMenu(container)
    const editor = openPanelEditor(container)
    expect(editor.textContent).toContain('保存していない変更があります。')
    expect(container.querySelector('.panels-dropped-draft')).toBeNull()
    editorSave(editor)
    const saved = savedJa()
    expect(saved?.screens.find((s) => s.id === 'myPhrases')?.panels[0]).toMatchObject({
      label: 'みす',
      text: 'みす',
    })
    expect(saved?.screens.find((s) => s.id === 'requests')?.panels.map((p) => p.label)).toContain(
      'お手洗い',
    )
  })

  it('変更に置けない(変更で画面を消した)ときは、変更を捨てて介助者に知らせる。登録した定型文は消えない', () => {
    const { container } = render(() => <App />)
    // 変更で ホームの「その他」› 私の言葉 を消す
    leaveDraft(container, (editor) => {
      editorOpenScreen(editor, 'その他')
      editorOpenPanel(editor, '私の言葉')
      editorConfirm(editor, '.mm-remove')
    })
    typeAndCommit(container, MIZU)
    tap(container, '定型文に登録')
    tap(container, '私の言葉')
    expect(sentenceNote(container)).toBe('「みす」を私の言葉に登録しました。')
    openCaregiverMenu(container)
    const editor = openPanelEditor(container)
    // 変更は捨てたので、保存していない変更は無く、登録した定型文が編集画面にも出る
    expect(editor.textContent).not.toContain('保存していない変更があります。')
    const note = container.querySelector('.panels-dropped-draft') as HTMLElement
    // 読み上げの領域は空で出してから文を入れる(中身の入った領域を一度に出すと読み上げられないため)
    const status = note.querySelector('[role="status"]') as HTMLElement
    expect(status.textContent).toBe('')
    vi.advanceTimersByTime(DROPPED_NOTE_DELAY_MS)
    expect(status.textContent).toBe(
      '本人が「みす」を登録しましたが、保存していなかった変更には置く場所が無かったので、保存していなかった変更を捨てました。登録した言葉は保存してあります。必要なら、もう一度直してください。',
    )
    editorOpenScreen(editor, 'その他 › 私の言葉')
    expect(editorPanelLabels(editor)).toContain('みす')
    expect(savedJa()?.screens.find((s) => s.id === 'myPhrases')?.panels[0]).toMatchObject({
      label: 'みす',
    })
    // 「わかった」で知らせを閉じる
    fireEvent.click(note.querySelector('.panels-dropped-dismiss') as HTMLElement)
    expect(container.querySelector('.panels-dropped-draft')).toBeNull()
  })
})
