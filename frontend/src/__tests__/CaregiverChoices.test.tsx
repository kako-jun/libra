// Issue #144・#145・#148: 介助者メニューの値の選択(ラジオ)と、フレーズの編集先の一覧。
// 1 段に並ぶこと・高さ・文字の大きさは実寸なので e2e(layout.e2e.mjs の caregiver-choices)で測る。
//
// 観点
//   値の欄       | 値の欄すべてラジオ(ボタンではない)。名前と順番・今の値がチェックされる・選ぶと保存・グループ名
//   打鍵         | ラジオ・チェックボックス(フレーズの編集先を含む)にフォーカスが残っていても、どのキーも
//                | 本人のスイッチ: 既定の動作を止めて閉じ、値は変わらない。スライダーは矢印だけ閉じない
//   押しっぱなし | repeat: true の打鍵も同じ扱い(既定の動作を止めて閉じる)。2 回押しの確認を通さない。
//                | 本人画面のリピートは何も実行せず、既定の動作も止める。例外の部品のリピートは保つ
//   実行する操作 | 画像を選ぶ・消すはボタンのまま
//   編集先       | パネルの階層と順・快は選べない・読み上げ名は道順・選ぶと一覧が替わる・警告と初期値に戻すも道順
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import { DEFAULT_PHRASES, LEGACY_GROUPS, screenOf, savePanels } from '../lib/__tests__/panelKit'
import { phraseTargets } from '../PhraseEditor'
import { standardTree } from '../lib/panelTree'

const PHRASE_GROUPS = LEGACY_GROUPS
const PHRASE_GROUP_LABELS = Object.fromEntries(
  phraseTargets(standardTree('ja')).map((n) => [n.screen, n.path]),
) as Record<string, string>
const groupLabel = (group: string) => PHRASE_GROUP_LABELS[screenOf(group)]
import {
  chooseRadio,
  menuOpen,
  openCaregiverMenu,
  radioByName,
  selectCaregiverTab,
  setSettings,
  setupApp,
  teardownApp,
} from './appTestKit'

const FIELDS = [
  {
    tab: '選び方',
    label: '決まるタイミング',
    options: ['押した瞬間', '離した瞬間'],
    initial: '押した瞬間',
    pick: '離した瞬間',
    key: 'activateOn',
    saved: 'release',
  },
  {
    tab: '選び方',
    label: '画面を押したとき',
    options: ['押した場所のパネルを選ぶ', 'どこを押しても黄色を選ぶ'],
    initial: '押した場所のパネルを選ぶ',
    pick: 'どこを押しても黄色を選ぶ',
    key: 'pressMode',
    saved: 'anywhere',
  },
  {
    tab: '音と振動',
    label: '音声モード',
    options: ['読まない', '効果音だけ', '短く読む', '全部読む'],
    initial: '読まない',
    pick: '短く読む',
    key: 'voiceMode',
    saved: 'short',
  },
  {
    tab: '音と振動',
    label: '振動の強さ',
    options: ['弱', '標準', '強'],
    initial: '標準',
    pick: '強',
    key: 'hapticsStrength',
    saved: 'strong',
  },
  {
    tab: '音と振動',
    label: '枠が移るときの知らせ方',
    options: ['音で知らせる', '音と振動で知らせる', '音の代わりに振動で知らせる', '知らせない'],
    initial: '音で知らせる',
    pick: '音の代わりに振動で知らせる',
    key: 'scanSignalMode',
    saved: 'vibration',
  },
  {
    tab: '表示',
    label: 'パネルの文字サイズ',
    options: ['標準', '大', '特大'],
    initial: '標準',
    pick: '大',
    key: 'fontSize',
    saved: 'large',
  },
  {
    tab: '表示',
    label: '明るさ',
    options: ['明るい', '暗い', '端末の設定に合わせる'],
    initial: '端末の設定に合わせる',
    pick: '暗い',
    key: 'theme',
    saved: 'dark',
  },
]

const saved = () => JSON.parse(window.localStorage.getItem('libra') ?? '{}')

function openTab(tab: string) {
  const view = render(() => <App />)
  openCaregiverMenu(view.container)
  const panel = selectCaregiverTab(view.container, tab)
  return { ...view, panel }
}

const radioGroup = (root: Element, label: string): HTMLElement => {
  const found = Array.from(root.querySelectorAll<HTMLElement>('[role="radiogroup"]')).find(
    (g) => document.getElementById(g.getAttribute('aria-labelledby') ?? '')?.textContent === label,
  )
  expect(found, `ラジオの組「${label}」`).toBeTruthy()
  return found as HTMLElement
}

beforeEach(() => {
  setupApp()
  setSettings({ hapticsEnabled: true })
})
afterEach(teardownApp)

describe('Issue #181: 積み欄は「画面を押したとき」と「枠が移るときの知らせ方」だけ', () => {
  // タブを 3 つ開いて全欄を確かめるので、遅い環境でも切れないよう制限を長めにする
  it('is-stacked は「画面を押したとき」「枠が移るときの知らせ方」の欄にだけ付き、ほかの欄には付かない', () => {
    const stacked = new Set(['画面を押したとき', '枠が移るときの知らせ方'])
    // タブごとに 1 回だけ開き、そのタブの欄をまとめて確かめる
    for (const tab of [...new Set(FIELDS.map((f) => f.tab))]) {
      const { panel, unmount } = openTab(tab)
      for (const field of FIELDS.filter((f) => f.tab === tab)) {
        const group = radioGroup(panel, field.label)
        expect(group.classList.contains('is-stacked'), field.label).toBe(stacked.has(field.label))
      }
      unmount()
    }
  }, 30000)
})

describe('音と振動タブの3グループ(声・振動・知らせ方)', () => {
  it('見出しは「声で知らせる」「振動で知らせる」「知らせ方」の順で、各グループに担当の欄が入る', () => {
    const { panel } = openTab('音と振動')
    const groups = Array.from(panel.querySelectorAll('.caregiver-group'))
    expect(groups.map((g) => g.querySelector('.caregiver-group-title')?.textContent)).toEqual([
      '声で知らせる',
      '振動で知らせる',
      '知らせ方',
    ])
    // 声のグループには音声モードのラジオ
    expect(radioGroup(groups[0], '音声モード')).toBeTruthy()
    // 振動のグループには「振動を使う」チェックボックス(見出し「振動で知らせる」とは別の文言にする。Issue #220)
    const checkbox = groups[1].querySelector('input[type="checkbox"]') as HTMLInputElement
    expect(checkbox).toBeTruthy()
    expect(checkbox.closest('label')?.textContent).toContain('振動を使う')
    // 知らせ方のグループには知らせ方のラジオ(振動の ON/OFF の中には入れ子にしない)
    expect(radioGroup(groups[2], '枠が移るときの知らせ方')).toBeTruthy()
  })

  it('保存済みの知らせ方「知らせない」がチェックされる', () => {
    setSettings({ scanSignalMode: 'off' })
    const { panel } = openTab('音と振動')
    const group = radioGroup(panel, '枠が移るときの知らせ方')
    const checked = Array.from(group.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
      .filter((r) => r.checked)
      .map((r) => r.closest('label')?.textContent)
    expect(checked).toEqual(['知らせない'])
  })
})

describe('Issue #220: 介助者メニューの文言(「本人」と書かない)と選択肢の字下げ', () => {
  it('全タブの表示文に「本人」は出ない(使うのは本人だけなので、本人向けの言い方にしない)', () => {
    const view = render(() => <App />)
    openCaregiverMenu(view.container)
    for (const tab of [
      '使用準備',
      '選び方',
      '音と振動',
      '表示',
      'フレーズ',
      'モールス',
      '入力テスト',
      'データ',
      'クレジット',
      'このアプリ',
    ]) {
      const panel = selectCaregiverTab(view.container, tab)
      expect(panel.textContent, tab).not.toContain('本人')
    }
  }, 30000)

  it('選択肢(.caregiver-radios)は項目名より 1rem 下げる(全タブ共通の規則で)', async () => {
    // @ts-expect-error node:fs の型定義は無い(実行時には存在する)
    const fs = (await import('node:fs')) as { readFileSync: (path: string, enc: string) => string }
    const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
    const css = fs
      .readFileSync(`${cwd}/src/styles/globals.css`, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
    const rule = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map((m) => ({ selectors: m[1].split(',').map((s) => s.trim()), body: m[2] }))
      .find((r) => r.selectors.join() === '.caregiver-radios')
    expect(rule?.body).toMatch(/padding-left:\s*1rem/)
  })

  it('幅 280px 以下の字下げ例外は、明るさ(.is-content-width)と積み欄(.is-stacked)だけに限る', async () => {
    // @ts-expect-error node:fs の型定義は無い(実行時には存在する)
    const fs = (await import('node:fs')) as { readFileSync: (path: string, enc: string) => string }
    const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
    const css = fs
      .readFileSync(`${cwd}/src/styles/globals.css`, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
    // 例外の @media ブロックを取り出し、その中の規則だけを見る(素の .caregiver-radios への
    // 全欄一律の例外に戻っていないこと = ほかの欄は狭い幅でも字下げが残ること)
    const media = css.match(/@media \(max-width: 280px\)\s*\{([\s\S]*?)\n\}/)
    expect(media, '幅 280px 以下の例外が globals.css にある').toBeTruthy()
    const rule = /([^{}]+)\{([^{}]*)\}/.exec((media as RegExpMatchArray)[1])
    expect(rule).toBeTruthy()
    const selectors = (rule as RegExpExecArray)[1].split(',').map((s) => s.trim())
    expect(selectors).toEqual([
      '.caregiver-radios.is-content-width',
      '.caregiver-radios.is-stacked',
    ])
    expect((rule as RegExpExecArray)[2]).toMatch(/padding-left:\s*0/)
  })
})

describe('Issue #148: 値を選ぶ欄はラジオボタン', () => {
  it.each(FIELDS)('$label: 名前と順番、今の値の選択、選んだ値の保存', (field) => {
    const { panel } = openTab(field.tab)
    const group = radioGroup(panel, field.label)
    const radios = Array.from(group.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
    expect(radios.map((r) => r.closest('label')?.textContent)).toEqual(field.options)
    expect(new Set(radios.map((r) => r.name)).size).toBe(1)
    expect(group.querySelector('button')).toBeNull()
    const checked = () =>
      radios.filter((r) => r.checked).map((r) => r.closest('label')?.textContent)
    expect(checked()).toEqual([field.initial])
    chooseRadio(group, field.pick)
    expect(checked()).toEqual([field.pick])
    expect(saved()[field.key]).toBe(field.saved)
  })

  it('同じタブの別の組は、別の name を持つ(片方を選んでももう片方は外れない)', () => {
    const { panel } = openTab('音と振動')
    expect(panel.querySelectorAll('[role="radiogroup"]')).toHaveLength(3)
    const checkedIn = (label: string) =>
      Array.from(radioGroup(panel, label).querySelectorAll<HTMLInputElement>('input[type="radio"]'))
        .find((r) => r.checked)
        ?.closest('label')?.textContent
    chooseRadio(radioGroup(panel, '音声モード'), '全部読む')
    chooseRadio(radioGroup(panel, '振動の強さ'), '弱')
    // 知らせ方の組は、ほかを選んでも既定のまま外れない
    expect(checkedIn('音声モード')).toBe('全部読む')
    expect(checkedIn('振動の強さ')).toBe('弱')
    expect(checkedIn('枠が移るときの知らせ方')).toBe('音で知らせる')
    chooseRadio(radioGroup(panel, '枠が移るときの知らせ方'), '音と振動で知らせる')
    expect(checkedIn('枠が移るときの知らせ方')).toBe('音と振動で知らせる')
    expect(checkedIn('音声モード')).toBe('全部読む')
    expect(panel.querySelectorAll('input[type="radio"]:checked')).toHaveLength(3)
    const names = ['音声モード', '振動の強さ', '枠が移るときの知らせ方'].map((label) => {
      const radios = Array.from(
        radioGroup(panel, label).querySelectorAll<HTMLInputElement>('input[type="radio"]'),
      )
      expect(new Set(radios.map((r) => r.name)).size, label).toBe(1)
      return radios[0].name
    })
    expect(new Set(names).size).toBe(3)
  })

  it('初期値に戻すと、ラジオの選択も戻る', () => {
    const { panel } = openTab('表示')
    chooseRadio(panel, '暗い')
    const reset = panel.querySelector('.caregiver-reset-button') as HTMLElement
    fireEvent.click(reset)
    fireEvent.click(reset)
    expect(radioByName(panel, '端末の設定に合わせる').checked).toBe(true)
  })

  // 安全: 介助者がラジオを押すとフォーカスが残る。そのまま本人が矢印キー型などのスイッチを押しても、
  // 値を変えずにメニューを閉じる(requirements.md §6)
  const SWITCH_KEYS = [
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
    'Home',
    'End',
    'a',
    'Backspace',
    'Enter',
    ' ',
    'Tab',
    'AudioVolumeUp',
    'Escape',
  ]

  it.each(SWITCH_KEYS)(
    'ラジオにフォーカスが残っていて「%s」を押すと、閉じて、値は変わらない',
    (key) => {
      const { container, panel } = openTab('音と振動')
      chooseRadio(panel, '全部読む')
      const radio = radioByName(panel, '全部読む')
      radio.focus()
      expect(fireEvent.keyDown(radio, { key })).toBe(false) // 既定の動作(値の移動・選択)を止める
      expect(menuOpen(container)).toBe(false)
      expect(saved().voiceMode).toBe('full')
    },
  )

  it.each(SWITCH_KEYS)('フレーズの編集先にフォーカスが残っていて「%s」を押すと、閉じる', (key) => {
    const { container, panel } = openTab('フレーズ')
    const radio = radioByName(panel, '不快')
    radio.focus()
    expect(fireEvent.keyDown(radio, { key })).toBe(false)
    expect(menuOpen(container)).toBe(false)
  })

  it.each(SWITCH_KEYS)(
    'チェックボックスにフォーカスが残っていて「%s」を押すと、閉じて、値は変わらない',
    (key) => {
      const { container, panel } = openTab('音と振動')
      const checkbox = panel.querySelector('input[type="checkbox"]') as HTMLInputElement
      checkbox.focus()
      expect(fireEvent.keyDown(checkbox, { key })).toBe(false)
      expect(menuOpen(container)).toBe(false)
      expect(saved().hapticsEnabled).toBe(true)
    },
  )

  it.each(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])(
    'スライダーの矢印キー「%s」は、閉じず、既定の動作(値の調整)を止めない',
    (key) => {
      const { container, panel } = openTab('選び方')
      const slider = panel.querySelector('input[type="range"]') as HTMLInputElement
      slider.focus()
      expect(fireEvent.keyDown(slider, { key })).toBe(true)
      expect(menuOpen(container)).toBe(true)
    },
  )

  it.each(['a', 'Backspace', 'Home', 'End', 'Enter', ' ', 'AudioVolumeUp'])(
    'スライダーでも、矢印キー以外の「%s」は本人のスイッチとして閉じる',
    (key) => {
      const { container, panel } = openTab('選び方')
      const slider = panel.querySelector('input[type="range"]') as HTMLInputElement
      slider.focus()
      expect(fireEvent.keyDown(slider, { key })).toBe(false)
      expect(menuOpen(container)).toBe(false)
    },
  )

  it.each(['a', 'Backspace', 'ArrowLeft', 'Home', 'End'])(
    'フレーズ編集の入力欄の「%s」は、文字の入力・編集なので閉じない',
    (key) => {
      const { container, panel } = openTab('フレーズ')
      const area = panel.querySelector('.phrase-row input') as HTMLInputElement
      area.focus()
      expect(fireEvent.keyDown(area, { key })).toBe(true)
      expect(menuOpen(container)).toBe(true)
    },
  )

  // 安全: 押しっぱなしのスイッチのリピートを素通しにすると、ブラウザの既定の動作で値が変わり、
  // フォーカスしたボタンが何度も実行される。jsdom は既定の動作を起こさないので、止めたこと
  // (preventDefault)と閉じたことを確かめる。実際のボタンの実行は実ブラウザ(e2e の caregiver-key-repeat)
  const pressRepeat = (el: Element, key: string) => fireEvent.keyDown(el, { key, repeat: true })

  it.each(SWITCH_KEYS)(
    'ラジオ上のリピート「%s」は、既定の動作を止めて閉じ、値は変わらない',
    (key) => {
      const { container, panel } = openTab('音と振動')
      chooseRadio(panel, '全部読む')
      const radio = radioByName(panel, '全部読む')
      radio.focus()
      expect(pressRepeat(radio, key)).toBe(false)
      expect(menuOpen(container)).toBe(false)
      expect(saved().voiceMode).toBe('full')
    },
  )

  it.each(['Enter', ' ', 'ArrowRight', 'a'])(
    '「初期値に戻す」の確認中のリピート「%s」は、ボタンの実行を止めて閉じる',
    (key) => {
      setSettings({ intervalMs: 5000 })
      const { container, panel } = openTab('選び方')
      const reset = panel.querySelector('.caregiver-reset-button') as HTMLElement
      fireEvent.click(reset)
      reset.focus()
      expect(pressRepeat(reset, key)).toBe(false)
      expect(menuOpen(container)).toBe(false)
      expect(saved().intervalMs).toBe(5000)
    },
  )

  it.each(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])(
    'スライダーの矢印「%s」の押しっぱなしは、これまでどおり閉じず、調整を止めない',
    (key) => {
      const { container, panel } = openTab('選び方')
      const slider = panel.querySelector('input[type="range"]') as HTMLInputElement
      expect(pressRepeat(slider, key)).toBe(true)
      expect(menuOpen(container)).toBe(true)
    },
  )

  it.each(['a', 'Backspace', 'ArrowLeft'])(
    '文字を入力する欄の「%s」の押しっぱなしは、閉じず、入力を止めない',
    (key) => {
      const { container, panel } = openTab('フレーズ')
      const area = panel.querySelector('.phrase-row input') as HTMLInputElement
      expect(pressRepeat(area, key)).toBe(true)
      expect(menuOpen(container)).toBe(true)
    },
  )

  it('タブ上の矢印の押しっぱなしは、これまでどおりタブを移り、閉じない', () => {
    const { container } = openTab('使用準備')
    const selected = () => container.querySelector('[role="tab"][aria-selected="true"]') as Element
    pressRepeat(selected(), 'ArrowRight')
    pressRepeat(selected(), 'ArrowRight')
    expect(selected().textContent).toBe('音と振動')
    expect(menuOpen(container)).toBe(true)
  })

  it.each(['Enter', ' '])(
    '本人画面の「介助者用」上のリピート「%s」は、ボタンの実行を止め、何も開かず何も選ばない',
    (key) => {
      const { container } = render(() => <App />)
      const button = container.querySelector('.caregiver-button') as HTMLElement
      button.focus()
      expect(pressRepeat(button, key)).toBe(false)
      expect(menuOpen(container)).toBe(false)
      expect(container.querySelector('.emergency-status')).toBeNull()
      // 最初の打鍵は、これまでどおりボタンの標準の実行に任せる
      expect(fireEvent.keyDown(button, { key })).toBe(true)
    },
  )

  it('画像を選ぶのは実行する操作なので、ボタンのまま', () => {
    const { panel } = openTab('表示')
    const choose = Array.from(panel.querySelectorAll('button')).find(
      (b) => b.textContent === '画像を選ぶ',
    )
    expect(choose?.classList.contains('caregiver-action')).toBe(true)
  })
})

describe('Issue #145: フレーズの編集先', () => {
  const editor = (c: HTMLElement) => c.querySelector('.phrase-editor') as HTMLElement
  const target = (c: HTMLElement) => editor(c).querySelector('[role="radiogroup"]') as HTMLElement
  /** 一覧を [深さ, 名前, 選べるか] にする */
  const rows = (list: Element, depth = 0): [number, string, boolean][] =>
    Array.from(list.children).flatMap((li) => {
      const own = li.firstElementChild as HTMLElement
      const child = li.querySelector(':scope > ul')
      return [
        [depth, own.textContent ?? '', own.querySelector('input') !== null] as [
          number,
          string,
          boolean,
        ],
        ...(child ? rows(child, depth + 1) : []),
      ]
    })

  it('ドロップダウンでもボタンでもなく、パネルの階層を字下げした一覧(順はパネルの並び)', () => {
    const { container } = openTab('フレーズ')
    expect(editor(container).querySelector('select')).toBeNull()
    expect(target(container).querySelector('button')).toBeNull()
    expect(rows(target(container).querySelector('ul') as Element)).toEqual([
      [0, '返事', true],
      [1, 'その他', true],
      [2, 'その他', true],
      [0, '不快', true],
      [1, '痛い', true],
      // 痛い場所の細かい部位は、まとまりごとに「痛い」の下に付く(#203 段階 5)
      [2, '頭・首', true],
      [2, '肩・背中・腰', true],
      [2, 'おなか・お尻', true],
      [2, '腕・手', true],
      [2, '脚・足', true],
      [1, 'その他', true],
      [2, 'その他', true],
      [0, '要望', true],
      [1, 'その他', true],
      [2, 'その他', true],
      // 気持ち・あいさつ・まわり・聞きたいは、選べない親「その他」の下に付く(#203 段階 6)
      [0, 'その他', false],
      [1, '気持ち', true],
      [2, 'その他', true],
      [1, 'あいさつ', true],
      [2, 'その他', true],
      [1, 'まわり', true],
      [2, 'その他', true],
      [1, '聞きたい', true],
      [2, 'その他', true],
      // 私の言葉(#239 段 3。文字盤で作った文の、定型文の既定の置き場)
      [1, '私の言葉', true],
    ])
  })

  it('読み上げ名はホームからの道順で、順番は PHRASE_GROUPS と同じ。見える名前を含む', () => {
    const { container } = openTab('フレーズ')
    const radios = Array.from(target(container).querySelectorAll<HTMLInputElement>('input'))
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual([
      '返事',
      '返事 › その他',
      '返事 › その他 › その他',
      '不快',
      '不快 › 痛い',
      '不快 › 痛い › 頭・首',
      '不快 › 痛い › 肩・背中・腰',
      '不快 › 痛い › おなか・お尻',
      '不快 › 痛い › 腕・手',
      '不快 › 痛い › 脚・足',
      '不快 › その他',
      '不快 › その他 › その他',
      '要望',
      '要望 › その他',
      '要望 › その他 › その他',
      'その他 › 気持ち',
      'その他 › 気持ち › その他',
      'その他 › あいさつ',
      'その他 › あいさつ › その他',
      'その他 › まわり',
      'その他 › まわり › その他',
      'その他 › 聞きたい',
      'その他 › 聞きたい › その他',
      'その他 › 私の言葉',
    ])
    // 私の言葉(#239 段 3)は段 2 より前のまとまりに無い、新しい画面
    expect(radios.map((r) => r.value)).toEqual([...PHRASE_GROUPS.map(screenOf), 'myPhrases'])
    for (const r of radios) {
      expect(r.getAttribute('aria-label')).toContain(r.closest('label')?.textContent)
    }
  })

  it('選ぶと、その画面のフレーズが並ぶ', () => {
    const { container } = openTab('フレーズ')
    for (const group of PHRASE_GROUPS) {
      chooseRadio(target(container), groupLabel(group))
      expect(
        Array.from(
          editor(container).querySelectorAll<HTMLInputElement>(
            '.phrase-row label:first-child input',
          ),
        ).map((i) => i.value),
        group,
      ).toEqual(DEFAULT_PHRASES[group].map((p) => p.label))
    }
  })

  it('初期値に戻すの確認も同じ名前を使い、取り込んだ画面の並びも標準に戻ると言う', () => {
    const { container } = openTab('フレーズ')
    const reset = container.querySelector('.caregiver-reset-button') as HTMLElement
    fireEvent.click(reset)
    expect(container.querySelector('.caregiver-reset')?.textContent).toContain(
      '対象はすべての言語のパネル（返事、返事 › その他、返事 › その他 › その他、不快、不快 › 痛い、不快 › 痛い › 頭・首、不快 › 痛い › 肩・背中・腰、不快 › 痛い › おなか・お尻、不快 › 痛い › 腕・手、不快 › 痛い › 脚・足、不快 › その他、不快 › その他 › その他、要望、要望 › その他、要望 › その他 › その他、その他 › 気持ち、その他 › 気持ち › その他、その他 › あいさつ、その他 › あいさつ › その他、その他 › まわり、その他 › まわり › その他、その他 › 聞きたい、その他 › 聞きたい › その他、その他 › 私の言葉 のフレーズと、取り込んだファイルで変えた画面の並びやつながり。どれも標準のパネルに戻ります）です。',
    )
  })
})

describe('TC-20 (#203 段階 3): 返事 3 画面のフレーズを足せる数の境界(Issue #239 段 2)', () => {
  const editor = (c: HTMLElement) => c.querySelector('.phrase-editor') as HTMLElement
  const phrases = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `c${i}`, label: `L${i}`, text: `T${i}` }))
  const addDisabled = (c: HTMLElement) =>
    (
      Array.from(editor(c).querySelectorAll('button')).find((b) =>
        b.textContent?.includes('フレーズを追加'),
      ) as HTMLButtonElement
    ).disabled

  // 固定のマスと定型文でないパネル: reply=戻る・緊急・続けて・やめて・変えて・その他(6), replyMore=3, replyMore2=2。
  // 8 マスちょうどで追加できなくなる
  it.each([
    ['reply', '返事', 1, false],
    ['reply', '返事', 2, true],
    ['replyMore', '返事 › その他', 4, false],
    ['replyMore', '返事 › その他', 5, true],
    ['replyMore2', '返事 › その他 › その他', 5, false],
    ['replyMore2', '返事 › その他 › その他', 6, true],
  ] as const)('%s(%s)に %d 件: 追加できない=%s', (group, path, count, full) => {
    savePanels({ [group]: phrases(count) })
    const { container } = openTab('フレーズ')
    chooseRadio(editor(container), path)
    expect(addDisabled(container)).toBe(full)
  })
})
