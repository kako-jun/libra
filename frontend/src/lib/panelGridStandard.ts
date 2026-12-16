// 画面とパネルの標準ツリー(Issue #239 段1)。今のコード(menus.ts の buildMenu・phrases.ts の
// DEFAULT_PHRASES・画面の題)から、言語ごとのパネル定義(形式 panel-grid/1)を機械的に組み立てて、
// 決まった形の YAML の文字列にする。書き出した結果は docs/panel-grid/libra-standard.{ja,en}.yaml に置き、
// 単体テスト(__tests__/panelGridStandard.test.ts)でコードと一致を保つ。
//
// 木に書かないもの(アプリが差し込む・アプリが中身を作る):
// - 固定マス: 緊急・もう一度・はい・いいえ・戻る。位置と到達時間は構造で守るので、パネル定義には書けない
// - 中身をアプリが全部作る画面(APP_BUILT_SCREENS): 緊急の詳細・緊急の解除・痛みの強さ・文字盤の行と文字・
//   モールス。screens には並べず、入口だけを書く(文字盤は keyboard、痛みの強さは phrase の ask)。
//   緊急の詳細の入口は固定マスの緊急、緊急の解除の入口は緊急の詳細の中なので、木には現れない
// - 設定や状態で出たり消えたりする項目: ホームの「その他」のモールス(介助者が ON にしたときだけ出る)。
//   標準ツリーは buildMenu を既定の設定(モールス OFF・編集なし)で呼んで作るので、これは出ない
//
// 言語の切り替え: buildMenu の固定の文言は現在の言語(i18n の signal)で引かれるため、組み立てる間だけ
// 指定の言語に切り替え、終わったら元の言語に戻す。出力は言語だけで決まる。

import { currentLocale, setLocale, type Locale } from './i18n'
import type { TileIconKey } from './iconKeys'
import { PATIENT_SCREEN_IDS, buildMenu, screenTitle, type MenuItem, type ScreenId } from './menus'

export const PANEL_GRID_FORMAT = 'panel-grid/1'
export const PANEL_GRID_APP = 'libra'
/**
 * 標準ツリー自身の名前と版。標準ツリーの base は自分の名前を書く。
 * 版の上げ方: 段 2 で標準ツリーを利用者に届ける(画面をパネル定義から描き、利用者のファイルの base が
 * この名前を指すようになる)までは /1 のまま(libra の運用。仕様には無い)。届けたあとは panel-grid の
 * 仕様 §12.2 のとおり、標準ツリーの中身(画面・パネル・文言・アイコン)を変えたら版を上げる。上げないと、
 * 利用者のファイルの base と新しい標準ツリーの違いをアプリが見分けられず、「標準に増えたパネル」を示せない
 */
export const STANDARD_TREE_BASE = 'libra-standard/1'

/** 中身をアプリが全部作る画面。標準ツリーの screens には並べない */
export const APP_BUILT_SCREENS = [
  'urgentDetail',
  'emergencyRelease',
  'painIntensity',
  'letters',
  'lettersRow',
  'morse',
] as const satisfies readonly ScreenId[]

/** 中身をアプリが全部作る画面の id */
export type AppBuiltScreenId = (typeof APP_BUILT_SCREENS)[number]

function isAppBuiltScreen(id: ScreenId): id is AppBuiltScreenId {
  return (APP_BUILT_SCREENS as readonly ScreenId[]).includes(id)
}

/** 文字盤を開く入口(keyboard)にする画面 */
const KEYBOARD_SCREEN: ScreenId = 'letters'

/** 標準ツリーに並べる画面(PATIENT_SCREEN_IDS の順) */
export const STANDARD_TREE_SCREEN_IDS: readonly ScreenId[] = PATIENT_SCREEN_IDS.filter(
  (id) => !isAppBuiltScreen(id),
)

/** 伝える前に通る、アプリ組み込みの段 */
export type BuiltinStep = 'painIntensity'

export interface PhrasePanel {
  type: 'phrase'
  id: string
  label: string
  text: string
  ask?: BuiltinStep
  urgent?: true
  icon?: TileIconKey
}

export interface ScreenPanel {
  type: 'screen'
  to: ScreenId
  label: string
  icon?: TileIconKey
}

export interface KeyboardPanel {
  type: 'keyboard'
  label: string
  icon?: TileIconKey
}

export interface BuiltinPanel {
  type: 'builtin'
  name: AppBuiltScreenId
  label: string
  icon?: TileIconKey
}

export interface EmptyPanel {
  type: 'empty'
}

export type PanelDef = PhrasePanel | ScreenPanel | KeyboardPanel | BuiltinPanel | EmptyPanel

export interface ScreenDef {
  id: ScreenId
  title: string
  panels: PanelDef[]
}

export interface PanelGridDoc {
  format: string
  app: string
  base: string
  locale: Locale
  screens: ScreenDef[]
}

/** パネルのキーの並び順(形式 panel-grid/1 の決まり) */
export const PANEL_KEY_ORDER = [
  'type',
  'id',
  'to',
  'name',
  'label',
  'text',
  'ask',
  'urgent',
  'icon',
] as const

/** 固定マスか。固定マスはアプリが差し込むので、パネル定義には書かない */
function isFixedCell(screen: ScreenId, item: MenuItem): boolean {
  const type = item.action.type
  if (type === 'emergency' || type === 'repeat' || type === 'back') return true
  // はい・いいえ は、ホームで buildHomeMenu が id 'yes'・'no' の伝達として置く固定マス
  return screen === 'home' && (item.id === 'yes' || item.id === 'no')
}

/** buildMenu の 1 項目をパネル定義にする。固定マスは null */
function toPanel(screen: ScreenId, item: MenuItem): PanelDef | null {
  if (isFixedCell(screen, item)) return null
  const action = item.action
  switch (action.type) {
    case 'message':
    case 'painLocation': {
      const panel: PhrasePanel = {
        type: 'phrase',
        id: item.id,
        label: item.label,
        text: action.text,
      }
      // 痛い場所は、伝える前に痛みの強さの段を通る
      if (action.type === 'painLocation') panel.ask = 'painIntensity'
      if (action.tone === 'urgent') panel.urgent = true
      if (item.icon) panel.icon = item.icon
      return panel
    }
    case 'navigate': {
      if (action.screen === KEYBOARD_SCREEN) {
        const panel: KeyboardPanel = { type: 'keyboard', label: item.label }
        if (item.icon) panel.icon = item.icon
        return panel
      }
      if (isAppBuiltScreen(action.screen)) {
        const panel: BuiltinPanel = { type: 'builtin', name: action.screen, label: item.label }
        if (item.icon) panel.icon = item.icon
        return panel
      }
      const panel: ScreenPanel = { type: 'screen', to: action.screen, label: item.label }
      if (item.icon) panel.icon = item.icon
      return panel
    }
    default:
      // ここに来る操作(緊急の詳細・文字盤の文字など)は、アプリが中身を作る画面にしか無い
      throw new Error(`panel-grid: unexpected action "${action.type}" on screen "${screen}"`)
  }
}

/**
 * 組み立てる間だけ言語を切り替え、終わったら元に戻す(build が投げても戻す)。
 * 注意: これは i18n の言語 signal を一時的に切り替えるので、そのあいだ setLocale が <html lang> と
 * <title> も書き換え、t() を読んでいる画面は描き直されうる。動いているアプリの中(画面の描画・
 * 介助者メニューなど)からは呼ばない。標準ツリーの書き出し(単体テスト)専用である。
 * 段 2 でアプリの中から標準ツリーを使うときは、言語を全体で切り替えず、translateIn のように
 * 言語を指定して文言を引く形にする
 */
export function withLocale<T>(loc: Locale, build: () => T): T {
  const previous = currentLocale()
  if (previous === loc) return build()
  setLocale(loc)
  try {
    return build()
  } finally {
    setLocale(previous)
  }
}

/** 言語ごとの標準ツリー(既定の設定・編集なしの buildMenu から組み立てる) */
export function buildStandardTree(loc: Locale): PanelGridDoc {
  return withLocale(loc, () => ({
    format: PANEL_GRID_FORMAT,
    app: PANEL_GRID_APP,
    base: STANDARD_TREE_BASE,
    locale: loc,
    screens: STANDARD_TREE_SCREEN_IDS.map((id) => ({
      id,
      title: screenTitle(id),
      panels: buildMenu(id, { locale: loc }).flatMap((item) => {
        const panel = toPanel(id, item)
        return panel ? [panel] : []
      }),
    })),
  }))
}

// ---- YAML の書き出し(ライブラリは使わない。決まった順・決まったクォート規則) ----

/** YAML 1.1 / 1.2 で文字列以外(真偽・null)や特別な型(= は値キー、<< はマージキー)に読まれうる語 */
const YAML_RESERVED_WORD = /^(?:true|false|yes|no|y|n|on|off|null|~|=|<<)$/i
/** 数として読まれうる書き出し(.5・1字・.inf など) */
const NUMBER_LIKE = /^[-+]?(?:\.?\d|\.(?:inf|nan)$)/i
/** 先頭に置くと YAML の記号になる文字(i18n-source-scan の簡易トークナイザが正規表現リテラルを
 *  読まないため、引用符を含むこの並びは正規表現ではなく文字列で持つ) */
const LEADING_INDICATOR_CHARS = '-?:,[]{}#&*!|>\'"%@`'
/** フロー({ ... })の中では、どこにあっても囲む文字。フローの区切り(, [ ] { })に加えて、
 *  YAML の記号になりうる文字をすべて数える。パーサによってはフローの中の素の値を ? や : で
 *  切ってしまう(PyYAML は「What time is it?, icon: ...」を読めない)ので、どのパーサでも同じに
 *  読めるよう広めに囲む。先頭の - は LEADING_INDICATOR_CHARS で囲む(途中の - は囲まない)。
 *  引用符を含むので、上と同じく文字列で持つ */
const FLOW_QUOTE_CHARS = '?:#,[]{}&*!|>\'"%@`'
/** 制御文字・改行・BOM(素のままでは書けない) */
const NON_PRINTABLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufeff]/

/**
 * 文字列を YAML のスカラーにする。必要なときだけダブルクォートで囲み、エスケープする。
 * context が 'flow' のときは、FLOW_QUOTE_CHARS の文字がどこかにあれば囲む
 */
export function yamlScalar(value: string, context: 'block' | 'flow' = 'block'): string {
  const needsQuote =
    value === '' ||
    /^\s|\s$/.test(value) ||
    LEADING_INDICATOR_CHARS.includes(value.charAt(0)) ||
    value.includes(':') ||
    value.includes('#') ||
    NON_PRINTABLE.test(value) ||
    YAML_RESERVED_WORD.test(value) ||
    NUMBER_LIKE.test(value) ||
    (context === 'flow' && [...value].some((ch) => FLOW_QUOTE_CHARS.includes(ch)))
  return needsQuote ? doubleQuoted(value) : value
}

function doubleQuoted(value: string): string {
  let out = '"'
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0
    if (ch === '"') out += '\\"'
    else if (ch === '\\') out += '\\\\'
    else if (ch === '\n') out += '\\n'
    else if (ch === '\t') out += '\\t'
    else if (ch === '\r') out += '\\r'
    else if (NON_PRINTABLE.test(ch)) out += `\\u${code.toString(16).padStart(4, '0')}`
    else out += ch
  }
  return `${out}"`
}

/** パネル 1 つを、決まったキー順のフロー形式({ type: ..., label: ... })にする */
function flowPanel(panel: PanelDef): string {
  const fields = panel as unknown as Record<string, string | boolean | undefined>
  const parts: string[] = []
  for (const key of PANEL_KEY_ORDER) {
    const value = fields[key]
    if (value === undefined) continue
    parts.push(`${key}: ${typeof value === 'boolean' ? String(value) : yamlScalar(value, 'flow')}`)
  }
  return `{ ${parts.join(', ')} }`
}

/** パネル定義を YAML の文字列にする(末尾は改行 1 つ) */
export function serializePanelGrid(doc: PanelGridDoc): string {
  const lines: string[] = [
    `format: ${yamlScalar(doc.format)}`,
    `app: ${yamlScalar(doc.app)}`,
    `base: ${yamlScalar(doc.base)}`,
    `locale: ${yamlScalar(doc.locale)}`,
  ]
  if (doc.screens.length === 0) {
    lines.push('screens: []')
  } else {
    lines.push('screens:')
    for (const screen of doc.screens) {
      lines.push(`  - id: ${yamlScalar(screen.id)}`)
      lines.push(`    title: ${yamlScalar(screen.title)}`)
      if (screen.panels.length === 0) {
        lines.push('    panels: []')
        continue
      }
      lines.push('    panels:')
      for (const panel of screen.panels) lines.push(`      - ${flowPanel(panel)}`)
    }
  }
  return `${lines.join('\n')}\n`
}

/** 言語ごとの標準ツリーを YAML の文字列で返す */
export function exportStandardTree(loc: Locale): string {
  return serializePanelGrid(buildStandardTree(loc))
}
