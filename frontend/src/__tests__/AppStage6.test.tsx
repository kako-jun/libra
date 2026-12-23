// #203 段階 6(ホームの「その他」と、その下の気持ち・あいさつ・まわり・聞きたい、
// 文字盤・モールスの移動)の App レベルの追加テスト。
// 構造そのもの(画面 ID・親子・グループ順)は menus.test.ts / discomfortStage4.test.ts が固定する。
// ここでは画面に出る並び・文・緊急への合流・押す回数・パンくず・編集画面の対象一覧を見る。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@solidjs/testing-library'
import App from '../App'
import PanelsTab from '../PanelsTab'
import { screenOutline } from 'masumel'
import { standardTree } from '../lib/panelTree'
import { buildMenu, type ScreenId } from '../lib/menus'
import {
  breadcrumb,
  isEmergency,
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

const bandDetails = (c: HTMLElement): string[] =>
  Array.from(c.querySelectorAll('.emergency-details li')).map((li) => li.textContent ?? '')

const HOME_LABELS = ['緊急', 'もう一度', 'はい', 'いいえ', '返事', '不快', '要望', 'その他']

describe('S6-01: ホームはモールスの有無にかかわらず常に 8 マスで、添字 0〜3 は固定', () => {
  it('モールス OFF(既定): 8 マスが仕様の順に並ぶ', () => {
    const { container } = render(() => <App />)
    expect(tileLabels(container)).toEqual(HOME_LABELS)
  })

  it('モールス ON: それでも 8 マスで、ホームにモールスの入口は出ない', () => {
    setSettings({ morseEnabled: true })
    const { container } = render(() => <App />)
    expect(tileLabels(container)).toEqual(HOME_LABELS)
    expect(tileLabels(container)).not.toContain('モールス')
    expect(tileLabels(container)).not.toContain('文字盤')
  })

  it('buildMenu でも home は ON/OFF とも 8 項目で先頭 4 つが固定', () => {
    for (const morseEnabled of [true, false]) {
      const items = buildMenu('home', { morseEnabled })
      expect(items).toHaveLength(8)
      expect(items.slice(0, 4).map((i) => i.label)).toEqual(['緊急', 'もう一度', 'はい', 'いいえ'])
      expect(items[7].label).toBe('その他')
    }
  })
})

describe('S6-02: 「その他」の画面のパネル順(#239 段 3 で 私の言葉 が入り、モールスは文字盤の中へ移った)', () => {
  for (const morseEnabled of [true, false]) {
    it(`モールス ${morseEnabled ? 'ON' : 'OFF'}: 戻る・緊急・気持ち・あいさつ・まわり・聞きたい・私の言葉・文字盤の順で、空きマスは無い`, () => {
      setSettings({ morseEnabled })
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
      expect(container.querySelectorAll('.tile-empty')).toHaveLength(0)
      expect(breadcrumb(container)).toEqual(['ホーム', 'その他'])
    })
  }

  it('モールス ON: 文字盤の行を選ぶ画面の最後にモールスが出て、空きマスは無い', () => {
    setSettings({ morseEnabled: true })
    const { container } = render(() => <App />)
    tap(container, 'その他')
    tap(container, '文字盤')
    expect(tileLabels(container).at(-1)).toBe('モールス')
    expect(container.querySelectorAll('.tile-empty')).toHaveLength(0)
  })

  it('モールス OFF: 文字盤の行を選ぶ画面の最後のマスだけが空きになり、ほかの位置は動かない', () => {
    const { container } = render(() => <App />)
    tap(container, 'その他')
    tap(container, '文字盤')
    expect(tileLabels(container).at(-1)).toBe('確定')
    expect(tileLabels(container)).toHaveLength(14)
    expect(container.querySelectorAll('.tile-empty')).toHaveLength(1)
  })
})

describe('S6-03: 新しい画面の言葉は §2 の文が伝わり、緊急帯は出ず、ホームへ戻る', () => {
  const cases: { path: string[]; label: string; text: string }[] = [
    // 気持ち
    { path: ['その他', '気持ち'], label: '不安', text: '不安です。' },
    { path: ['その他', '気持ち'], label: 'こわい', text: 'こわいです。' },
    { path: ['その他', '気持ち', 'その他'], label: '安心した', text: '安心しました。' },
    { path: ['その他', '気持ち', 'その他'], label: '腹が立つ', text: '腹が立ちます。' },
    // あいさつ(伝える文はラベル+句点)
    { path: ['その他', 'あいさつ'], label: 'ありがとう', text: 'ありがとう。' },
    { path: ['その他', 'あいさつ'], label: 'おやすみ', text: 'おやすみ。' },
    { path: ['その他', 'あいさつ', 'その他'], label: '大好き', text: '大好き。' },
    // まわり(例外: まぶしい・暗いは「〜です。」、カーテンは「動かしてほしいです。」、
    // 物の名前は「○○のことでお願いがあります。」)
    { path: ['その他', 'まわり'], label: 'まぶしい', text: 'まぶしいです。' },
    { path: ['その他', 'まわり'], label: '暗い', text: '暗いです。' },
    { path: ['その他', 'まわり'], label: 'カーテン', text: 'カーテンを動かしてほしいです。' },
    { path: ['その他', 'まわり'], label: 'テレビ', text: 'テレビのことでお願いがあります。' },
    { path: ['その他', 'まわり', 'その他'], label: '眼鏡', text: '眼鏡のことでお願いがあります。' },
    // 聞きたい(伝える文は「〜ですか？」)
    { path: ['その他', '聞きたい'], label: 'いま何時', text: 'いま何時ですか？' },
    { path: ['その他', '聞きたい'], label: '家族はいつ来る', text: '家族はいつ来ますか？' },
    {
      path: ['その他', '聞きたい', 'その他'],
      label: '検査の結果',
      text: '検査の結果はどうですか？',
    },
    { path: ['その他', '聞きたい', 'その他'], label: 'ここはどこ', text: 'ここはどこですか？' },
  ]

  it.each(cases)('$path › $label → $text', ({ path, label, text }) => {
    const { container } = render(() => <App />)
    for (const step of path) tap(container, step)
    tap(container, label)
    expect(shownMessage(container)).toBe(text)
    expect(isHome(container)).toBe(true)
    expect(isEmergency(container)).toBe(false)
  })
})

describe('S6-04: 気持ち › 助けて は緊急に合流し、再読み込みの後も帯に残る', () => {
  it('ホーム → その他 → 気持ち → 助けて で帯が出て、詳細は「助けて」だけ', () => {
    const first = render(() => <App />)
    for (const label of ['その他', '気持ち', '助けて']) tap(first.container, label)
    expect(isEmergency(first.container)).toBe(true)
    expect(bandDetails(first.container)).toEqual(['助けて'])
    expect(isHome(first.container)).toBe(true)
    first.unmount()
    cleanup()
    // 再読み込み(再マウント)の後も緊急のまま帯に残る
    const second = render(() => <App />)
    expect(isEmergency(second.container)).toBe(true)
    expect(bandDetails(second.container)).toEqual(['助けて'])
  })
})

describe('S6-05: 新しい言葉はすべてホームから 4 回以内で届く', () => {
  it('buildMenu の木を辿ると、新 6 グループの全語が 4 回以内(ナビ+言葉)', () => {
    const targets = new Set([
      'feelingsMain',
      'feelingsMore',
      'greetingsMain',
      'greetingsMore',
      'surroundingsMain',
      'surroundingsMore',
      'questionsMain',
      'questionsMore',
    ])
    const found = new Map<string, number>()
    const visit = (screen: ScreenId, presses: number) => {
      for (const item of buildMenu(screen, { morseEnabled: true })) {
        const action = item.action
        if (action.type === 'navigate') visit(action.screen, presses + 1)
        else if (action.type === 'message' && targets.has(screen)) {
          const key = `${screen}:${item.label}`
          if (!found.has(key)) found.set(key, presses + 1)
        }
      }
    }
    visit('home', 0)
    // 気持ち 5+6・あいさつ 5+6・まわり 5+6・聞きたい 5+6 = 44 語
    expect(found.size).toBe(44)
    for (const [word, presses] of found) expect(presses, word).toBeLessThanOrEqual(4)
  })

  it('App でも最深の言葉(聞きたい › その他 › 検査の結果)が 4 回で届く', { timeout: 60_000 }, () => {
    const { container } = render(() => <App />)
    let presses = 0
    for (const label of ['その他', '聞きたい', 'その他', '検査の結果']) {
      tap(container, label)
      presses += 1
    }
    expect(presses).toBe(4)
    expect(shownMessage(container)).toBe('検査の結果はどうですか？')
    expect(isHome(container)).toBe(true)
  })
})

describe('S6-06: パネルの編集画面の画面の一覧に、新しい 6 グループが出る', () => {
  it('feelingsMore・greetingsMore・surroundings・surroundingsMore・questions・questionsMore を選べる', () => {
    const tree = standardTree('ja')
    const { container } = render(() => (
      <PanelsTab
        tree={tree}
        locale="ja"
        save={() => true}
        draft={{ get: () => null, set: () => {} }}
      />
    ))
    const names = Array.from(container.querySelectorAll('.mm-screen-button')).map((el) =>
      el.getAttribute('aria-label'),
    )
    // 画面の一覧の名前は、ホームからの道順(Issue #239 段 5)
    const pathOf = (id: string) =>
      screenOutline(tree)
        .find((item) => item.screen.id === id)
        ?.path.join(' › ')
    for (const group of [
      'feelingsMore',
      'greetingsMore',
      'surroundingsMain',
      'surroundingsMore',
      'questionsMain',
      'questionsMore',
    ]) {
      expect(pathOf(group), group).toBeTruthy()
      expect(names, group).toContain(pathOf(group))
    }
    cleanup()
  })
})

describe('S6-07: パンくずは ホーム › その他 › 文字盤 になる', () => {
  it('その他 → 文字盤 で 3 段のパンくずが出る', () => {
    const { container } = render(() => <App />)
    tap(container, 'その他')
    tap(container, '文字盤')
    expect(breadcrumb(container)).toEqual(['ホーム', 'その他', '文字盤'])
  })
})
