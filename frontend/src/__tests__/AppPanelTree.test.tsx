// Issue #239 段 2: 本人の画面は、パネル定義(保存キー `libra:panels`。無ければ標準ツリー)から描く。
// 固定マス(緊急・もう一度・はい・いいえ・戻る)はアプリが差し込み、利用者のファイルで足した画面も描ける。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import { PANELS_STORAGE_KEY, findScreen, standardTree } from '../lib/panelTree'
import type { MasumelDoc } from 'masumel'
import {
  advanceSteps,
  breadcrumb,
  buttonByText,
  editorConfirm,
  editorOpenPanel,
  editorOpenScreen,
  editorPanelLabels,
  editorSave,
  isHome,
  openCaregiverMenu,
  openPanelEditor,
  selectCaregiverTab,
  setSettings,
  scanningLabel,
  setupApp,
  shownMessage,
  tap,
  teardownApp,
  tileLabels,
} from './appTestKit'

beforeEach(setupApp)
afterEach(teardownApp)

/** 標準ツリーに、要望 › その他 › その他 の代わりに新しい画面「私の言葉」を足したパネル定義 */
function withMyWords(): MasumelDoc {
  const doc: MasumelDoc = structuredClone(standardTree('ja'))
  const requestsMore = findScreen(doc, 'requestsMore')!
  // 末尾の「その他」(requestsMore2 へ)を、新しい画面への入口に替える
  requestsMore.panels[requestsMore.panels.length - 1] = {
    type: 'screen',
    to: 'myWords',
    label: '私の言葉',
  }
  doc.screens = doc.screens.filter((s) => s.id !== 'requestsMore2')
  doc.screens.push({
    id: 'myWords',
    title: '私の言葉',
    panels: [
      { type: 'phrase', id: 'tea', label: 'お茶', text: 'お茶がほしいです。' },
      { type: 'empty' },
      { type: 'phrase', id: 'radio', label: 'ラジオ', text: 'ラジオをつけてほしいです。' },
    ],
  })
  return doc
}

const save = (doc: MasumelDoc, loc = 'ja') =>
  window.localStorage.setItem(PANELS_STORAGE_KEY, JSON.stringify({ [loc]: doc }))

describe('利用者のパネル定義で描く', () => {
  it('保存が無ければ標準ツリー(ホームは 緊急・もう一度・はい・いいえ・返事・不快・要望・その他)', () => {
    const { container } = render(() => <App />)
    expect(tileLabels(container)).toEqual([
      '緊急',
      'もう一度',
      'はい',
      'いいえ',
      '返事',
      '不快',
      '要望',
      'その他',
    ])
  })

  it('足した画面も描け、題はファイルの title、「戻る」は木の親へ戻る', () => {
    save(withMyWords())
    const { container } = render(() => <App />)
    tap(container, '要望')
    tap(container, 'その他')
    tap(container, '私の言葉')
    expect(breadcrumb(container)).toEqual(['ホーム', '要望', 'その他', '私の言葉'])
    // 先頭は 戻る・緊急(固定マス)。空きマス(empty)は何も書かれないマスとして位置を保つ
    expect(tileLabels(container)).toEqual(['戻る', '緊急', 'お茶', '', 'ラジオ'])
    // 案内は、案内の無い画面では木をさかのぼった画面(要望)のもの
    expect(container.textContent).toContain('してほしいことを選んでください。')
    tap(container, '戻る')
    expect(breadcrumb(container)).toEqual(['ホーム', '要望', 'その他'])
  })

  it('足した画面の定型文は、今までと同じく伝わってホームへ戻る', () => {
    save(withMyWords())
    const { container } = render(() => <App />)
    for (const label of ['要望', 'その他', '私の言葉', 'ラジオ']) tap(container, label)
    expect(shownMessage(container)).toBe('ラジオをつけてほしいです。')
    expect(isHome(container)).toBe(true)
  })

  it('スキャンの枠は空きマスに止まらず飛ばし、3 周の数え方も枠が止まる項目で数える', () => {
    save(withMyWords())
    const { container } = render(() => <App />)
    for (const label of ['要望', 'その他', '私の言葉']) tap(container, label)
    // 戻る・緊急・お茶・(空きマス)・ラジオ
    const seen: (string | null)[] = [scanningLabel(container)]
    for (let i = 0; i < 4; i += 1) {
      advanceSteps(container, 1)
      seen.push(scanningLabel(container))
    }
    expect(seen).toEqual(['戻る', '緊急', 'お茶', 'ラジオ', '戻る'])
    // 枠が止まる項目は 4 つなので、無入力 3 周(4 × 3 = 12 回進む)でホームへ戻る。いま 4 回進んだ
    advanceSteps(container, 7)
    expect(isHome(container)).toBe(false)
    advanceSteps(container, 1)
    expect(isHome(container)).toBe(true)
  })

  it('空きマスを押しても何も起きない', () => {
    save(withMyWords())
    const { container } = render(() => <App />)
    for (const label of ['要望', 'その他', '私の言葉']) tap(container, label)
    tap(container, '')
    expect(breadcrumb(container)).toEqual(['ホーム', '要望', 'その他', '私の言葉'])
    expect(shownMessage(container)).not.toBe('お茶がほしいです。')
  })

  it('文字盤の入口を別の画面へ動かすと、文字盤の「戻る」はその画面へ戻る', () => {
    const doc: MasumelDoc = structuredClone(standardTree('ja'))
    const homeOther = findScreen(doc, 'homeOther')!
    homeOther.panels = homeOther.panels.filter((p) => p.type !== 'keyboard')
    const greetingsMore = findScreen(doc, 'greetingsMore')!
    greetingsMore.panels = [
      ...greetingsMore.panels.slice(0, 5),
      { type: 'keyboard', label: '文字盤' },
    ]
    save(doc)
    const { container } = render(() => <App />)
    tap(container, 'その他')
    expect(tileLabels(container)).not.toContain('文字盤')
    tap(container, 'あいさつ')
    tap(container, 'その他')
    tap(container, '文字盤')
    expect(breadcrumb(container)).toEqual(['ホーム', 'その他', 'あいさつ', 'その他', '文字盤'])
    tap(container, '戻る')
    expect(breadcrumb(container)).toEqual(['ホーム', 'その他', 'あいさつ', 'その他'])
  })

  it('検査でエラーになる保存値は使わず、標準ツリーで開く(段 2 より前の設定の言葉も読まない)', () => {
    save({ ...withMyWords(), format: 'panel-grid/1' })
    setSettings({ phrases: { moodRequest: [{ id: 'a', label: '古い言葉', text: '古い。' }] } })
    const { container } = render(() => <App />)
    tap(container, '要望')
    expect(tileLabels(container)).not.toContain('古い言葉')
    tap(container, 'その他')
    expect(tileLabels(container)).not.toContain('私の言葉')
    expect(tileLabels(container).at(-1)).toBe('その他')
  })

  it('モールスを使う設定では、文字盤の行を選ぶ画面の最後にモールスの入口を差し込む(#239 段 3)', () => {
    setSettings({ morseEnabled: true })
    const { container } = render(() => <App />)
    tap(container, 'その他')
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      '気持ち',
      'あいさつ',
      'まわり',
      '聞きたい',
      '私の言葉',
      '文字盤',
    ])
    tap(container, '文字盤')
    expect(tileLabels(container).at(-1)).toBe('モールス')
    expect(tileLabels(container).at(-2)).toBe('確定')
  })

  it('英語では英語のパネル定義を使う(日本語の保存は英語の画面に出ない)', () => {
    save(withMyWords(), 'ja')
    setSettings({ locale: 'en' })
    const { container } = render(() => <App />)
    tap(container, 'Requests')
    tap(container, 'More')
    expect(tileLabels(container)).not.toContain('私の言葉')
    expect(tileLabels(container).at(-1)).toBe('More')
  })
})

describe('検査を通らない保存値(Issue #239 段 2 レビュー)', () => {
  /** 予約の名前を使ったので検査でエラーになる英語のパネル定義 */
  const brokenEn = (): MasumelDoc => {
    const doc: MasumelDoc = structuredClone(standardTree('en'))
    const home = findScreen(doc, 'home')!
    home.panels[0] = { type: 'screen', to: 'reply', label: 'Yes' }
    return doc
  }

  it('使用準備とデータのタブに、標準のパネルを出していることを出し続ける', () => {
    save(brokenEn(), 'en')
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    const status = selectCaregiverTab(container, '使用準備')
    expect(status.textContent).toContain(
      'パネル: 保存した英語のパネルに誤りがあるので、標準のパネルを出しています',
    )
    const data = selectCaregiverTab(container, 'データ')
    expect(data.querySelector('.panels-rejected')?.textContent).toContain('保存した英語のパネル')
  })

  it('ほかの言語(日本語)のパネルを保存しても、検査を通らない英語の保存値は消さない', () => {
    save(brokenEn(), 'en')
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    const editor = openPanelEditor(container)
    // 要望 › その他 › その他 の先頭の定型文を消して保存する(日本語のパネル定義を保存する)
    editorOpenScreen(editor, '要望 › その他 › その他')
    editorOpenPanel(editor, editorPanelLabels(editor)[0])
    editorConfirm(editor, '.mm-remove')
    editorSave(editor)
    const raw = JSON.parse(window.localStorage.getItem(PANELS_STORAGE_KEY)!)
    expect(Object.keys(raw).sort()).toEqual(['en', 'ja'])
    expect(raw.en).toEqual(brokenEn())
    // 英語の注意は、英語を直すまで残る
    expect(selectCaregiverTab(container, '使用準備').textContent).toContain('保存した英語のパネル')
  })

  it('英語を表示して「全部の画面を標準に戻す」を押すと、注意は消え、英語の保存も消える(#239 段 5)', () => {
    save(brokenEn(), 'en')
    setSettings({ locale: 'en' })
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    selectCaregiverTab(container, 'Panels')
    const editor = container.querySelector('.mm-editor') as HTMLElement
    editorConfirm(editor, '.mm-reset-all')
    expect(editor.textContent).toContain('Saved.')
    expect(window.localStorage.getItem(PANELS_STORAGE_KEY)).toBeNull()
    expect(selectCaregiverTab(container, 'Getting ready').textContent).not.toContain(
      'the saved English',
    )
  })

  it('「全部の画面を標準に戻す」で保存を消せなければ、そう言い、今のパネルは変わらない', () => {
    save(withMyWords())
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    const editor = openPanelEditor(container)
    const removeItem = Storage.prototype.removeItem
    Storage.prototype.removeItem = () => {
      throw new Error('denied')
    }
    try {
      editorConfirm(editor, '.mm-reset-all')
    } finally {
      Storage.prototype.removeItem = removeItem
    }
    expect(editor.querySelector('.mm-savebar [role="alert"]')?.textContent).toBe(
      '保存できませんでした。今のパネルは変わっていません。',
    )
    expect(editor.textContent).not.toContain('保存しました')
    fireEvent.click(buttonByText(container, '閉じる'))
    tap(container, '要望')
    tap(container, 'その他')
    expect(tileLabels(container)).toContain('私の言葉')
  })
})

describe('#239 段 5: 変えられない定型文を中に持つ画面は消せない', () => {
  it('ホーム › 返事 には「消す」が出ず、理由を言う。返事の 続けて・やめて・変えて は消えない', () => {
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    const editor = openPanelEditor(container)
    editorOpenScreen(editor, 'ホーム')
    editorOpenPanel(editor, '返事')
    expect(editor.querySelector('.mm-remove')).toBeNull()
    expect(editor.querySelector('.mm-remove-locked')?.textContent).toBe(
      '行き先の画面か、行き先の下にある画面に、変えられないパネルがあるので、このパネルは消せません。',
    )
    // 変えられない定型文の無い画面へ進むパネル(要望)は消せる
    editorOpenScreen(editor, 'ホーム')
    editorOpenPanel(editor, '要望')
    expect(editor.querySelector('.mm-remove')).not.toBeNull()
    expect(editor.querySelector('.mm-remove-locked')).toBeNull()
  })
})
