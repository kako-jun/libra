// Issue #239 段1: 画面とパネルの標準ツリー(docs/panel-grid/libra-standard.{ja,en}.yaml)が、
// 今のコード(buildMenu・既定のフレーズ・画面の題)から組み立てた出力と完全に一致することを縛る。
// 環境変数 UPDATE_PANEL_GRID=1 のときは、出力をファイルへ書き出して通す(初回生成と更新用)。
// frontend で `UPDATE_PANEL_GRID=1 npx vitest run src/lib/__tests__/panelGridStandard.test.ts` を実行する。
// 書き出し先はこのファイルの場所から決める(実行したディレクトリに依らず、リポジトリの外へは書かない)。
import { beforeAll, describe, expect, it } from 'vitest'
import { LOCALES, currentLocale, setLocale, translateIn, type Locale } from '../i18n'
import { buildMenu, type ScreenId } from '../menus'
import { DEFAULT_PHRASES } from '../phrases'
import {
  APP_BUILT_SCREENS,
  PANEL_KEY_ORDER,
  STANDARD_TREE_SCREEN_IDS,
  buildStandardTree,
  exportStandardTree,
  serializePanelGrid,
  withLocale,
  yamlScalar,
} from '../panelGridStandard'

type Fs = {
  existsSync: (path: string) => boolean
  readFileSync: (path: string, enc: string) => string
  writeFileSync: (path: string, data: string, enc: string) => void
  mkdirSync: (path: string, options: { recursive: boolean }) => void
}
type Proc = { env: Record<string, string | undefined> }
type Url = { fileURLToPath: (url: string) => string }
type PathMod = { dirname: (p: string) => string; resolve: (...p: string[]) => string }

let fs: Fs
let docsDir = ''
let update = false

beforeAll(async () => {
  // @ts-expect-error node:fs の型定義は無い(実行時には存在する)
  fs = (await import('node:fs')) as Fs
  // @ts-expect-error node:url の型定義は無い(実行時には存在する)
  const url = (await import('node:url')) as Url
  // @ts-expect-error node:path の型定義は無い(実行時には存在する)
  const path = (await import('node:path')) as PathMod
  const proc = (globalThis as unknown as { process: Proc }).process
  // このファイル(frontend/src/lib/__tests__/)から、リポジトリ直下の docs/panel-grid を指す。
  // new URL(相対, import.meta.url) は Vite が配信用の URL に書き換えるので使わない
  const here = path.dirname(url.fileURLToPath(import.meta.url))
  docsDir = path.resolve(here, '../../../../docs/panel-grid')
  update = proc.env.UPDATE_PANEL_GRID === '1'
})

const standardFile = (loc: Locale) => `${docsDir}/libra-standard.${loc}.yaml`

/** 固定マス(アプリが差し込む)の日本語の正本の文言 */
const FIXED_LABELS_JA = ['緊急', 'もう一度', 'はい', 'いいえ', '戻る']
/** 固定マスの id(戻るの id 'back' は、既定の言葉「背中」の id と同じなので含めない) */
const FIXED_CELL_IDS = ['emergency', 'repeat', 'yes', 'no']
/** buildMenu が先頭に置く固定マスの操作の種類 */
const HOME_FIXED_ACTIONS = ['emergency', 'repeat', 'message', 'message']
const SUB_FIXED_ACTIONS = ['back', 'emergency']

/** パネルの数の上限(標準の格子 8 マスから固定マスを除いた数。ホームは 4 つ、ほかは 戻る・緊急 の 2 つ) */
const HOME_PANEL_MAX = 8 - HOME_FIXED_ACTIONS.length
const SUB_PANEL_MAX = 8 - SUB_FIXED_ACTIONS.length

describe('標準ツリーのファイルがコードと一致する', () => {
  for (const loc of LOCALES) {
    it(`libra-standard.${loc}.yaml`, () => {
      const output = exportStandardTree(loc)
      const path = standardFile(loc)
      if (update) {
        fs.mkdirSync(docsDir, { recursive: true })
        fs.writeFileSync(path, output, 'utf8')
      }
      expect(
        fs.existsSync(path),
        `${path} が無い。frontend で UPDATE_PANEL_GRID=1 npx vitest run src/lib/__tests__/panelGridStandard.test.ts を実行して生成する`,
      ).toBe(true)
      expect(fs.readFileSync(path, 'utf8')).toBe(output)
    })
  }
})

describe('標準ツリーの中身', () => {
  for (const loc of LOCALES) {
    it(`${loc}: 先頭の行は形式・アプリ・基準・言語`, () => {
      const head = exportStandardTree(loc).split('\n').slice(0, 5)
      expect(head).toEqual([
        'format: panel-grid/1',
        'app: libra',
        'base: libra-standard/1',
        `locale: ${loc}`,
        'screens:',
      ])
    })

    it(`${loc}: 固定マス(緊急・もう一度・はい・いいえ・戻る)が1つも含まれない`, () => {
      const doc = buildStandardTree(loc)
      // 構造で確かめる: buildMenu の先頭の固定マス(ホームは 4 つ、ほかは 戻る・緊急 の 2 つ)だけを除き、
      // 残りの項目はすべて同じ順でパネルになっている
      const builtLabels = withLocale(loc, () =>
        doc.screens.map((screen) => {
          const items = buildMenu(screen.id, { locale: loc })
          const fixed = screen.id === 'home' ? HOME_FIXED_ACTIONS : SUB_FIXED_ACTIONS
          expect(
            items.slice(0, fixed.length).map((item) => item.action.type),
            screen.id,
          ).toEqual(fixed)
          return items.slice(fixed.length).map((item) => item.label)
        }),
      )
      doc.screens.forEach((screen, index) => {
        const labels = screen.panels.map((panel) => ('label' in panel ? panel.label : ''))
        expect(labels, screen.id).toEqual(builtLabels[index])
      })
      // 固定マスの文言・id は、パネルにも書き出した YAML の行にも現れない。
      // 英語の「戻る」(Back)は既定の言葉の「背中」(Back)と同じ綴りなので、既定の言葉と同じ文言は
      // 文言では確かめない(上の構造の検査で足りる)。id の back も「背中」の id と同じなので除く
      const phraseLabels = new Set(
        Object.values(DEFAULT_PHRASES).flatMap((list) =>
          list.map((p) => translateIn(loc, p.label)),
        ),
      )
      const fixedLabels = FIXED_LABELS_JA.map((label) => translateIn(loc, label)).filter(
        (label) => !phraseLabels.has(label),
      )
      expect(fixedLabels.length).toBeGreaterThan(0)
      const yaml = exportStandardTree(loc)
      for (const screen of doc.screens) {
        for (const panel of screen.panels) {
          if ('label' in panel) expect(fixedLabels, screen.id).not.toContain(panel.label)
          if ('id' in panel) expect(FIXED_CELL_IDS, screen.id).not.toContain(panel.id)
        }
      }
      for (const label of fixedLabels) {
        const written = yamlScalar(label, 'flow')
        expect(yaml).not.toMatch(new RegExp(`label: ${escapeRegExp(written)}(,| })`))
      }
      for (const id of FIXED_CELL_IDS) expect(yaml).not.toMatch(new RegExp(`id: ${id}(,| })`))
    })

    it(`${loc}: screen パネルの to は、木の中の画面かアプリが中身を作る画面を指す`, () => {
      const doc = buildStandardTree(loc)
      const treeIds = new Set<ScreenId>(doc.screens.map((s) => s.id))
      for (const screen of doc.screens) {
        for (const panel of screen.panels) {
          if (panel.type !== 'screen') continue
          expect(
            treeIds.has(panel.to) || (APP_BUILT_SCREENS as readonly ScreenId[]).includes(panel.to),
            `${screen.id} → ${panel.to}`,
          ).toBe(true)
        }
      }
    })

    it(`${loc}: 画面 id は重ならず、ホーム以外の画面はどれも screen パネルから進める`, () => {
      const doc = buildStandardTree(loc)
      const ids = doc.screens.map((s) => s.id)
      expect(new Set(ids).size).toBe(ids.length)
      expect(ids).toEqual([...STANDARD_TREE_SCREEN_IDS])
      expect(ids[0]).toBe('home')
      const reached = new Set(
        doc.screens.flatMap((s) => s.panels.flatMap((p) => (p.type === 'screen' ? [p.to] : []))),
      )
      for (const id of ids.slice(1)) expect(reached.has(id), id).toBe(true)
    })

    it(`${loc}: ホーム以外の画面はちょうど 1 つの screen パネルから指され、ホームを指すパネルは無い`, () => {
      const doc = buildStandardTree(loc)
      const pointed = new Map<ScreenId, string[]>()
      for (const screen of doc.screens) {
        for (const panel of screen.panels) {
          if (panel.type !== 'screen') continue
          pointed.set(panel.to, [...(pointed.get(panel.to) ?? []), screen.id])
        }
      }
      expect(pointed.has('home'), 'home を指すパネル').toBe(false)
      for (const screen of doc.screens.slice(1)) {
        expect(pointed.get(screen.id) ?? [], screen.id).toHaveLength(1)
      }
    })

    it(`${loc}: 画面ごとのパネルの数はホーム ${HOME_PANEL_MAX} 以下・ほか ${SUB_PANEL_MAX} 以下`, () => {
      const doc = buildStandardTree(loc)
      for (const screen of doc.screens) {
        const max = screen.id === 'home' ? HOME_PANEL_MAX : SUB_PANEL_MAX
        expect(screen.panels.length, screen.id).toBeLessThanOrEqual(max)
      }
    })

    it(`${loc}: phrase パネルの id は画面の中で重ならない`, () => {
      const doc = buildStandardTree(loc)
      for (const screen of doc.screens) {
        const ids = screen.panels.flatMap((p) => (p.type === 'phrase' ? [p.id] : []))
        expect(new Set(ids).size, screen.id).toBe(ids.length)
      }
    })
  }

  it('アプリが中身を作る画面は screens に並べない', () => {
    for (const id of APP_BUILT_SCREENS) expect(STANDARD_TREE_SCREEN_IDS).not.toContain(id)
  })

  it('withLocale は、組み立てが投げても言語を元に戻す', () => {
    setLocale('ja')
    expect(() =>
      withLocale('en', () => {
        expect(currentLocale()).toBe('en')
        throw new Error('boom')
      }),
    ).toThrow('boom')
    expect(currentLocale()).toBe('ja')
    setLocale('en')
    expect(() =>
      withLocale('ja', () => {
        throw new Error('boom')
      }),
    ).toThrow('boom')
    expect(currentLocale()).toBe('en')
    setLocale('ja')
  })

  it('組み立てたあと、表示の言語は元のまま', () => {
    setLocale('ja')
    exportStandardTree('en')
    expect(currentLocale()).toBe('ja')
    setLocale('en')
    exportStandardTree('ja')
    expect(currentLocale()).toBe('en')
    setLocale('ja')
  })

  it('パネルのキーは決まった順で書く', () => {
    const yaml = serializePanelGrid({
      format: 'panel-grid/1',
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
        'format: panel-grid/1',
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
})

describe('yamlScalar: 必要なときだけダブルクォートする', () => {
  it('ふつうの文字列はそのまま', () => {
    expect(yamlScalar('返事')).toBe('返事')
    expect(yamlScalar('来てほしいです。', 'flow')).toBe('来てほしいです。')
    expect(yamlScalar("Can't breathe")).toBe("Can't breathe")
    expect(yamlScalar('What time is it?')).toBe('What time is it?')
    expect(yamlScalar('panel-grid/1')).toBe('panel-grid/1')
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
    const yaml = serializePanelGrid({
      format: 'panel-grid/1',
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
