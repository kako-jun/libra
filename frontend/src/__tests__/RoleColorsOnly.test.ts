// Issue #132: 色は「役割」で定義した変数だけを使う。定義した役割以外の色は使えない仕組みを、
// globals.css と TS/TSX ソースを静的に読んで強制する。
// 既存の静的解析テスト(ThemeColorsOnly.test.ts / SingleFont.test.ts)の流儀
// (node:fs + process.cwd()、stripComments、parseRules、空振り防止ガード)を踏襲する。
//
// 検出範囲と対象外(明示):
// - 対象: src/styles/globals.css 全体、src/styles/fonts.css、src/**/*.{ts,tsx}(__tests__ を除く)、
//   index.html の meta theme-color、public/manifest.webmanifest の theme_color / background_color。
// - 対象外: public/icon.svg(ブランド静的資産。色は役割変数ではなくロゴそのものの色)、
//   public/sw.js、vite.config.ts、scripts/、e2e/(アプリの見た目を決める色ではないため)。
//   バイナリ資産・dist は拡張子で自然に除外される。
// - 既知の抜け道(静的検査の限界。Issue #132 レビュー round 1 で変異により確認済み):
//   このテストは「書かれた文字列」だけを見るので、次の3通りは色が画面に出ても通ってしまう。
//   どれも現在のコードには無い(下の確認を参照)。塞ぐには識別子の追跡(変数・引数の値の
//   伝播をたどる解析)が必要で、この静的テストの範囲外のため、塞がずにここへ記録する。
//   (a) 名前付き色を変数経由で渡す: `const MUT = 'red'` のあと
//       `style={{ backgroundColor: MUT }}` は通る(G-6 は色プロパティへの文字列リテラル
//       だけを見て、識別子は追わない)。
//   (b) `setProperty('--x', 'red')` のような、色でないプロパティ名への名前付き色文字列:
//       setProperty 側の検査は変数名が定義済みかどうかだけを見て、値は見ない。
//       現在の setProperty は src/lib/fitHeading.ts の --h1-fit(寸法 px)だけで、色は無い。
//   (c) CSS の url() 内(データ URI など)の色: findColorLiterals は関数呼び出しを
//       取り除いてから残りを走査するため、url(...) の中身は見ない。
//       現在の url() は fonts.css の woff2 参照だけで、データ URI は無い。
// - 非対称の明記: 色キーワード(名前付き色)の検出は CSS 側が全面。TS/TSX 側の
//   全文走査は #hex と色関数だけ(通常の文字列・型名などと衝突するため)。
//   ただし色が入り得る場所に限った専用検査では TS/TSX 側もキーワードを捕まえる:
//   SVG 属性、canvas 代入、そして style オブジェクト等の色プロパティへの文字列代入。
import { beforeAll, describe, expect, it } from 'vitest'

type Fs = {
  readFileSync: (path: string, enc: string) => string
  readdirSync: (path: string) => string[]
  statSync: (path: string) => { isDirectory: () => boolean }
}

let fs: Fs
let cwd = ''
let globalsRaw = ''
let fontsRaw = ''
let indexHtml = ''
let manifestRaw = ''
/** src 配下(__tests__ を除く)の .ts/.tsx。キーは frontend からの相対パス */
let tsFiles = new Map<string, string>()

/** CSS のコメント除去。コメントには Issue 番号(#203 等)が大量にあり、3桁 hex に一致するので必須 */
const stripCssComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '')

/**
 * TS/TSX のコメント除去(//、/* *\/、JSX の {/* *\/})。
 * 文字列・テンプレートリテラルの中はコメントとして扱わない(簡易スキャナ)。
 */
function stripTsComments(src: string): string {
  let out = ''
  let i = 0
  type State = 'code' | 'sq' | 'dq' | 'tpl' | 'line' | 'block'
  let state: State = 'code'
  while (i < src.length) {
    const c = src[i]
    const next = src[i + 1] ?? ''
    if (state === 'code') {
      if (c === '/' && next === '/') {
        state = 'line'
        i++
      } else if (c === '/' && next === '*') {
        state = 'block'
        i++
      } else {
        out += c
        if (c === "'") state = 'sq'
        else if (c === '"') state = 'dq'
        else if (c === '`') state = 'tpl'
      }
    } else if (state === 'line') {
      if (c === '\n') {
        state = 'code'
        out += c
      }
    } else if (state === 'block') {
      if (c === '*' && next === '/') {
        state = 'code'
        i++
      }
    } else {
      // 文字列の中: そのまま写す(エスケープを尊重)
      out += c
      if (c === '\\') {
        out += next
        i++
      } else if (
        (state === 'sq' && c === "'") ||
        (state === 'dq' && c === '"') ||
        (state === 'tpl' && c === '`')
      ) {
        state = 'code'
      }
    }
    i++
  }
  return out
}

type Decl = { prop: string; value: string }
type Rule = { selector: string; decls: Decl[]; media: string | null }

/** ThemeColorsOnly.test.ts と同じ考え方の簡易パーサ(at-rule の入れ子を再帰して読む) */
function parseRules(src: string): Rule[] {
  const rules: Rule[] = []
  const text = stripCssComments(src)
  const walk = (body: string, media: string | null) => {
    let i = 0
    while (i < body.length) {
      const open = body.indexOf('{', i)
      if (open < 0) break
      const head = body.slice(i, open).trim()
      let depth = 1
      let j = open + 1
      while (j < body.length && depth > 0) {
        if (body[j] === '{') depth++
        else if (body[j] === '}') depth--
        j++
      }
      const inner = body.slice(open + 1, j - 1)
      if (head.startsWith('@')) {
        const chain = `${media ? `${media} > ` : ''}${head.replace(/\s+/g, ' ')}`
        walk(inner, chain)
      } else {
        const decls: Decl[] = inner
          .split(';')
          .map((d) => d.trim())
          .filter(Boolean)
          .map((d) => {
            const k = d.indexOf(':')
            return { prop: d.slice(0, k).trim(), value: d.slice(k + 1).trim() }
          })
        rules.push({ selector: head.replace(/\s+/g, ' '), decls, media })
      }
      i = j
    }
  }
  walk(text, null)
  return rules
}

/** 括弧の対応を取って、openIdx の '(' に対応する ')' の位置を返す(無ければ -1) */
function matchingParen(s: string, openIdx: number): number {
  let depth = 0
  for (let i = openIdx; i < s.length; i++) {
    if (s[i] === '(') depth++
    else if (s[i] === ')') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/** 括弧の深さ 0 の位置でカンマ分割する */
function splitTopLevel(s: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++
    else if (s[i] === ')') depth--
    else if (s[i] === ',' && depth === 0) {
      parts.push(s.slice(start, i))
      start = i + 1
    }
  }
  parts.push(s.slice(start))
  return parts
}

const HEX_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-fA-F])/
const HEX_RE_G = new RegExp(HEX_RE.source, 'g')
const COLOR_FUNC_NAMES = ['rgb', 'rgba', 'hsl', 'hsla', 'oklch', 'oklab', 'lab', 'lch', 'color']

/**
 * 引数の中に色停止点などの色がそのまま入る関数。関数呼び出しを丸ごと取り除く
 * 既定の扱いのままだと `linear-gradient(..., #000 60%)` のようなリテラルが
 * 素通りするので、color-mix と同じく引数を再帰検査する対象。
 * image-set の中身は url() と解像度が主で色は入らないが、入った場合に備えて含める。
 */
const COLOR_ARG_FUNC_NAMES = [
  'linear-gradient',
  'radial-gradient',
  'conic-gradient',
  'repeating-linear-gradient',
  'repeating-radial-gradient',
  'repeating-conic-gradient',
  'image-set',
]

/** CSS の名前付き色(transparent と currentColor は明示許可なので含めない) */
const NAMED_COLORS = [
  'aliceblue',
  'antiquewhite',
  'aqua',
  'aquamarine',
  'azure',
  'beige',
  'bisque',
  'black',
  'blanchedalmond',
  'blue',
  'blueviolet',
  'brown',
  'burlywood',
  'cadetblue',
  'chartreuse',
  'chocolate',
  'coral',
  'cornflowerblue',
  'cornsilk',
  'crimson',
  'cyan',
  'darkblue',
  'darkcyan',
  'darkgoldenrod',
  'darkgray',
  'darkgreen',
  'darkgrey',
  'darkkhaki',
  'darkmagenta',
  'darkolivegreen',
  'darkorange',
  'darkorchid',
  'darkred',
  'darksalmon',
  'darkseagreen',
  'darkslateblue',
  'darkslategray',
  'darkslategrey',
  'darkturquoise',
  'darkviolet',
  'deeppink',
  'deepskyblue',
  'dimgray',
  'dimgrey',
  'dodgerblue',
  'firebrick',
  'floralwhite',
  'forestgreen',
  'fuchsia',
  'gainsboro',
  'ghostwhite',
  'gold',
  'goldenrod',
  'gray',
  'green',
  'greenyellow',
  'grey',
  'honeydew',
  'hotpink',
  'indianred',
  'indigo',
  'ivory',
  'khaki',
  'lavender',
  'lavenderblush',
  'lawngreen',
  'lemonchiffon',
  'lightblue',
  'lightcoral',
  'lightcyan',
  'lightgoldenrodyellow',
  'lightgray',
  'lightgreen',
  'lightgrey',
  'lightpink',
  'lightsalmon',
  'lightseagreen',
  'lightskyblue',
  'lightslategray',
  'lightslategrey',
  'lightsteelblue',
  'lightyellow',
  'lime',
  'limegreen',
  'linen',
  'magenta',
  'maroon',
  'mediumaquamarine',
  'mediumblue',
  'mediumorchid',
  'mediumpurple',
  'mediumseagreen',
  'mediumslateblue',
  'mediumspringgreen',
  'mediumturquoise',
  'mediumvioletred',
  'midnightblue',
  'mintcream',
  'mistyrose',
  'moccasin',
  'navajowhite',
  'navy',
  'oldlace',
  'olive',
  'olivedrab',
  'orange',
  'orangered',
  'orchid',
  'palegoldenrod',
  'palegreen',
  'paleturquoise',
  'palevioletred',
  'papayawhip',
  'peachpuff',
  'peru',
  'pink',
  'plum',
  'powderblue',
  'purple',
  'rebeccapurple',
  'red',
  'rosybrown',
  'royalblue',
  'saddlebrown',
  'salmon',
  'sandybrown',
  'seagreen',
  'seashell',
  'sienna',
  'silver',
  'skyblue',
  'slateblue',
  'slategray',
  'slategrey',
  'snow',
  'springgreen',
  'steelblue',
  'tan',
  'teal',
  'thistle',
  'tomato',
  'turquoise',
  'violet',
  'wheat',
  'white',
  'whitesmoke',
  'yellow',
  'yellowgreen',
]
const NAMED_COLOR_RE = new RegExp(`(?<![\\w-])(${NAMED_COLORS.join('|')})(?![\\w-])`, 'gi')

/**
 * 宣言値の中の色リテラルを探す。var(...) の中はフォールバックだけを再帰検査し、
 * color-mix() は色引数だけを検査し、相対色構文 rgb(from var(--x) …) は起点が var() なら可。
 * 見つけたリテラルの断片を返す。
 */
function findColorLiterals(value: string): string[] {
  const hits: string[] = []
  let rest = value
  // 関数呼び出しを左から処理し、処理済みの範囲は残りから取り除く
  const funcRe = /([a-zA-Z][a-zA-Z-]*)\(/g
  let consumed = ''
  let last = 0
  let m: RegExpExecArray | null
  while ((m = funcRe.exec(rest)) !== null) {
    const name = m[1].toLowerCase()
    const openIdx = m.index + m[0].length - 1
    const closeIdx = matchingParen(rest, openIdx)
    if (closeIdx < 0) break
    const args = rest.slice(openIdx + 1, closeIdx)
    const whole = rest.slice(m.index, closeIdx + 1)
    if (name === 'var') {
      // var 本体は色ではない。フォールバック(第1カンマ以降)だけ再帰検査する
      const parts = splitTopLevel(args)
      if (parts.length > 1) hits.push(...findColorLiterals(parts.slice(1).join(',')))
    } else if (name === 'color-mix') {
      // 引数のうち色の部分だけに C-1〜C-4 を適用する。var()/transparent/currentColor は可
      const parts = splitTopLevel(args)
      for (const part of parts.slice(1)) {
        const seg = part.trim().replace(/\s+[\d.]+%?\s*$/, '')
        if (!seg || seg === 'transparent' || seg === 'currentColor') continue
        if (/^var\(/.test(seg)) {
          hits.push(...findColorLiterals(seg))
          continue
        }
        hits.push(...findColorLiterals(seg))
      }
    } else if (COLOR_ARG_FUNC_NAMES.includes(name)) {
      // グラデーション等: 引数(方向・色停止点)を再帰検査する。色停止点の色が
      // var()/transparent/currentColor なら再帰先で素通りし、#hex・名前付き色・
      // 色関数リテラルだけが残る
      hits.push(...findColorLiterals(args))
    } else if (COLOR_FUNC_NAMES.includes(name)) {
      // 相対色構文: 起点が var() なら可、リテラル起点は不可
      if (!/^\s*from\s+var\(/.test(args)) hits.push(whole)
    }
    consumed += rest.slice(last, m.index)
    last = closeIdx + 1
    funcRe.lastIndex = closeIdx + 1
  }
  rest = consumed + rest.slice(last)
  // 関数を取り除いた残りに #hex と名前付き色があれば、それもリテラル
  hits.push(...(rest.match(HEX_RE_G) ?? []))
  hits.push(...(rest.match(NAMED_COLOR_RE) ?? []))
  return hits
}

/** TS/TSX 用: #hex と色関数だけを探す(キーワード検出はしない。上の非対称の明記を参照) */
function findTsColorLiterals(text: string): string[] {
  const hits: string[] = [...(text.match(HEX_RE_G) ?? [])]
  const funcRe = new RegExp(`\\b(${[...COLOR_FUNC_NAMES, 'color-mix'].join('|')})\\s*\\(`, 'gi')
  let m: RegExpExecArray | null
  while ((m = funcRe.exec(text)) !== null) {
    const openIdx = m.index + m[0].length - 1
    const closeIdx = matchingParen(text, openIdx)
    hits.push(closeIdx >= 0 ? text.slice(m.index, closeIdx + 1) : m[0])
  }
  return hits
}

/** var(--x) の参照を、フォールバック込みで再帰的に全部集める */
function collectVarRefs(value: string, into: string[]): void {
  let i = 0
  while (i < value.length) {
    const at = value.indexOf('var(', i)
    if (at < 0) return
    const openIdx = at + 3
    const closeIdx = matchingParen(value, openIdx)
    if (closeIdx < 0) return
    const args = value.slice(openIdx + 1, closeIdx)
    const parts = splitTopLevel(args)
    const name = parts[0].trim()
    if (name.startsWith('--')) into.push(name)
    if (parts.length > 1) collectVarRefs(parts.slice(1).join(','), into)
    i = closeIdx + 1
  }
}

const LIGHT_SEL = ":root, :root[data-theme='light']"
const DARK_SEL = ":root[data-theme='dark']"
const LIGHT_HC_SEL = ":root[data-theme='light'][data-high-contrast='true']"
const DARK_HC_SEL = ":root[data-theme='dark'][data-high-contrast='true']"

/** 定義箇所: (a) data-theme を含むテーマ4ブロック、(b) 素の :root 単独セレクタ */
const isDefinitionRule = (r: Rule) => /\[data-theme/.test(r.selector) || r.selector === ':root'

/** globals.css に定義が無く、インライン style / JS の setProperty で定義される寸法変数(P3 の6個) */
const JS_DEFINED_VARS = [
  '--cols',
  '--rows',
  '--choices',
  '--choice-chars',
  '--total-chars',
  '--h1-fit',
]

/** H-7: 定義済み変数の一覧そのもの(追加・削除・改名で失敗させる) */
const EXPECTED_DEFINED_VARS = [
  '--bg',
  '--caregiver-action-bg',
  '--caregiver-action-disabled-bg',
  '--caregiver-action-disabled-text',
  '--caregiver-action-text',
  '--caregiver-close-bg',
  '--caregiver-panel-bg',
  '--caregiver-status-ok-bg',
  '--caregiver-status-ok-border',
  '--caregiver-status-warn-bg',
  '--caregiver-status-warn-text',
  '--emergency-clear-width',
  '--font-scale',
  '--grid-line',
  '--grid-line-width',
  '--guide-button-gap',
  '--guide-pad',
  '--h1-max',
  '--h1-min',
  '--hold-progress-fill',
  '--hold-progress-track',
  '--icon-filter',
  '--idle-ring-size',
  '--label-cqb',
  '--label-cqb-min',
  '--label-cqi',
  '--label-cqi-min',
  '--label-fit-chars',
  '--label-max',
  '--label-nav-reserve',
  '--label-nav-reserve-override',
  '--label-ratio',
  '--message-bg',
  '--message-text',
  '--nav-edge-tint',
  '--nav-edge-tint-end',
  '--nav-edge-tint-scanning',
  '--nav-edge-tint-scanning-end',
  '--ring-extra',
  '--scan-icon-filter',
  '--scan-ring',
  '--scan-ring-inset',
  '--scan-ring-width',
  '--scan-text',
  '--scan-text-muted',
  '--scroll-row-min',
  '--surface',
  '--surface-calm',
  '--surface-scanning',
  '--text',
  '--text-muted',
  '--tile-cqb',
  '--tile-cqi',
  '--tile-label-font',
  '--tile-preview-font',
  '--tile-urgent-bg',
  '--tile-urgent-line',
  '--urgent-bg',
  '--urgent-text',
  '--urgent-text-muted',
  // Issue #239 段 5: パネルの編集画面(masumel の共通の部品)の色を、libra の役割の色に結ぶ変数(.mm-editor)
  '--mm-border',
  '--mm-button-bg',
  '--mm-button-text',
  '--mm-disabled-bg',
  '--mm-disabled-text',
  '--mm-error',
  '--mm-error-bg',
  '--mm-changed-bg',
  '--mm-changed-line',
  '--mm-changed-text',
  '--mm-fixed-bg',
  '--mm-fixed-text',
  '--mm-focus',
  '--mm-input-bg',
  '--mm-input-text',
  '--mm-line',
  '--mm-muted',
  '--mm-primary-bg',
  '--mm-primary-text',
  '--mm-text',
  '--mm-urgent-bg',
  '--mm-warn',
  '--mm-warn-bg',
]

function listTsFiles(dir: string, base: string): string[] {
  const out: string[] = []
  for (const name of fs.readdirSync(dir)) {
    if (name === '__tests__') continue
    const full = `${dir}/${name}`
    const rel = `${base}/${name}`
    if (fs.statSync(full).isDirectory()) out.push(...listTsFiles(full, rel))
    else if (/\.tsx?$/.test(name)) out.push(rel)
  }
  return out
}

beforeAll(async () => {
  // @ts-expect-error node:fs の型定義は無い(実行時には存在する)
  fs = (await import('node:fs')) as Fs
  cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  globalsRaw = fs.readFileSync(`${cwd}/src/styles/globals.css`, 'utf8')
  fontsRaw = fs.readFileSync(`${cwd}/src/styles/fonts.css`, 'utf8')
  indexHtml = fs.readFileSync(`${cwd}/index.html`, 'utf8')
  manifestRaw = fs.readFileSync(`${cwd}/public/manifest.webmanifest`, 'utf8')
  for (const rel of listTsFiles(`${cwd}/src`, 'src')) {
    tsFiles.set(rel, fs.readFileSync(`${cwd}/${rel}`, 'utf8'))
  }
})

const rules = () => parseRules(globalsRaw)
const definedVars = () => {
  const set = new Set<string>()
  for (const r of rules()) for (const d of r.decls) if (d.prop.startsWith('--')) set.add(d.prop)
  return set
}
const valueIn = (selector: string, prop: string) =>
  rules()
    .find((r) => r.selector === selector)
    ?.decls.find((d) => d.prop === prop)?.value
/** 素の :root(テーマ非依存)ブロック群から定義値を引く */
const plainRootValue = (prop: string) => {
  for (const r of rules().filter((x) => x.selector === ':root')) {
    const d = r.decls.find((x) => x.prop === prop)
    if (d) return d.value
  }
  return undefined
}

describe('I-3: 空振り防止ガード(検査対象が実際に読めている)', () => {
  it('走査対象の TS/TSX ファイルが 0 でない', () => {
    expect(tsFiles.size).toBeGreaterThan(30)
    expect(tsFiles.has('src/lib/photo.ts')).toBe(true)
    expect(tsFiles.has('src/App.tsx')).toBe(true)
  })

  it('globals.css の定義変数が83個解析できる', () => {
    expect(definedVars().size).toBe(83)
  })

  it('テーマブロックが4つ解析できる', () => {
    const theme = rules().filter((r) => /\[data-theme/.test(r.selector))
    expect(theme.map((r) => r.selector).sort()).toEqual(
      [LIGHT_SEL, DARK_SEL, LIGHT_HC_SEL, DARK_HC_SEL].sort(),
    )
  })

  it('stripTsComments の走査量ガード: どのファイルも除去後に元長の1/3以上が残る', () => {
    // stripTsComments は正規表現リテラル中の // や引用符、テンプレートリテラルの
    // 入れ子で状態がずれ得る簡易スキャナ。状態がコメント側に倒れたまま戻らないと
    // ファイル後半が静かに走査から脱落する。実害は現行無いが、その脱落を検出する
    // ため、除去後の長さが元長の1/3未満に落ちたファイルを失敗させる
    // (現行の最小実測は src/test-setup.ts の約0.42)。
    const shrunk: string[] = []
    for (const [file, raw] of tsFiles) {
      if (stripTsComments(raw).length * 3 < raw.length) shrunk.push(file)
    }
    expect(shrunk).toEqual([])
  })

  it('photo.ts・index.html・manifest が実際に読めている', () => {
    expect(tsFiles.get('src/lib/photo.ts')).toContain('ctx.fillStyle')
    expect(indexHtml).toContain('name="theme-color"')
    expect(JSON.parse(manifestRaw).theme_color).toBeTruthy()
    expect(stripCssComments(globalsRaw).length).toBeGreaterThan(1000)
  })
})

describe('A/B: globals.css は定義箇所以外に色リテラルを持たない', () => {
  it('定義箇所以外の全宣言(通常プロパティ・カスタムプロパティ定義・at-rule 内を含む)に色リテラルが無い', () => {
    const offenders: string[] = []
    for (const r of rules()) {
      for (const d of r.decls) {
        // 定義箇所の内側のカスタムプロパティ定義値だけが色リテラル可(B-1)
        if (isDefinitionRule(r) && d.prop.startsWith('--')) continue
        // 定義箇所以外のカスタムプロパティ定義も同じ検査(var のみ・var 派生のみ可。B-3)
        for (const hit of findColorLiterals(d.value)) {
          offenders.push(`${r.selector} { ${d.prop}: ${d.value} } ← ${hit}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('fonts.css に色リテラルが無い', () => {
    expect(findColorLiterals(stripCssComments(fontsRaw))).toEqual([])
  })

  it('案内写真マスクの終端色は var(--text)(グラデーション内の #000 への回帰を pin で止める)', () => {
    const maskDecls = rules()
      .flatMap((r) => r.decls)
      .filter((d) => d.prop.includes('mask-image'))
    expect(maskDecls.length).toBeGreaterThanOrEqual(2)
    for (const d of maskDecls) {
      expect(d.value).toBe('linear-gradient(to right, transparent, var(--text) 60%)')
    }
  })
})

describe('E: 未定義変数の参照と、var() フォールバックの色リテラル', () => {
  it('globals.css の全 var(--x) 参照が、定義済み変数か JS 定義ホワイトリスト(6個)のどれか', () => {
    const defined = definedVars()
    const allowed = new Set([...defined, ...JS_DEFINED_VARS])
    const missing: string[] = []
    for (const r of rules()) {
      for (const d of r.decls) {
        const refs: string[] = []
        collectVarRefs(d.value, refs)
        for (const ref of refs)
          if (!allowed.has(ref)) missing.push(`${r.selector} { ${d.prop} } → ${ref}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('var() のフォールバックに色リテラルが無い(寸法・数値は可)', () => {
    // findColorLiterals は var() のフォールバックだけを再帰検査するので、
    // 全宣言に適用して色が出たら、それはフォールバック由来か定義外のリテラル。
    // 定義箇所のカスタムプロパティ定義は本体が正本なので除き、フォールバック部分だけ別に見る。
    const offenders: string[] = []
    for (const r of rules()) {
      for (const d of r.decls) {
        // var(...) の断片だけを取り出して検査する
        let i = 0
        while (i < d.value.length) {
          const at = d.value.indexOf('var(', i)
          if (at < 0) break
          const closeIdx = matchingParen(d.value, at + 3)
          if (closeIdx < 0) break
          const whole = d.value.slice(at, closeIdx + 1)
          for (const hit of findColorLiterals(whole)) {
            offenders.push(`${r.selector} { ${d.prop}: ${d.value} } ← ${hit}`)
          }
          i = closeIdx + 1
        }
      }
    }
    expect(offenders).toEqual([])
  })
})

describe('D/G-1/G-2: TS/TSX 側の色リテラルは photo.ts の例外1件と完全一致する', () => {
  /** ファイル×リテラルの走査結果(コメント除去後) */
  const scanAll = () => {
    const found: { file: string; literal: string }[] = []
    for (const [file, raw] of tsFiles) {
      for (const literal of findTsColorLiterals(stripTsComments(raw))) {
        found.push({ file, literal })
      }
    }
    return found
  }

  it('例外リストと完全一致する(許可リスト方式にしない: 増えても減っても失敗)', () => {
    expect(scanAll()).toEqual([{ file: 'src/lib/photo.ts', literal: '#ffffff' }])
  })

  it("例外の '#ffffff' は ctx.fillStyle への代入行にある", () => {
    const photo = stripTsComments(tsFiles.get('src/lib/photo.ts') ?? '')
    const line = photo.split('\n').find((l) => l.includes('#ffffff')) ?? ''
    expect(line).toMatch(/ctx\.fillStyle\s*=/)
  })

  it('SVG 属性(fill / stroke / stop-color 等)の許可値は none / currentColor / transparent / var(...) だけ', () => {
    const offenders: string[] = []
    const attrRe =
      /(?:fill|stroke|stop-color|flood-color|lighting-color)\s*=\s*(?:\{\s*)?["']([^"']*)["']/g
    for (const [file, raw] of tsFiles) {
      const text = stripTsComments(raw)
      let m: RegExpExecArray | null
      while ((m = attrRe.exec(text)) !== null) {
        const v = m[1].trim()
        if (v === 'none' || v === 'currentColor' || v === 'transparent' || v.startsWith('var(')) {
          continue
        }
        offenders.push(`${file}: ${m[0]}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('canvas 代入(fillStyle / strokeStyle / addColorStop 等)のリテラルは photo.ts の例外だけ', () => {
    const found: { file: string; literal: string }[] = []
    const assignRe = /(?:fillStyle|strokeStyle|shadowColor)\s*=\s*(['"])([^'"]*)\1/g
    const stopRe = /addColorStop\s*\([^,]+,\s*(['"])([^'"]*)\1/g
    for (const [file, raw] of tsFiles) {
      const text = stripTsComments(raw)
      for (const re of [assignRe, stopRe]) {
        re.lastIndex = 0
        let m: RegExpExecArray | null
        while ((m = re.exec(text)) !== null) {
          for (const literal of findTsColorLiterals(m[2])) found.push({ file, literal })
        }
      }
    }
    expect(found).toEqual([{ file: 'src/lib/photo.ts', literal: '#ffffff' }])
  })

  it("getPropertyValue('--x') / setProperty('--x', …) の参照先が定義済みか JS 定義ホワイトリストにある", () => {
    const allowed = new Set([...definedVars(), ...JS_DEFINED_VARS])
    const offenders: string[] = []
    const re = /(?:getPropertyValue|setProperty)\(\s*['"](--[\w-]+)['"]/g
    for (const [file, raw] of tsFiles) {
      const text = stripTsComments(raw)
      let m: RegExpExecArray | null
      while ((m = re.exec(text)) !== null) {
        if (!allowed.has(m[1])) offenders.push(`${file}: ${m[1]}`)
      }
    }
    expect(offenders).toEqual([])
  })
})

describe('G-6: TS/TSX の色プロパティへの文字列代入(style オブジェクト等)は許可値だけ', () => {
  // style={{ color: 'red' }} のようなインライン style の色は、全文走査(#hex と
  // 色関数だけ)では名前付き色を取りこぼす。色プロパティへの文字列代入に限れば
  // 通常の文字列・型名と衝突しないので、代入先を色プロパティに絞って検査する。
  // style オブジェクトに限らず、色プロパティへリテラル文字列を代入する
  // オブジェクトリテラル全般が同じ抜け道になるため、走査はファイル全体に行う。
  const STYLE_COLOR_PROPS = [
    'color',
    'background',
    'backgroundColor',
    'borderColor',
    'borderTopColor',
    'borderRightColor',
    'borderBottomColor',
    'borderLeftColor',
    'outlineColor',
    'caretColor',
    'textDecorationColor',
    'columnRuleColor',
    'fill',
    'stroke',
    'stopColor',
    'floodColor',
    'lightingColor',
  ]
  const assignRe = new RegExp(
    `(?<![\\w$-])["']?(${STYLE_COLOR_PROPS.join('|')})["']?\\s*:\\s*(['"\`])([^'"\`]*)\\2`,
    'g',
  )
  const isAllowedValue = (v: string) =>
    v === 'none' || v === 'currentColor' || v === 'transparent' || /^var\(\s*--[\w-]+\s*\)$/.test(v)

  it('色プロパティの文字列値は var(--x) / currentColor / transparent / none だけ', () => {
    const offenders: string[] = []
    for (const [file, raw] of tsFiles) {
      const text = stripTsComments(raw)
      assignRe.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = assignRe.exec(text)) !== null) {
        if (!isAllowedValue(m[3].trim())) offenders.push(`${file}: ${m[1]}: '${m[3]}'`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('空振り防止: 色プロパティ代入の検査自体が現在のコードに届いている', () => {
    // 現在のコードに色プロパティへの文字列代入は無い(許可値含め0件)が、
    // 正規表現が壊れて恒常的に0件になる事故と区別するため、合成した入力で
    // 検出できること自体を固定する
    const sample = "const s = { color: 'red', backgroundColor: 'var(--surface)', fill: 'none' }"
    const hits: string[] = []
    assignRe.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = assignRe.exec(sample)) !== null) {
      if (!isAllowedValue(m[3].trim())) hits.push(`${m[1]}: '${m[3]}'`)
    }
    expect(hits).toEqual(["color: 'red'"])
  })
})

describe('G-3〜G-5: theme-color の三者一致 pin と App.tsx の複製禁止', () => {
  const htmlThemeColor = () => /<meta\s+name="theme-color"\s+content="([^"]+)"/.exec(indexHtml)?.[1]

  it('index.html の theme-color ＝ manifest の theme_color ＝ ライトの --message-bg', () => {
    const manifest = JSON.parse(manifestRaw) as { theme_color?: string }
    expect(htmlThemeColor()).toBe(valueIn(LIGHT_SEL, '--message-bg'))
    expect(manifest.theme_color).toBe(valueIn(LIGHT_SEL, '--message-bg'))
  })

  it('manifest の background_color ＝ ライトの --message-text(#f3fbf7)', () => {
    const manifest = JSON.parse(manifestRaw) as { background_color?: string }
    expect(valueIn(LIGHT_SEL, '--message-text')).toBe('#f3fbf7')
    expect(manifest.background_color).toBe(valueIn(LIGHT_SEL, '--message-text'))
  })

  it("App.tsx に色の複製が無く、theme-color 書き換えは getPropertyValue('--message-bg') 経由", () => {
    const app = stripTsComments(tsFiles.get('src/App.tsx') ?? '')
    expect(app).not.toMatch(/THEME_COLOR/)
    expect(app).toContain("getPropertyValue('--message-bg')")
    expect(app).toContain('meta[name="theme-color"]')
  })
})

describe('H: 定義値の pin(役割の値そのものを固定する)', () => {
  it('H-1: --surface-scanning はライト #0f241d / ダーク #6b5510', () => {
    expect(valueIn(LIGHT_SEL, '--surface-scanning')).toBe('#0f241d')
    expect(valueIn(DARK_SEL, '--surface-scanning')).toBe('#6b5510')
  })

  it('H-2: --scan-ring は両テーマ #facc15', () => {
    expect(valueIn(LIGHT_SEL, '--scan-ring')).toBe('#facc15')
    expect(valueIn(DARK_SEL, '--scan-ring')).toBe('#facc15')
  })

  it('H-3: --caregiver-panel-bg はエイリアスのまま(ライト var(--surface) / ダーク var(--surface-calm))、HCダークだけ #123a29、HCライトに再定義は無い', () => {
    expect(valueIn(LIGHT_SEL, '--caregiver-panel-bg')).toBe('var(--surface)')
    expect(valueIn(DARK_SEL, '--caregiver-panel-bg')).toBe('var(--surface-calm)')
    expect(valueIn(DARK_HC_SEL, '--caregiver-panel-bg')).toBe('#123a29')
    expect(valueIn(LIGHT_HC_SEL, '--caregiver-panel-bg')).toBeUndefined()
  })

  it('H-4: HCダークの --caregiver-panel-bg(#123a29)はダークの --surface-calm 定義値と一致する', () => {
    expect(valueIn(DARK_HC_SEL, '--caregiver-panel-bg')).toBe(valueIn(DARK_SEL, '--surface-calm'))
  })

  it('H-5: 案C の値と HC の既存値(--grid-line / --text-muted / --tile-urgent-line / ダークの無効文字色)', () => {
    expect(valueIn(LIGHT_SEL, '--grid-line')).toBe('#9fc4b0')
    expect(valueIn(DARK_SEL, '--grid-line')).toBe('#3f7d5a')
    expect(valueIn(LIGHT_HC_SEL, '--grid-line')).toBe('#6b9b83')
    expect(valueIn(DARK_HC_SEL, '--grid-line')).toBe('#4a8a68')
    expect(valueIn(LIGHT_SEL, '--text-muted')).toBe('#3d5347')
    expect(valueIn(DARK_SEL, '--text-muted')).toBe('#b9dec9')
    expect(valueIn(LIGHT_HC_SEL, '--text-muted')).toBe('#33463e')
    expect(valueIn(DARK_HC_SEL, '--text-muted')).toBe('#c9ecd9')
    expect(valueIn(LIGHT_SEL, '--tile-urgent-line')).toBe('#bd7a7a')
    expect(valueIn(DARK_SEL, '--tile-urgent-line')).toBe('#c08a63')
    expect(valueIn(LIGHT_HC_SEL, '--tile-urgent-line')).toBe('#a85c5c')
    expect(valueIn(DARK_HC_SEL, '--tile-urgent-line')).toBe('#c69a80')
    expect(valueIn(DARK_SEL, '--caregiver-action-disabled-text')).toBe('#a3a3a3')
  })

  it('H-6: テーマ非依存の定義値(押下進捗とスキャン中の帯)も pin する', () => {
    expect(plainRootValue('--hold-progress-track')).toBe('rgb(0 0 0 / 35%)')
    expect(plainRootValue('--hold-progress-fill')).toBe('#ffd54a')
    expect(plainRootValue('--nav-edge-tint-scanning')).toBe(
      'color-mix(in srgb, #000000 24%, transparent)',
    )
    expect(plainRootValue('--nav-edge-tint-scanning-end')).toBe(
      'color-mix(in srgb, #000000 0.01%, transparent)',
    )
  })

  it('H-6b: pin 対象の素の :root 定義は各1か所だけ(後方への重複定義で pin をすり抜けられない)', () => {
    // plainRootValue は最初の一致を返すため、後方にもう1つ素の :root ブロックを
    // 足して同じ変数を再定義すると、CSS のカスケードでは後方が勝つのに pin は
    // 素通りしてしまう。pin 対象の4変数は、素の :root(メディアクエリ内を含む)
    // 全体でちょうど1回ずつだけ定義されていることを固定する
    const pinned = [
      '--hold-progress-track',
      '--hold-progress-fill',
      '--nav-edge-tint-scanning',
      '--nav-edge-tint-scanning-end',
    ]
    const plainRootDecls = rules()
      .filter((r) => r.selector === ':root')
      .flatMap((r) => r.decls)
    for (const prop of pinned) {
      expect(
        plainRootDecls.filter((d) => d.prop === prop).length,
        `${prop} の定義は1か所だけ`,
      ).toBe(1)
    }
  })

  it('ライトとダークの基底ブロックは同じ変数の集合を定義する(片方だけ定義を消すと失敗)', () => {
    const namesOf = (sel: string) =>
      (rules().find((r) => r.selector === sel)?.decls ?? [])
        .map((d) => d.prop)
        .filter((p) => p.startsWith('--'))
        .sort()
    expect(namesOf(LIGHT_SEL)).toEqual(namesOf(DARK_SEL))
    expect(namesOf(LIGHT_SEL).length).toBeGreaterThan(20)
  })

  it('H-7: 定義済み変数の一覧がスナップショットと一致する(追加・削除・改名で失敗)', () => {
    expect([...definedVars()].sort()).toEqual([...EXPECTED_DEFINED_VARS].sort())
  })
})
