// Issue #239 段 2: libra のパネル定義の置き場(標準ツリー・保存・読める文・編集画面に渡す libra の決まり)と、
// パネル定義のファイル(YAML)の読み込み。
// 標準ツリー docs/masumel/libra-standard.{ja,en}.yaml が、画面の言葉と並びの正本である。
import { afterEach, describe, expect, it } from 'vitest'
import jaRaw from '../../../../docs/masumel/libra-standard.ja.yaml?raw'
import enRaw from '../../../../docs/masumel/libra-standard.en.yaml?raw'
import { LOCALES, setLocale, translateIn, type Locale } from '../i18n'
import {
  LIBRA_RESERVED_NAMES,
  canRemovePanel,
  removePanel,
  serializeMasumel,
  type MasumelIssue,
  type MasumelIssueCode,
  type PanelDef,
} from 'masumel'
import {
  LOCKED_PHRASES,
  PANELS_STORAGE_KEY,
  STANDARD_TREE_BASE,
  STANDARD_WORD_EXCEPTIONS,
  checkPanels,
  checkStandardTree,
  describeIssue,
  editorPanelNotes,
  editorScreenNote,
  findScreen,
  fixedPanelLabels,
  importSummaryLines,
  isLockedPanel,
  clearSavedPanels,
  loadSavedPanels,
  newPanelDefaults,
  newPanelIndex,
  panelCapacity,
  panelsFileName,
  rejectedPanelsDataNotice,
  rejectedPanelsNotice,
  saveSavedPanel,
  standardTree,
  treeFor,
} from '../panelTree'
import { parsePanelsYaml } from '../panelFile'
import { editablePhrases, withEditablePhrases } from './panelKit'
import { APP_SCREEN_IDS, PATIENT_SCREEN_IDS } from '../menus'

const RAW: Record<Locale, string> = { ja: jaRaw, en: enRaw }

afterEach(() => {
  setLocale('ja')
  window.localStorage.clear()
})

/** 言葉(ラベル・文・題)を除いた、木の形 */
function shape(panel: PanelDef): unknown {
  const { label: _l, text: _t, ...rest } = panel as PanelDef & { label?: string; text?: string }
  // 掲示板の板の名前は言語ごとに違う(雑談・Chat)。板の id だけを比べる(#239 段 7)
  if (rest.type === 'bbs') return { ...rest, boards: rest.boards.map((b) => b.id) }
  return rest
}

describe('標準ツリー(同梱のファイル)', () => {
  for (const loc of LOCALES) {
    it(`${loc}: 検査でエラーも警告も無い`, () => {
      const result = checkPanels(standardTree(loc))
      expect(result.errors).toEqual([])
      expect(result.warnings).toEqual([])
    })

    it(`${loc}: ファイルは決まった書き方(serializeMasumel の出力)そのもの`, () => {
      expect(serializeMasumel(standardTree(loc))).toBe(RAW[loc])
    })

    it(`${loc}: 先頭は形式・アプリ・基準・言語`, () => {
      expect(RAW[loc].split('\n').slice(0, 5)).toEqual([
        'format: masumel/1',
        'app: libra',
        `base: ${STANDARD_TREE_BASE}`,
        `locale: ${loc}`,
        'screens:',
      ])
    })

    it(`${loc}: 画面は標準の本人画面のうち、中身をアプリが作る画面を除いたもの(この順)`, () => {
      expect(standardTree(loc).screens.map((s) => s.id)).toEqual(
        PATIENT_SCREEN_IDS.filter((id) => !(APP_SCREEN_IDS as readonly string[]).includes(id)),
      )
    })

    it(`${loc}: 固定マスの役割(予約名の builtin)は書かない`, () => {
      for (const screen of standardTree(loc).screens) {
        for (const panel of screen.panels) {
          if (panel.type === 'builtin')
            expect(LIBRA_RESERVED_NAMES as readonly string[]).not.toContain(panel.name)
        }
      }
    })
  }

  it('日本語と英語の木は、言葉のほかは同じ形', () => {
    const ja = standardTree('ja')
    const en = standardTree('en')
    expect(en.screens.map((s) => s.id)).toEqual(ja.screens.map((s) => s.id))
    ja.screens.forEach((screen, i) => {
      expect(en.screens[i].panels.map(shape), screen.id).toEqual(screen.panels.map(shape))
    })
  })

  it('英語の言葉は、日本語の言葉の辞書の訳と同じ(訳の食い違いを防ぐ)', () => {
    const ja = standardTree('ja')
    const en = standardTree('en')
    ja.screens.forEach((screen, i) => {
      expect(en.screens[i].title).toBe(translateIn('en', screen.title))
      screen.panels.forEach((panel, j) => {
        const other = en.screens[i].panels[j] as PanelDef & { label?: string; text?: string }
        if ('label' in panel) expect(other.label, screen.id).toBe(translateIn('en', panel.label))
        if (panel.type === 'phrase')
          expect(other.text, screen.id).toBe(translateIn('en', panel.text))
      })
    })
  })

  it('標準ツリー自身の検査(ビルドでも使う)は、取り違える言葉を止める。外すのは英語の Back(背中)だけ', () => {
    for (const loc of LOCALES) {
      const result = checkStandardTree(standardTree(loc))
      expect(result.errors, loc).toEqual([])
      expect(result.warnings, loc).toEqual([])
    }
    expect(STANDARD_WORD_EXCEPTIONS).toEqual({ ja: [], en: [{ screen: 'painBack', id: 'back' }] })
    const broken = editScreen('ja', 'home', (panels) =>
      panels.map((p) => (p.type === 'screen' && p.to === 'requests' ? { ...p, label: 'はい' } : p)),
    )
    expect(checkStandardTree(broken).errors.map((e) => e.code)).toEqual(['reservedPhrase'])
    // 同じ言葉でも、外す一覧に無い場所なら止める
    const enBack = editScreen('en', 'painHead', (panels) =>
      panels.map((p) => (p.type === 'phrase' && p.id === 'eye' ? { ...p, label: 'Back' } : p)),
    )
    expect(checkStandardTree(enBack).errors.map((e) => e.code)).toEqual(['reservedPhrase'])
  })

  it('treeFor: 保存が無い言語は標準ツリー', () => {
    expect(treeFor({}, 'ja')).toBe(standardTree('ja'))
    const mine = withEditablePhrases(standardTree('en'), 'reply', [])
    expect(treeFor({ en: mine }, 'en')).toBe(mine)
    expect(treeFor({ en: mine }, 'ja')).toBe(standardTree('ja'))
  })
})

describe('保存(`libra:panels`)', () => {
  it('保存したものを言語ごとに読み直せる。全部消すと保存キーを消す', () => {
    const mine = withEditablePhrases(standardTree('ja'), 'discomfortMore', [
      { type: 'phrase', id: 'x', label: '水', text: '水がほしいです。' },
    ])
    expect(saveSavedPanel('ja', mine)).toBe(true)
    const loaded = loadSavedPanels()
    expect(Object.keys(loaded.saved)).toEqual(['ja'])
    expect(loaded.rejected).toEqual([])
    expect(editablePhrases(loaded.saved.ja!, 'discomfortMore').map((p) => p.label)).toEqual(['水'])
    expect(saveSavedPanel('ja', null)).toBe(true)
    expect(window.localStorage.getItem(PANELS_STORAGE_KEY)).toBeNull()
    expect(saveSavedPanel('en', standardTree('en'))).toBe(true)
    expect(clearSavedPanels()).toBe(true)
    expect(window.localStorage.getItem(PANELS_STORAGE_KEY)).toBeNull()
  })

  it('検査でエラーになる定義と、言語の合わない定義は使わず、その言語は標準ツリーで開く(rejected に入る)', () => {
    const broken = { ...standardTree('ja'), format: 'panel-grid/1' }
    window.localStorage.setItem(
      PANELS_STORAGE_KEY,
      JSON.stringify({ ja: broken, en: standardTree('ja') }),
    )
    expect(loadSavedPanels()).toEqual({ saved: {}, rejected: ['ja', 'en'] })
  })

  it('ほかの言語を保存しても、検査を通らない言語の保存値は消さない(言語ごとに書き換える)', () => {
    const broken = { ...standardTree('ja'), format: 'panel-grid/1' }
    window.localStorage.setItem(PANELS_STORAGE_KEY, JSON.stringify({ ja: broken }))
    const mine = withEditablePhrases(standardTree('en'), 'requests', [])
    expect(saveSavedPanel('en', mine)).toBe(true)
    const raw = JSON.parse(window.localStorage.getItem(PANELS_STORAGE_KEY)!)
    expect(raw.ja).toEqual(broken)
    expect(raw.en).toEqual(mine)
    expect(loadSavedPanels()).toEqual({ saved: { en: mine }, rejected: ['ja'] })
  })

  it('保存できない(容量など)ときは false', () => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      throw new Error('quota')
    }
    try {
      expect(saveSavedPanel('ja', standardTree('ja'))).toBe(false)
    } finally {
      Storage.prototype.setItem = setItem
    }
  })

  it('壊れた保存値(JSON でない・配列)は空として読む', () => {
    window.localStorage.setItem(PANELS_STORAGE_KEY, '{oops')
    expect(loadSavedPanels()).toEqual({ saved: {}, rejected: [] })
    window.localStorage.setItem(PANELS_STORAGE_KEY, '[]')
    expect(loadSavedPanels()).toEqual({ saved: {}, rejected: [] })
  })

  it('段 2 より前の設定の言葉(`libra` の phrases)は読まない', () => {
    window.localStorage.setItem(
      'libra',
      JSON.stringify({ phrases: { discomfort: [{ id: 'a', label: '古い', text: '古い。' }] } }),
    )
    expect(loadSavedPanels()).toEqual({ saved: {}, rejected: [] })
  })

  it('検査を通らない言語への注意は、言語の名前を画面の言語で言う', () => {
    expect(rejectedPanelsNotice(['ja', 'en'])).toContain('保存した日本語・英語のパネル')
    setLocale('en')
    expect(rejectedPanelsNotice(['en'])).toContain('the saved English panels')
  })

  it('「データ」タブ版の注意は、そのタブへ送らず、2 つの文に分けて言う', () => {
    const ja = rejectedPanelsDataNotice(['en'])
    expect(ja).toBe(
      '保存した英語のパネルに誤りがあるので、標準のパネルを出しています。下の「パネルのファイルを選ぶ」で正しいパネルのファイルを取り込むか、表示する言語を英語にして、「パネル」タブの「全部の画面を標準に戻す」で標準に戻してください。',
    )
    expect(ja).not.toContain('「データ」タブ')
    setLocale('en')
    const en = rejectedPanelsDataNotice(['en'])
    expect(en).toBe(
      'The saved English panels have errors, so the standard panels are shown. Import a correct panels file with "Choose panels file" below, or switch the language to English and press "Reset all screens to standard" in the "Panels" tab.',
    )
    expect(en).not.toContain(' — ')
  })
})

/** 標準ツリーを写して、1 つの画面のパネルを書き換えたデータ */
function editScreen(
  loc: Locale,
  id: string,
  edit: (panels: PanelDef[]) => PanelDef[],
): ReturnType<typeof standardTree> {
  const doc = structuredClone(standardTree(loc))
  const screen = findScreen(doc, id)!
  screen.panels = edit(screen.panels)
  return doc
}

describe('checkPanels: 固定マスや緊急と取り違える言葉はエラー(取り込み・保存した値の両方)', () => {
  const codes = (data: unknown) => checkPanels(data).errors.map((e) => [e.code, e.detail?.kind])

  it('ホームにラベル「はい」のパネル → エラー(画面に出さない)', () => {
    const doc = editScreen('ja', 'home', (panels) =>
      panels.map((p) => (p.type === 'screen' && p.to === 'requests' ? { ...p, label: 'はい' } : p)),
    )
    const result = checkPanels(doc)
    expect(result.doc).toBeNull()
    expect(codes(doc)).toEqual([['reservedPhrase', 'reservedLabel']])
  })

  it('ラベルに「緊急」(赤フラグ urgent が無い) → エラー。urgent があってもエラー', () => {
    const plain = editScreen('ja', 'discomfortMore', (panels) => [
      ...panels.slice(0, 5),
      { type: 'phrase', id: 'x', label: '緊急かも', text: '来てください。' },
    ])
    expect(codes(plain)).toEqual([['reservedPhrase', 'emergencyLabel']])
    const urgent = editScreen('ja', 'discomfortMore', (panels) => [
      ...panels.slice(0, 5),
      { type: 'phrase', id: 'x', label: 'きんきゅう', text: '来てください。', urgent: true },
    ])
    expect(codes(urgent)).toEqual([['reservedPhrase', 'emergencyLabel']])
  })

  it('伝える文が「緊急です。来てください。」(句読点・空白の違いは無視) → エラー', () => {
    const doc = editScreen('ja', 'discomfortMore', (panels) => [
      ...panels.slice(0, 5),
      { type: 'phrase', id: 'x', label: '呼ぶ', text: '緊急です 来てください' },
    ])
    expect(codes(doc)).toEqual([['reservedPhrase', 'emergencyText']])
  })

  it('英語の定義では英語の規則(Yes・Emergency)が効き、日本語の「はい」は効かない', () => {
    const en = editScreen('en', 'discomfortMore', (panels) => [
      ...panels.slice(0, 4),
      { type: 'phrase', id: 'x', label: 'Yes', text: 'Yes!' },
      { type: 'phrase', id: 'y', label: 'Emergency call', text: 'Please come.' },
    ])
    expect(codes(en)).toEqual([
      ['reservedPhrase', 'reservedLabel'],
      ['reservedPhrase', 'emergencyLabel'],
    ])
    const enHai = editScreen('en', 'discomfortMore', (panels) => [
      ...panels.slice(0, 5),
      { type: 'phrase', id: 'x', label: 'はい', text: 'はい。' },
    ])
    expect(checkPanels(enHai).errors).toEqual([])
  })

  it('標準ツリーと同じ画面・同じ id・同じ言葉の定型文(英語の Back = 背中)は、予約の名前でも通す', () => {
    const back = findScreen(standardTree('en'), 'painBack')!.panels.find(
      (p) => p.type === 'phrase' && p.id === 'back',
    )
    expect(back && 'label' in back && back.label).toBe('Back')
    expect(checkPanels(standardTree('en')).errors).toEqual([])
    // 別の画面に置いた Back や、id を変えた Back は通さない
    const moved = editScreen('en', 'discomfortMore', (panels) => [
      ...panels.slice(0, 5),
      back as PanelDef,
    ])
    expect(codes(moved)).toEqual([['reservedPhrase', 'reservedLabel']])
  })

  it('保存した値も同じ検査を通し、エラーの言語は標準ツリーで開く', () => {
    const doc = editScreen('ja', 'home', (panels) =>
      panels.map((p) => (p.type === 'screen' && p.to === 'reply' ? { ...p, label: '戻る' } : p)),
    )
    window.localStorage.setItem(PANELS_STORAGE_KEY, JSON.stringify({ ja: doc }))
    expect(loadSavedPanels()).toEqual({ saved: {}, rejected: ['ja'] })
    expect(treeFor(loadSavedPanels().saved, 'ja')).toBe(standardTree('ja'))
  })
})

describe('checkPanels: 標準ツリーで位置と有無を変えないパネル(警告)', () => {
  const warnings = (data: unknown) =>
    checkPanels(data).warnings.map((w) => [
      w.code,
      w.screen?.id,
      w.detail?.labels ?? w.detail?.label,
    ])

  it('返事の 続けて・やめて・変えて を動かす・消す・言葉を変えると警告(取り込めはする)', () => {
    const swapped = editScreen('ja', 'reply', (panels) => [
      panels[1],
      panels[0],
      ...panels.slice(2),
    ])
    expect(checkPanels(swapped).doc).not.toBeNull()
    expect(warnings(swapped)).toEqual([
      ['fixedPanelsChanged', 'reply', '続けて・やめて・変えて・その他'],
    ])
    const removed = editScreen('ja', 'reply', (panels) => panels.slice(1))
    expect(warnings(removed).map((w) => w[0])).toEqual(['fixedPanelsChanged'])
    const renamed = editScreen('ja', 'reply', (panels) =>
      panels.map((p) => (p.type === 'phrase' && p.id === 'stop' ? { ...p, text: '止めて。' } : p)),
    )
    expect(warnings(renamed).map((w) => w[0])).toEqual(['fixedPanelsChanged'])
  })

  it('下の画面へ進むパネルを入れ替える・消すと警告。定型文の編集(フレーズ編集と同じ変更)では出ない', () => {
    const swapped = editScreen('ja', 'home', (panels) => [panels[1], panels[0], ...panels.slice(2)])
    expect(warnings(swapped)).toEqual([['fixedPanelsChanged', 'home', '返事・不快・要望・その他']])
    const edited = withEditablePhrases(standardTree('ja'), 'painLocation', [])
    expect(checkPanels(edited).warnings).toEqual([])
    const more = withEditablePhrases(standardTree('ja'), 'reply', [
      { type: 'phrase', id: 'a', label: 'あ', text: 'あ。' },
    ])
    expect(checkPanels(more).warnings).toEqual([])
  })

  it('標準の画面が無いと、その画面の固定のパネルが無い警告になる', () => {
    const doc = structuredClone(standardTree('ja'))
    doc.screens = doc.screens.filter((s) => s.id !== 'replyMore2')
    findScreen(doc, 'replyMore')!.panels.pop()
    // replyMore2 には固定のパネルが無いので、警告は replyMore の「その他」が無いことだけ
    expect(warnings(doc)).toEqual([['fixedPanelsChanged', 'replyMore', 'その他']])
    const noReply = structuredClone(standardTree('ja'))
    noReply.screens = noReply.screens.filter((s) => !s.id.startsWith('reply'))
    findScreen(noReply, 'home')!.panels.shift()
    const result = checkPanels(noReply)
    expect(result.warnings.map((w) => [w.screen?.id, w.detail?.missing])).toEqual([
      ['home', 0],
      ['reply', 1],
      ['replyMore', 1],
    ])
    expect(describeIssue(result.warnings[1])).toContain('この画面がありません')
  })

  it('痛い場所の画面の定型文に痛みの強さの段が無いと警告', () => {
    const doc = editScreen('ja', 'painHead', (panels) =>
      panels.map((p) => {
        if (p.type !== 'phrase' || p.id !== 'eye') return p
        const { ask: _ask, ...rest } = p
        return rest
      }),
    )
    expect(warnings(doc)).toEqual([['painAskMissing', 'painHead', '目']])
  })
})

describe('checkPanels: libra だけの警告', () => {
  it('この版で描かない builtin(letters 以外)は警告。予約名は masumel の警告だけ', () => {
    const doc = withEditablePhrases(standardTree('ja'), 'discomfortMore', [])
    const screen = findScreen(doc, 'discomfortMore')!
    screen.panels.push(
      { type: 'builtin', name: 'morse', label: 'モールス' },
      { type: 'builtin', name: 'letters', label: '文字盤' },
      { type: 'builtin', name: 'back', label: '戻る' },
    )
    const result = checkPanels(doc)
    expect(result.errors).toEqual([])
    expect(result.warnings.map((w) => [w.code, w.detail?.name])).toEqual([
      ['reservedBuiltin', 'back'],
      ['builtinUnsupported', 'morse'],
    ])
  })
})

describe('describeIssue: 読み上げられる 1 つの文(仕様 10.3)', () => {
  const screen = { index: 3, id: 'requests', title: '要望' }
  const all: MasumelIssue[] = (
    [
      ['notObject'],
      ['format', { value: 'panel-grid/1' }],
      ['app', { value: 'other' }],
      ['appMismatch', { value: 'esuna', app: 'libra' }],
      ['missingKey', { key: 'text' }],
      ['unknownKey', { key: 'pos' }],
      ['notString', { key: 'meta.title' }],
      ['notText', { key: 'label' }],
      ['notArray', { key: 'panels' }],
      ['notObjectValue', { key: 'meta' }],
      ['notTrue', { key: 'urgent' }],
      ['base', { value: 'x', app: 'libra' }],
      ['locale', { value: 'fr', locales: 'ja, en' }],
      ['baseUnknown', { value: 'libra-standard/9' }],
      ['screensEmpty'],
      ['idPattern', { key: 'id', value: '-a' }],
      ['duplicateScreen', { id: 'requests' }],
      ['panelType', { value: 'phrse' }],
      ['iconPattern', { value: 'Big' }],
      ['askValue', { value: 'pain' }],
      ['builtinName', { value: 'radio', names: 'letters' }],
      ['tooManyPanels', { count: 7, max: 6, fixed: 2 }],
      ['tooManyCells', { count: 6, max: 5, inserted: 1 }],
      ['noRoot'],
      ['targetMissing', { to: 'requestsMore' }],
      ['rootTargeted', { to: 'home' }],
      ['multipleParents', { to: 'requestsMore' }],
      ['unreachable'],
      ['duplicatePhraseId', { id: 'quiet' }],
      ['reservedBuiltin', { name: 'back' }],
      ['iconUnknown', { value: 'x' }],
      ['builtinUnsupported', { name: 'morse' }],
      ['appScreenId', { id: 'urgentDetail' }],
      ['appScreenTarget', { to: 'emergencyRelease' }],
      ['reservedPhrase', { label: 'はい', kind: 'reservedLabel' }],
      ['reservedPhrase', { label: '緊急', kind: 'emergencyLabel' }],
      ['reservedPhrase', { label: '呼ぶ', kind: 'emergencyText' }],
      ['reservedPhrase', { label: ' ', kind: 'emptyText' }],
      ['fixedPanelsChanged', { labels: '続けて・やめて', missing: 0 }],
      ['fixedPanelsChanged', { labels: '続けて・やめて', missing: 1 }],
      ['painAskMissing', { label: '目' }],
    ] as [MasumelIssueCode, Record<string, string | number>?][]
  ).map(([code, detail]) => ({ code, screen, panel: 2, ...(detail ? { detail } : {}) }))

  it('どの種類も、句点で終わる文になる(場所の付く種類は、画面とパネルの場所で始まる)', () => {
    for (const issue of all) {
      const text = describeIssue(issue)
      expect(text, issue.code).toMatch(/。$/)
      expect(text, issue.code).not.toContain('undefined')
      expect(text, issue.code).not.toContain('{')
    }
    expect(describeIssue(all.find((i) => i.code === 'targetMissing')!)).toBe(
      '画面『要望』（requests）の 2 番目のパネル: 行き先の画面 requestsMore が、このファイルにありません。',
    )
    expect(
      describeIssue({ code: 'tooManyPanels', screen, detail: { count: 7, max: 6, fixed: 2 } }),
    ).toBe(
      '画面『要望』（requests）: パネルが 7 個あります。この画面に置けるパネルは 6 個までです。固定の 2 マスと合わせて 8 マスまでです。',
    )
  })

  it('画面の id・題が読めないときは、何番目の画面かで言う', () => {
    expect(describeIssue({ code: 'missingKey', screen: { index: 4 }, detail: { key: 'id' } })).toBe(
      '4 番目の画面: id がありません。id は必ず書きます。',
    )
  })

  it('英語の表示では英語の文になる(日本語が混ざらない)', () => {
    setLocale('en')
    const enScreen = { index: 3, id: 'requests', title: 'Requests' }
    // ファイルの言葉(detail のラベル)は日本語のままになるので、英字に置き換えて比べる
    const ascii = (detail?: Record<string, string | number>) =>
      detail &&
      Object.fromEntries(
        Object.entries(detail).map(([k, v]) => [
          k,
          typeof v === 'string' ? v.replace(/[^ -~]/g, 'x') : v,
        ]),
      )
    for (const issue of all) {
      const text = describeIssue({ ...issue, screen: enScreen, detail: ascii(issue.detail) })
      expect(text, issue.code).not.toMatch(/[぀-ヿ一-鿿]/)
    }
  })
})

describe('編集画面に渡す libra の決まり(#239 段 5)', () => {
  const phrase = (id: string, label = id) => ({
    type: 'phrase' as const,
    id,
    label,
    text: `${label}。`,
  })

  it('置けるパネルの数: ホーム 4、ほか 6(ホームの「その他」も 6。モールスの入口は #239 段 3 で文字盤へ移った)', () => {
    expect(panelCapacity('home')).toBe(4)
    expect(panelCapacity('homeOther')).toBe(6)
    expect(panelCapacity('requests')).toBe(6)
  })

  it('変えられないのは返事の 続けて・やめて・変えて だけ', () => {
    expect(LOCKED_PHRASES.reply).toEqual(['continue', 'stop', 'change'])
    const reply = findScreen(standardTree('ja'), 'reply')!
    expect(reply.panels.filter((p) => isLockedPanel('reply', p)).map((p) => p.type)).toEqual([
      'phrase',
      'phrase',
      'phrase',
    ])
    expect(isLockedPanel('requests', phrase('continue'))).toBe(false)
  })

  it('ホーム › 返事 は、返事の画面に変えられない定型文があるので、消せない(masumel の canRemovePanel)', () => {
    const tree = standardTree('ja')
    const home = findScreen(tree, 'home')!
    const index = (to: string) => home.panels.findIndex((p) => p.type === 'screen' && p.to === to)
    expect(canRemovePanel(tree, 'home', index('reply'), isLockedPanel)).toBe(false)
    expect(removePanel(tree, 'home', index('reply'), isLockedPanel)).toBeNull()
    // 変えられない定型文の無い画面へ進むパネルは消せる
    expect(canRemovePanel(tree, 'home', index('requests'), isLockedPanel)).toBe(true)
  })

  it('ホーム(home)の画面が 2 つあっても、画面の id の重なりだけを言う(esuna の multipleRoots は出ない)', () => {
    const tree = standardTree('ja')
    const doc = { ...tree, screens: [...tree.screens, { id: 'home', title: 'ホーム', panels: [] }] }
    const codes = checkPanels(doc).errors.map((e) => e.code)
    expect(codes).toContain('duplicateScreen')
    expect(codes).not.toContain('multipleRoots')
  })

  it('固定マスの名前は、ホームが 緊急・もう一度・はい・いいえ、ほかが 戻る・緊急', () => {
    const home = findScreen(standardTree('ja'), 'home')!
    expect(fixedPanelLabels(home, true)).toEqual(['緊急', 'もう一度', 'はい', 'いいえ'])
    expect(fixedPanelLabels(home, false)).toEqual(['戻る', '緊急'])
  })

  it('新しい定型文は「その他」などの前に、ほかの種類は末尾に入れる', () => {
    const requests = findScreen(standardTree('ja'), 'requests')!
    expect(newPanelIndex(requests, phrase('a'))).toBe(5)
    expect(newPanelIndex(requests, { type: 'keyboard', label: '文字盤' })).toBe(6)
  })

  it('痛い場所の画面の新しい定型文は、痛みの強さの段を通る。ほかの画面・種類は通らない', () => {
    expect(newPanelDefaults('painLeg', 'phrase')).toEqual({ ask: 'painIntensity' })
    expect(newPanelDefaults('painLeg', 'screen')).toEqual({})
    expect(newPanelDefaults('requests', 'phrase')).toEqual({})
    expect(editorScreenNote('painLeg')).toContain('強さ')
    expect(editorScreenNote('requests')).toBeUndefined()
    const noHurt = { ...phrase('x', 'ひざ'), ask: 'painIntensity' }
    expect(editorPanelNotes('painLeg', noHurt)).toHaveLength(1)
    expect(editorPanelNotes('painLeg', { ...noHurt, text: 'ひざが痛いです。' })).toEqual([])
  })
})

describe('parsePanelsYaml(データタブの取り込み)', () => {
  it('標準ツリーのファイルは、そのまま取り込める', async () => {
    for (const loc of LOCALES) {
      const result = await parsePanelsYaml(RAW[loc])
      expect(result.ok, loc).toBe(true)
      if (result.ok) expect(result.check.doc).toEqual(standardTree(loc))
    }
  })

  it('書き出したファイルを取り込むと、同じ定義に戻る(言葉に記号があっても)', async () => {
    const doc = withEditablePhrases(standardTree('ja'), 'discomfortMore', [
      { type: 'phrase', id: 'q', label: 'yes', text: 'a: "b" #c ? \\ d' },
      { type: 'phrase', id: 'r', label: '1字', text: '- x, [y] {z}' },
    ])
    const result = await parsePanelsYaml(serializeMasumel(doc))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.check.doc).toEqual(doc)
  })

  it('空のファイル・YAML として読めないファイル(行番号つき)', async () => {
    expect(await parsePanelsYaml('  \n')).toEqual({ ok: false, reason: 'empty' })
    const broken = await parsePanelsYaml('format: masumel/1\nscreens:\n  - id: home\n   title: x\n')
    expect(broken.ok).toBe(false)
    if (!broken.ok) {
      expect(broken.reason).toBe('yaml')
      if (broken.reason === 'yaml') expect(broken.line).toBeGreaterThan(0)
    }
    // 同じキーが 2 回あるのも、読めない扱い
    const dup = await parsePanelsYaml('format: masumel/1\nformat: masumel/1\n')
    expect(dup.ok === false && dup.reason).toBe('yaml')
  })

  it('検査でエラーがあれば、エラーを全部返す', async () => {
    const text = RAW.ja
      .replace('to: requestsMore,', 'to: requestsMoreX,')
      .replace('type: phrase, id: quiet,', 'type: phrse, id: quiet,')
    const result = await parsePanelsYaml(text)
    expect(result.ok).toBe(false)
    if (!result.ok && result.reason === 'invalid') {
      expect(result.check.errors.map((e) => e.code).sort()).toEqual(['panelType', 'targetMissing'])
    } else {
      throw new Error('invalid のはず')
    }
  })

  it('警告だけなら取り込める(警告は結果に入る)', async () => {
    const text = RAW.ja.replace('icon: toilet', 'icon: toilet-big')
    const result = await parsePanelsYaml(text)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.check.warnings.map((w) => w.code)).toEqual(['iconUnknown'])
  })
})

describe('importSummaryLines: 英語の数の文(#239 段 9)', () => {
  it('英語では「1 screens」のように数と複数形が食い違わない言い方にする', () => {
    setLocale('en')
    const current = standardTree('en')
    const lonely = { ...current.screens[1]!, id: 'lonely' }
    const doc = { ...current, screens: [...current.screens, lonely] }
    const counts = importSummaryLines(doc, current).find((l) => l.startsWith('Screens:'))
    expect(counts).toMatch(
      /^Screens: \d+\. Panels: \d+\. Screens that cannot be reached from anywhere and are not used: 1\.$/,
    )
    expect(importSummaryLines(current, current)[0]).toMatch(/^Screens: \d+\. Panels: \d+\.$/)
  })
})

describe('panelsFileName', () => {
  it('libra-panels-言語-年-月-日.yaml', () => {
    expect(panelsFileName('ja', new Date(2026, 11, 3))).toBe('libra-panels-ja-2026-12-03.yaml')
    expect(panelsFileName('en', new Date(2026, 0, 9))).toBe('libra-panels-en-2026-01-09.yaml')
  })
})
