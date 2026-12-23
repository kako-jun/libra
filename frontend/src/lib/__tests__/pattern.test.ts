// #239 段 4: パターン作文(設計 §4.3)の単体テスト。
// 文の組み立て(日本語と英語の型)・段の画面の並び(固定マスの位置と、最後の 飛ばす・文字盤で書く)・
// 状態の遷移(選ぶ・飛ばす・文字盤で書く・できた文への流れ・戻る)・入口の置き場(標準ツリー libra-standard/3)を固定する。
import { describe, expect, it } from 'vitest'
import { setLocale } from '../i18n'
import {
  PATTERN_CHAIN,
  PATTERN_OPTIONS,
  PATTERN_SCREENS,
  PATTERN_SLOTS,
  composePatternSentence,
  nextPatternScreen,
} from '../pattern'
import {
  SENTENCE_SCREEN,
  buildLettersMenu,
  buildMenu,
  buildScreenBreadcrumb,
  buildSentenceMenu,
  parentScreen,
  type MenuItem,
} from '../menus'
import {
  KNOWN_STANDARD_BASES,
  MY_PHRASES_SCREEN,
  STANDARD_TREE_BASE,
  checkPanels,
  findScreen,
  standardTree,
  withEditablePhrases,
} from '../panelTree'
import {
  goToScreen,
  initialTransmissionState,
  runMenuAction,
  sentenceText,
  type TransmissionState,
} from '../transmission'

const labels = (items: MenuItem[]) => items.map((item) => item.label)
const fresh = (): TransmissionState => initialTransmissionState(null)
const item = (screen: string, label: string, state?: TransmissionState): MenuItem => {
  const found = buildMenu(screen, {
    letterRow: state?.letterRow,
    patternTyping: state?.pattern?.typing ?? undefined,
    sentenceFromPattern: state?.sentenceSource === 'pattern',
  }).find((i) => i.label === label)
  if (!found) throw new Error(`${screen} に ${label} が無い`)
  return found
}
/** 画面の項目をラベルで選んで遷移した状態 */
const press = (state: TransmissionState, label: string): TransmissionState =>
  runMenuAction(state, item(state.screen, label, state), (s) => parentScreen(s)).state
const startPattern = (): TransmissionState =>
  press(goToScreen(fresh(), MY_PHRASES_SCREEN).state, '文を作る')

describe('文の組み立て(composePatternSentence)', () => {
  it.each([
    [{ what: '水', action: 'ください', amount: '少し' }, '水を少しください。'],
    [{ what: 'ベッド', action: '上げてください' }, 'ベッドを上げてください。'],
    [{ action: '止めてください' }, '止めてください。'],
    [{ amount: '少し', action: '下げてください' }, '少し下げてください。'],
    [
      { what: '水', action: 'ください', amount: '少し', when: 'あとで', where: '手もとに' },
      'あとで手もとに水を少しください。',
    ],
    // どうしたい が無いときは、助詞を付けずに「、」でつなぐ
    [{ what: '水', amount: '少し' }, '水、少し。'],
    [{ what: '水' }, '水。'],
    [{ when: '夜に', what: 'テレビ' }, '夜に、テレビ。'],
    [{}, ''],
    [{ what: '  ' }, ''],
  ])('日本語: %j → %s', (slots, expected) => {
    expect(composePatternSentence(slots, 'ja')).toBe(expected)
  })

  it.each([
    [{ what: 'water', action: 'give me', amount: 'a little' }, 'Please give me water a little.'],
    [
      {
        what: 'the bed',
        action: 'raise',
        amount: 'a little',
        where: 'under my head',
        when: 'later',
      },
      'Please raise the bed a little under my head later.',
    ],
    [{ action: 'stop' }, 'Please stop.'],
    [{ what: 'water', amount: 'a little' }, 'Water, a little.'],
    [{}, ''],
  ])('英語: %j → %s', (slots, expected) => {
    expect(composePatternSentence(slots, 'en')).toBe(expected)
  })
})

describe('段と選択肢', () => {
  it('順に選ぶ段は 何を → どうしたい → どれだけ。その次と、いつ・どこ の次は できた文', () => {
    expect(PATTERN_CHAIN).toEqual(['what', 'action', 'amount'])
    expect(nextPatternScreen('what', SENTENCE_SCREEN)).toBe(PATTERN_SCREENS.action)
    expect(nextPatternScreen('action', SENTENCE_SCREEN)).toBe(PATTERN_SCREENS.amount)
    expect(nextPatternScreen('amount', SENTENCE_SCREEN)).toBe(SENTENCE_SCREEN)
    expect(nextPatternScreen('when', SENTENCE_SCREEN)).toBe(SENTENCE_SCREEN)
    expect(nextPatternScreen('where', SENTENCE_SCREEN)).toBe(SENTENCE_SCREEN)
  })

  it.each(['ja', 'en'] as const)('%s: どの段も選択肢は 4 つで、名前と言葉は空でない', (loc) => {
    for (const slot of PATTERN_SLOTS) {
      const options = PATTERN_OPTIONS[loc][slot]
      expect(options, slot).toHaveLength(4)
      for (const option of options) {
        expect(option.label.trim(), `${slot}/${option.id}`).not.toBe('')
        expect(option.word.trim(), `${slot}/${option.id}`).not.toBe('')
      }
      // 日本語と英語で同じ選択肢を同じ順に持つ
      expect(options.map((o) => o.id)).toEqual(PATTERN_OPTIONS.ja[slot].map((o) => o.id))
    }
  })

  it.each(PATTERN_SLOTS)(
    '%s の段は 8 マス: 戻る・緊急・選択肢 4 つ・飛ばす・文字盤で書く(最後の 2 マス)',
    (slot) => {
      const items = buildMenu(PATTERN_SCREENS[slot])
      expect(items).toHaveLength(8)
      expect(labels(items)).toEqual([
        '戻る',
        '緊急',
        ...PATTERN_OPTIONS.ja[slot].map((o) => o.label),
        '飛ばす',
        '文字盤で書く',
      ])
      expect(items[0].action).toEqual({ type: 'back' })
      expect(items[1].action).toEqual({ type: 'emergency' })
    },
  )

  it('英語の画面では英語の選択肢を出す', () => {
    const items = buildMenu(PATTERN_SCREENS.what, { locale: 'en' })
    expect(labels(items).slice(2, 6)).toEqual(['Water', 'Bed', 'TV', 'Air conditioner'])
  })
})

describe('入口(標準ツリー libra-standard/3)', () => {
  it('標準ツリーの版は 3。1・2 の base のファイルも読める', () => {
    expect(STANDARD_TREE_BASE).toBe('libra-standard/3')
    expect(KNOWN_STANDARD_BASES).toEqual([
      'libra-standard/1',
      'libra-standard/2',
      'libra-standard/3',
    ])
    for (const loc of ['ja', 'en'] as const) expect(standardTree(loc).base).toBe(STANDARD_TREE_BASE)
  })

  it.each([
    ['ja', '文を作る'],
    ['en', 'Build a sentence'],
  ] as const)('%s: 私の言葉 の最後(最初は唯一のパネル)が pattern の入口 %s', (loc, label) => {
    expect(findScreen(standardTree(loc), MY_PHRASES_SCREEN)?.panels).toEqual([
      { type: 'pattern', label },
    ])
  })

  it('私の言葉 の画面: 戻る・緊急・文を作る。入口の予告は段の名前', () => {
    const items = buildMenu(MY_PHRASES_SCREEN)
    expect(labels(items)).toEqual(['戻る', '緊急', '文を作る'])
    expect(items[2].action).toEqual({ type: 'patternStart' })
    expect(items[2].preview).toBe('何を・どうしたい・どれだけ')
  })

  it('ホームの「その他」の 私の言葉 の予告に、文を作る が出る', () => {
    const nav = buildMenu('homeOther').find((i) => i.label === '私の言葉')
    expect(nav?.preview).toBe('文を作る')
  })

  it('pattern パネルは検査を通る。書けるキーは type・label・icon だけ', () => {
    const tree = standardTree('ja')
    const withKey = (panel: Record<string, unknown>) => ({
      ...tree,
      screens: tree.screens.map((s) =>
        s.id === MY_PHRASES_SCREEN ? { ...s, panels: [panel] } : s,
      ),
    })
    expect(
      checkPanels(withKey({ type: 'pattern', label: '作る', icon: 'letters' })).doc,
    ).not.toBeNull()
    const unknown = checkPanels(withKey({ type: 'pattern', label: '作る', to: 'home' }))
    expect(unknown.doc).toBeNull()
    expect(unknown.errors.map((e) => e.code)).toContain('unknownKey')
    const noLabel = checkPanels(withKey({ type: 'pattern' }))
    expect(noLabel.doc).toBeNull()
    expect(noLabel.errors.map((e) => e.code)).toContain('missingKey')
  })

  it('フレーズ編集で 私の言葉 に足した言葉も、パターン作文の入口の前に入る', () => {
    const phrase = { type: 'phrase' as const, id: 'custom-1', label: 'みず', text: 'みず' }
    const tree = withEditablePhrases(standardTree('ja'), MY_PHRASES_SCREEN, [phrase])
    expect(findScreen(tree, MY_PHRASES_SCREEN)?.panels).toEqual([
      phrase,
      { type: 'pattern', label: '文を作る' },
    ])
  })

  it('pattern の入口が標準ツリーと同じ並びでない(無い)ときは、ほかの入口と同じく警告する', () => {
    const tree = standardTree('ja')
    const moved = {
      ...tree,
      screens: tree.screens.map((s) => (s.id === MY_PHRASES_SCREEN ? { ...s, panels: [] } : s)),
    }
    const result = checkPanels(moved)
    expect(result.doc).not.toBeNull()
    expect(result.warnings.map((w) => w.code)).toContain('fixedPanelsChanged')
  })
})

describe('状態の遷移(runMenuAction)', () => {
  it('入口で最初の段(何を)へ進み、前に選んだ言葉は消える', () => {
    const state = startPattern()
    expect(state.screen).toBe(PATTERN_SCREENS.what)
    expect(state.pattern).toEqual({ slots: {}, typing: null, typed: '' })
    const again = press(goToScreen(press(state, '水'), MY_PHRASES_SCREEN).state, '文を作る')
    expect(again.pattern?.slots).toEqual({})
  })

  it('何を → どうしたい → どれだけ と選ぶと、できた文へ進み、文は型に入れた文になる', () => {
    let state = startPattern()
    state = press(state, '水')
    expect(state.screen).toBe(PATTERN_SCREENS.action)
    state = press(state, 'ください')
    expect(state.screen).toBe(PATTERN_SCREENS.amount)
    state = press(state, '少し')
    expect(state.screen).toBe(SENTENCE_SCREEN)
    expect(state.sentenceSource).toBe('pattern')
    expect(sentenceText(state)).toBe('水を少しください。')
  })

  it('飛ばすと、その段に何も入れずに次へ進む', () => {
    let state = startPattern()
    state = press(state, 'ベッド')
    state = press(state, '上げて')
    state = press(state, '飛ばす')
    expect(state.screen).toBe(SENTENCE_SCREEN)
    expect(sentenceText(state)).toBe('ベッドを上げてください。')
  })

  it('3 つの段とも飛ばして文が空なら、できた文へは進まず最初の段へ戻る', () => {
    let state = startPattern()
    state = press(state, '飛ばす')
    state = press(state, '飛ばす')
    state = press(state, '飛ばす')
    expect(state.screen).toBe(PATTERN_SCREENS.what)
  })

  it('戻るは 1 つ前の段へ。できた文の戻るは、パターン作文から来たときは どれだけ の段', () => {
    let state = startPattern()
    state = press(state, '水')
    state = press(state, '戻る')
    expect(state.screen).toBe(PATTERN_SCREENS.what)
    state = press(state, '水')
    state = press(state, 'ください')
    state = press(state, '少し')
    state = press(state, '戻る')
    expect(state.screen).toBe(PATTERN_SCREENS.amount)
    // 文字盤から来た できた文 の戻るは、今までどおり文字盤の行
    const letters: TransmissionState = { ...fresh(), letterText: 'みす', screen: 'letters' }
    const sentence = press(letters, '確定')
    expect(sentence.sentenceSource).toBe('letters')
    expect(press(sentence, '戻る').screen).toBe('letters')
  })

  it('最初の段の戻るは、入口のある画面(私の言葉)', () => {
    expect(press(startPattern(), '戻る').screen).toBe(MY_PHRASES_SCREEN)
  })

  it('文字盤で書く: その段の言葉だけを打ち、確定でその段に入れて次の段へ。普段の文字盤の書きかけは残る', () => {
    let state: TransmissionState = { ...startPattern(), letterText: 'かきかけ' }
    state = press(state, '文字盤で書く')
    expect(state.screen).toBe('letters')
    expect(state.pattern?.typing).toBe('what')
    state = press(state, 'ま行')
    state = press(state, 'み')
    state = press(state, 'さ行')
    state = press(state, 'す')
    expect(state.pattern?.typed).toBe('みす')
    state = press(state, '1字消す')
    expect(state.pattern?.typed).toBe('み')
    state = press(state, 'さ行')
    state = press(state, 'す')
    expect(state.letterText).toBe('かきかけ')
    state = press(state, '確定')
    expect(state.screen).toBe(PATTERN_SCREENS.action)
    expect(state.pattern).toEqual({ slots: { what: 'みす' }, typing: null, typed: '' })
    expect(state.letterText).toBe('かきかけ')
  })

  it('文字盤で書く: 何も打たずに確定しても、文字盤の行のまま', () => {
    let state = press(startPattern(), '文字盤で書く')
    state = press(state, '確定')
    expect(state.screen).toBe('letters')
    expect(state.pattern?.typing).toBe('what')
  })

  it('文字盤で書く: 戻るでその段へ戻り、打ちかけの言葉は捨てる', () => {
    let state = press(press(startPattern(), '水'), '文字盤で書く')
    state = press(state, 'あ行')
    state = press(state, 'あ')
    state = press(state, '戻る')
    expect(state.screen).toBe(PATTERN_SCREENS.action)
    expect(state.pattern).toEqual({ slots: { what: '水' }, typing: null, typed: '' })
  })

  it('文字盤で書く: ほかの画面へ移ると(無入力でホームへ戻るなど)、その段の文字盤はやめる', () => {
    let state = press(startPattern(), '文字盤で書く')
    state = press(state, 'あ行')
    expect(state.pattern?.typing).toBe('what')
    state = goToScreen(state, 'home').state
    expect(state.pattern?.typing).toBeNull()
    expect(state.pattern?.typed).toBe('')
    // あとで普段の文字盤を開いても、普段の文字盤のまま
    state = goToScreen(state, 'letters').state
    expect(buildLettersMenu({ morseEnabled: true }).at(-1)?.label).toBe('モールス')
    expect(state.pattern?.typing).toBeNull()
  })

  it('できた文の いつを足す・どこを足す で足して、できた文へ戻る', () => {
    let state = startPattern()
    state = press(state, '水')
    state = press(state, 'ください')
    state = press(state, '少し')
    state = press(state, 'いつを足す')
    expect(state.screen).toBe(PATTERN_SCREENS.when)
    state = press(state, 'あとで')
    expect(state.screen).toBe(SENTENCE_SCREEN)
    state = press(state, 'どこを足す')
    state = press(state, '手もと')
    expect(sentenceText(state)).toBe('あとで手もとに水を少しください。')
    // いつ の段で飛ばすと、いつ を外す
    state = press(state, 'いつを足す')
    expect(press(state, '戻る').screen).toBe(SENTENCE_SCREEN)
    state = press(state, '飛ばす')
    expect(sentenceText(state)).toBe('手もとに水を少しください。')
  })

  it('伝えるで伝わり、選んだ言葉は消える。普段の文字盤の書きかけは残る', () => {
    let state: TransmissionState = { ...startPattern(), letterText: 'かきかけ' }
    state = press(state, '水')
    state = press(state, 'ください')
    state = press(state, '少し')
    const told = runMenuAction(state, item(SENTENCE_SCREEN, '伝える', state))
    expect(told.state.message).toBe('水を少しください。')
    expect(told.state.screen).toBe('home')
    expect(told.state.pattern).toBeNull()
    expect(told.state.letterText).toBe('かきかけ')
    expect(told.effects).toContainEqual({
      type: 'announce',
      text: '水を少しください。',
      shortText: '水を少しください。',
    })
  })

  it('読み上げる・定型文に登録 も、パターン作文の文を使う', () => {
    let state = startPattern()
    state = press(state, 'テレビ')
    state = press(state, '止めて')
    state = press(state, '飛ばす')
    const read = runMenuAction(state, item(SENTENCE_SCREEN, '読み上げる', state))
    expect(read.effects).toEqual([{ type: 'readAloud', text: 'テレビを止めてください。' }])
    const register = runMenuAction(state, {
      id: 'register-my-phrases',
      label: '私の言葉',
      action: { type: 'sentenceRegister', screen: MY_PHRASES_SCREEN },
    })
    expect(register.effects[0]).toEqual({
      type: 'registerSentence',
      screen: MY_PHRASES_SCREEN,
      text: 'テレビを止めてください。',
    })
    expect(register.state.screen).toBe(SENTENCE_SCREEN)
  })
})

describe('画面の組み立て(できた文・文字盤・パンくず)', () => {
  it('できた文: パターン作文から来たときだけ、最後に いつを足す・どこを足す を出す。ほかの位置は変えない', () => {
    expect(labels(buildSentenceMenu())).toEqual([
      '戻る',
      '緊急',
      '伝える',
      '定型文に登録',
      '読み上げる',
    ])
    expect(labels(buildSentenceMenu({ sentenceFromPattern: true }))).toEqual([
      '戻る',
      '緊急',
      '伝える',
      '定型文に登録',
      '読み上げる',
      'いつを足す',
      'どこを足す',
    ])
  })

  it('パターン作文の段のために開いた文字盤には、モールスの入口を出さない(位置は空きマス)', () => {
    const normal = buildLettersMenu({ morseEnabled: true })
    const typing = buildLettersMenu({ morseEnabled: true, patternTyping: 'what' })
    expect(normal).toHaveLength(15)
    expect(typing).toHaveLength(14)
    expect(labels(typing)).toEqual(labels(normal).slice(0, 14))
  })

  it('パンくず: パターン作文から来た できた文 と、段のために開いた文字盤', () => {
    expect(
      buildScreenBreadcrumb(SENTENCE_SCREEN, { sentenceFromPattern: true }).map((i) => i.title),
    ).toEqual(['ホーム', 'その他', '私の言葉', '何を', 'どうしたい', 'どれだけ', 'できた文'])
    expect(
      buildScreenBreadcrumb('letters', { patternTyping: 'action' }).map((i) => i.title),
    ).toEqual(['ホーム', 'その他', '私の言葉', '何を', 'どうしたい', '文字盤'])
    expect(
      buildScreenBreadcrumb(PATTERN_SCREENS.when, { sentenceFromPattern: true }).map(
        (i) => i.title,
      ),
    ).toEqual([
      'ホーム',
      'その他',
      '私の言葉',
      '何を',
      'どうしたい',
      'どれだけ',
      'できた文',
      'いつ',
    ])
  })

  it('英語でも、段の題とできた文の足す項目は英語になる', () => {
    setLocale('en')
    try {
      expect(
        buildScreenBreadcrumb(PATTERN_SCREENS.amount, undefined, standardTree('en'), 'en').map(
          (i) => i.title,
        ),
      ).toEqual(['Home', 'More', 'My words', 'What', 'What to do', 'How much'])
      expect(labels(buildSentenceMenu({ sentenceFromPattern: true })).slice(-2)).toEqual([
        'Add when',
        'Add where',
      ])
      expect(labels(buildMenu(PATTERN_SCREENS.what, { locale: 'en' })).slice(-2)).toEqual([
        'Skip',
        'Use the letter board',
      ])
    } finally {
      setLocale('ja')
    }
  })
})
