// Issue #239 段 2: 本人の画面は、パネル定義(保存キー `libra:panels`。無ければ標準ツリー)から描く。
// 固定マス(緊急・もう一度・はい・いいえ・戻る)はアプリが差し込み、利用者のファイルで足した画面も描ける。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from '@solidjs/testing-library'
import App from '../App'
import { PANELS_STORAGE_KEY, findScreen, standardTree } from '../lib/panelTree'
import type { MasumelDoc } from '../lib/masumel'
import {
  breadcrumb,
  isHome,
  setSettings,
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

  it('モールスを使う設定では、ホームの「その他」のパネルの後ろにモールスの入口を差し込む', () => {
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
      '文字盤',
      'モールス',
    ])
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
