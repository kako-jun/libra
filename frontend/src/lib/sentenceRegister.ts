// 文字盤やパターン作文で作った文を、パネル定義の定型文に登録する(Issue #239 段 3・段 4。設計 §4.2.1)。副作用は持たない。
// 保存(saveSavedPanel)と画面の切り替えは App が行う。
// - 置き場所の候補: 空きマスのある画面。「私の言葉」(myPhrases)を先頭に、ホームから近い順に 6 つまで。
//   ホーム・ホームの「その他」・痛い場所の画面は並べない(ホームとホームの「その他」は入口だけを置く画面で、
//   痛い場所の定型文は痛みの強さの段を通る決まりがある)
// - 置く場所: 空きマス(empty)があれば、その画面の最初の空きマスに置き換える。無ければ、並びの最後に続く
//   下の画面へ進むパネル(「その他」など)・文字盤の入口(keyboard)・パターン作文の入口(pattern)・builtin の
//   まとまりの前に足す
//   (まとまりが無ければ並びの最後)
// - 登録した定型文に赤フラグ(urgent)は付けない(赤フラグは介助者だけが付ける。仕様 8.2)
// 正本: docs/requirements.md §4.6.1

import { t, type Locale } from './i18n'
import {
  newPhraseId,
  type MasumelDoc,
  type PanelDef,
  type PhrasePanel,
  type ScreenDef,
} from 'masumel'
import {
  HOME_OTHER_SCREEN,
  MY_PHRASES_SCREEN,
  PAIN_SCREENS,
  checkPanels,
  findScreen,
  panelCapacity,
  trailingStart,
  treeParents,
} from './panelTree'
import {
  PHRASE_LABEL_MAX,
  PHRASE_TEXT_MAX,
  phraseProblemKind,
  type PhraseProblemKind,
} from './phrases'

/** 置き場所の候補の画面の数の上限(置き場所を選ぶ画面は 戻る・緊急 + 6 マス) */
export const REGISTER_TARGET_MAX = 6

/** 置き場所の候補 */
export interface RegisterTarget {
  /** 画面の id */
  screen: string
  /** パネルに出す名前。題が木の中でほかの画面と同じ(「その他」など)ときは、ホームからの道順(例 要望 › その他 › その他) */
  label: string
}

/** 登録しなかった理由 */
export type RegisterRefusal =
  /** 文が空 */
  | 'empty'
  /** 文が長すぎる(伝える文の上限 PHRASE_TEXT_MAX 字を超える) */
  | 'tooLong'
  /** 同じ文が、選んだ画面にもうある */
  | 'duplicate'
  /** 選んだ画面が無い、または空きマスが無い */
  | 'noRoom'
  /** 固定マスや緊急と取り違える言葉(はい・いいえ・戻る・緊急を含む など) */
  | Exclude<PhraseProblemKind, 'emptyLabel' | 'emptyText'>
  /** 登録した後のパネル定義が検査を通らない */
  | 'invalid'

export type RegisterResult =
  | { ok: true; doc: MasumelDoc; panel: PhrasePanel }
  | { ok: false; reason: RegisterRefusal }

/** その画面に、定型文を 1 つ置ける空きがあるか(空きマス empty か、置けるパネルの数の残り) */
export function hasRoom(screen: ScreenDef): boolean {
  return (
    screen.panels.some((p) => p.type === 'empty') || screen.panels.length < panelCapacity(screen.id)
  )
}

/** 置き場所の候補にしない画面 */
function isExcluded(screenId: string): boolean {
  return screenId === 'home' || screenId === HOME_OTHER_SCREEN || PAIN_SCREENS.includes(screenId)
}

/**
 * 置き場所の候補。ホームからたどり着ける画面のうち、空きのある画面を、「私の言葉」を先頭に、
 * ホームから近い順(幅優先)に REGISTER_TARGET_MAX 個まで返す
 */
export function registerTargets(tree: MasumelDoc): RegisterTarget[] {
  const parents = treeParents(tree)
  // 幅優先の順(treeParents の Map は、たどり着いた順に入る)
  const order = [...parents.keys()]
  const ids = [
    ...order.filter((id) => id === MY_PHRASES_SCREEN),
    ...order.filter((id) => id !== MY_PHRASES_SCREEN),
  ]
  const titleCount = new Map<string, number>()
  for (const id of order) {
    const title = findScreen(tree, id)?.title ?? ''
    titleCount.set(title, (titleCount.get(title) ?? 0) + 1)
  }
  const targets: RegisterTarget[] = []
  for (const id of ids) {
    if (targets.length >= REGISTER_TARGET_MAX) break
    if (isExcluded(id)) continue
    const screen = findScreen(tree, id)
    if (!screen || !hasRoom(screen)) continue
    const shared = (titleCount.get(screen.title) ?? 0) > 1
    targets.push({ screen: id, label: shared ? pathLabel(tree, parents, id) : screen.title })
  }
  return targets
}

/** ホームからの道順(ホームを除く画面の題を › でつなぐ。フレーズ編集の一覧の読み上げ名と同じ形) */
function pathLabel(tree: MasumelDoc, parents: Map<string, string>, id: string): string {
  const titles: string[] = []
  let current: string | undefined = id
  while (current !== undefined && current !== 'home' && titles.length < 64) {
    titles.unshift(findScreen(tree, current)?.title ?? '')
    current = parents.get(current)
  }
  return titles.join(' › ')
}

/** 文から、パネルに出す短い名前を作る。PHRASE_LABEL_MAX 字を超える文は、先頭を残して「…」で切る */
export function phraseLabelFor(text: string): string {
  const chars = Array.from(text)
  if (chars.length <= PHRASE_LABEL_MAX) return text
  return `${chars.slice(0, PHRASE_LABEL_MAX - 1).join('')}…`
}

/** 定型文を置く位置(その画面のパネルの添字)と、置き換えるか(空きマス)を決める */
function placeIn(panels: readonly PanelDef[]): { index: number; replace: boolean } {
  const empty = panels.findIndex((p) => p.type === 'empty')
  if (empty >= 0) return { index: empty, replace: true }
  // 「その他は最後」(#203)・定型文の後に自由な文(要件 §2): 最後に続く、下の画面へ進むパネル・
  // 文字盤の入口・パターン作文の入口・builtin のまとまりの前に入れる
  return { index: trailingStart(panels), replace: false }
}

/**
 * 文を、選んだ画面の定型文として登録したパネル定義を返す(もとの tree は変えない)。
 * 登録しないときは理由を返す。登録した後のパネル定義は、保存する前に必ず検査(checkPanels)を通す
 */
export function registerSentence(
  tree: MasumelDoc,
  screenId: string,
  sentence: string,
): RegisterResult {
  const text = sentence.trim()
  if (text === '') return { ok: false, reason: 'empty' }
  if (Array.from(text).length > PHRASE_TEXT_MAX) return { ok: false, reason: 'tooLong' }
  const screen = findScreen(tree, screenId)
  if (!screen || isExcluded(screenId) || !hasRoom(screen)) return { ok: false, reason: 'noRoom' }
  if (screen.panels.some((p) => p.type === 'phrase' && p.text.trim() === text)) {
    return { ok: false, reason: 'duplicate' }
  }
  const label = phraseLabelFor(text)
  // 名前は先頭 PHRASE_LABEL_MAX 字だけなので、緊急の言葉は文の全体でも見る(ガイドの「含む文」と同じ)
  const problem =
    phraseProblemKind({ label, text }, tree.locale as Locale) ??
    phraseProblemKind({ label: text, text }, tree.locale as Locale)
  if (problem === 'emptyLabel' || problem === 'emptyText') return { ok: false, reason: 'empty' }
  if (problem !== null) return { ok: false, reason: problem }
  const panel: PhrasePanel = { type: 'phrase', id: newPhraseId(tree, screenId), label, text }
  const { index, replace } = placeIn(screen.panels)
  const panels = [...screen.panels]
  panels.splice(index, replace ? 1 : 0, panel)
  const doc: MasumelDoc = {
    ...tree,
    screens: tree.screens.map((s) => (s.id === screenId ? { ...s, panels } : s)),
  }
  const checked = checkPanels(doc)
  if (!checked.doc) return { ok: false, reason: 'invalid' }
  return { ok: true, doc: checked.doc, panel }
}

/**
 * 登録した定型文(registerSentence で保存したもの)を、「パネル」タブの保存していない変更(下書き)にも足す。
 * 下書きを保存したときに、本人が登録した定型文を消さないため。下書きは検査を通っていないこともある
 * (介助者が直している途中)ので、ここでは検査しない(保存のときに編集画面が検査する)。
 * 同じ文が下書きの同じ画面にもうあれば、下書きをそのまま返す。
 * 下書きに同じ画面が無い・空きが無いときは null(置けない。呼ぶ側は下書きを捨てて介助者に知らせる)
 */
export function mergeRegistered(
  draft: MasumelDoc,
  screenId: string,
  panel: PhrasePanel,
): MasumelDoc | null {
  const screen = findScreen(draft, screenId)
  if (!screen) return null
  if (screen.panels.some((p) => p.type === 'phrase' && p.text.trim() === panel.text.trim())) {
    return draft
  }
  if (!hasRoom(screen)) return null
  const id = screen.panels.some((p) => p.type === 'phrase' && p.id === panel.id)
    ? newPhraseId(draft, screenId)
    : panel.id
  const { index, replace } = placeIn(screen.panels)
  const panels = [...screen.panels]
  panels.splice(index, replace ? 1 : 0, { ...panel, id })
  return {
    ...draft,
    screens: draft.screens.map((s) => (s.id === screenId ? { ...s, panels } : s)),
  }
}

/** 登録しなかった理由を、本人と介助者が読める 1 つの文にする(文の下の一行に出し、読み上げる) */
export function describeRefusal(reason: RegisterRefusal, screenName: string): string {
  switch (reason) {
    case 'empty':
      return t('文が空なので、登録できません。')
    case 'tooLong':
      return t('文が長すぎるので、登録できません。登録できるのは {max} 字までです。', {
        max: PHRASE_TEXT_MAX,
      })
    case 'duplicate':
      return t('同じ文が{screen}にもうあるので、登録しません。', { screen: screenName })
    case 'noRoom':
      return t('{screen}に空きマスが無いので、登録できません。', { screen: screenName })
    case 'reservedLabel':
      return t('「はい」「いいえ」「戻る」と取り違えるので、この文は登録できません。')
    case 'emergencyLabel':
      return t('「緊急」を含む文は、緊急と取り違えるので登録できません。')
    case 'emergencyText':
      return t('緊急の表示と同じ文は、登録できません。')
    case 'invalid':
      return t('パネルの検査を通らないので、登録できません。')
  }
}
