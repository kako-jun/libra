// 文字盤で作った文の、定型文への登録(Issue #239 段 3。設計 §4.2.1)
import { describe, expect, it } from 'vitest'
import type { MasumelDoc, PanelDef } from 'masumel'
import { MY_PHRASES_SCREEN, checkPanels, findScreen, standardTree } from '../panelTree'
import { PHRASE_LABEL_MAX, PHRASE_TEXT_MAX } from '../phrases'
import {
  REGISTER_TARGET_MAX,
  describeRefusal,
  phraseLabelFor,
  registerSentence,
  registerTargets,
  type RegisterRefusal,
} from '../sentenceRegister'

/** 標準ツリー(日本語)の、その画面のパネルを入れ替えた木 */
function withPanels(screenId: string, panels: PanelDef[], tree = standardTree('ja')): MasumelDoc {
  return {
    ...tree,
    screens: tree.screens.map((s) => (s.id === screenId ? { ...s, panels } : s)),
  }
}

/** その画面の最後の定型文を 1 つ外して、空きを 1 つ作る(下の画面へ進むパネルは残し、木を切らない) */
function shrink(tree: MasumelDoc, id: string): MasumelDoc {
  const screen = findScreen(tree, id)
  if (!screen) throw new Error(id)
  const at = screen.panels.map((p) => p.type).lastIndexOf('phrase')
  const panels =
    at >= 0
      ? screen.panels.filter((_, i) => i !== at)
      : // 定型文の無い画面(ホームなど)は、最後の下の画面へ進むパネルを外す
        screen.panels.slice(0, -1)
  return withPanels(id, panels, tree)
}

const phrase = (id: string, text = `${id}です。`): PanelDef => ({
  type: 'phrase',
  id,
  label: id,
  text,
})

describe('置き場所の候補(registerTargets)', () => {
  it('標準ツリーでは、空きがあるのは 私の言葉 だけ', () => {
    expect(registerTargets(standardTree('ja'))).toEqual([
      { screen: MY_PHRASES_SCREEN, label: '私の言葉' },
    ])
    expect(registerTargets(standardTree('en'))).toEqual([
      { screen: MY_PHRASES_SCREEN, label: 'My words' },
    ])
  })

  it('私の言葉 が 6 つ埋まると、候補から外れる', () => {
    const full = withPanels(
      MY_PHRASES_SCREEN,
      ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => phrase(id)),
    )
    expect(registerTargets(full)).toEqual([])
  })

  it('空きマス(empty)があれば、6 つ並んでいても候補になる', () => {
    const withEmpty = withPanels(MY_PHRASES_SCREEN, [
      ...['a', 'b', 'c', 'd', 'e'].map((id) => phrase(id)),
      { type: 'empty' },
    ])
    expect(registerTargets(withEmpty).map((t) => t.screen)).toEqual([MY_PHRASES_SCREEN])
  })

  it('私の言葉 を先頭に、ホームから近い順。同じ題の画面はホームからの道順で見分ける', () => {
    let tree = standardTree('ja')
    for (const id of ['requestsMore2', 'discomfortMore', 'reply']) tree = shrink(tree, id)
    const targets = registerTargets(tree)
    expect(targets.map((t) => t.screen)).toEqual([
      MY_PHRASES_SCREEN,
      'reply',
      'discomfortMore',
      'requestsMore2',
    ])
    expect(targets.map((t) => t.label)).toEqual([
      '私の言葉',
      '返事',
      '不快 › 不快・その他 › その他',
      '要望 › その他 › その他',
    ])
  })

  it('ホーム・ホームの「その他」・痛い場所の画面は、空きがあっても並べない', () => {
    let tree = standardTree('ja')
    // ホームは最後の「その他」を外すと 私の言葉 にたどり着けなくなるので、要望 を外して空きを作る
    const home = findScreen(tree, 'home')
    if (!home) throw new Error('home')
    tree = withPanels(
      'home',
      home.panels.filter((p) => !(p.type === 'screen' && p.to === 'requests')),
      tree,
    )
    // ホームの「その他」は、私の言葉 を残して 気持ち を外す
    const other = findScreen(tree, 'homeOther')
    if (!other) throw new Error('homeOther')
    tree = withPanels(
      'homeOther',
      other.panels.filter((p) => !(p.type === 'screen' && p.to === 'feelingsMain')),
      tree,
    )
    tree = shrink(tree, 'painHead')
    expect(registerTargets(tree).map((t) => t.screen)).toEqual([MY_PHRASES_SCREEN])
  })

  it(`候補は ${REGISTER_TARGET_MAX} つまで(置き場所を選ぶ画面は 戻る・緊急 と合わせて 8 マス)`, () => {
    let tree = standardTree('ja')
    for (const id of [
      'reply',
      'replyMore',
      'replyMore2',
      'discomfort',
      'discomfortOther',
      'discomfortMore',
      'requests',
    ])
      tree = shrink(tree, id)
    const targets = registerTargets(tree)
    expect(targets).toHaveLength(REGISTER_TARGET_MAX)
    expect(targets[0].screen).toBe(MY_PHRASES_SCREEN)
  })
})

describe('文から名前を作る(phraseLabelFor)', () => {
  it(`${PHRASE_LABEL_MAX} 字までは文のまま、超えたら先頭を残して「…」で切る`, () => {
    expect(phraseLabelFor('みずをください')).toBe('みずをください')
    const long = 'あいうえおかきくけこさしすせそたちつてとな'
    expect(Array.from(long)).toHaveLength(PHRASE_LABEL_MAX + 1)
    const label = phraseLabelFor(long)
    expect(Array.from(label)).toHaveLength(PHRASE_LABEL_MAX)
    expect(label.endsWith('…')).toBe(true)
    expect(label.startsWith('あいうえお')).toBe(true)
  })
})

describe('登録(registerSentence)', () => {
  it('私の言葉 に、赤フラグの無い定型文として足す。文は前後の空白を除く。パターン作文の入口の前に入る。もとの木は変えない', () => {
    const tree = standardTree('ja')
    const before = JSON.stringify(tree)
    const result = registerSentence(tree, MY_PHRASES_SCREEN, ' みずをください ')
    if (!result.ok) throw new Error(result.reason)
    expect(result.panel).toEqual({
      type: 'phrase',
      id: 'custom-1',
      label: 'みずをください',
      text: 'みずをください',
    })
    // 私の言葉 の最後はパターン作文の入口(#239 段 4)と掲示板の入口(#239 段 7)。登録した定型文はその前に入る
    expect(findScreen(result.doc, MY_PHRASES_SCREEN)?.panels).toEqual([
      result.panel,
      { type: 'pattern', label: '文を作る' },
      { type: 'bbs', label: '掲示板', boards: [{ id: 'github-9731ab06', name: '雑談' }] },
    ])
    expect(checkPanels(result.doc).doc).not.toBeNull()
    expect(JSON.stringify(tree)).toBe(before)
  })

  it('2 つ目は 1 つ目の後ろに、重ならない id で足す', () => {
    const first = registerSentence(standardTree('ja'), MY_PHRASES_SCREEN, 'みず')
    if (!first.ok) throw new Error(first.reason)
    const second = registerSentence(first.doc, MY_PHRASES_SCREEN, 'おちゃ')
    if (!second.ok) throw new Error(second.reason)
    expect(findScreen(second.doc, MY_PHRASES_SCREEN)?.panels.map((p) => 'id' in p && p.id)).toEqual(
      ['custom-1', 'custom-2', false, false],
    )
  })

  it('私の言葉 に置ける定型文は 4 つまで(最後の 2 マスはパターン作文の入口(#239 段 4)と掲示板の入口(#239 段 7))', () => {
    let tree = standardTree('ja')
    for (const word of ['いち', 'に', 'さん', 'よん']) {
      const result = registerSentence(tree, MY_PHRASES_SCREEN, word)
      if (!result.ok) throw new Error(result.reason)
      tree = result.doc
    }
    const panels = findScreen(tree, MY_PHRASES_SCREEN)?.panels ?? []
    expect(panels.map((p) => p.type)).toEqual([
      'phrase',
      'phrase',
      'phrase',
      'phrase',
      'pattern',
      'bbs',
    ])
    expect(registerSentence(tree, MY_PHRASES_SCREEN, 'ご')).toEqual({
      ok: false,
      reason: 'noRoom',
    })
  })

  it('空きマス(empty)があれば、その場所に置く', () => {
    const tree = withPanels(MY_PHRASES_SCREEN, [phrase('a'), { type: 'empty' }, phrase('b')])
    const result = registerSentence(tree, MY_PHRASES_SCREEN, 'みず')
    if (!result.ok) throw new Error(result.reason)
    expect(findScreen(result.doc, MY_PHRASES_SCREEN)?.panels.map((p) => p.type)).toEqual([
      'phrase',
      'phrase',
      'phrase',
    ])
    expect(findScreen(result.doc, MY_PHRASES_SCREEN)?.panels[1]).toEqual(result.panel)
  })

  it('最後のパネルが下の画面へ進むパネル(その他)なら、その前に置く', () => {
    const tree = standardTree('ja')
    const reply = findScreen(tree, 'reply')
    if (!reply) throw new Error('reply')
    // 返事は 続けて・やめて・変えて・…・その他。最後の その他 の前の定型文を 1 つ外して空きを作る
    const shrunk = withPanels('reply', [...reply.panels.slice(0, 4), reply.panels[5]], tree)
    const result = registerSentence(shrunk, 'reply', 'みず')
    if (!result.ok) throw new Error(result.reason)
    const panels = findScreen(result.doc, 'reply')?.panels ?? []
    expect(panels).toHaveLength(6)
    expect(panels[4]).toEqual(result.panel)
    expect(panels[5].type).toBe('screen')
  })

  it.each([
    ['文字盤の入口', { type: 'keyboard', label: '文字盤' }],
    ['パターン作文の入口', { type: 'pattern', label: '文を作る' }],
    ['builtin', { type: 'builtin', name: 'letters', label: '文字' }],
  ] as [string, PanelDef][])(
    '最後に その他 と %s が続くなら、そのまとまりの前に置く(定型文の後に自由な文)',
    (_name, tail) => {
      const tree = standardTree('ja')
      const reply = findScreen(tree, 'reply')
      if (!reply) throw new Error('reply')
      // 返事の 続けて・やめて・変えて・その他 の後ろに、文字盤の入口か builtin を足す
      const shaped = withPanels('reply', [...reply.panels.slice(0, 3), reply.panels[5], tail], tree)
      const result = registerSentence(shaped, 'reply', 'みず')
      if (!result.ok) throw new Error(result.reason)
      const panels = findScreen(result.doc, 'reply')?.panels ?? []
      expect(panels.map((p) => p.type)).toEqual([
        'phrase',
        'phrase',
        'phrase',
        'phrase',
        'screen',
        tail.type,
      ])
      expect(panels[3]).toEqual(result.panel)
    },
  )

  const refusals: [string, MasumelDoc, string, string, RegisterRefusal][] = [
    ['空の文', standardTree('ja'), MY_PHRASES_SCREEN, '  ', 'empty'],
    [
      `${PHRASE_TEXT_MAX} 字を超える文`,
      standardTree('ja'),
      MY_PHRASES_SCREEN,
      'あ'.repeat(PHRASE_TEXT_MAX + 1),
      'tooLong',
    ],
    [
      '同じ文がもうある',
      withPanels(MY_PHRASES_SCREEN, [phrase('a', 'みず')]),
      MY_PHRASES_SCREEN,
      'みず',
      'duplicate',
    ],
    [
      '空きが無い',
      withPanels(
        MY_PHRASES_SCREEN,
        ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => phrase(id)),
      ),
      MY_PHRASES_SCREEN,
      'みず',
      'noRoom',
    ],
    ['無い画面', standardTree('ja'), 'nowhere', 'みず', 'noRoom'],
    ['ホーム', standardTree('ja'), 'home', 'みず', 'noRoom'],
    ['「はい」', standardTree('ja'), MY_PHRASES_SCREEN, 'はい', 'reservedLabel'],
    ['「いいえ」', standardTree('ja'), MY_PHRASES_SCREEN, 'いいえ', 'reservedLabel'],
    ['「緊急」を含む', standardTree('ja'), MY_PHRASES_SCREEN, 'きんきゅう', 'emergencyLabel'],
    [
      '緊急の表示と同じ文',
      standardTree('ja'),
      MY_PHRASES_SCREEN,
      '緊急です来てください',
      'emergencyLabel',
    ],
    [
      `名前(先頭 ${PHRASE_LABEL_MAX} 字)より後ろに「緊急」がある`,
      standardTree('ja'),
      MY_PHRASES_SCREEN,
      `${'あ'.repeat(PHRASE_LABEL_MAX)}緊急です`,
      'emergencyLabel',
    ],
  ]
  it.each(refusals)('%s は登録しない', (_name, tree, screen, text, reason) => {
    const result = registerSentence(tree, screen, text)
    expect(result).toEqual({ ok: false, reason })
  })

  it('英語のパネル定義では、英語の予約語(Yes など)を登録しない', () => {
    expect(registerSentence(standardTree('en'), MY_PHRASES_SCREEN, 'YES')).toEqual({
      ok: false,
      reason: 'reservedLabel',
    })
    // 日本語の予約語は英語のパネル定義では弾かない(パネル定義の言語の規則だけが効く)
    expect(registerSentence(standardTree('en'), MY_PHRASES_SCREEN, 'はい').ok).toBe(true)
  })
})

describe('登録しなかった理由の文(describeRefusal)', () => {
  it.each<RegisterRefusal>([
    'empty',
    'tooLong',
    'duplicate',
    'noRoom',
    'reservedLabel',
    'emergencyLabel',
    'emergencyText',
    'invalid',
  ])('%s は空でない文になる', (reason) => {
    const text = describeRefusal(reason, '私の言葉')
    expect(text).not.toBe('')
    expect(text.endsWith('。')).toBe(true)
  })

  it('画面の名前と字数の上限を入れる', () => {
    expect(describeRefusal('duplicate', '私の言葉')).toContain('私の言葉')
    expect(describeRefusal('noRoom', '私の言葉')).toContain('私の言葉')
    expect(describeRefusal('tooLong', '私の言葉')).toContain(String(PHRASE_TEXT_MAX))
  })
})
