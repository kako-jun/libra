// #239 段 3: 文字盤で作った文の出口(できた文の画面)と、定型文への登録の App レベルのテスト。
// 登録の規則そのもの(置き場所・置く位置・断る理由)は lib/__tests__/sentenceRegister.test.ts が固定する。
// ここでは画面の並び・伝わる文・保存・登録した定型文の呼び出し・結果の一行と読み上げを見る。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from '@solidjs/testing-library'
import App from '../App'
import { PANELS_STORAGE_KEY, standardTree } from '../lib/panelTree'
import {
  breadcrumb,
  clearDeviceCalls,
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
  it('確定ではまだ伝えず、できた文の画面へ進む。並びは 戻る・緊急・伝える・定型文に登録・読み上げる', () => {
    const { container } = render(() => <App />)
    typeAndCommit(container, MIZU)
    expect(breadcrumb(container)).toEqual(['ホーム', 'その他', '文字盤', 'できた文'])
    expect(tileLabels(container)).toEqual(['戻る', '緊急', '伝える', '定型文に登録', '読み上げる'])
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
    // 私の言葉 の最後はパターン作文の入口(#239 段 4)。登録した定型文はその前に入る
    expect(myPhrases?.panels).toEqual([
      { type: 'phrase', id: 'custom-1', label: 'みす', text: 'みす' },
      { type: 'pattern', label: '文を作る' },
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
    expect(tileLabels(container)).toEqual(['戻る', '緊急', 'みす', '文を作る'])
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
    expect(savedJa()?.screens.find((s) => s.id === 'myPhrases')?.panels).toHaveLength(2)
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
      '空きマスのある画面がありません。介助者に「フレーズ」タブで空きを作ってもらってください。',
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
    expect(en.screens.find((s) => s.id === 'myPhrases')?.panels).toHaveLength(2)
  })
})
