// 介助者設定の localStorage 読み書き・検証。
// 正本: docs/requirements.md §3.3, §6

import { PHRASES_VERSION, PHRASE_GROUPS, normalizePhraseSets, type PhraseSets } from './phrases'
import type { Locale } from './i18n'
import type { ActivateOn } from './switchInput'
import {
  SCAN_SIGNAL_MODES,
  HAPTIC_STRENGTHS,
  type ScanSignalMode,
  type HapticStrength,
} from './feedback'

export type VoiceMode = 'off' | 'tone' | 'short' | 'full'

/** Issue #3: 介助者設定の文字サイズ。タイル・見出しの clamp() 基準値を切り替える */
export type FontSize = 'standard' | 'large' | 'xlarge'

/** Issue #3: 表示(明暗)テーマ。auto は端末の prefers-color-scheme に追従する */
export type Theme = 'light' | 'dark' | 'auto'

/** Issue #181: 画面を押したときの扱い。tile=押した場所のパネルを選ぶ(既定)、anywhere=どこを押しても黄色を選ぶ */
export type PressMode = 'tile' | 'anywhere'

export interface Settings {
  /** スキャン間隔(ms)。既定 1500、範囲 500〜5000 */
  intervalMs: number
  /** 先頭待機の倍率（先頭待機 = intervalMs * headHoldMultiplier）。既定 4/3(間隔 1.5 秒で 2.0 秒。Issue #92)、範囲 1〜5 */
  headHoldMultiplier: number
  /** 連打無視(ms)。既定 500、範囲 DEBOUNCE_MS_MIN(100)〜3000 */
  debounceMs: number
  /** Issue #6: 押下時間の下限(ms)。この時間以上押し続けたときだけオン。既定 0、範囲 0〜2000 */
  minHoldMs: number
  /** Issue #6: 決定のタイミング。既定 press(押した瞬間) */
  activateOn: ActivateOn
  /** Issue #181: 画面を押したとき。既定 tile(押した場所のパネルを選ぶ)。anywhere はパネル上も含め、どこを押しても黄色を選ぶ */
  pressMode: PressMode
  /** Issue #13: 本人への触覚フィードバック(振動)。既定 ON */
  hapticsEnabled: boolean
  /** 振動の強さ(パターンの振動する長さ)。既定 standard */
  hapticsStrength: HapticStrength
  /** Issue #219: 黄色い枠が移るときの知らせ方。既定 sound(音で知らせる)。振動は音の代わり */
  scanSignalMode: ScanSignalMode
  /** Issue #14: モールス入力を使うか。既定 OFF(上級者向け。ホームに入口が出るのは ON のときだけ) */
  morseEnabled: boolean
  /** モールス: 長押し(－)とみなす押下時間(ms)。既定 500、範囲 150〜1500 */
  morseDashMs: number
  /** モールス: 無入力でこの時間が経つと1文字を確定する(ms)。既定 1500、範囲 500〜3000 */
  morseLetterGapMs: number
  /** モールス: 無入力でこの時間が経つと語の区切りを入れる(ms)。既定 4000、範囲 1500〜8000 */
  morseWordGapMs: number
  /** 聴覚スキャン（カーソル移動ごとに項目名を読む）。既定 OFF */
  auditoryScan: boolean
  /** 読み上げモード。既定 OFF */
  voiceMode: VoiceMode
  /** 文字サイズ。既定 standard */
  fontSize: FontSize
  /** 高コントラスト。既定 OFF。ライト/ダークいずれのテーマにも重ねて効く */
  highContrast: boolean
  /** 表示(明暗)テーマ。既定 auto(端末の設定に追従) */
  theme: Theme
  /**
   * 表示・読み上げの言語(Issue #208)。キーが無い保存値は「未設定」で、起動時に端末の言語から
   * 決める(detectLocale)。後方互換のため既定値オブジェクトには undefined で持つ。
   * 設定の書き出し・取り込みには含めない(取り込みで言語が勝手に変わらないようにするため。
   * exportSettingsJson / parseBackup を見る)
   */
  locale?: Locale
  /** Issue #8: 介助者が編集した定型フレーズ(日本語の編集)。キーが無いグループは既定のプリセット */
  phrases: PhraseSets
  /**
   * 英語で編集した定型フレーズ(Issue #208)。編集は言語ごとに分けて持つ: 日本語の編集は
   * `phrases`、英語の編集はここ。旧保存値(日本語だけだった頃の編集)は `phrases` にあるので、
   * そのまま日本語の編集として扱われる(移行処理は要らない)
   */
  phrasesEn: PhraseSets
  /**
   * フレーズ保存値の世代の印(Issue #46)。印が古い・無い保存値と取り込みJSONだけを一度だけ昇格し、
   * 昇格後は PHRASES_VERSION を保存・書き出しして、以降は昇格しない
   */
  phrasesVersion: number
}

export const DEFAULT_SETTINGS: Settings = {
  intervalMs: 1500,
  headHoldMultiplier: 4 / 3,
  debounceMs: 500,
  minHoldMs: 0,
  activateOn: 'press',
  pressMode: 'tile',
  hapticsEnabled: true,
  hapticsStrength: 'standard',
  scanSignalMode: 'sound',
  morseEnabled: false,
  morseDashMs: 500,
  morseLetterGapMs: 1500,
  morseWordGapMs: 4000,
  auditoryScan: false,
  voiceMode: 'off',
  fontSize: 'standard',
  highContrast: false,
  theme: 'auto',
  // locale はキー自体は持つが値は未設定(undefined)。保存値にキーが無いのと同じ扱いにする
  locale: undefined,
  phrases: {},
  phrasesEn: {},
  phrasesVersion: PHRASES_VERSION,
}

const STORAGE_KEY = 'libra'

/** タブごとに初期値へ戻せる設定のまとまり(Issue #117)。介助者メニューのタブ id と同じ名前 */
export type SettingsSection = 'scan' | 'input' | 'feedback' | 'display' | 'phrases'

/** 各まとまりに属する設定キー。全キーがどれか1つだけに属する(テストで検査しやすいよう一覧で持つ) */
export const SETTINGS_SECTION_KEYS: Record<SettingsSection, readonly (keyof Settings)[]> = {
  scan: [
    'intervalMs',
    'headHoldMultiplier',
    'debounceMs',
    'minHoldMs',
    'activateOn',
    'pressMode',
    'auditoryScan',
  ],
  input: ['morseEnabled', 'morseDashMs', 'morseLetterGapMs', 'morseWordGapMs'],
  feedback: ['voiceMode', 'hapticsEnabled', 'hapticsStrength', 'scanSignalMode'],
  display: ['fontSize', 'theme', 'highContrast', 'locale'],
  phrases: ['phrases', 'phrasesEn', 'phrasesVersion'],
}

/** 指定したまとまりの設定だけを初期値に戻した設定を返す。ほかのまとまりは変えない */
export function resetSettingsSection(settings: Settings, section: SettingsSection): Settings {
  const next: Settings = { ...settings }
  for (const key of SETTINGS_SECTION_KEYS[section]) {
    ;(next as Record<keyof Settings, unknown>)[key] = DEFAULT_SETTINGS[key]
  }
  // normalizeSettings と同じ不変条件(語の区切りは文字の確定より長い)は、初期値どうしなので保たれる
  return next
}

/** 連打無視の下限(ms。Issue #164)。0 にはできない。介助者メニューのスライダーの下限もこれを使う */
export const DEBOUNCE_MS_MIN = 100
/** 語の区切りは、文字の確定よりこれだけ長くする(ms) */
export const MORSE_WORD_GAP_MARGIN_MS = 500

type NumberKey =
  | 'intervalMs'
  | 'headHoldMultiplier'
  | 'debounceMs'
  | 'minHoldMs'
  | 'morseDashMs'
  | 'morseLetterGapMs'
  | 'morseWordGapMs'
type EnumKey =
  | 'activateOn'
  | 'pressMode'
  | 'hapticsStrength'
  | 'scanSignalMode'
  | 'voiceMode'
  | 'fontSize'
  | 'theme'
type BooleanKey = 'hapticsEnabled' | 'morseEnabled' | 'auditoryScan' | 'highContrast'

/**
 * 項目ごとの定義(範囲・選択肢)。これが唯一の正本で、normalizeSettings(丸め)と
 * 取り込みの検査(isAcceptedValue)の両方がここを引く。範囲は生の値に対する定義で、
 * 項目どうしの組み合わせ(語の区切り ≧ 文字の確定 + 余白)は取り込み後の normalizeSettings が引き上げる。
 */
export const NUMBER_RANGES: Record<NumberKey, { min: number; max: number }> = {
  intervalMs: { min: 500, max: 5000 },
  headHoldMultiplier: { min: 1, max: 5 },
  debounceMs: { min: DEBOUNCE_MS_MIN, max: 3000 },
  minHoldMs: { min: 0, max: 2000 },
  morseDashMs: { min: 150, max: 1500 },
  morseLetterGapMs: { min: 500, max: 3000 },
  morseWordGapMs: { min: 1500, max: 8000 },
}

export const ENUM_OPTIONS: Record<EnumKey, readonly string[]> = {
  activateOn: ['press', 'release'] satisfies ActivateOn[],
  pressMode: ['tile', 'anywhere'] satisfies PressMode[],
  hapticsStrength: HAPTIC_STRENGTHS,
  scanSignalMode: SCAN_SIGNAL_MODES,
  voiceMode: ['off', 'tone', 'short', 'full'] satisfies VoiceMode[],
  fontSize: ['standard', 'large', 'xlarge'] satisfies FontSize[],
  theme: ['light', 'dark', 'auto'] satisfies Theme[],
}

function inNumberRange(key: NumberKey, value: unknown): value is number {
  const { min, max } = NUMBER_RANGES[key]
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

/** 連打無視は、下限未満の数値(以前の設定の 0 など)を既定ではなく下限にする(Issue #164)。上限超えと数値でない値は範囲外のまま */
function debounceCandidate(value: unknown): unknown {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(value, DEBOUNCE_MS_MIN)
    : value
}

/** 保存値・取り込みJSONのフレーズが、昇格済み(印が現行以上)か */
function currentPhrasesMark(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function hasCurrentPhrasesMark(value: unknown): boolean {
  return currentPhrasesMark(value) >= PHRASES_VERSION
}

/** 未知の値を安全な Settings へ丸める。壊れた値・範囲外は base(既定では既定値)にする。 */
export function normalizeSettings(input: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const raw = (input ?? {}) as Partial<Record<keyof Settings, unknown>>
  const num = (key: NumberKey): number =>
    inNumberRange(key, raw[key]) ? (raw[key] as number) : base[key]
  const bool = (key: BooleanKey): boolean =>
    typeof raw[key] === 'boolean' ? (raw[key] as boolean) : base[key]
  const choice = <K extends EnumKey>(key: K): Settings[K] =>
    ENUM_OPTIONS[key].includes(raw[key] as string) ? (raw[key] as Settings[K]) : base[key]
  const result: Settings = {
    intervalMs: num('intervalMs'),
    headHoldMultiplier: num('headHoldMultiplier'),
    debounceMs: ((v) => (inNumberRange('debounceMs', v) ? v : base.debounceMs))(
      debounceCandidate(raw.debounceMs),
    ),
    minHoldMs: num('minHoldMs'),
    activateOn: choice('activateOn'),
    pressMode: choice('pressMode'),
    hapticsEnabled: bool('hapticsEnabled'),
    hapticsStrength: choice('hapticsStrength'),
    scanSignalMode: choice('scanSignalMode'),
    morseEnabled: bool('morseEnabled'),
    morseDashMs: num('morseDashMs'),
    morseLetterGapMs: num('morseLetterGapMs'),
    morseWordGapMs: num('morseWordGapMs'),
    auditoryScan: bool('auditoryScan'),
    voiceMode: choice('voiceMode'),
    fontSize: choice('fontSize'),
    highContrast: bool('highContrast'),
    theme: choice('theme'),
    // 言語: 'ja' / 'en' 以外は未設定(base の値。既定は undefined = 起動時に検出)
    locale: raw.locale === 'ja' || raw.locale === 'en' ? raw.locale : base.locale,
    // 項目が無い取り込みでは、今のフレーズを消さずに残す
    phrases:
      raw.phrases === undefined
        ? base.phrases
        : normalizePhraseSets(raw.phrases, !hasCurrentPhrasesMark(raw.phrasesVersion)),
    phrasesEn:
      raw.phrasesEn === undefined
        ? base.phrasesEn
        : normalizePhraseSets(raw.phrasesEn, !hasCurrentPhrasesMark(raw.phrasesVersion)),
    // フレーズを受け取ったら昇格済みの印を付ける(将来の版の印は書き戻さず保つ)。受け取らないときは今の印のまま
    phrasesVersion:
      raw.phrases === undefined && raw.phrasesEn === undefined
        ? base.phrasesVersion
        : Math.max(currentPhrasesMark(raw.phrasesVersion), PHRASES_VERSION),
  }
  // 語の区切りは文字の確定より常に長くする(画面の表示と実際の動作をずらさないため、保存値で保証する)
  result.morseWordGapMs = Math.max(
    result.morseWordGapMs,
    result.morseLetterGapMs + MORSE_WORD_GAP_MARGIN_MS,
  )
  return result
}

/** localStorage から設定を読む。壊れている・例外が出る場合は既定値を返す。 */
export function loadSettings(): Settings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    return normalizeSettings(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

/** localStorage に設定を保存する。保存できたら true。例外は握りつぶす(保存できなくても既定値で動き続ける) */
export function saveSettings(settings: Settings): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    return true
  } catch {
    return false
  }
}

/** 書き出した JSON であることを示す識別子。他アプリの JSON を取り込まないための印 */
export const EXPORT_APP = 'libra'
export const EXPORT_VERSION = 1

/** 取り込めるファイルの大きさの上限(誤って大きなファイルを選んだときに固まらないため) */
export const BACKUP_MAX_BYTES = 1024 * 1024

/** Issue #8: 設定(フレーズ編集を含む)を端末の入れ替え用の JSON 文字列にする。書き出すのは `libra` キーの設定だけ。 */
export function exportSettingsJson(settings: Settings): string {
  // 編集途中の空項目・重複・長すぎるラベルなどは、リロード後にアプリが使う内容(正規化後)だけにして書き出す
  const phrases = normalizePhraseSets(
    settings.phrases,
    !hasCurrentPhrasesMark(settings.phrasesVersion),
  )
  const phrasesEn = normalizePhraseSets(
    settings.phrasesEn,
    !hasCurrentPhrasesMark(settings.phrasesVersion),
  )
  // 言語(locale)は書き出さない(Issue #208): 取り込んだ端末の言語が勝手に変わらないようにする
  const { locale: _locale, ...rest } = settings
  return JSON.stringify(
    { app: EXPORT_APP, version: EXPORT_VERSION, ...rest, phrases, phrasesEn },
    null,
    2,
  )
}

/** 書き出しファイルの名前。例: libra-2026-12-03.json(日付は端末の現地時間) */
export function backupFileName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${EXPORT_APP}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`
}

export type BackupFailure = 'empty' | 'not-json' | 'not-libra' | 'version' | 'invalid'

export type BackupParseResult =
  { ok: true; settings: Settings } | { ok: false; reason: BackupFailure }

/** 書き出しに入る設定の項目名(Settings の全項目) */
export const SETTINGS_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]

/** 設定の項目の生の値が、定義上の型・範囲・選択肢に入っているか(NUMBER_RANGES 等を normalizeSettings と共有) */
function isAcceptedValue(key: keyof Settings, value: unknown): boolean {
  if (key === 'locale') return value === 'ja' || value === 'en'
  if (key === 'phrases' || key === 'phrasesEn') return isPhrasesAccepted(value)
  if (key === 'phrasesVersion') return typeof value === 'number' && Number.isFinite(value)
  // 生の値を範囲で検査する。連打無視だけは、下限未満を下限へ寄せる既存の扱い(normalizeSettings と同じ)を共有する
  if (key === 'debounceMs') return inNumberRange('debounceMs', debounceCandidate(value))
  if (key in NUMBER_RANGES) return inNumberRange(key as NumberKey, value)
  if (key in ENUM_OPTIONS) return ENUM_OPTIONS[key as EnumKey].includes(value as string)
  return typeof value === 'boolean'
}

/** フレーズは、アプリが書き出すグループだけの配列で、中身がすべて読めるものだけを受け入れる(読めない項目・未知のグループを黙って捨てない) */
function isPhrasesAccepted(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const raw = value as Record<string, unknown>
  if (Object.keys(raw).some((k) => !(PHRASE_GROUPS as string[]).includes(k))) return false
  for (const group of PHRASE_GROUPS) {
    const list = raw[group]
    if (list === undefined) continue
    if (!Array.isArray(list)) return false
    if (normalizePhraseSets({ [group]: list })[group]?.length !== list.length) return false
  }
  return true
}

/**
 * 書き出した JSON 文字列を設定へ戻す。理由別に失敗を返す(呼び出し側は今の設定を変えない)。
 * - empty: 空のファイル
 * - not-json: JSON として読めない・オブジェクトでない
 * - not-libra: 識別子(app)が libra でない(他のアプリのファイル)
 * - version: バージョンが合わない
 * - invalid: 設定の項目の型・範囲が正しくない(1 つでもあれば全体を取り込まない)
 * 成功したときの設定は、ファイルに無い項目を base(今の設定)のまま残す。本人に合わせた
 * スキャン間隔などが、取り込みで黙って既定値に戻らないようにする。
 */
export function parseBackup(text: string, base: Settings = DEFAULT_SETTINGS): BackupParseResult {
  if (text.trim() === '') return { ok: false, reason: 'empty' }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'not-json' }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'not-json' }
  }
  const raw = parsed as Record<string, unknown>
  if (raw.app !== EXPORT_APP) return { ok: false, reason: 'not-libra' }
  if (raw.version !== EXPORT_VERSION) return { ok: false, reason: 'version' }
  for (const key of SETTINGS_KEYS) {
    if (raw[key] !== undefined && !isAcceptedValue(key, raw[key])) {
      return { ok: false, reason: 'invalid' }
    }
  }
  // 言語は取り込みで変えない(書き出しにも含めていない。ファイルに紛れていても今の言語を保つ)
  return { ok: true, settings: { ...normalizeSettings(raw, base), locale: base.locale } }
}

/** parseBackup の成功時の設定だけを返す(失敗は null)。 */
export function parseSettingsJson(
  text: string,
  base: Settings = DEFAULT_SETTINGS,
): Settings | null {
  const result = parseBackup(text, base)
  return result.ok ? result.settings : null
}

/** その言語で使う編集済みフレーズ(Issue #208)。日本語の編集は phrases、英語の編集は phrasesEn */
export function phraseSetsForLocale(settings: Settings, loc: Locale): PhraseSets {
  return loc === 'en' ? settings.phrasesEn : settings.phrases
}

/** その言語の編集済みフレーズだけを差し替えた設定を返す。他の言語の編集は変えない */
export function withPhraseSetsForLocale(
  settings: Settings,
  loc: Locale,
  sets: PhraseSets,
): Settings {
  return loc === 'en' ? { ...settings, phrasesEn: sets } : { ...settings, phrases: sets }
}
