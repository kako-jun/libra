// 介助者設定の localStorage 読み書き・検証。
// 正本: docs/requirements.md §3.3, §6

import { PHRASES_VERSION, PHRASE_GROUPS, normalizePhraseSets, type PhraseSets } from './phrases'
import type { ActivateOn } from './switchInput'
import { HAPTIC_STRENGTHS, type HapticStrength } from './feedback'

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
  /** 振動できない端末の効果音代替を、音声 OFF のときも鳴らすか。既定 OFF */
  hapticSoundWhenVoiceOff: boolean
  /** 振動に加えて、いつも短い効果音でも返すか。振動モーターのない端末向け。既定 OFF */
  hapticSoundAlso: boolean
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
  /** Issue #8: 介助者が編集した定型フレーズ。キーが無いグループは既定のプリセット */
  phrases: PhraseSets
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
  hapticSoundWhenVoiceOff: false,
  hapticSoundAlso: false,
  morseEnabled: false,
  morseDashMs: 500,
  morseLetterGapMs: 1500,
  morseWordGapMs: 4000,
  auditoryScan: false,
  voiceMode: 'off',
  fontSize: 'standard',
  highContrast: false,
  theme: 'auto',
  phrases: {},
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
  feedback: [
    'voiceMode',
    'hapticsEnabled',
    'hapticsStrength',
    'hapticSoundWhenVoiceOff',
    'hapticSoundAlso',
  ],
  display: ['fontSize', 'theme', 'highContrast'],
  phrases: ['phrases', 'phrasesVersion'],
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

const INTERVAL_MS_MIN = 500
const INTERVAL_MS_MAX = 5000
const HEAD_HOLD_MULTIPLIER_MIN = 1
const HEAD_HOLD_MULTIPLIER_MAX = 5
/** 連打無視の下限(ms。Issue #164)。0 にはできない。介助者メニューのスライダーの下限もこれを使う */
export const DEBOUNCE_MS_MIN = 100
const DEBOUNCE_MS_MAX = 3000
const MIN_HOLD_MS_MIN = 0
const MIN_HOLD_MS_MAX = 2000
const MORSE_DASH_MS_MIN = 150
const MORSE_DASH_MS_MAX = 1500
const MORSE_LETTER_GAP_MS_MIN = 500
const MORSE_LETTER_GAP_MS_MAX = 3000
const MORSE_WORD_GAP_MS_MIN = 1500
const MORSE_WORD_GAP_MS_MAX = 8000
/** 語の区切りは、文字の確定よりこれだけ長くする(ms) */
export const MORSE_WORD_GAP_MARGIN_MS = 500

const VOICE_MODES: VoiceMode[] = ['off', 'tone', 'short', 'full']
const FONT_SIZES: FontSize[] = ['standard', 'large', 'xlarge']
const ACTIVATE_ONS: ActivateOn[] = ['press', 'release']
const PRESS_MODES: PressMode[] = ['tile', 'anywhere']
const THEMES: Theme[] = ['light', 'dark', 'auto']

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  if (value < min || value > max) return fallback
  return value
}

/** 有限の数値なら min 以上に引き上げる。それ以外はそのまま返す */
function atLeast(value: unknown, min: number): unknown {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(value, min) : value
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
  const result: Settings = {
    intervalMs: clampNumber(raw.intervalMs, INTERVAL_MS_MIN, INTERVAL_MS_MAX, base.intervalMs),
    headHoldMultiplier: clampNumber(
      raw.headHoldMultiplier,
      HEAD_HOLD_MULTIPLIER_MIN,
      HEAD_HOLD_MULTIPLIER_MAX,
      base.headHoldMultiplier,
    ),
    // 下限未満の数値(以前の設定の 0 など)は、既定ではなく下限にする(Issue #164)。上限超えと数値でない値は base
    debounceMs: clampNumber(
      atLeast(raw.debounceMs, DEBOUNCE_MS_MIN),
      DEBOUNCE_MS_MIN,
      DEBOUNCE_MS_MAX,
      base.debounceMs,
    ),
    minHoldMs: clampNumber(raw.minHoldMs, MIN_HOLD_MS_MIN, MIN_HOLD_MS_MAX, base.minHoldMs),
    activateOn: ACTIVATE_ONS.includes(raw.activateOn as ActivateOn)
      ? (raw.activateOn as ActivateOn)
      : base.activateOn,
    pressMode: PRESS_MODES.includes(raw.pressMode as PressMode)
      ? (raw.pressMode as PressMode)
      : base.pressMode,
    hapticsEnabled:
      typeof raw.hapticsEnabled === 'boolean' ? raw.hapticsEnabled : base.hapticsEnabled,
    hapticsStrength: HAPTIC_STRENGTHS.includes(raw.hapticsStrength as HapticStrength)
      ? (raw.hapticsStrength as HapticStrength)
      : base.hapticsStrength,
    hapticSoundWhenVoiceOff:
      typeof raw.hapticSoundWhenVoiceOff === 'boolean'
        ? raw.hapticSoundWhenVoiceOff
        : base.hapticSoundWhenVoiceOff,
    hapticSoundAlso:
      typeof raw.hapticSoundAlso === 'boolean' ? raw.hapticSoundAlso : base.hapticSoundAlso,
    morseEnabled: typeof raw.morseEnabled === 'boolean' ? raw.morseEnabled : base.morseEnabled,
    morseDashMs: clampNumber(
      raw.morseDashMs,
      MORSE_DASH_MS_MIN,
      MORSE_DASH_MS_MAX,
      base.morseDashMs,
    ),
    morseLetterGapMs: clampNumber(
      raw.morseLetterGapMs,
      MORSE_LETTER_GAP_MS_MIN,
      MORSE_LETTER_GAP_MS_MAX,
      base.morseLetterGapMs,
    ),
    morseWordGapMs: clampNumber(
      raw.morseWordGapMs,
      MORSE_WORD_GAP_MS_MIN,
      MORSE_WORD_GAP_MS_MAX,
      base.morseWordGapMs,
    ),
    auditoryScan: typeof raw.auditoryScan === 'boolean' ? raw.auditoryScan : base.auditoryScan,
    voiceMode: VOICE_MODES.includes(raw.voiceMode as VoiceMode)
      ? (raw.voiceMode as VoiceMode)
      : base.voiceMode,
    fontSize: FONT_SIZES.includes(raw.fontSize as FontSize)
      ? (raw.fontSize as FontSize)
      : base.fontSize,
    highContrast: typeof raw.highContrast === 'boolean' ? raw.highContrast : base.highContrast,
    theme: THEMES.includes(raw.theme as Theme) ? (raw.theme as Theme) : base.theme,
    // 項目が無い取り込みでは、今のフレーズを消さずに残す
    phrases:
      raw.phrases === undefined
        ? base.phrases
        : normalizePhraseSets(raw.phrases, !hasCurrentPhrasesMark(raw.phrasesVersion)),
    // フレーズを受け取ったら昇格済みの印を付ける(将来の版の印は書き戻さず保つ)。受け取らないときは今の印のまま
    phrasesVersion:
      raw.phrases === undefined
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
  return JSON.stringify({ app: EXPORT_APP, version: EXPORT_VERSION, ...settings }, null, 2)
}

/** 書き出しファイルの名前。例: libra-2026-12-03.json(日付は端末の現地時間) */
export function backupFileName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${EXPORT_APP}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`
}

export type BackupFailure = 'empty' | 'not-json' | 'not-libra' | 'version' | 'invalid'

export type BackupParseResult =
  | { ok: true; settings: Settings }
  | { ok: false; reason: BackupFailure }

/**
 * 値の検査用の「全項目を既定と違う有効値にした」設定。ある項目が受け入れられたかは、
 * 既定を土台にした結果と、これを土台にした結果が一致するかで分かる(捨てられた項目は土台の値になり、食い違う)。
 * 全項目が既定と違うことはテストで縛る(項目を足して忘れると検査が効かなくなるため)。
 */
export const PROBE_SETTINGS: Settings = {
  intervalMs: 2000,
  headHoldMultiplier: 2,
  debounceMs: 700,
  minHoldMs: 300,
  activateOn: 'release',
  pressMode: 'anywhere',
  hapticsEnabled: false,
  hapticsStrength: 'strong',
  hapticSoundWhenVoiceOff: true,
  hapticSoundAlso: true,
  morseEnabled: true,
  morseDashMs: 700,
  morseLetterGapMs: 1800,
  morseWordGapMs: 5000,
  auditoryScan: true,
  voiceMode: 'full',
  fontSize: 'large',
  highContrast: true,
  theme: 'dark',
  phrases: { painLocation: [] },
  phrasesVersion: PHRASES_VERSION + 100,
}

/** 書き出しに入る設定の項目名(Settings の全項目) */
export const SETTINGS_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]

/** 設定の項目の値が、型・範囲とも受け入れられるか。1 項目ずつ、normalizeSettings の判定をそのまま使う */
function isAcceptedValue(key: keyof Settings, value: unknown): boolean {
  if (key === 'phrases') return isPhrasesAccepted(value)
  if (key === 'phrasesVersion') return typeof value === 'number' && Number.isFinite(value)
  const probe = { [key]: value }
  const a = normalizeSettings(probe, DEFAULT_SETTINGS)[key]
  const b = normalizeSettings(probe, PROBE_SETTINGS)[key]
  return a === b
}

/** フレーズは、グループごとの配列で、中身がすべて読めるものだけを受け入れる(読めない項目を黙って捨てない) */
function isPhrasesAccepted(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const raw = value as Record<string, unknown>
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
  return { ok: true, settings: normalizeSettings(raw, base) }
}

/** parseBackup の成功時の設定だけを返す(失敗は null)。 */
export function parseSettingsJson(
  text: string,
  base: Settings = DEFAULT_SETTINGS,
): Settings | null {
  const result = parseBackup(text, base)
  return result.ok ? result.settings : null
}
