// libra のパネル定義(形式 masumel/1)の置き場(Issue #239 段 2)。
// - 標準ツリー: docs/masumel/libra-standard.{ja,en}.yaml を同梱する(ビルドのときにデータへ変えて埋め込む。
//   scripts/masumel-yaml-plugin.mjs)。画面の言葉と並びの正本はこの 2 つのファイルである
// - 利用者のパネル定義: 設定(`libra`)とは別のキー `libra:panels` に、言語ごとに保存する。
//   あればそれを使い、無ければ標準ツリーを使う。起動のたびに検査し、エラーがあれば標準ツリーで開く
// - 検査の結果を、読める文にする(describeIssue)
// - 介助者メニューの「パネル」タブの編集画面(masumel の共通の部品。段 5)に渡す、libra の決まり
//   (固定マスの名前・変えられない定型文・新しい定型文を入れる位置・痛い場所の既定と説明)
// 検査と YAML の書き出しは、両アプリで共通の masumel(kako-jun/masumel)にある。
//
// 画面の組み立て(固定マス・差し込む項目)は lib/menus.ts が行う。このモジュールは menus.ts を import しない。

import standardJaData from '../../../docs/masumel/libra-standard.ja.yaml'
import standardEnData from '../../../docs/masumel/libra-standard.en.yaml'
import { LOCALES, t, type Locale } from './i18n'
import { isTileIconKey } from './iconKeys'
import { phraseProblemKind } from './phrases'
import {
  LIBRA_RESERVED_NAMES,
  STANDARD_BBS_BOARDS,
  baseRelation,
  checkMasumel,
  compareMasumel,
  summarizeMasumel,
  panelCapacity as masumelCapacity,
  type MasumelCheckOptions,
  type MasumelCheckResult,
  type MasumelDoc,
  type BbsBoard,
  type MasumelIssue,
  type PanelDef,
  type ScreenDef,
} from 'masumel'

/**
 * 標準ツリー自身の名前と版。標準ツリーの base は自分の名前を書く。
 * 版の上げ方: masumel の仕様 §12.2 のとおり、標準ツリーの中身(画面・パネル・文言・アイコン)を
 * 変えたら版を上げる。上げないと、利用者のファイルの base と新しい標準ツリーの違いをアプリが
 * 見分けられず、編集画面の「標準に増えたパネル」を示せない。
 * 2 は #239 段 3 で、ホームの「その他」に「私の言葉」(myPhrases)を足した版。
 * 3 は #239 段 4 で、「私の言葉」の最後にパターン作文の入口(パネルの種類 pattern)を足した版。
 * 4 は #239 段 7 で、「私の言葉」の最後(パターン作文の入口の後ろ)に掲示板の入口(パネルの種類 bbs)を足した版
 */
export const STANDARD_TREE_BASE = 'libra-standard/4'

/** このアプリが知っている標準ツリーの版(古い版の base のファイルも、警告なしで読む) */
export const KNOWN_STANDARD_BASES: readonly string[] = [
  'libra-standard/1',
  'libra-standard/2',
  'libra-standard/3',
  STANDARD_TREE_BASE,
]

/** 利用者のパネル定義の保存キー(設定 `libra` とは別。設計 §4.8) */
export const PANELS_STORAGE_KEY = 'libra:panels'

/** ホームの「その他」の id */
export const HOME_OTHER_SCREEN = 'homeOther'

/**
 * 「私の言葉」の画面の id(#239 段 3)。文字盤で作った文を定型文に登録するときの、既定の置き場
 * (標準ツリーではホームの「その他」の中にあり、最初は空)
 */
export const MY_PHRASES_SCREEN = 'myPhrases'

/**
 * この版の libra が描く builtin の名前。`letters` は文字盤の入口(keyboard と同じ)として描く。
 * ほかの名前は役割が固定マスやほかの入口と重なるので、警告して描かない。編集画面では builtin を足せない
 * (#239 段 5 で決めた。masumel の仕様 11.1)
 */
export const SUPPORTED_BUILTINS: readonly string[] = ['letters']

/** 痛い場所の画面(標準ツリーの id)。編集画面で足した定型文は、ここでは痛みの強さの段を通る */
export const PAIN_SCREENS: readonly string[] = [
  'painLocation',
  'painHead',
  'painBack',
  'painBelly',
  'painArm',
  'painLeg',
]

/**
 * 編集画面で変えられない定型文(画面 id → 定型文の id)。返事の 続けて・やめて・変えて は、
 * はい・いいえ と同じく編集できない(#203 段階 3)。ファイルの上では普通の phrase で、どれが変えられないかは
 * アプリが決める(#239 段 5 で決めた。masumel の仕様 11.1)。編集画面では、固定マスと同じく灰色で、変えられない・
 * 動かせない・消せない
 */
export const LOCKED_PHRASES: Readonly<Record<string, readonly string[]>> = {
  reply: ['continue', 'stop', 'change'],
}

export const LIBRA_CHECK_OPTIONS: MasumelCheckOptions = {
  app: 'libra',
  locales: LOCALES,
  standardBases: KNOWN_STANDARD_BASES,
  isKnownIcon: isTileIconKey,
}

/**
 * libra の検査。masumel の検査(checkMasumel)に、この版の libra だけの規則を足す:
 * - エラー reservedPhrase: はい・いいえ・戻るの固定マスや緊急と取り違える言葉(phraseProblemKind。
 *   編集画面でも保存しない)。取り込んだファイル・保存した値のどちらも、画面に出さないために止める。
 *   標準ツリーと同じ画面・同じパネル(英語の Back = 背中 など)は外す
 * - 警告 builtinUnsupported: この版の libra が描かない builtin
 * - 警告 fixedPanelsChanged: 標準ツリーで位置と有無を変えないパネル(下の画面へ進むパネル・文字盤の入口・パターン作文の入口・
 *   返事の 続けて・やめて・変えて)の並びが、標準ツリーと違う(本人が覚えた場所が変わる。編集画面でも保存はできる)。
 *   掲示板の入口は含めない(知らない人の投稿から本人を守るために、介助者が外す・動かすのは正当なため。要件 §4.8)
 * - 警告 painAskMissing: 痛い場所の画面の定型文に、痛みの強さの段(ask: painIntensity)が無い
 */
export function checkPanels(data: unknown): MasumelCheckResult {
  const result = checkMasumel(data, LIBRA_CHECK_OPTIONS)
  if (!result.doc) return result
  return libraChecks(result, standardTree(result.doc.locale as Locale))
}

/**
 * libra だけの規則(checkPanels の説明)。standard は並びを比べる標準ツリー(標準ツリー自身の検査では自分)。
 * wordExceptions は言葉の規則から外すパネルを持つ木(利用者の定義では標準ツリー、標準ツリー自身の検査では
 * STANDARD_WORD_EXCEPTIONS のパネルだけを残した木)
 */
function libraChecks(
  result: MasumelCheckResult,
  standard: MasumelDoc,
  wordExceptions: MasumelDoc = standard,
): MasumelCheckResult {
  const doc = result.doc as MasumelDoc
  const loc = doc.locale as Locale
  const errors = [...result.errors]
  const warnings = [...result.warnings]
  doc.screens.forEach((screen, i) => {
    const where = { index: i + 1, id: screen.id, title: screen.title }
    const exceptionScreen = findScreen(wordExceptions, screen.id)
    screen.panels.forEach((panel, j) => {
      if (panel.type === 'empty') return
      if (panel.type === 'builtin' && !isLibraReservedName(panel.name)) {
        if (!SUPPORTED_BUILTINS.includes(panel.name)) {
          warnings.push({
            code: 'builtinUnsupported',
            screen: where,
            panel: j + 1,
            detail: { name: panel.name },
          })
        }
      }
      // 予約名の builtin は描かない(reservedBuiltin の警告)ので、言葉は見ない
      if (panel.type === 'builtin' && isLibraReservedName(panel.name)) return
      if (exceptionScreen?.panels.some((s) => samePanelWords(s, panel))) return
      const kind = phraseProblemKind(
        { label: panel.label, text: panel.type === 'phrase' ? panel.text : panel.label },
        loc,
      )
      if (kind !== null) {
        errors.push({
          code: 'reservedPhrase',
          screen: where,
          panel: j + 1,
          detail: { label: panel.label, kind },
        })
      }
    })
    if (PAIN_SCREENS.includes(screen.id)) {
      screen.panels.forEach((panel, j) => {
        if (panel.type === 'phrase' && panel.ask !== 'painIntensity') {
          warnings.push({
            code: 'painAskMissing',
            screen: where,
            panel: j + 1,
            detail: { label: panel.label },
          })
        }
      })
    }
  })
  // 標準ツリーで位置と有無を変えないパネルの並び。標準ツリーの画面ごとに、そのパネルだけを抜き出して比べる。
  // 標準ツリーに無いパネル(取り込んだファイルで足した画面への入口など)は数えない
  standard.screens.forEach((standardScreen) => {
    const expected = standardScreen.panels.filter((p) => fixedKey(standardScreen.id, p) !== null)
    if (expected.length === 0) return
    const keys = new Set(expected.map((p) => fixedKey(standardScreen.id, p)))
    const index = doc.screens.findIndex((s) => s.id === standardScreen.id)
    const actual =
      index < 0
        ? []
        : doc.screens[index].panels
            .map((p) => fixedKey(standardScreen.id, p))
            .filter((k) => k !== null && keys.has(k))
    const same =
      actual.length === expected.length &&
      expected.every((p, k) => fixedKey(standardScreen.id, p) === actual[k])
    if (same) return
    const screen = index < 0 ? standardScreen : doc.screens[index]
    warnings.push({
      code: 'fixedPanelsChanged',
      screen: { index: index + 1, id: screen.id, title: screen.title },
      detail: {
        labels: expected.map((p) => ('label' in p ? p.label : '')).join(LABEL_SEPARATOR[loc]),
        missing: index < 0 ? 1 : 0,
      },
    })
  })
  if (errors.length > result.errors.length) return { doc: null, errors, warnings }
  return { ...result, warnings }
}

/** 予告などと同じ、言語ごとのラベルの区切り */
const LABEL_SEPARATOR: Record<Locale, string> = { ja: '・', en: ', ' }

function isLibraReservedName(name: string): boolean {
  return (LIBRA_RESERVED_NAMES as readonly string[]).includes(name)
}

/** 標準ツリーのパネルと、種類・行き先・言葉が同じか(言葉の規則から外すため) */
function samePanelWords(standard: PanelDef, panel: PanelDef): boolean {
  if (standard.type !== panel.type) return false
  switch (panel.type) {
    case 'phrase':
      return (
        standard.type === 'phrase' &&
        standard.id === panel.id &&
        standard.label === panel.label &&
        standard.text === panel.text
      )
    case 'screen':
      return (
        standard.type === 'screen' && standard.to === panel.to && standard.label === panel.label
      )
    case 'keyboard':
      return standard.type === 'keyboard' && standard.label === panel.label
    case 'pattern':
      return standard.type === 'pattern' && standard.label === panel.label
    case 'bbs':
      return standard.type === 'bbs' && standard.label === panel.label
    case 'builtin':
      return (
        standard.type === 'builtin' &&
        standard.name === panel.name &&
        standard.label === panel.label
      )
    case 'empty':
      return true
  }
}

/**
 * 位置と有無を変えないパネルの見分け(requirements.md §6.1)。該当しなければ null。
 * 下の画面へ進むパネル(行き先で)・文字盤の入口・パターン作文の入口・builtin(名前で)・
 * 変えられない定型文(id と言葉で)。
 * 掲示板の入口(#239 段 7)は含めない。知らない人の投稿から本人を守るために、介助者が外す・動かすのは正当で、
 * 警告で止める理由が無いため(要件 §4.8)
 */
function fixedKey(screenId: string, panel: PanelDef): string | null {
  switch (panel.type) {
    case 'screen':
      return `screen:${panel.to}`
    case 'keyboard':
      return 'keyboard'
    case 'pattern':
      return 'pattern'
    case 'bbs':
      return null
    case 'builtin':
      return `builtin:${panel.name}`
    case 'phrase':
      return (LOCKED_PHRASES[screenId] ?? []).includes(panel.id)
        ? `phrase:${panel.id}:${panel.label}:${panel.text}`
        : null
    case 'empty':
      return null
  }
}

const standardData: Record<Locale, unknown> = { ja: standardJaData, en: standardEnData }
const standardCache: Partial<Record<Locale, MasumelDoc>> = {}

/**
 * 言語ごとの標準ツリー。同梱のファイルも、ほかのファイルと同じ検査を通す(仕様 10.1)。
 * 標準ツリーと比べる規則(checkPanels の説明)は、標準ツリー自身と比べる
 */
export function standardTree(loc: Locale): MasumelDoc {
  const cached = standardCache[loc]
  if (cached) return cached
  const result = checkStandardTree(standardData[loc])
  if (!result.doc || result.doc.locale !== loc || result.warnings.length > 0) {
    // 同梱のファイルが壊れているのは作る側の誤り。ビルド(scripts/masumel-yaml-plugin.mjs)と
    // 単体テスト(panelTree.test.ts)で止める
    throw new Error(`libra: standard tree (${loc}) is invalid`)
  }
  standardCache[loc] = result.doc
  return result.doc
}

/**
 * 標準ツリーで、固定マスと取り違える言葉の規則から外す定型文(画面 id と定型文の id)。
 * 英語の「背中」は Back で、戻る(Back)と同じ綴りになる。固定マスの「戻る」とは構造(位置)で見分ける
 */
export const STANDARD_WORD_EXCEPTIONS: Readonly<
  Record<Locale, readonly { screen: string; id: string }[]>
> = {
  ja: [],
  en: [{ screen: 'painBack', id: 'back' }],
}

/**
 * 標準ツリーの検査(checkPanels と同じ規則)。並びを比べる標準ツリーは自分自身で、言葉の規則から外すのは
 * STANDARD_WORD_EXCEPTIONS の定型文だけ(標準ツリーに取り違える言葉を入れたら止める)。ビルドの検査も使う
 */
export function checkStandardTree(data: unknown): MasumelCheckResult {
  const result = checkMasumel(data, LIBRA_CHECK_OPTIONS)
  if (!result.doc) return result
  const exceptions = STANDARD_WORD_EXCEPTIONS[result.doc.locale as Locale] ?? []
  const wordExceptions: MasumelDoc = {
    ...result.doc,
    screens: result.doc.screens.map((screen) => ({
      ...screen,
      panels: screen.panels.filter(
        (p) =>
          p.type === 'phrase' && exceptions.some((e) => e.screen === screen.id && e.id === p.id),
      ),
    })),
  }
  return libraChecks(result, result.doc, wordExceptions)
}

/** 端末に保存した、言語ごとの利用者のパネル定義 */
export type SavedPanels = Partial<Record<Locale, MasumelDoc>>

/** 保存したパネル定義を読んだ結果 */
export interface SavedPanelsLoad {
  /** 検査を通った言語のパネル定義 */
  saved: SavedPanels
  /** 保存した値はあるが、検査でエラーになった(または言語が合わない)ので、標準ツリーで開く言語 */
  rejected: Locale[]
}

/** 保存キーの生の値(言語 → 保存した値)。無い・読めない・形が違うときは空 */
function readRawPanels(): Record<string, unknown> {
  try {
    const raw = window.localStorage.getItem(PANELS_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    return parsed as Record<string, unknown>
  } catch {
    return {}
  }
}

/**
 * 保存したパネル定義を読む。言語ごとに検査し、エラーがあるもの・言語が合わないものは使わない
 * (その言語は標準ツリーで開き、rejected に入れる。仕様 10.2)。読めない・例外が出るときは空(全部標準ツリー)。
 * 使わない値も保存キーからは消さない(ほかの言語を保存しても残る。saveSavedPanel)
 */
export function loadSavedPanels(): SavedPanelsLoad {
  const raw = readRawPanels()
  const saved: SavedPanels = {}
  const rejected: Locale[] = []
  for (const loc of LOCALES) {
    const data = raw[loc]
    if (data === undefined) continue
    const result = checkPanels(data)
    if (result.doc && result.doc.locale === loc) saved[loc] = result.doc
    else rejected.push(loc)
  }
  return { saved, rejected }
}

/**
 * 1 つの言語のパネル定義を保存する(doc が null ならその言語の保存を消す)。保存キーの生の値を読み直し、
 * その言語だけを書き換える(検査を通らずに使っていない、ほかの言語の値も消さない)。
 * 言語が 1 つも残らなければ保存キーを消す。保存できたら true(例外は握りつぶす)
 */
export function saveSavedPanel(loc: Locale, doc: MasumelDoc | null): boolean {
  try {
    const next = { ...readRawPanels() }
    if (doc) next[loc] = doc
    else delete next[loc]
    if (Object.keys(next).length === 0) window.localStorage.removeItem(PANELS_STORAGE_KEY)
    else window.localStorage.setItem(PANELS_STORAGE_KEY, JSON.stringify(next))
    return true
  } catch {
    return false
  }
}

/** すべての言語のパネル定義の保存を消す(標準ツリーに戻す)。消せたら true(例外は握りつぶす) */
export function clearSavedPanels(): boolean {
  try {
    window.localStorage.removeItem(PANELS_STORAGE_KEY)
    return true
  } catch {
    return false
  }
}

/** 言語の名前(画面の言語で)。取り込みの確認や注意で、どの言語のパネルかを言う */
export function localeName(loc: string): string {
  return loc === 'en' ? t('英語') : t('日本語')
}

/**
 * 保存したパネル定義が検査を通らず、標準ツリーで開いている言語への注意(「使用準備」と「データ」タブ)。
 * 「状態 — 対応」の形(「使用準備」の 1 行と同じ)
 */
export function rejectedPanelsNotice(locales: readonly Locale[]): string {
  return t(
    'パネル: 保存した{languages}のパネルに誤りがあるので、標準のパネルを出しています — 「データ」タブで正しいパネルのファイルを取り込むか、表示する言語を{languages}にして、「パネル」タブの「全部の画面を標準に戻す」で標準に戻してください。',
    { languages: locales.map(localeName).join(t('・')) },
  )
}

/**
 * 同じ注意の「データ」タブ版。そのタブの中で出すので「データ」タブへは送らず、
 * 下の「パネルのファイルを選ぶ」で取り込むように言う。2 つの文に分ける(英語で続けて 1 文にしない)
 */
export function rejectedPanelsDataNotice(locales: readonly Locale[]): string {
  return t(
    '保存した{languages}のパネルに誤りがあるので、標準のパネルを出しています。下の「パネルのファイルを選ぶ」で正しいパネルのファイルを取り込むか、表示する言語を{languages}にして、「パネル」タブの「全部の画面を標準に戻す」で標準に戻してください。',
    { languages: locales.map(localeName).join(t('・')) },
  )
}

/** 取り込む前の確認で、名前を挙げる画面の数の上限。超えた分は数だけを言う */
export const IMPORT_SCREENS_NAMED = 5

/** 画面の題名を並べる(多すぎるときは IMPORT_SCREENS_NAMED 個までと、残りの数) */
function screenNames(screens: readonly { title: string }[]): string {
  const named = screens
    .slice(0, IMPORT_SCREENS_NAMED)
    .map((s) => t('「{title}」', { title: s.title }))
    .join(t('・'))
  const rest = screens.length - IMPORT_SCREENS_NAMED
  return rest > 0 ? t('{named} ほか {count} 個', { named, count: rest }) : named
}

/**
 * 共有されたパネル定義を取り込む前の確認に並べる文(masumel の仕様 11.2)。doc は取り込むファイル、current は
 * 同じ言語の今のパネル定義。ファイルの名前と作った人・画面とパネルの数・元にした標準のパネルの版・今のパネルから
 * 変わることを、1 つずつの文にする。新しい版・知らない版の標準のパネルのことは、検査の警告の文(describeIssue)で言う
 */
export function importSummaryLines(doc: MasumelDoc, current: MasumelDoc): string[] {
  const summary = summarizeMasumel(doc)
  const lines: string[] = []
  if (summary.title !== undefined)
    lines.push(t('ファイルの名前: {title}', { title: summary.title }))
  if (summary.author !== undefined) lines.push(t('作った人: {author}', { author: summary.author }))
  lines.push(
    summary.unusedScreens > 0
      ? t(
          '画面が {screens} 個、パネルが {panels} 個あります。ほかに、どこからも進めない画面が {unused} 個あり、使われません。',
          { screens: summary.screens, panels: summary.panels, unused: summary.unusedScreens },
        )
      : t('画面が {screens} 個、パネルが {panels} 個あります。', {
          screens: summary.screens,
          panels: summary.panels,
        }),
  )
  const relation = baseRelation(doc.base, STANDARD_TREE_BASE)
  if (relation === 'same')
    lines.push(
      t('今のアプリの標準のパネル（{base}）をもとに作られたファイルです。', { base: doc.base }),
    )
  else if (relation === 'older')
    lines.push(
      t(
        '前の版の標準のパネル（{base}）をもとに作られたファイルです。取り込んだあと、「パネル」タブの「標準に増えたパネル」で、標準に新しく増えたパネルを選んで足せます。',
        { base: doc.base },
      ),
    )
  const changes = compareMasumel(current, doc)
  const language = localeName(doc.locale)
  if (changes.same) {
    lines.push(t('今の{language}のパネルと、画面もパネルも同じです。', { language }))
    return lines
  }
  if (changes.added.length > 0)
    lines.push(
      t('増える画面（{count} 個）: {names}', {
        count: changes.added.length,
        names: screenNames(changes.added),
      }),
    )
  if (changes.removed.length > 0)
    lines.push(
      t('なくなる画面（{count} 個）: {names}', {
        count: changes.removed.length,
        names: screenNames(changes.removed),
      }),
    )
  if (changes.changed.length > 0)
    lines.push(
      t('中身が変わる画面（{count} 個）: {names}', {
        count: changes.changed.length,
        names: screenNames(changes.changed),
      }),
    )
  return lines
}

/** その言語で使うパネル定義。保存したものがあればそれ、無ければ標準ツリー */
export function treeFor(saved: SavedPanels, loc: Locale): MasumelDoc {
  return saved[loc] ?? standardTree(loc)
}

/** 画面を id で引く */
export function findScreen(tree: MasumelDoc, id: string): ScreenDef | undefined {
  return tree.screens.find((s) => s.id === id)
}

/**
 * 画面の木の親(画面 id → その画面へ進む screen パネルを持つ画面の id)。
 * ルートからたどり着ける画面だけを持つ(たどり着けない画面は使わない。仕様 10.4)
 */
export function treeParents(tree: MasumelDoc): Map<string, string> {
  const parents = new Map<string, string>()
  const queue = ['home']
  const seen = new Set(queue)
  while (queue.length > 0) {
    const current = queue.shift() as string
    const screen = findScreen(tree, current)
    if (!screen) continue
    for (const panel of screen.panels) {
      if (panel.type === 'screen' && !seen.has(panel.to)) {
        seen.add(panel.to)
        parents.set(panel.to, current)
        queue.push(panel.to)
      }
    }
  }
  return parents
}

// ---- 定型文を足す位置と、画面に置けるパネルの数 ----

/**
 * 定型文より後ろに置くパネルの種類(「その他は最後」#203・定型文の後に自由な文 要件 §2)。
 * 下の画面へ進むパネル(「その他」など)・文字盤の入口・パターン作文の入口(#239 段 4)・掲示板の入口(#239 段 7)・builtin。
 * 定型文を足すとき(編集画面・文字盤やパターン作文で作った文の登録)は、並びの最後に続くこのまとまりの前に入れる
 */
export const TRAILING_PANEL_TYPES: readonly PanelDef['type'][] = [
  'screen',
  'keyboard',
  'pattern',
  'bbs',
  'builtin',
]

/** 並びの最後に続く TRAILING_PANEL_TYPES のまとまりの始まりの添字(まとまりが無ければ panels.length) */
export function trailingStart(panels: readonly PanelDef[]): number {
  let index = panels.length
  while (index > 0 && TRAILING_PANEL_TYPES.includes(panels[index - 1].type)) index--
  return index
}

/**
 * その画面に置けるパネルの数(固定マスを除いた数。仕様 8.1)。アプリが設定で差し込む項目(モールスの入口)は、
 * #239 段 3 から文字盤の行を選ぶ画面(中身をアプリが作る画面)に出るので、パネル定義の画面には数えない
 */
export function panelCapacity(screenId: string): number {
  return masumelCapacity('libra', { id: screenId })
}

// ---- 介助者メニューの「パネル」タブの編集画面(masumel の PanelEditor)に渡す libra の決まり ----

/** 変えられない定型文か(LOCKED_PHRASES) */
export function isLockedPanel(screenId: string, panel: PanelDef): boolean {
  return panel.type === 'phrase' && (LOCKED_PHRASES[screenId] ?? []).includes(panel.id)
}

/** 固定マスの名前(並びの先頭から順に)。ホームは 緊急・もう一度・はい・いいえ、ほかは 戻る・緊急(menus.ts と同じ並び) */
export function fixedPanelLabels(_screen: ScreenDef, isRoot: boolean): string[] {
  return isRoot ? [t('緊急'), t('もう一度'), t('はい'), t('いいえ')] : [t('戻る'), t('緊急')]
}

/**
 * 新しいパネルを入れる添字。定型文は、並びの最後に続く 下の画面へ進むパネル・文字盤の入口・パターン作文の入口・掲示板の入口の
 * まとまりの前に入れる(「その他は最後」#203)。ほかの種類は末尾に足す
 */
export function newPanelIndex(screen: ScreenDef, panel: PanelDef): number {
  return panel.type === 'phrase' ? trailingStart(screen.panels) : screen.panels.length
}

/** 新しいパネルの既定。痛い場所の画面の定型文は、選んだあとに痛みの強さを選ぶ(今までの痛い場所の言葉と同じ) */
export function newPanelDefaults(screenId: string, type: PanelDef['type']): Partial<PanelDef> {
  return type === 'phrase' && PAIN_SCREENS.includes(screenId) ? { ask: 'painIntensity' } : {}
}

/**
 * 編集画面で掲示板のパネルに選べる板(#239 段 7)。libra が知っている板は、標準ツリーの板(masumel の STANDARD_BBS_BOARDS)。
 * 板の名前は表示の言語のもの
 */
export function editorBbsBoards(loc: Locale): BbsBoard[] {
  return STANDARD_BBS_BOARDS.map((board) => ({
    id: board.id,
    name: board.names[loc] ?? board.names.ja ?? board.id,
  }))
}

/** 画面の説明。痛い場所の画面では、強さの付き方を出す */
export function editorScreenNote(screenId: string): string | undefined {
  if (!PAIN_SCREENS.includes(screenId)) return undefined
  return t(
    '痛い場所を選ぶと、続けて強さを選びます。強さは「場所だけ・少し・かなり・とても」の4つです。伝える文に 「痛いです」を含めると「胸がとても痛いです。」のように強さが入ります。含まない文は、句点で終わるなら句点の前に「…変です、とても。」のように、句点がなければ末尾に、とてもと付きます。',
  )
}

/** パネルの説明。痛みの強さの段を通る定型文で、伝える文に「痛いです」が無いときに、強さの付き方を出す */
export function editorPanelNotes(_screenId: string, panel: PanelDef): string[] {
  if (
    panel.type === 'phrase' &&
    panel.ask === 'painIntensity' &&
    panel.text.trim() !== '' &&
    !panel.text.includes('痛いです') &&
    !panel.text.includes('hurts')
  ) {
    return [
      t(
        'この文には「痛いです」が無いので、強さは「、とても」の形で付きます。句点で終わる文は句点の前に、句点がない文は末尾に付きます。',
      ),
    ]
  }
  return []
}

// ---- 検査の結果を読める文にする(仕様 10.3) ----

/** 場所の前置き(画面とパネル)。画面の id・題が読めないときは、何番目の画面かで言う */
function placeOf(issue: MasumelIssue): string {
  const screen = issue.screen
  if (!screen) return ''
  const name =
    screen.id !== undefined && screen.title !== undefined
      ? t('画面『{title}』（{id}）', { title: screen.title, id: screen.id })
      : screen.id !== undefined
        ? t('画面 {id}', { id: screen.id })
        : t('{index} 番目の画面', { index: screen.index })
  if (issue.panel !== undefined)
    return t('{screen}の {n} 番目のパネル: ', { screen: name, n: issue.panel })
  return t('{screen}: ', { screen: name })
}

/** 検査で見つけたこと 1 つを、どこが・なぜ駄目かを書いた 1 つの文にする */
export function describeIssue(issue: MasumelIssue): string {
  // 掲示板のパネルの板のこと(detail.board)は、何番目の板かを場所に足す(#239 段 7)
  const board = issue.detail?.board
  const place =
    board !== undefined
      ? t('{place}{n} 番目の板の ', { place: placeOf(issue), n: Number(board) })
      : placeOf(issue)
  const d = issue.detail ?? {}
  const key = String(d.key ?? '')
  const value = String(d.value ?? '')
  switch (issue.code) {
    case 'notObject':
      return t(
        'ファイルの中身が、パネル定義の形になっていません。最初の行が format: masumel/1 のファイルを選んでください。',
      )
    case 'format':
      return t('ファイルの形式が {value} です。このアプリが読める形式は masumel/1 です。', {
        value,
      })
    case 'app':
      return t('アプリの名前（app）が {value} です。libra のパネル定義を選んでください。', {
        value,
      })
    case 'appMismatch':
      return t('このファイルは {value} のパネル定義です。libra のパネル定義を選んでください。', {
        value,
      })
    case 'missingKey':
      return t('{place}{key} がありません。{key} は必ず書きます。', { place, key })
    case 'unknownKey':
      return t('{place}{key} は、このパネル定義では使えないキーです。消してください。', {
        place,
        key,
      })
    case 'appKey':
      return t('{place}{key} は、libra のパネル定義では使えないキーです。消してください。', {
        place,
        key,
      })
    // 次の 5 つは esuna の規則で、libra の検査では出ない(esuna のファイルは appMismatch で最初に止める)。
    // multipleRoots も esuna だけ: libra のルートは id が home の画面なので、home が 2 つあっても
    // masumel の検査は duplicateScreen だけを返す
    case 'kindValue':
    case 'appPanelType':
    case 'posValue':
    case 'duplicatePos':
    case 'multipleRoots':
    // caregiverMissing も esuna だけ(esuna の介助者メニューへの入口。masumel の仕様 9.6)
    case 'caregiverMissing':
      return t(
        '{place}esuna のパネル定義の書き方があります。libra のパネル定義を選んでください。',
        {
          place,
        },
      )
    case 'notString':
      return t('{place}{key} には、文字を書いてください。', { place, key })
    case 'notText':
      return t('{place}{key} には、空でない文字を書いてください。', { place, key })
    case 'notArray':
      return t('{place}{key} は、- で始まる行の並びにしてください。', { place, key })
    case 'notObjectValue':
      return t('{place}{key} の中身は、「キー: 値」の形にしてください。', { place, key })
    case 'notTrue':
      return t('{place}{key} には true だけを書けます。付けないときは、{key} を消してください。', {
        place,
        key,
      })
    case 'base':
      return t(
        'base の値 {value} は正しくありません。libra のパネル定義では、libra-standard/1 のように、libra-standard/ と版の番号で書きます。',
        { value },
      )
    case 'locale':
      return t('言語（locale）が {value} です。このアプリが持っている言語は {locales} です。', {
        value,
        locales: String(d.locales ?? ''),
      })
    case 'baseUnknown':
      return t(
        'base の標準ツリー {value} を、このアプリは知りません。標準ツリーに増えたパネルを示せません。',
        { value },
      )
    case 'baseNewer':
      return t(
        'このファイルは、新しい版のアプリの標準のパネル {value} をもとに作られています。このアプリが知っているのは {known} までなので、標準に増えたパネルを示せません。アプリを新しくしてから取り込むと、正しく比べられます。',
        { value, known: String(d.known ?? '') },
      )
    case 'screensEmpty':
      return t('画面（screens）が 1 つもありません。')
    case 'idPattern':
      return t(
        '{place}{key} の値 {value} は使えません。英数字で始め、英数字・-・_・. だけで書いてください。',
        { place, key, value },
      )
    case 'duplicateScreen':
      return t(
        '{place}画面の id {value} が、ほかの画面と重なっています。画面の id は重ならないようにしてください。',
        {
          place,
          value: String(d.id ?? ''),
        },
      )
    case 'appScreenId':
      return t(
        '{place}画面の id {value} は、アプリが中身を作る画面の名前なので使えません。ほかの id にしてください。',
        { place, value: String(d.id ?? '') },
      )
    case 'panelType':
      return t(
        '{place}パネルの種類 {value} は、ありません。phrase・screen・keyboard・pattern・bbs・builtin・empty のどれかにしてください。',
        { place, value },
      )
    case 'iconPattern':
      return t(
        '{place}絵の名前（icon）{value} は使えません。小文字の英数字と - だけで書いてください。',
        {
          place,
          value,
        },
      )
    case 'boardsCount':
      return t(
        '{place}掲示板の板が {count} 個あります。板は {min} 個から {max} 個までにしてください。',
        { place, count: Number(d.count), min: Number(d.min), max: Number(d.max) },
      )
    case 'boardId':
      return t(
        '{place}id {value} は、掲示板の板の公開 ID の形ではありません。github-9731ab06 のように、小文字の英数字と、- と 16 進の 8 字で書きます。',
        { place, value },
      )
    case 'duplicateBoard':
      return t('{place}id {id} が、同じパネルのほかの板と重なっています。', {
        place,
        id: String(d.id ?? ''),
      })
    case 'askValue':
      return t(
        '{place}ask の値 {value} は、ありません。libra で使えるのは painIntensity だけです。',
        {
          place,
          value,
        },
      )
    case 'builtinName':
      return t('{place}builtin の名前 {value} は、ありません。{names} のどれかにしてください。', {
        place,
        value,
        names: String(d.names ?? ''),
      })
    case 'tooManyPanels':
      return t(
        '{place}パネルが {count} 個あります。この画面に置けるパネルは {max} 個までです。固定の {fixed} マスと合わせて 8 マスまでです。',
        { place, count: Number(d.count), max: Number(d.max), fixed: Number(d.fixed) },
      )
    // tooManyCells は今の libra では出ない(libra は insertedCells を渡さない。両アプリで共通の検査器 masumel のために残す)
    case 'tooManyCells':
      return t(
        '{place}パネルが {count} 個あります。この画面にはアプリが差し込むマスも {inserted} 個入るので、置けるパネルは {max} 個までです。',
        { place, count: Number(d.count), inserted: Number(d.inserted), max: Number(d.max) },
      )
    case 'noRoot':
      return t('ホームの画面（id が home の画面）がありません。ホームは必ず書きます。')
    case 'targetMissing':
      return t('{place}行き先の画面 {to} が、このファイルにありません。', {
        place,
        to: String(d.to ?? ''),
      })
    case 'appScreenTarget':
      return t(
        '{place}行き先の {to} は、アプリが中身を作る画面なので、画面へ進むパネル（screen）の行き先にできません。',
        { place, to: String(d.to ?? '') },
      )
    case 'rootTargeted':
      return t('{place}ホームの画面は行き先にできません。ホームへは「戻る」で戻ります。', { place })
    case 'multipleParents':
      return t(
        '{place}画面 {to} へ進むパネルが、ほかにもあります。1 つの画面へ進むパネルは 1 つだけにしてください。',
        { place, to: String(d.to ?? '') },
      )
    case 'unreachable':
      return t('{place}ホームからたどり着けないので、この画面は使いません。', { place })
    case 'duplicatePhraseId':
      return t('{place}定型文の id {id} が、同じ画面のほかの定型文と重なっています。', {
        place,
        id: String(d.id ?? ''),
      })
    case 'reservedBuiltin':
      return t('{place}{name} は固定のマスの役割なので、このパネルは使いません。', {
        place,
        name: String(d.name ?? ''),
      })
    case 'iconUnknown':
      return t('{place}絵の名前 {value} を、このアプリは知りません。絵を付けずに出します。', {
        place,
        value,
      })
    case 'builtinUnsupported':
      return t(
        '{place}builtin の {name} は、この版の libra ではまだ使えないので、このパネルは出しません。',
        {
          place,
          name: String(d.name ?? ''),
        },
      )
    case 'reservedPhrase':
      return reservedPhraseText(place, String(d.label ?? ''), String(d.kind ?? ''))
    case 'fixedPanelsChanged':
      return Number(d.missing) === 1
        ? t(
            '{place}この画面がありません。標準のパネルでは、この画面の「{labels}」は場所を変えずに置きます。このまま使えますが、本人が覚えた場所と変わります。',
            { place, labels: String(d.labels ?? '') },
          )
        : t(
            '{place}「{labels}」が、標準のパネルと同じ並びではないか、どれかがありません。このまま使えますが、本人が覚えた場所と変わります。',
            { place, labels: String(d.labels ?? '') },
          )
    case 'painAskMissing':
      return t(
        '{place}痛い場所の画面の「{label}」に、痛みの強さを選ぶ段（ask: painIntensity）がありません。このまま使えますが、選ぶとすぐに伝わります。',
        { place, label: String(d.label ?? '') },
      )
  }
}

/** reservedPhrase(固定マスや緊急と取り違える言葉)の文。kind は phraseProblemKind の値 */
function reservedPhraseText(place: string, label: string, kind: string): string {
  switch (kind) {
    case 'reservedLabel':
      return t(
        '{place}ラベル「{label}」は、はい・いいえ・戻るの固定のマスと取り違えるので使えません。',
        { place, label },
      )
    case 'emergencyLabel':
      return t('{place}ラベル「{label}」は、緊急と取り違えるので使えません。', { place, label })
    case 'emergencyText':
      return t('{place}「{label}」の伝える文は、緊急の表示と同じなので使えません。', {
        place,
        label,
      })
    default:
      return t('{place}「{label}」は、ラベルか伝える文が空白だけなので使えません。', {
        place,
        label,
      })
  }
}

/** 書き出すパネル定義のファイル名。例: libra-panels-ja-2026-12-23.yaml(日付は端末の現地時間) */
export function panelsFileName(loc: Locale, now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `libra-panels-${loc}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.yaml`
}
