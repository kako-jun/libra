// masumel/1 のパネル定義の検査(仕様 10 章)と、YAML への書き出し(Issue #239 段 2)。
// lib/masumel.ts は libra の画面や文言に依らない。ここでも libra の標準ツリーを使わずに、小さな定義で確かめる。
import { describe, expect, it } from 'vitest'
import {
  LIBRA_BUILTIN_NAMES,
  PANEL_KEY_ORDER,
  checkMasumel,
  serializeMasumel,
  yamlScalar,
  type MasumelCheckOptions,
  type MasumelIssueCode,
} from '../masumel'

const OPTIONS: MasumelCheckOptions = {
  app: 'libra',
  locales: ['ja', 'en'],
  standardBases: ['libra-standard/1'],
  isKnownIcon: (name) => ['more', 'part-chest'].includes(name),
  insertedCells: (id) => (id === 'homeOther' ? 1 : 0),
}

/** 正しい小さなパネル定義(ホーム → 要望 → その他) */
function valid(): Record<string, unknown> {
  return {
    format: 'masumel/1',
    app: 'libra',
    base: 'libra-standard/1',
    locale: 'ja',
    screens: [
      {
        id: 'home',
        title: 'ホーム',
        panels: [{ type: 'screen', to: 'requests', label: '要望' }],
      },
      {
        id: 'requests',
        title: '要望',
        panels: [
          {
            type: 'phrase',
            id: 'come-here',
            label: '来てほしい',
            text: '来てほしいです。',
            urgent: true,
          },
          { type: 'screen', to: 'requestsMore', label: 'その他', icon: 'more' },
        ],
      },
      {
        id: 'requestsMore',
        title: 'その他',
        panels: [{ type: 'phrase', id: 'quiet', label: '静かに', text: '静かにしてほしいです。' }],
      },
    ],
  }
}

type Screens = { id: string; title: string; panels: Record<string, unknown>[] }[]
const screensOf = (doc: Record<string, unknown>) => doc.screens as Screens

const codes = (issues: { code: MasumelIssueCode }[]) => issues.map((i) => i.code)

describe('checkMasumel: 正しいパネル定義', () => {
  it('エラーも警告も無く、読み込んだ定義を返す', () => {
    const result = checkMasumel(valid(), OPTIONS)
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([])
    expect(result.doc?.screens.map((s) => s.id)).toEqual(['home', 'requests', 'requestsMore'])
    expect(result.doc?.screens[1].panels[0]).toEqual({
      type: 'phrase',
      id: 'come-here',
      label: '来てほしい',
      text: '来てほしいです。',
      urgent: true,
    })
  })

  it('meta(title・author)は書いてよい', () => {
    const doc = { ...valid(), meta: { title: '病室用', author: '家族' } }
    const result = checkMasumel(doc, OPTIONS)
    expect(result.errors).toEqual([])
    expect(result.doc?.meta).toEqual({ title: '病室用', author: '家族' })
  })

  it('empty と keyboard と builtin(letters)は書いてよい', () => {
    const doc = valid()
    screensOf(doc)[2].panels.push(
      { type: 'empty' },
      { type: 'keyboard', label: '文字盤' },
      { type: 'builtin', name: 'letters', label: '文字盤' },
    )
    expect(checkMasumel(doc, OPTIONS).errors).toEqual([])
  })
})

describe('checkMasumel: エラー(ファイル全体を読み込まない)', () => {
  const cases: [string, (doc: Record<string, unknown>) => unknown, MasumelIssueCode][] = [
    ['オブジェクトでない', () => ['format'], 'notObject'],
    ['形式が違う', (d) => ({ ...d, format: 'panel-grid/1' }), 'format'],
    ['format が無い', ({ format: _f, ...d }) => d, 'missingKey'],
    ['知らないアプリ', (d) => ({ ...d, app: 'other' }), 'app'],
    ['知らないトップのキー', (d) => ({ ...d, version: 1 }), 'unknownKey'],
    ['base の形が違う', (d) => ({ ...d, base: 'libra/1' }), 'base'],
    ['base のアプリ名が違う', (d) => ({ ...d, base: 'esuna-standard/1' }), 'base'],
    ['アプリが持たない言語', (d) => ({ ...d, locale: 'fr' }), 'locale'],
    ['言語の形が違う', (d) => ({ ...d, locale: 'JA' }), 'locale'],
    ['画面が空', (d) => ({ ...d, screens: [] }), 'screensEmpty'],
    ['screens が並びでない', (d) => ({ ...d, screens: {} }), 'notArray'],
    ['meta が「キー: 値」でない', (d) => ({ ...d, meta: 'x' }), 'notObjectValue'],
    ['meta に知らないキー', (d) => ({ ...d, meta: { date: 'x' } }), 'unknownKey'],
  ]
  for (const [name, make, code] of cases) {
    it(name, () => {
      const result = checkMasumel(make(valid()), OPTIONS)
      expect(result.doc).toBeNull()
      expect(codes(result.errors)).toContain(code)
    })
  }

  it('別のアプリ(esuna)のファイルは、そこで止めて 1 つだけ返す', () => {
    const result = checkMasumel({ ...valid(), app: 'esuna', base: 'esuna-standard/1' }, OPTIONS)
    expect(result.doc).toBeNull()
    expect(result.errors).toEqual([
      { code: 'appMismatch', detail: { value: 'esuna', app: 'libra' } },
    ])
  })

  const panelCases: [string, Record<string, unknown>, MasumelIssueCode, string?][] = [
    ['種類の綴りが違う', { type: 'phrse', id: 'a', label: 'a', text: 'a' }, 'panelType'],
    ['種類が無い', { id: 'a', label: 'a', text: 'a' }, 'missingKey', 'type'],
    ['phrase に text が無い', { type: 'phrase', id: 'a', label: 'a' }, 'missingKey', 'text'],
    ['ラベルが空', { type: 'phrase', id: 'a', label: '', text: 'a' }, 'notText', 'label'],
    ['文が文字でない', { type: 'phrase', id: 'a', label: 'a', text: 3 }, 'notText', 'text'],
    ['id の形が違う', { type: 'phrase', id: '-a', label: 'a', text: 'a' }, 'idPattern', 'id'],
    [
      'urgent が false',
      { type: 'phrase', id: 'a', label: 'a', text: 'a', urgent: false },
      'notTrue',
      'urgent',
    ],
    [
      'ask が知らない段',
      { type: 'phrase', id: 'a', label: 'a', text: 'a', ask: 'pain' },
      'askValue',
    ],
    [
      '絵の名前の形が違う',
      { type: 'phrase', id: 'a', label: 'a', text: 'a', icon: 'Big' },
      'iconPattern',
    ],
    [
      'libra に pos は書けない',
      { type: 'phrase', id: 'a', label: 'a', text: 'a', pos: 2 },
      'unknownKey',
      'pos',
    ],
    ['種類に無いキー', { type: 'keyboard', label: 'a', to: 'home' }, 'unknownKey', 'to'],
    ['builtin の名前が無い名前', { type: 'builtin', name: 'radio', label: 'a' }, 'builtinName'],
    ['screen の to の形が違う', { type: 'screen', to: 'a b', label: 'a' }, 'idPattern', 'to'],
  ]
  for (const [name, panel, code, key] of panelCases) {
    it(`パネル: ${name}`, () => {
      const doc = valid()
      screensOf(doc)[2].panels.push(panel)
      const result = checkMasumel(doc, OPTIONS)
      expect(result.doc).toBeNull()
      const found = result.errors.find((e) => e.code === code)
      expect(found, JSON.stringify(result.errors)).toBeDefined()
      // 場所は「何番目の画面の、何番目のパネル」
      expect(found?.screen).toEqual({ index: 3, id: 'requestsMore', title: 'その他' })
      expect(found?.panel).toBe(2)
      if (key) expect(found?.detail?.key).toBe(key)
    })
  }

  it('画面: libra に kind は書けない・title が無い・id の形が違う', () => {
    const doc = valid()
    screensOf(doc)[2] = { ...screensOf(doc)[2], kind: 'M' } as Screens[number]
    expect(codes(checkMasumel(doc, OPTIONS).errors)).toContain('unknownKey')
    const noTitle = valid()
    delete (screensOf(noTitle)[2] as Partial<Screens[number]>).title
    expect(checkMasumel(noTitle, OPTIONS).errors[0]).toMatchObject({
      code: 'missingKey',
      detail: { key: 'title' },
    })
    const badId = valid()
    screensOf(badId)[2].id = 'その他'
    expect(codes(checkMasumel(badId, OPTIONS).errors)).toContain('idPattern')
  })

  it('木: 画面の id が重なる・行き先が無い・ホームを指す・同じ画面を 2 つのパネルが指す', () => {
    const dup = valid()
    screensOf(dup).push({ id: 'requests', title: '要望 2', panels: [] })
    expect(codes(checkMasumel(dup, OPTIONS).errors)).toContain('duplicateScreen')

    const missing = valid()
    screensOf(missing)[2].panels.push({ type: 'screen', to: 'nowhere', label: '行き先' })
    expect(checkMasumel(missing, OPTIONS).errors).toContainEqual({
      code: 'targetMissing',
      screen: { index: 3, id: 'requestsMore', title: 'その他' },
      panel: 2,
      detail: { to: 'nowhere' },
    })

    const root = valid()
    screensOf(root)[2].panels.push({ type: 'screen', to: 'home', label: 'ホーム' })
    expect(codes(checkMasumel(root, OPTIONS).errors)).toContain('rootTargeted')

    const twice = valid()
    screensOf(twice)[2].panels.push({ type: 'screen', to: 'requests', label: '要望' })
    expect(codes(checkMasumel(twice, OPTIONS).errors)).toContain('multipleParents')
  })

  it('アプリが中身を作る画面の名前(緊急の詳細・緊急を解除など)は、画面の id にも行き先にも使えない', () => {
    for (const name of LIBRA_BUILTIN_NAMES) {
      // 画面の id にした画面へ進むパネルがあっても、緊急の手順を通らずにその画面へは進めない
      const doc = valid()
      screensOf(doc)[2].panels.push({ type: 'screen', to: name, label: '行き先' })
      screensOf(doc).push({ id: name, title: '偽の画面', panels: [] })
      const result = checkMasumel(doc, OPTIONS)
      expect(result.doc, name).toBeNull()
      expect(result.errors, name).toEqual([
        {
          code: 'appScreenId',
          screen: { index: 4, id: name, title: '偽の画面' },
          detail: { id: name },
        },
        {
          code: 'appScreenTarget',
          screen: { index: 3, id: 'requestsMore', title: 'その他' },
          panel: 2,
          detail: { to: name },
        },
      ])
      // 画面が無くても、行き先にすれば同じエラー(行き先が無いエラーにはしない)
      const target = valid()
      screensOf(target)[2].panels.push({ type: 'screen', to: name, label: '行き先' })
      expect(codes(checkMasumel(target, OPTIONS).errors), name).toEqual(['appScreenTarget'])
    }
  })

  it('木: ホーム(home)が無い', () => {
    const doc = valid()
    screensOf(doc)[0].id = 'top'
    expect(codes(checkMasumel(doc, OPTIONS).errors)).toContain('noRoot')
  })

  it('同じ画面で定型文の id が重なるのはエラー、別の画面なら重なってよい', () => {
    const same = valid()
    screensOf(same)[2].panels.push({ type: 'phrase', id: 'quiet', label: 'b', text: 'b' })
    expect(codes(checkMasumel(same, OPTIONS).errors)).toEqual(['duplicatePhraseId'])
    const other = valid()
    screensOf(other)[2].panels.push({ type: 'phrase', id: 'come-here', label: 'b', text: 'b' })
    expect(checkMasumel(other, OPTIONS).errors).toEqual([])
  })

  it('8 マスの上限: ホームはパネル 4 つまで、ほかは 6 つまで', () => {
    const home = valid()
    const homePanels = screensOf(home)[0].panels
    for (let i = 0; i < 3; i += 1) homePanels.push({ type: 'empty' })
    expect(checkMasumel(home, OPTIONS).errors).toEqual([])
    homePanels.push({ type: 'empty' })
    expect(checkMasumel(home, OPTIONS).errors).toEqual([
      {
        code: 'tooManyPanels',
        screen: { index: 1, id: 'home', title: 'ホーム' },
        detail: { count: 5, max: 4, fixed: 4 },
      },
    ])
    const sub = valid()
    const subPanels = screensOf(sub)[2].panels
    for (let i = 0; i < 5; i += 1) subPanels.push({ type: 'empty' })
    expect(checkMasumel(sub, OPTIONS).errors).toEqual([])
    subPanels.push({ type: 'empty' })
    expect(codes(checkMasumel(sub, OPTIONS).errors)).toEqual(['tooManyPanels'])
  })

  it('アプリが差し込む項目も 8 マスに数える(ホームの「その他」は 5 つまで)', () => {
    const doc = valid()
    screensOf(doc)[2].panels.push({ type: 'screen', to: 'homeOther', label: 'その他' })
    screensOf(doc).push({
      id: 'homeOther',
      title: 'その他',
      panels: Array.from({ length: 5 }, () => ({ type: 'empty' })),
    })
    expect(checkMasumel(doc, OPTIONS).errors).toEqual([])
    screensOf(doc)[3].panels.push({ type: 'empty' })
    expect(checkMasumel(doc, OPTIONS).errors).toEqual([
      {
        code: 'tooManyCells',
        screen: { index: 4, id: 'homeOther', title: 'その他' },
        detail: { count: 6, max: 5, inserted: 1 },
      },
    ])
  })

  it('エラーは最初の 1 つで止めず、全部集める', () => {
    const doc = valid()
    screensOf(doc)[1].panels.push({ type: 'phrse' }, { type: 'screen', to: 'x', label: '' })
    screensOf(doc)[2].panels.push({ type: 'phrase', id: 'a', label: 'a' })
    const result = checkMasumel(doc, OPTIONS)
    expect(result.errors.length).toBeGreaterThanOrEqual(3)
  })
})

describe('checkMasumel: 警告(読み込む)', () => {
  it('ホームからたどり着けない画面', () => {
    const doc = valid()
    screensOf(doc).push({ id: 'lonely', title: 'ひとり', panels: [] })
    const result = checkMasumel(doc, OPTIONS)
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([
      { code: 'unreachable', screen: { index: 4, id: 'lonely', title: 'ひとり' } },
    ])
    expect(result.doc).not.toBeNull()
  })

  it('予約名(固定マスの役割)の builtin・知らない絵・知らない標準ツリー', () => {
    const doc = { ...valid(), base: 'libra-standard/9' }
    screensOf(doc)[2].panels.push(
      { type: 'builtin', name: 'emergency', label: '緊急' },
      { type: 'phrase', id: 'b', label: 'b', text: 'b', icon: 'unknown-picture' },
    )
    const result = checkMasumel(doc, OPTIONS)
    expect(result.errors).toEqual([])
    expect(codes(result.warnings).sort()).toEqual(['baseUnknown', 'iconUnknown', 'reservedBuiltin'])
  })
})

describe('serializeMasumel', () => {
  it('パネルのキーは決まった順で書く', () => {
    const yaml = serializeMasumel({
      format: 'masumel/1',
      app: 'libra',
      base: 'libra-standard/1',
      locale: 'ja',
      screens: [
        {
          id: 'painLocation',
          title: '痛い場所',
          panels: [
            {
              icon: 'part-chest',
              urgent: true,
              ask: 'painIntensity',
              text: '胸が痛いです。',
              label: '胸',
              id: 'chest',
              type: 'phrase',
            },
            { icon: 'more', label: 'その他', to: 'discomfortOther', type: 'screen' },
            { label: '文字盤', type: 'keyboard' },
            { label: 'モールス', name: 'morse', type: 'builtin' },
            { type: 'empty' },
          ],
        },
        { id: 'home', title: 'ホーム', panels: [] },
      ],
    })
    expect(yaml).toBe(
      [
        'format: masumel/1',
        'app: libra',
        'base: libra-standard/1',
        'locale: ja',
        'screens:',
        '  - id: painLocation',
        '    title: 痛い場所',
        '    panels:',
        '      - { type: phrase, id: chest, label: 胸, text: 胸が痛いです。, ask: painIntensity, urgent: true, icon: part-chest }',
        '      - { type: screen, to: discomfortOther, label: その他, icon: more }',
        '      - { type: keyboard, label: 文字盤 }',
        '      - { type: builtin, name: morse, label: モールス }',
        '      - { type: empty }',
        '  - id: home',
        '    title: ホーム',
        '    panels: []',
        '',
      ].join('\n'),
    )
    expect([...PANEL_KEY_ORDER]).toEqual([
      'type',
      'id',
      'to',
      'name',
      'label',
      'text',
      'ask',
      'urgent',
      'icon',
    ])
  })

  it('meta を書くときは locale の次に置く', () => {
    const yaml = serializeMasumel({
      format: 'masumel/1',
      app: 'libra',
      base: 'libra-standard/1',
      locale: 'ja',
      meta: { title: '病室用', author: '家族' },
      screens: [{ id: 'home', title: 'ホーム', panels: [] }],
    })
    expect(yaml.split('\n').slice(3, 7)).toEqual([
      'locale: ja',
      'meta:',
      '  title: 病室用',
      '  author: 家族',
    ])
  })

  it('書き出したものを検査すると、もとと同じ定義になる', () => {
    const result = checkMasumel(valid(), OPTIONS)
    expect(result.doc).not.toBeNull()
    expect(serializeMasumel(result.doc!)).toContain('  - id: requests\n    title: 要望\n')
  })
})

describe('yamlScalar: 必要なときだけダブルクォートする', () => {
  it('ふつうの文字列はそのまま', () => {
    expect(yamlScalar('返事')).toBe('返事')
    expect(yamlScalar('来てほしいです。', 'flow')).toBe('来てほしいです。')
    expect(yamlScalar("Can't breathe")).toBe("Can't breathe")
    expect(yamlScalar('What time is it?')).toBe('What time is it?')
    expect(yamlScalar('masumel/1')).toBe('masumel/1')
    expect(yamlScalar('part-chest', 'flow')).toBe('part-chest')
    expect(yamlScalar('痛い？', 'flow')).toBe('痛い？')
  })

  it('フローの中では、YAML の記号になりうる文字がどこかにあれば囲む', () => {
    expect(yamlScalar('What time is it?', 'flow')).toBe('"What time is it?"')
    expect(yamlScalar("Can't breathe", 'flow')).toBe(`"Can't breathe"`)
    for (const ch of ['?', ':', '#', '&', '*', '!', '|', '>', "'", '%', '@', '`'])
      expect(yamlScalar(`a${ch}b`, 'flow'), ch).toBe(`"a${ch}b"`)
    expect(yamlScalar('say "hi"', 'flow')).toBe('"say \\"hi\\""')
    // 先頭の - は囲み、途中の - は囲まない
    expect(yamlScalar('-x', 'flow')).toBe('"-x"')
    expect(yamlScalar('a-b', 'flow')).toBe('a-b')
  })

  it('ブロックでは、途中の記号(: と # 以外)は囲まない', () => {
    for (const ch of ['?', '&', '*', '!', '|', '>', "'", '"', '%', '@', '`', ',', '[', '{'])
      expect(yamlScalar(`a${ch}b`), ch).toBe(`a${ch}b`)
    expect(yamlScalar('a:b')).toBe('"a:b"')
    expect(yamlScalar('a#b')).toBe('"a#b"')
    expect(yamlScalar('?x')).toBe('"?x"')
  })

  it('? で終わる値のあとに別のキーが続いても、フローの区切りが崩れない', () => {
    const yaml = serializeMasumel({
      format: 'masumel/1',
      app: 'libra',
      base: 'libra-standard/1',
      locale: 'en',
      screens: [
        {
          id: 'questionsMain',
          title: 'Questions',
          panels: [
            {
              type: 'phrase',
              id: 'what-time',
              label: 'What time is it',
              text: 'What time is it?',
              icon: 'clock',
            },
          ],
        },
      ],
    })
    expect(yaml.split('\n')).toContain(
      '      - { type: phrase, id: what-time, label: What time is it, text: "What time is it?", icon: clock }',
    )
  })

  it('フローの区切り文字は、フローの中でだけ囲む', () => {
    expect(yamlScalar('Shoulders, back and waist', 'flow')).toBe('"Shoulders, back and waist"')
    expect(yamlScalar('Shoulders, back and waist')).toBe('Shoulders, back and waist')
    expect(yamlScalar('a{b}', 'flow')).toBe('"a{b}"')
    expect(yamlScalar('a[b]', 'flow')).toBe('"a[b]"')
  })

  it('文字列以外に読まれうる値・記号で始まる値・コロンとシャープを含む値は囲む', () => {
    for (const word of ['yes', 'No', 'true', 'False', 'null', '~', 'off', 'Y', '=', '<<'])
      expect(yamlScalar(word)).toBe(`"${word}"`)
    // 値キー(=)・マージキー(<<)はフローの中でも囲み、それを含むだけの値は囲まない
    expect(yamlScalar('=', 'flow')).toBe('"="')
    expect(yamlScalar('<<', 'flow')).toBe('"<<"')
    expect(yamlScalar('a=b')).toBe('a=b')
    expect(yamlScalar('<<a')).toBe('<<a')
    expect(yamlScalar('1字消す')).toBe('"1字消す"')
    expect(yamlScalar('.5')).toBe('".5"')
    expect(yamlScalar('.inf')).toBe('".inf"')
    expect(yamlScalar('')).toBe('""')
    expect(yamlScalar(' x')).toBe('" x"')
    expect(yamlScalar('x ')).toBe('"x "')
    expect(yamlScalar('- x')).toBe('"- x"')
    expect(yamlScalar("'x")).toBe(`"'x"`)
    expect(yamlScalar('*x')).toBe('"*x"')
    expect(yamlScalar('a: b')).toBe('"a: b"')
    expect(yamlScalar('a #b')).toBe('"a #b"')
  })

  it('囲むときは引用符・バックスラッシュ・制御文字をエスケープする', () => {
    expect(yamlScalar('x: "y" \\ z')).toBe('"x: \\"y\\" \\\\ z"')
    expect(yamlScalar('a\nb')).toBe('"a\\nb"')
    expect(yamlScalar('a\tb')).toBe('"a\\tb"')
    expect(yamlScalar('a\rb')).toBe('"a\\rb"')
    expect(yamlScalar('a\u0001b')).toBe('"a\\u0001b"')
    expect(yamlScalar('a\u2028b')).toBe('"a\\u2028b"')
  })
})
