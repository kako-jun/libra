// パネル定義(形式 masumel/1)の型・検査・YAML への書き出し(Issue #239 段 2)。
// 仕様の正本は kako-jun/masumel の docs/spec.ja.md(コミット 4ffe395 の時点)。
// パネルの種類 pattern(パターン作文の入口。#239 段 4)は、仕様 §13 が「後の版で中身を決めて足す」としている種類で、
// libra が先に足した。書けるキーは keyboard と同じ(type・label・icon)。仕様の側にも同じ内容を足す。
//
// このモジュールは libra の画面や文言に依らない(i18n も import しない)。検査の結果は、
// 文ではなく「どこで・何が」の形(MasumelIssue)で返し、読める文にするのは呼び出し側
// (lib/panelTree.ts の describeIssue)の役目にしている。両アプリで同じ検査を使うときに、
// kako-jun/masumel へそのまま移せるようにするためである。
//
// 検査するもの(仕様 10 章):
// - JSON Schema(schema/masumel-1.schema.json)が決めている構造の規則。JSON Schema の検査器(ajv など)は
//   使わず、同じ規則をここに書く(PWA の大きさを増やさないため)
// - Schema で表せない木の規則(画面の id の重なり・行き先の画面・ルート・親が 1 つ・たどり着けない画面・
//   同じ画面の定型文の id の重なり・予約名・絵の名前・言語・標準ツリーの版・
//   アプリが中身を作る画面の名前(画面の id と行き先に使えない))
// 今は libra の規則だけを書く(esuna の規則 kind・pos は、esuna で使うときに足す)。
// esuna のファイルは「別のアプリのファイル」として、最初に止める。

/** 形式の名前と版 */
export const MASUMEL_FORMAT = 'masumel/1'

export const PANEL_TYPES = ['phrase', 'screen', 'keyboard', 'pattern', 'builtin', 'empty'] as const
export type PanelType = (typeof PANEL_TYPES)[number]

export interface PhrasePanel {
  type: 'phrase'
  id: string
  label: string
  text: string
  ask?: string
  urgent?: true
  icon?: string
}

export interface ScreenPanel {
  type: 'screen'
  to: string
  label: string
  icon?: string
}

export interface KeyboardPanel {
  type: 'keyboard'
  label: string
  icon?: string
}

/** パターン作文の入口(#239 段 4)。段と選択肢はアプリが作る */
export interface PatternPanel {
  type: 'pattern'
  label: string
  icon?: string
}

export interface BuiltinPanel {
  type: 'builtin'
  name: string
  label: string
  icon?: string
}

export interface EmptyPanel {
  type: 'empty'
}

export type PanelDef =
  | PhrasePanel
  | ScreenPanel
  | KeyboardPanel
  | PatternPanel
  | BuiltinPanel
  | EmptyPanel

export interface ScreenDef {
  id: string
  title: string
  panels: PanelDef[]
}

export interface MasumelMeta {
  title?: string
  author?: string
}

export interface MasumelDoc {
  format: string
  app: string
  base: string
  locale: string
  meta?: MasumelMeta
  screens: ScreenDef[]
}

/** libra の builtin の名前(仕様 8.3) */
export const LIBRA_BUILTIN_NAMES = [
  'urgentDetail',
  'emergencyRelease',
  'painIntensity',
  'letters',
  'lettersRow',
  'morse',
] as const
/** libra の予約名(固定マスの役割。仕様 7.1) */
export const LIBRA_RESERVED_NAMES = ['emergency', 'repeat', 'yes', 'no', 'back'] as const
/** libra の伝える前の段(仕様 6.2 の ask) */
export const LIBRA_ASK_NAMES = ['painIntensity'] as const
/** libra のルート画面の id */
export const LIBRA_ROOT = 'home'
/** libra の 1 画面のマス(固定マスを含む) */
export const LIBRA_CELLS = 8
/** libra の固定マスの数(ホームは 緊急・もう一度・はい・いいえ、ほかは 戻る・緊急) */
export const LIBRA_FIXED_CELLS = { root: 4, other: 2 } as const

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const ICON_PATTERN = /^[a-z0-9][a-z0-9-]*$/
const LOCALE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/
const BASE_PATTERN = /^(libra|esuna)-standard\/[1-9][0-9]*$/

const TOP_KEYS = ['format', 'app', 'base', 'locale', 'meta', 'screens'] as const
const META_KEYS = ['title', 'author'] as const
const SCREEN_KEYS = ['id', 'title', 'panels'] as const
/** 種類ごとに書けるキー(仕様 6.2。libra は pos を書かない) */
const PANEL_KEYS: Record<PanelType, readonly string[]> = {
  phrase: ['type', 'id', 'label', 'text', 'ask', 'urgent', 'icon'],
  screen: ['type', 'to', 'label', 'icon'],
  keyboard: ['type', 'label', 'icon'],
  pattern: ['type', 'label', 'icon'],
  builtin: ['type', 'name', 'label', 'icon'],
  empty: ['type'],
}
/** 種類ごとの必須のキー */
const PANEL_REQUIRED: Record<PanelType, readonly string[]> = {
  phrase: ['type', 'id', 'label', 'text'],
  screen: ['type', 'to', 'label'],
  keyboard: ['type', 'label'],
  pattern: ['type', 'label'],
  builtin: ['type', 'name', 'label'],
  empty: ['type'],
}

/** 見つけたことの種類 */
export type MasumelIssueCode =
  | 'notObject'
  | 'format'
  | 'app'
  | 'appMismatch'
  | 'missingKey'
  | 'unknownKey'
  | 'notString'
  | 'notText'
  | 'notArray'
  | 'notObjectValue'
  | 'notTrue'
  | 'base'
  | 'locale'
  | 'baseUnknown'
  | 'screensEmpty'
  | 'idPattern'
  | 'duplicateScreen'
  /** 画面の id が、中身をアプリが作る画面の名前(LIBRA_BUILTIN_NAMES)と同じ */
  | 'appScreenId'
  | 'panelType'
  | 'iconPattern'
  | 'askValue'
  | 'builtinName'
  | 'tooManyPanels'
  | 'tooManyCells'
  | 'noRoot'
  | 'targetMissing'
  /** screen パネルの行き先が、中身をアプリが作る画面の名前(LIBRA_BUILTIN_NAMES) */
  | 'appScreenTarget'
  | 'rootTargeted'
  | 'multipleParents'
  | 'unreachable'
  | 'duplicatePhraseId'
  | 'reservedBuiltin'
  | 'iconUnknown'
  /** 呼び出し側(アプリ)が足す警告。detail.name に名前を入れる */
  | 'builtinUnsupported'
  /** 呼び出し側(アプリ)が足すエラー。固定マスや緊急と取り違える言葉。detail.label・detail.kind */
  | 'reservedPhrase'
  /** 呼び出し側(アプリ)が足す警告。標準ツリーで位置と有無を変えないパネルの並びが違う。detail.labels */
  | 'fixedPanelsChanged'
  /** 呼び出し側(アプリ)が足す警告。痛い場所の画面の定型文に、痛みの強さの段(ask)が無い。detail.label */
  | 'painAskMissing'

/** 見つけたこと 1 つ。場所(画面・パネル)と、理由の値を持つ。文にするのは呼び出し側 */
export interface MasumelIssue {
  code: MasumelIssueCode
  /** 画面の場所。screenIndex は screens の先頭を 1 とした番号。id・title は読めたときだけ */
  screen?: { index: number; id?: string; title?: string }
  /** パネルの場所。panels の先頭を 1 とした番号(libra の「何番目のパネル」) */
  panel?: number
  /** 理由に使う値(キーの名前・書いてあった値・上限など) */
  detail?: Record<string, string | number>
}

export interface MasumelCheckOptions {
  /** このアプリの名前。ファイルの app が違えば、そこで止める */
  app: 'libra'
  /** このアプリが持っている言語 */
  locales: readonly string[]
  /** このアプリが知っている標準ツリーの名前と版(例 libra-standard/1) */
  standardBases: readonly string[]
  /** このアプリが知っている絵の名前か。知らない名前は警告 */
  isKnownIcon: (name: string) => boolean
  /** 画面にアプリが差し込む項目の数(仕様 7.2)。8 マスの上限に数える */
  insertedCells?: (screenId: string) => number
}

export interface MasumelCheckResult {
  /** エラーが無ければ、読み込んだパネル定義。エラーがあれば null */
  doc: MasumelDoc | null
  errors: MasumelIssue[]
  warnings: MasumelIssue[]
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

/**
 * パネル定義を検査する(仕様 10 章)。data は YAML を読んだあとのデータ。
 * エラーも警告も全部集めて返す(最初の 1 つで止めない)。ただし、ファイルの形が全く違う
 * (オブジェクトでない)ときと、別のアプリのファイルのときは、そこで止める。
 */
export function checkMasumel(data: unknown, options: MasumelCheckOptions): MasumelCheckResult {
  const errors: MasumelIssue[] = []
  const warnings: MasumelIssue[] = []
  const fail = (): MasumelCheckResult => ({ doc: null, errors, warnings })

  if (!isPlainObject(data)) {
    errors.push({ code: 'notObject' })
    return fail()
  }

  // ---- トップ ----
  if (data.format === undefined) errors.push({ code: 'missingKey', detail: { key: 'format' } })
  else if (data.format !== MASUMEL_FORMAT)
    errors.push({ code: 'format', detail: { value: String(data.format) } })

  if (data.app === undefined) errors.push({ code: 'missingKey', detail: { key: 'app' } })
  else if (data.app !== 'libra' && data.app !== 'esuna')
    errors.push({ code: 'app', detail: { value: String(data.app) } })
  else if (data.app !== options.app) {
    errors.push({ code: 'appMismatch', detail: { value: data.app, app: options.app } })
    return fail()
  }

  for (const key of Object.keys(data)) {
    if (!(TOP_KEYS as readonly string[]).includes(key))
      errors.push({ code: 'unknownKey', detail: { key } })
  }

  if (data.base === undefined) errors.push({ code: 'missingKey', detail: { key: 'base' } })
  else if (
    typeof data.base !== 'string' ||
    !BASE_PATTERN.test(data.base) ||
    !data.base.startsWith(`${options.app}-standard/`)
  )
    errors.push({ code: 'base', detail: { value: String(data.base), app: options.app } })
  else if (!options.standardBases.includes(data.base))
    warnings.push({ code: 'baseUnknown', detail: { value: data.base } })

  if (data.locale === undefined) errors.push({ code: 'missingKey', detail: { key: 'locale' } })
  else if (
    typeof data.locale !== 'string' ||
    !LOCALE_PATTERN.test(data.locale) ||
    !options.locales.includes(data.locale)
  )
    errors.push({
      code: 'locale',
      detail: { value: String(data.locale), locales: options.locales.join(', ') },
    })

  if (data.meta !== undefined) {
    if (!isPlainObject(data.meta)) {
      errors.push({ code: 'notObjectValue', detail: { key: 'meta' } })
    } else {
      for (const [key, value] of Object.entries(data.meta)) {
        if (!(META_KEYS as readonly string[]).includes(key))
          errors.push({ code: 'unknownKey', detail: { key: `meta.${key}` } })
        else if (typeof value !== 'string')
          errors.push({ code: 'notString', detail: { key: `meta.${key}` } })
      }
    }
  }

  if (data.screens === undefined) {
    errors.push({ code: 'missingKey', detail: { key: 'screens' } })
    return fail()
  }
  if (!Array.isArray(data.screens)) {
    errors.push({ code: 'notArray', detail: { key: 'screens' } })
    return fail()
  }
  if (data.screens.length === 0) {
    errors.push({ code: 'screensEmpty' })
    return fail()
  }

  // ---- 画面とパネル(構造) ----
  const screens = data.screens as unknown[]
  /** 構造の検査を通った画面だけ(木の検査に使う) */
  const okScreens: { def: ScreenDef; where: { index: number; id: string; title: string } }[] = []
  const seenIds = new Set<string>()
  screens.forEach((raw, i) => {
    const index = i + 1
    if (!isPlainObject(raw)) {
      errors.push({ code: 'notObjectValue', screen: { index }, detail: { key: 'screens' } })
      return
    }
    const id = typeof raw.id === 'string' ? raw.id : undefined
    const title = typeof raw.title === 'string' ? raw.title : undefined
    const where = { index, ...(id !== undefined ? { id } : {}), ...(title ? { title } : {}) }
    let screenOk = true
    for (const key of Object.keys(raw)) {
      if (!(SCREEN_KEYS as readonly string[]).includes(key)) {
        errors.push({ code: 'unknownKey', screen: where, detail: { key } })
        screenOk = false
      }
    }
    if (raw.id === undefined) {
      errors.push({ code: 'missingKey', screen: where, detail: { key: 'id' } })
      screenOk = false
    } else if (typeof raw.id !== 'string' || !ID_PATTERN.test(raw.id)) {
      errors.push({
        code: 'idPattern',
        screen: where,
        detail: { key: 'id', value: String(raw.id) },
      })
      screenOk = false
    } else if (seenIds.has(raw.id)) {
      errors.push({ code: 'duplicateScreen', screen: where, detail: { id: raw.id } })
      screenOk = false
    } else if ((LIBRA_BUILTIN_NAMES as readonly string[]).includes(raw.id)) {
      // libra: 中身をアプリが作る画面(緊急の詳細・緊急を解除など)と同じ id の画面は作れない。
      // 作れると、screen パネルから緊急の手順を通らずに緊急を解除の画面へ進めてしまう(仕様 8.3)
      errors.push({ code: 'appScreenId', screen: where, detail: { id: raw.id } })
      seenIds.add(raw.id)
      screenOk = false
    } else {
      seenIds.add(raw.id)
    }
    if (raw.title === undefined) {
      errors.push({ code: 'missingKey', screen: where, detail: { key: 'title' } })
      screenOk = false
    } else if (!isText(raw.title)) {
      errors.push({ code: 'notText', screen: where, detail: { key: 'title' } })
      screenOk = false
    }
    if (raw.panels === undefined) {
      errors.push({ code: 'missingKey', screen: where, detail: { key: 'panels' } })
      return
    }
    if (!Array.isArray(raw.panels)) {
      errors.push({ code: 'notArray', screen: where, detail: { key: 'panels' } })
      return
    }
    const panels: PanelDef[] = []
    const phraseIds = new Set<string>()
    ;(raw.panels as unknown[]).forEach((p, j) => {
      const panel = checkPanel(p, { screen: where, panel: j + 1 }, errors, warnings, options)
      if (!panel) {
        screenOk = false
        return
      }
      if (panel.type === 'phrase') {
        if (phraseIds.has(panel.id)) {
          errors.push({
            code: 'duplicatePhraseId',
            screen: where,
            panel: j + 1,
            detail: { id: panel.id },
          })
          screenOk = false
        }
        phraseIds.add(panel.id)
      }
      panels.push(panel)
    })
    // libra: 固定マスを含めて 8 マスまで(仕様 8.1)。アプリが差し込む項目も数える
    const isRoot = raw.id === LIBRA_ROOT
    const fixed = isRoot ? LIBRA_FIXED_CELLS.root : LIBRA_FIXED_CELLS.other
    const maxPanels = LIBRA_CELLS - fixed
    const count = (raw.panels as unknown[]).length
    const inserted = typeof raw.id === 'string' ? (options.insertedCells?.(raw.id) ?? 0) : 0
    if (count > maxPanels) {
      errors.push({
        code: 'tooManyPanels',
        screen: where,
        detail: { count, max: maxPanels, fixed },
      })
      screenOk = false
    } else if (inserted > 0 && count + inserted > maxPanels) {
      errors.push({
        code: 'tooManyCells',
        screen: where,
        detail: { count, max: maxPanels - inserted, inserted },
      })
      screenOk = false
    }
    if (screenOk && id !== undefined && title !== undefined) {
      okScreens.push({ def: { id, title, panels }, where: { index, id, title } })
    }
  })

  // ---- 木 ----
  const byId = new Map(okScreens.map((s) => [s.def.id, s]))
  const allIds = new Set(
    screens
      .filter(isPlainObject)
      .map((s) => s.id)
      .filter((id): id is string => typeof id === 'string'),
  )
  if (!allIds.has(LIBRA_ROOT)) errors.push({ code: 'noRoot' })
  const parents = new Map<string, number>()
  for (const { def, where } of okScreens) {
    def.panels.forEach((panel, j) => {
      if (panel.type !== 'screen') return
      if ((LIBRA_BUILTIN_NAMES as readonly string[]).includes(panel.to)) {
        // libra: 中身をアプリが作る画面へは、screen パネルからは進めない(入口は builtin・keyboard)
        errors.push({
          code: 'appScreenTarget',
          screen: where,
          panel: j + 1,
          detail: { to: panel.to },
        })
        return
      }
      if (!allIds.has(panel.to)) {
        errors.push({
          code: 'targetMissing',
          screen: where,
          panel: j + 1,
          detail: { to: panel.to },
        })
        return
      }
      if (panel.to === LIBRA_ROOT) {
        errors.push({ code: 'rootTargeted', screen: where, panel: j + 1, detail: { to: panel.to } })
        return
      }
      const seen = parents.get(panel.to) ?? 0
      if (seen >= 1) {
        errors.push({
          code: 'multipleParents',
          screen: where,
          panel: j + 1,
          detail: { to: panel.to },
        })
      }
      parents.set(panel.to, seen + 1)
    })
  }

  if (errors.length > 0) return fail()

  // ルートからたどり着けない画面は警告(使わない)
  const reached = new Set<string>([LIBRA_ROOT])
  const queue = [LIBRA_ROOT]
  while (queue.length > 0) {
    const current = byId.get(queue.shift() as string)
    if (!current) continue
    for (const panel of current.def.panels) {
      if (panel.type === 'screen' && !reached.has(panel.to)) {
        reached.add(panel.to)
        queue.push(panel.to)
      }
    }
  }
  for (const { def, where } of okScreens) {
    if (!reached.has(def.id)) warnings.push({ code: 'unreachable', screen: where })
  }

  const doc: MasumelDoc = {
    format: data.format as string,
    app: data.app as string,
    base: data.base as string,
    locale: data.locale as string,
    ...(isPlainObject(data.meta) ? { meta: { ...(data.meta as MasumelMeta) } } : {}),
    screens: okScreens.map((s) => s.def),
  }
  return { doc, errors, warnings }
}

/** パネル 1 つの構造を検査する。通れば正規化したパネル、通らなければ null */
function checkPanel(
  raw: unknown,
  where: { screen: MasumelIssue['screen']; panel: number },
  errors: MasumelIssue[],
  warnings: MasumelIssue[],
  options: MasumelCheckOptions,
): PanelDef | null {
  const at = { screen: where.screen, panel: where.panel }
  if (!isPlainObject(raw)) {
    errors.push({ ...at, code: 'notObjectValue', detail: { key: 'panels' } })
    return null
  }
  if (raw.type === undefined) {
    errors.push({ ...at, code: 'missingKey', detail: { key: 'type' } })
    return null
  }
  if (typeof raw.type !== 'string' || !(PANEL_TYPES as readonly string[]).includes(raw.type)) {
    errors.push({ ...at, code: 'panelType', detail: { value: String(raw.type) } })
    return null
  }
  const type = raw.type as PanelType
  let ok = true
  for (const key of Object.keys(raw)) {
    if (!PANEL_KEYS[type].includes(key)) {
      errors.push({ ...at, code: 'unknownKey', detail: { key } })
      ok = false
    }
  }
  for (const key of PANEL_REQUIRED[type]) {
    if (raw[key] === undefined) {
      errors.push({ ...at, code: 'missingKey', detail: { key } })
      ok = false
    }
  }
  if (!ok) return null

  const text = (key: 'label' | 'text'): boolean => {
    if (isText(raw[key])) return true
    errors.push({ ...at, code: 'notText', detail: { key } })
    return false
  }
  const icon = (): boolean => {
    if (raw.icon === undefined) return true
    if (typeof raw.icon !== 'string' || !ICON_PATTERN.test(raw.icon)) {
      errors.push({ ...at, code: 'iconPattern', detail: { value: String(raw.icon) } })
      return false
    }
    if (!options.isKnownIcon(raw.icon))
      warnings.push({ ...at, code: 'iconUnknown', detail: { value: raw.icon } })
    return true
  }
  const withIcon = <T extends object>(panel: T): T =>
    typeof raw.icon === 'string' ? { ...panel, icon: raw.icon } : panel

  switch (type) {
    case 'phrase': {
      if (typeof raw.id !== 'string' || !ID_PATTERN.test(raw.id)) {
        errors.push({ ...at, code: 'idPattern', detail: { key: 'id', value: String(raw.id) } })
        ok = false
      }
      ok = text('label') && ok
      ok = text('text') && ok
      if (
        raw.ask !== undefined &&
        (typeof raw.ask !== 'string' || !(LIBRA_ASK_NAMES as readonly string[]).includes(raw.ask))
      ) {
        errors.push({ ...at, code: 'askValue', detail: { value: String(raw.ask) } })
        ok = false
      }
      if (raw.urgent !== undefined && raw.urgent !== true) {
        errors.push({ ...at, code: 'notTrue', detail: { key: 'urgent' } })
        ok = false
      }
      ok = icon() && ok
      if (!ok) return null
      return withIcon<PhrasePanel>({
        type,
        id: raw.id as string,
        label: raw.label as string,
        text: raw.text as string,
        ...(raw.ask !== undefined ? { ask: raw.ask as string } : {}),
        ...(raw.urgent === true ? { urgent: true as const } : {}),
      })
    }
    case 'screen': {
      if (typeof raw.to !== 'string' || !ID_PATTERN.test(raw.to)) {
        errors.push({ ...at, code: 'idPattern', detail: { key: 'to', value: String(raw.to) } })
        ok = false
      }
      ok = text('label') && ok
      ok = icon() && ok
      if (!ok) return null
      return withIcon<ScreenPanel>({ type, to: raw.to as string, label: raw.label as string })
    }
    case 'keyboard': {
      ok = text('label') && ok
      ok = icon() && ok
      if (!ok) return null
      return withIcon<KeyboardPanel>({ type, label: raw.label as string })
    }
    case 'pattern': {
      ok = text('label') && ok
      ok = icon() && ok
      if (!ok) return null
      return withIcon<PatternPanel>({ type, label: raw.label as string })
    }
    case 'builtin': {
      const names = [...LIBRA_BUILTIN_NAMES, ...LIBRA_RESERVED_NAMES] as readonly string[]
      if (typeof raw.name !== 'string' || !names.includes(raw.name)) {
        errors.push({
          ...at,
          code: 'builtinName',
          detail: { value: String(raw.name), names: LIBRA_BUILTIN_NAMES.join(', ') },
        })
        ok = false
      } else if ((LIBRA_RESERVED_NAMES as readonly string[]).includes(raw.name)) {
        warnings.push({ ...at, code: 'reservedBuiltin', detail: { name: raw.name } })
      }
      ok = text('label') && ok
      ok = icon() && ok
      if (!ok) return null
      return withIcon<BuiltinPanel>({ type, name: raw.name as string, label: raw.label as string })
    }
    case 'empty':
      return { type }
  }
}

// ---- YAML の書き出し(ライブラリは使わない。決まった順・決まったクォート規則) ----

/** パネルのキーの並び順(仕様 3 章の勧める順。libra は pos を書かない) */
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
export function serializeMasumel(doc: MasumelDoc): string {
  const lines: string[] = [
    `format: ${yamlScalar(doc.format)}`,
    `app: ${yamlScalar(doc.app)}`,
    `base: ${yamlScalar(doc.base)}`,
    `locale: ${yamlScalar(doc.locale)}`,
  ]
  const meta = doc.meta
  if (meta && (meta.title !== undefined || meta.author !== undefined)) {
    lines.push('meta:')
    if (meta.title !== undefined) lines.push(`  title: ${yamlScalar(meta.title)}`)
    if (meta.author !== undefined) lines.push(`  author: ${yamlScalar(meta.author)}`)
  }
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
