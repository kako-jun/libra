// パネル定義のファイル(YAML)を読む(Issue #239 段 2)。介助者メニューのデータタブで、利用者が選んだ
// ファイルを取り込むときだけ使う。YAML を読むライブラリ(yaml。eemeli/yaml)は、ここで初めて読み込む
// (import() で別の塊にする)ので、本人の画面を開くだけなら読み込まれない。
// 検査は lib/panelTree.ts の checkPanels(仕様 10 章)。

import { checkPanels } from './panelTree'
import type { MasumelCheckResult } from './masumel'

/** 取り込めるファイルの大きさの上限(設定のファイルと同じ 1MB) */
export const PANELS_MAX_BYTES = 1024 * 1024

export type PanelsParseResult =
  | { ok: true; check: MasumelCheckResult & { doc: NonNullable<MasumelCheckResult['doc']> } }
  | { ok: false; reason: 'empty' | 'yaml'; line?: number }
  | { ok: false; reason: 'invalid'; check: MasumelCheckResult }

/**
 * YAML の文字列を読み、パネル定義として検査する。
 * - empty: 空のファイル
 * - yaml: YAML として読めない(line は分かるときの行番号。1 から数える)
 * - invalid: 検査でエラーがある(check.errors に全部ある)
 */
export async function parsePanelsYaml(text: string): Promise<PanelsParseResult> {
  if (text.trim() === '') return { ok: false, reason: 'empty' }
  const { parseDocument } = await import('yaml')
  // 同じキーが 2 回ある・タブで字下げしたなどは、YAML として読めない扱いにする
  const document = parseDocument(text, { uniqueKeys: true })
  if (document.errors.length > 0) {
    const line = document.errors[0].linePos?.[0]?.line
    return { ok: false, reason: 'yaml', ...(line !== undefined ? { line } : {}) }
  }
  let data: unknown
  try {
    data = document.toJS()
  } catch {
    // 別名(アンカー)の展開が多すぎるなど、データにできないとき
    return { ok: false, reason: 'yaml' }
  }
  const check = checkPanels(data)
  if (!check.doc) return { ok: false, reason: 'invalid', check }
  return { ok: true, check: { ...check, doc: check.doc } }
}
