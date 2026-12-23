// 単体テストの補助(Issue #239 段 2)。標準ツリーの定型文を引く・定型文を差し替えたパネル定義を作る・
// 端末に保存する。段 2 より前のテストが設定の `phrases`(まとまりごとの言葉)で書いていた準備を、
// パネル定義(保存キー `libra:panels`)で同じように書けるようにする。
import type { Locale } from '../i18n'
import type { MasumelDoc, PhrasePanel } from '../masumel'
import {
  PAIN_SCREENS,
  PANELS_STORAGE_KEY,
  editablePhrases,
  standardTree,
  withEditablePhrases,
} from '../panelTree'

/** 段 2 より前の、まとまり(保存キー)の名前 → 画面の id。名前の違うものだけ */
export const GROUP_SCREEN: Readonly<Record<string, string>> = {
  moodRequest: 'requests',
  feelings: 'feelingsMain',
  greetings: 'greetingsMain',
  surroundings: 'surroundingsMain',
  questions: 'questionsMain',
}

/** まとまりの名前でも画面の id でも、画面の id にする */
export function screenOf(groupOrScreen: string): string {
  return GROUP_SCREEN[groupOrScreen] ?? groupOrScreen
}

/** 標準ツリーの、その画面の編集できる定型文(返事の 続けて・やめて・変えて を除く)。旧 DEFAULT_PHRASES[group] */
export function standardPhrases(groupOrScreen: string, loc: Locale = 'ja'): PhrasePanel[] {
  return editablePhrases(standardTree(loc), screenOf(groupOrScreen))
}

/** テストで書く定型文。段 2 より前の書き方(tone: 'urgent')も受け付ける */
export interface TestPhrase {
  id: string
  label: string
  text: string
  tone?: 'neutral' | 'urgent'
  urgent?: true
  icon?: string
  ask?: string
}

function toPanel(screen: string, p: TestPhrase): PhrasePanel {
  return {
    type: 'phrase',
    id: p.id,
    label: p.label,
    text: p.text,
    // 痛い場所の画面の言葉は、選んだあとに強さを選ぶ(段 2 より前は、まとまりで決まっていた)
    ...(p.ask !== undefined
      ? { ask: p.ask }
      : PAIN_SCREENS.includes(screen)
        ? { ask: 'painIntensity' }
        : {}),
    ...(p.urgent || p.tone === 'urgent' ? { urgent: true as const } : {}),
    ...(p.icon !== undefined ? { icon: p.icon } : {}),
  }
}

/** 標準ツリーの、指定した画面の編集できる定型文だけを差し替えたパネル定義 */
export function treeWith(
  edits: Readonly<Record<string, readonly TestPhrase[]>>,
  loc: Locale = 'ja',
): MasumelDoc {
  let doc = standardTree(loc)
  for (const [key, phrases] of Object.entries(edits)) {
    const screen = screenOf(key)
    doc = withEditablePhrases(
      doc,
      screen,
      phrases.map((p) => toPanel(screen, p)),
    )
  }
  return doc
}

/** 定型文を差し替えたパネル定義を、端末に保存する(読み込むときに検査を通らなければ標準ツリーになる) */
export function savePanels(
  edits: Readonly<Record<string, readonly TestPhrase[]>>,
  loc: Locale = 'ja',
): MasumelDoc {
  const doc = treeWith(edits, loc)
  const current = JSON.parse(window.localStorage.getItem(PANELS_STORAGE_KEY) ?? '{}')
  window.localStorage.setItem(PANELS_STORAGE_KEY, JSON.stringify({ ...current, [loc]: doc }))
  return doc
}

/** 端末に保存したパネル定義(無ければ undefined) */
export function savedPanels(loc: Locale = 'ja'): MasumelDoc | undefined {
  const raw = window.localStorage.getItem(PANELS_STORAGE_KEY)
  return raw ? JSON.parse(raw)[loc] : undefined
}

/** 端末に保存したパネル定義の、その画面の編集できる定型文(保存が無ければ undefined) */
export function savedPhrases(groupOrScreen: string, loc: Locale = 'ja'): PhrasePanel[] | undefined {
  const doc = savedPanels(loc)
  return doc ? editablePhrases(doc, screenOf(groupOrScreen)) : undefined
}

/** 段 2 より前の 23 のまとまり(保存キー)の名前。並びは段 2 より前の PHRASE_GROUPS と同じ */
export const LEGACY_GROUPS = [
  'reply',
  'replyMore',
  'replyMore2',
  'discomfort',
  'painLocation',
  'painHead',
  'painBack',
  'painBelly',
  'painArm',
  'painLeg',
  'discomfortOther',
  'discomfortMore',
  'moodRequest',
  'requestsMore',
  'requestsMore2',
  'feelings',
  'feelingsMore',
  'greetings',
  'greetingsMore',
  'surroundings',
  'surroundingsMore',
  'questions',
  'questionsMore',
] as const

/** 段 2 より前の形の定型文(赤は tone: 'urgent'。痛みの段 ask は持たない) */
export interface LegacyPhrase {
  id: string
  label: string
  text: string
  tone?: 'urgent'
  icon?: string
}

function toLegacy(p: PhrasePanel): LegacyPhrase {
  return {
    id: p.id,
    label: p.label,
    text: p.text,
    ...(p.urgent ? { tone: 'urgent' as const } : {}),
    ...(p.icon !== undefined ? { icon: p.icon } : {}),
  }
}

/** 標準ツリーの定型文を、段 2 より前の形で返す(言語ごと)。テストの期待値を段 2 より前の書き方のまま使うため */
export function legacyPhrases(groupOrScreen: string, loc: Locale = 'ja'): LegacyPhrase[] {
  return standardPhrases(groupOrScreen, loc).map(toLegacy)
}

/** 段 2 より前の DEFAULT_PHRASES と同じ形(まとまりの名前 → 標準ツリーの日本語の定型文) */
export const DEFAULT_PHRASES: Readonly<Record<(typeof LEGACY_GROUPS)[number], LegacyPhrase[]>> =
  Object.fromEntries(LEGACY_GROUPS.map((g) => [g, legacyPhrases(g)])) as Record<
    (typeof LEGACY_GROUPS)[number],
    LegacyPhrase[]
  >
