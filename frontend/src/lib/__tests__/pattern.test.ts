// #239 段 4: パターン作文(設計 §4.3)の単体テスト。
// 文の組み立て(日本語と英語の型)・段の画面の並び(固定マスの位置と、最後の 飛ばす・文字盤で書く)・
// 状態の遷移(選ぶ・飛ばす・文字盤で書く・できた文への流れ・戻る)・入口の置き場(標準ツリー libra-standard/3 から。4 で後ろに掲示板)を固定する。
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
} from '../panelTree'
import { withEditablePhrases } from './panelKit'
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

/** 選んだ選択肢 */
const opt = (optionId: string) => ({ optionId })
/** 文字盤で打った言葉 */
const typed = (text: string) => ({ typed: text })

describe('文の組み立て(composePatternSentence)', () => {
  // 全部の組み合わせの文は pattern-sentences.test.ts の表(__snapshots__/pattern-sentences.md)で見る。
  // ここでは型の決まりごとに 1 つずつ固定する
  it.each([
    [{ what: opt('water'), action: opt('give'), amount: opt('little') }, '水を少しください。'],
    [{ what: opt('bed'), action: opt('raise') }, 'ベッドを上げてください。'],
    [{ action: opt('stop') }, '止めてください。'],
    [{ amount: opt('little'), action: opt('lower') }, '少し下げてください。'],
    // ください に どこ が付くと「置いてください」。いつ の後に どこ が続くときは「、」
    [
      {
        what: opt('water'),
        action: opt('give'),
        amount: opt('little'),
        when: opt('later'),
        where: opt('reach'),
      },
      'あとで、手もとに水を少し置いてください。',
    ],
    [{ what: opt('water'), action: opt('give'), when: opt('night') }, '夜に水をください。'],
    // 上げて・下げて と合わせる どれだけ の言い換え
    [
      { what: opt('bed'), action: opt('raise'), amount: opt('lot') },
      'ベッドを大きく上げてください。',
    ],
    [
      { what: opt('bed'), action: opt('raise'), amount: opt('all') },
      'ベッドをいっぱいまで上げてください。',
    ],
    [
      { what: opt('bed'), action: opt('lower'), amount: opt('all') },
      'ベッドをいちばん下まで下げてください。',
    ],
    // テレビ × 止めて は「消して」。止めて と合わせる どれだけ は時間の言い方
    [{ what: opt('tv'), action: opt('stop') }, 'テレビを消してください。'],
    [{ what: opt('water'), action: opt('stop') }, '水を止めてください。'],
    [
      { what: opt('tv'), action: opt('stop'), amount: opt('little') },
      'テレビを少しの間消してください。',
    ],
    // 物を動かす言葉では、どこ は 何を に掛ける(何を が無ければ「〜の物」)
    [
      { what: opt('tv'), action: opt('stop'), where: opt('table') },
      'テーブルのテレビを消してください。',
    ],
    [{ action: opt('raise'), where: opt('feet') }, '足もとの物を上げてください。'],
    // テレビ × 上げて・下げて は音のこと。ベッド × 足もと は ベッドの足側
    [
      { what: opt('tv'), action: opt('raise'), amount: opt('little') },
      'テレビの音を少し上げてください。',
    ],
    [
      { what: opt('tv'), action: opt('lower'), where: opt('side') },
      'そばのテレビの音を下げてください。',
    ],
    [{ what: opt('tv'), action: opt('give') }, 'テレビをください。'],
    [
      { what: opt('bed'), action: opt('raise'), amount: opt('little'), where: opt('feet') },
      'ベッドの足側を少し上げてください。',
    ],
    [
      { what: opt('bed'), action: opt('give'), where: opt('feet') },
      '足もとにベッドを置いてください。',
    ],
    // どうしたい が無いときは、助詞を付けずに「、」でつなぐ
    [{ what: opt('water'), amount: opt('little') }, '水、少し。'],
    [{ what: opt('water') }, '水。'],
    [{ when: opt('night'), what: opt('tv') }, '夜、テレビ。'],
    [{}, ''],
    // 文字盤で打った言葉は、その段にそのまま入る(どこ には助詞が付く)。空白だけなら無いことにする
    [{ what: typed('みす'), action: opt('give'), amount: opt('little') }, 'みすを少しください。'],
    [{ what: opt('water'), action: typed('ふいて') }, '水をふいて。'],
    [
      { what: opt('water'), action: opt('give'), where: typed('まど') },
      'まどに水を置いてください。',
    ],
    // 文字盤で打った どこ の終わりの に・へ・の は外して、型の助詞を付ける
    [
      { what: opt('water'), action: opt('give'), where: typed('まどに') },
      'まどに水を置いてください。',
    ],
    [
      { what: opt('tv'), action: opt('stop'), where: typed('へやの') },
      'へやのテレビを消してください。',
    ],
    [{ what: opt('water'), action: opt('give'), where: typed('に') }, '水をください。'],
    // 文字盤で打った いつ の後には「、」(打った言葉に助詞があっても無くても読める)
    [{ what: opt('water'), action: opt('give'), when: typed('3じ') }, '3じ、水をください。'],
    [{ action: opt('stop'), when: typed('よる') }, 'よる、止めてください。'],
    [{ what: typed('  ') }, ''],
    // 知らない id(版の違いなど)は無いことにする
    [{ what: opt('unknown'), action: opt('give') }, 'ください。'],
  ])('日本語: %j → %s', (slots, expected) => {
    expect(composePatternSentence(slots, 'ja')).toBe(expected)
  })

  it.each([
    [
      { what: opt('water'), action: opt('give'), amount: opt('little') },
      'Please give me a little water.',
    ],
    [
      { what: opt('water'), action: opt('give'), amount: opt('lot') },
      'Please give me a lot of water.',
    ],
    [
      { what: opt('water'), action: opt('give'), amount: opt('all') },
      'Please give me all of the water.',
    ],
    // 数える物は of を挟む
    [
      { what: opt('pillow'), action: opt('give'), amount: opt('little') },
      'Please give me a little of my pillow.',
    ],
    [{ what: opt('pillow'), action: opt('give') }, 'Please give me my pillow.'],
    // 何を が無いときは it(どれだけ だけなら、その言葉)
    [{ action: opt('give') }, 'Please give it to me.'],
    [{ action: opt('give'), amount: opt('more') }, 'Please give me a little more.'],
    // どこ があれば put
    [
      {
        what: opt('water'),
        action: opt('give'),
        amount: opt('little'),
        where: opt('reach'),
        when: opt('later'),
      },
      'Please put a little water within reach later.',
    ],
    [{ action: opt('give'), where: opt('side') }, 'Please put it next to me.'],
    // verb: どれだけ は後ろ、どこ は 何を に掛ける
    [
      { what: opt('bed'), action: opt('raise'), amount: opt('little') },
      'Please raise the bed a little.',
    ],
    [
      { what: opt('bed'), action: opt('lower'), amount: opt('all') },
      'Please lower the bed all the way.',
    ],
    [{ action: opt('raise'), amount: opt('lot') }, 'Please raise it a lot.'],
    [{ action: opt('stop') }, 'Please stop it.'],
    [{ what: opt('water'), action: opt('stop') }, 'Please stop the water.'],
    [
      { what: opt('tv'), action: opt('stop'), amount: opt('little'), where: opt('table') },
      'Please turn off the TV on the table for a little while.',
    ],
    [{ action: opt('lower'), where: opt('feet') }, 'Please lower the one at my feet.'],
    // どれだけ の後の いつ は ", " で区切る
    [
      { what: opt('bed'), action: opt('raise'), amount: opt('little'), when: opt('later') },
      'Please raise the bed a little, later.',
    ],
    [{ what: opt('bed'), action: opt('raise'), when: opt('later') }, 'Please raise the bed later.'],
    // どうしたい が無いときは ", " でつなぎ、先頭を大文字にする
    [{ what: opt('water'), amount: opt('little') }, 'Water, a little.'],
    [{ what: opt('bed'), where: opt('feet') }, 'The bed, at my feet.'],
    [{}, ''],
    // 文字盤で打った言葉
    [
      { what: typed('tea'), action: opt('give'), amount: opt('all') },
      'Please give me all of the tea.',
    ],
    [
      { what: typed('tea'), action: opt('give'), amount: typed('some') },
      'Please give me some tea.',
    ],
    [{ what: opt('water'), action: typed('wipe') }, 'Please wipe the water.'],
    // 打った 何を が限定詞か数で始まれば、数える物として of を挟む
    [
      { what: typed('my glasses'), action: opt('give'), amount: opt('little') },
      'Please give me a little of my glasses.',
    ],
    [{ what: typed('my glasses'), action: opt('give') }, 'Please give me my glasses.'],
    [
      { what: typed('the remote'), action: opt('give'), amount: opt('all') },
      'Please give me all of the remote.',
    ],
    [{ what: typed('my glasses'), action: opt('raise') }, 'Please raise my glasses.'],
    // 打った どれだけ は、数える物・限定詞の付いた物の前では of を挟む
    [
      { what: opt('pillow'), action: opt('give'), amount: typed('two') },
      'Please give me two of my pillows.',
    ],
    [
      { what: typed('my glasses'), action: opt('give'), amount: typed('both') },
      'Please give me both of my glasses.',
    ],
    // 打った どこ が前置詞で始まらなければ by the(限定詞があれば by)を付ける
    [
      { what: opt('water'), action: opt('give'), where: typed('window') },
      'Please put water by the window.',
    ],
    [
      { what: opt('water'), action: opt('give'), where: typed('my bed') },
      'Please put water by my bed.',
    ],
    [
      { what: opt('water'), action: opt('give'), where: typed('under the bed') },
      'Please put water under the bed.',
    ],
    [
      { what: opt('tv'), action: opt('stop'), where: typed('door') },
      'Please turn off the TV by the door.',
    ],
    [{ action: opt('raise'), where: typed('window') }, 'Please raise the one by the window.'],
    // 打った どこ が here・there などの副詞だけなら何も付けない
    [{ what: opt('water'), action: opt('give'), where: typed('here') }, 'Please put water here.'],
    // TV × raise・lower は turn up・turn down。bed × at my feet は the foot of the bed
    [
      { what: opt('tv'), action: opt('raise'), amount: opt('little') },
      'Please turn up the TV a little.',
    ],
    [
      { what: opt('tv'), action: opt('lower'), amount: opt('all') },
      'Please turn down the TV all the way.',
    ],
    [
      { what: opt('bed'), action: opt('raise'), amount: opt('little'), where: opt('feet') },
      'Please raise the foot of the bed a little.',
    ],
    [
      { what: opt('bed'), action: opt('give'), where: opt('feet') },
      'Please put the bed at my feet.',
    ],
  ])('英語: %j → %s', (slots, expected) => {
    expect(composePatternSentence(slots, 'en')).toBe(expected)
  })

  it('段には選択肢の id を持つので、作りかけで言語を替えても、その言語の文になる', () => {
    const slots = { what: opt('tv'), action: opt('stop'), amount: opt('little') }
    expect(composePatternSentence(slots, 'ja')).toBe('テレビを少しの間消してください。')
    expect(composePatternSentence(slots, 'en')).toBe('Please turn off the TV for a little while.')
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
    expect(labels(items).slice(2, 6)).toEqual(['Water', 'Pillow', 'Bed', 'TV'])
  })
})

describe('入口(標準ツリー libra-standard/3 から)', () => {
  it('標準ツリーの版は 4(#239 段 7 で掲示板の入口を足した)。1〜3 の base のファイルも読める', () => {
    expect(STANDARD_TREE_BASE).toBe('libra-standard/4')
    expect(KNOWN_STANDARD_BASES).toEqual([
      'libra-standard/1',
      'libra-standard/2',
      'libra-standard/3',
      'libra-standard/4',
    ])
    for (const loc of ['ja', 'en'] as const) expect(standardTree(loc).base).toBe(STANDARD_TREE_BASE)
  })

  it.each([
    ['ja', '文を作る'],
    ['en', 'Build a sentence'],
  ] as const)(
    '%s: 私の言葉 の最初は pattern の入口 %s と、その後ろの掲示板の入口(#239 段 7)だけ',
    (loc, label) => {
      expect(findScreen(standardTree(loc), MY_PHRASES_SCREEN)?.panels.map((p) => p.type)).toEqual([
        'pattern',
        'bbs',
      ])
      expect(findScreen(standardTree(loc), MY_PHRASES_SCREEN)?.panels[0]).toEqual({
        type: 'pattern',
        label,
      })
    },
  )

  it('私の言葉 の画面: 戻る・緊急・文を作る・掲示板。入口の予告は段の名前', () => {
    const items = buildMenu(MY_PHRASES_SCREEN)
    expect(labels(items)).toEqual(['戻る', '緊急', '文を作る', '掲示板'])
    expect(items[2].action).toEqual({ type: 'patternStart' })
    expect(items[2].preview).toBe('何を・どうしたい・どれだけ')
  })

  it('ホームの「その他」の 私の言葉 の予告に、文を作る と 掲示板 が出る', () => {
    const nav = buildMenu('homeOther').find((i) => i.label === '私の言葉')
    expect(nav?.preview).toBe('文を作る・掲示板')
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
    expect(findScreen(tree, MY_PHRASES_SCREEN)?.panels.slice(0, 2)).toEqual([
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
  it('入口で最初の段(何を)へ進み、押した画面を覚える', () => {
    const state = startPattern()
    expect(state.screen).toBe(PATTERN_SCREENS.what)
    expect(state.pattern).toEqual({ slots: {}, typing: null, typed: '', entry: MY_PHRASES_SCREEN })
  })

  it('伝えていない作りかけは、入口を押し直しても残る(無入力でホームへ戻ったときも。文字盤の書きかけと同じ)', () => {
    let state = press(press(startPattern(), '水'), 'ください')
    // 無入力でホームへ戻る(goToScreen('home'))
    state = goToScreen(state, 'home').state
    state = press(goToScreen(state, MY_PHRASES_SCREEN).state, '文を作る')
    expect(state.screen).toBe(PATTERN_SCREENS.what)
    expect(state.pattern?.slots).toEqual({ what: opt('water'), action: opt('give') })
    expect(sentenceText({ ...state, sentenceSource: 'pattern' })).toBe('水をください。')
    // 選び直すと上書き、飛ばすと外れる
    state = press(state, 'テレビ')
    state = press(state, '飛ばす')
    expect(state.pattern?.slots).toEqual({ what: opt('tv') })
    // 伝えたら消える(次に入口を押すと空から)
    state = press(state, '少し')
    state = runMenuAction(state, item(SENTENCE_SCREEN, '伝える', state)).state
    expect(state.pattern).toBeNull()
    expect(press(goToScreen(state, MY_PHRASES_SCREEN).state, '文を作る').pattern?.slots).toEqual({})
  })

  it('入口が複数の画面にあるときも、何を の戻るとパンくずは入口を押した画面', () => {
    const base = standardTree('ja')
    const tree = {
      ...base,
      screens: base.screens.map((s) =>
        s.id === 'feelingsMain'
          ? {
              ...s,
              panels: [...s.panels.slice(0, 5), { type: 'pattern' as const, label: '文を作る' }],
            }
          : s,
      ),
    }
    const parent = (s: string) => parentScreen(s, tree, 'ja')
    const entry = buildMenu('feelingsMain', { tree }).find((i) => i.label === '文を作る')
    if (!entry) throw new Error('気持ち に 文を作る が無い')
    const started = runMenuAction(goToScreen(fresh(), 'feelingsMain').state, entry, parent).state
    expect(started.pattern?.entry).toBe('feelingsMain')
    const back = runMenuAction(started, item(PATTERN_SCREENS.what, '戻る', started), parent).state
    expect(back.screen).toBe('feelingsMain')
    expect(
      buildScreenBreadcrumb(PATTERN_SCREENS.what, { patternEntry: 'feelingsMain' }, tree, 'ja').map(
        (i) => i.title,
      ),
    ).toEqual(['ホーム', 'その他', '気持ち', '何を'])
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
    expect(state.pattern).toEqual({
      slots: { what: typed('みす') },
      typing: null,
      typed: '',
      entry: MY_PHRASES_SCREEN,
    })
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
    expect(state.pattern).toEqual({
      slots: { what: opt('water') },
      typing: null,
      typed: '',
      entry: MY_PHRASES_SCREEN,
    })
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
    expect(sentenceText(state)).toBe('あとで、手もとに水を少し置いてください。')
    // いつ の段で飛ばすと、いつ を外す
    state = press(state, 'いつを足す')
    expect(press(state, '戻る').screen).toBe(SENTENCE_SCREEN)
    state = press(state, '飛ばす')
    expect(sentenceText(state)).toBe('手もとに水を少し置いてください。')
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

  it('作りかけで表示言語を替えると、できた文はその言語の文になる', () => {
    let state = startPattern()
    state = press(state, '水')
    state = press(state, 'ください')
    state = press(state, '少し')
    expect(sentenceText(state)).toBe('水を少しください。')
    setLocale('en')
    try {
      expect(sentenceText(state)).toBe('Please give me a little water.')
      const told = runMenuAction(state, item(SENTENCE_SCREEN, 'Tell', state))
      expect(told.state.message).toBe('Please give me a little water.')
    } finally {
      setLocale('ja')
    }
  })

  it('読み上げる・定型文に登録 も、パターン作文の文を使う', () => {
    let state = startPattern()
    state = press(state, 'テレビ')
    state = press(state, '止めて・消して')
    state = press(state, '飛ばす')
    const read = runMenuAction(state, item(SENTENCE_SCREEN, '読み上げる', state))
    expect(read.effects).toEqual([{ type: 'readAloud', text: 'テレビを消してください。' }])
    const register = runMenuAction(state, {
      id: 'register-my-phrases',
      label: '私の言葉',
      action: { type: 'sentenceRegister', screen: MY_PHRASES_SCREEN },
    })
    expect(register.effects[0]).toEqual({
      type: 'registerSentence',
      screen: MY_PHRASES_SCREEN,
      text: 'テレビを消してください。',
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
      'BBS に書く',
      '読み上げる',
    ])
    expect(labels(buildSentenceMenu({ sentenceFromPattern: true }))).toEqual([
      '戻る',
      '緊急',
      '伝える',
      '定型文に登録',
      'BBS に書く',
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
