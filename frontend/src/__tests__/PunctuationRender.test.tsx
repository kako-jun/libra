// Issue #46 (S4): JSX 本文テキストの句読点規則を、描画結果とソースの静的走査の両方で検査する。
//
// デシジョンテーブル
//   対象                                         | 検査
//   パネルの編集画面の説明(.mm-note)              | 描画して、全て「。」で終わる(痛い場所の説明・「痛いです」なしの注意・いっぱい)
//   パネルの編集画面の理由(.mm-issues li など)     | 描画して、全て「。」で終わる(取り違える言葉・表示名が空)
//   WAKE_LOCK_LABELS / OFFLINE_READY_LABELS 状態値 | 値が語 → 句読点なし / 値が文(「 — 」を含む) → 「。」で終わる
//   JSX の <p>/<li> の本文テキスト(App/CaregiverMenu)| 最後が文字なら「。」で終わる(ラベル用クラスは除く)
//   JSX の <button>/<h2>/<h3> のテキスト            | 句読点で終わらない
//   変異(「。」を消す/状態値を文にして「。」なし)   | 上の検査が落ちること(下の「変異」テストで検出器自体を確認)
//
// 限界: 静的走査が見逃すのは、最後の子が {式}・子要素の要素(<p>{note}</p> など)、div/span 等の
// 対象外タグ、実行時に組み立てる動的な文言。描画テストが見るのはパネルの編集画面の注意書きだけ
// (編集画面の部品の言葉は kako-jun/masumel にあり、masumel のテストも同じ規則を見る)。
// 誤検出しうるのは、導入文(「次の手順:」)や閉じ括弧で終わる本文(「…（注）」)。
// 逃げ道は、見出し・ラベル用の p/li にクラス名へ label を含めること。
// 変異テストは特定の文言(CaregiverMenu の「ここで変える設定はありません。」「閉じる」)に
// 依存するので、その文言を変えたらテスト側の置換も更新する。
import { describe, expect, it } from 'vitest'
import { cleanup, render } from '@solidjs/testing-library'
import ts from 'typescript'
import appSrc from '../App.tsx?raw'
import caregiverMenuSrc from '../CaregiverMenu.tsx?raw'
import { editorOpenPanel, editorOpenScreen, editorSetLabel } from './appTestKit'
import PanelsTab from '../PanelsTab'
import type { MasumelDoc } from 'masumel'
import { OFFLINE_READY_LABELS, WAKE_LOCK_LABELS } from '../App'
import { createSignal } from 'solid-js'
import { DEFAULT_PHRASES, treeWith } from '../lib/__tests__/panelKit'

const KUTEN_END = /。$/
const PUNCT_END = /[。、．，.,！!？?]$/
// Issue #208: 英語のモールス凡例(英語文+符号の「・」「－」)は日本語の本文ではないので、
// 符号そのもの(「・」と「－」)だけを除いてから判定する。カタカナを含む日本語の文は
// 従来どおり対象にする
const HAS_JAPANESE = {
  test: (text: string): boolean => /[぀-ヿ一-鿿]/.test(text.replace(/[・－]/g, '')),
}

/** 「項目名: 値」の値が語なら句読点なし、文(「 — 」で指示が続く)なら「。」で終わる、の違反を返す */
export function stateValueViolations(labels: Record<string, string>): string[] {
  const out: string[] = []
  for (const [key, label] of Object.entries(labels)) {
    const value = label.split(': ').slice(1).join(': ')
    const isSentence = value.includes(' — ')
    if (isSentence && !KUTEN_END.test(value)) out.push(`${key}: 文なのに句点がない (${label})`)
    if (!isSentence && PUNCT_END.test(value)) out.push(`${key}: 語なのに句読点がある (${label})`)
  }
  return out
}

const BODY_TAGS = new Set(['p', 'li'])
const LABEL_TAGS = new Set(['button', 'h2', 'h3'])
/** p/li でも見出し・ラベルとして使うクラス(句読点なし) */
const LABEL_CLASS = /label/

interface JsxFinding {
  file: string
  tag: string
  text: string
  kind: 'body' | 'label'
}

/** ソースの JSX を走査し、<p>/<li> と <button>/<h2>/<h3> の最後の文字列の終端を集める */
export function scanJsx(file: string, source: string): JsxFinding[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const findings: JsxFinding[] = []
  const classOf = (el: ts.JsxElement): string => {
    for (const attr of el.openingElement.attributes.properties) {
      if (ts.isJsxAttribute(attr) && attr.name.getText(sf) === 'class') {
        const init = attr.initializer
        if (init && ts.isStringLiteral(init)) return init.text
      }
    }
    return ''
  }
  const isPhrase = (el: ts.JsxElement) => el.openingElement.tagName.getText(sf) === 'Phrase'
  const plainText = (node: ts.JsxChild): string => {
    if (ts.isJsxText(node)) return node.getText(sf).replace(/\s*\n\s*/g, '')
    return ts.isJsxElement(node) ? node.children.map(plainText).join('') : ''
  }
  const lastText = (el: ts.JsxElement): string | null => {
    const kids = el.children.filter((c) => !(ts.isJsxText(c) && c.getText(sf).trim() === ''))
    const last = kids[kids.length - 1]
    if (!last) return null
    if (ts.isJsxText(last)) return last.getText(sf).replace(/\s+/g, ' ').trim()
    // モールス凡例は文節ごとに <Phrase> で包むので、末尾が <Phrase> なら中の末尾まで見て、全文節の文をつなぐ
    if (ts.isJsxElement(last) && isPhrase(last)) {
      const tail = lastText(last)
      if (tail === null) return null
      return kids.slice(0, -1).map(plainText).join('') + tail
    }
    if (
      ts.isJsxExpression(last) &&
      last.expression &&
      (ts.isStringLiteral(last.expression) || ts.isNoSubstitutionTemplateLiteral(last.expression))
    ) {
      return last.expression.text.trim()
    }
    // Issue #208: 文言は辞書引きの {t('…')} / {tx('…')} で出すようになった。
    // 第 1 引数の文字列リテラル(=日本語の原文)を、直接の文字列と同じく走査の対象にする
    if (
      ts.isJsxExpression(last) &&
      last.expression &&
      ts.isCallExpression(last.expression) &&
      (last.expression.expression.getText(sf) === 't' ||
        last.expression.expression.getText(sf) === 'tx') &&
      last.expression.arguments.length >= 1 &&
      ts.isStringLiteral(last.expression.arguments[0])
    ) {
      return last.expression.arguments[0].text.trim()
    }
    return null // {式}・子要素で終わるものは対象外
  }
  const visit = (node: ts.Node) => {
    if (ts.isJsxElement(node)) {
      const tag = node.openingElement.tagName.getText(sf)
      const text = lastText(node)
      if (text !== null && HAS_JAPANESE.test(text)) {
        if (BODY_TAGS.has(tag)) {
          findings.push({
            file,
            tag,
            text,
            kind: LABEL_CLASS.test(classOf(node)) ? 'label' : 'body',
          })
        } else if (LABEL_TAGS.has(tag)) {
          findings.push({ file, tag, text, kind: 'label' })
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return findings
}

export function jsxViolations(findings: JsxFinding[]): string[] {
  return findings
    .filter((f) => (f.kind === 'body' ? !KUTEN_END.test(f.text) : PUNCT_END.test(f.text)))
    .map((f) => `${f.file} <${f.tag}> ${f.kind}: 「${f.text}」`)
}

describe('Issue #46 パネルの編集画面の注意書きは全て句点で終わる(描画)', () => {
  it('痛い場所: 説明・「痛いです」なしの注意・いっぱいの注意・取り違える言葉と空の表示名の理由が全て「。」', () => {
    const [tree, setTree] = createSignal(
      treeWith({
        painLeg: [
          ...DEFAULT_PHRASES.painLeg.slice(0, 4),
          { id: 'nopain', label: '手', text: 'その他の場所です。', ask: 'painIntensity' }, // 「痛いです」なし → 注意
          { id: 'more', label: 'ひざ', text: 'ひざが痛いです。', ask: 'painIntensity' },
        ],
      }),
    )
    const [draft, setDraft] = createSignal<MasumelDoc | null>(null)
    const { container } = render(() => (
      <PanelsTab
        tree={tree()}
        locale="ja"
        save={(doc) => {
          if (doc) setTree(doc)
          return true
        }}
        draft={{ get: draft, set: setDraft }}
      />
    ))
    const editor = container.querySelector('.mm-editor') as HTMLElement
    editorOpenScreen(editor, '不快 › 痛い › 脚・足')
    const lines = () =>
      Array.from(
        container.querySelectorAll('.mm-note, .mm-status, .mm-issues li, .mm-field-problem'),
      ).map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim())
    const seen: string[] = [...lines()]
    editorOpenPanel(editor, '手')
    seen.push(...lines())
    // 表示名を予約の言葉にする → 理由。空にする → 表示名を書く旨
    editorSetLabel(editor, 'はい')
    seen.push(...lines())
    editorSetLabel(editor, '')
    seen.push(...lines())
    expect(seen.length).toBeGreaterThanOrEqual(5)
    for (const l of seen) expect(KUTEN_END.test(l), l).toBe(true)
    // composePainText の挙動(句点の前に入る)と注意書きが矛盾しない
    expect(seen.join('\n')).toContain('句点で終わる')
    expect(seen.join('\n')).toContain('この画面はいっぱいです。')
    expect(seen.join('\n')).toContain('取り違える')
    expect(seen.join('\n')).toContain('表示名を書いてください。')
    cleanup()
  })
})

describe('Issue #46 状態値の規則(WAKE/OFFLINE)', () => {
  it('現行の状態値は規則に合う(語は句読点なし・文は句点あり)', () => {
    expect(stateValueViolations(WAKE_LOCK_LABELS)).toEqual([])
    expect(stateValueViolations(OFFLINE_READY_LABELS)).toEqual([])
  })

  it('変異: オフライン準備の値を文にして句点を付けないと検出される', () => {
    const mutated = {
      ...OFFLINE_READY_LABELS,
      'not-ready': '通信なしで使える準備: できていません — 再読み込みしてください',
    }
    expect(stateValueViolations(mutated).length).toBe(1)
    const fixed = {
      ...OFFLINE_READY_LABELS,
      'not-ready': '通信なしで使える準備: できていません — 再読み込みしてください。',
    }
    expect(stateValueViolations(fixed)).toEqual([])
  })

  it('変異: 語の値に句点を付けても検出される', () => {
    expect(stateValueViolations({ ready: '通信なしで使える準備: できています。' }).length).toBe(1)
  })
})

describe('Issue #46 JSX テキストの静的走査(本文は句点・ラベルは句読点なし)', () => {
  // Issue #103: 介助者メニューの JSX は CaregiverMenu.tsx へ分離したので、走査対象に含める
  const findings = [
    ...scanJsx('App.tsx', appSrc),
    ...scanJsx('CaregiverMenu.tsx', caregiverMenuSrc),
  ]

  it('走査が本文・ラベルの両方を実際に拾っている(空振りでない)', () => {
    expect(findings.filter((f) => f.kind === 'body').length).toBeGreaterThanOrEqual(10)
    expect(findings.filter((f) => f.kind === 'label').length).toBeGreaterThanOrEqual(5)
    // モールス凡例・介助者メニューの説明を含む
    expect(findings.some((f) => f.tag === 'li' && f.text.includes('パネルで選ぶ画面へ戻る'))).toBe(
      true,
    )
    expect(
      findings.some((f) => f.tag === 'p' && f.text.includes('ここで変える設定はありません')),
    ).toBe(true)
  })

  it('現行ソースに違反がない', () => {
    expect(jsxViolations(findings)).toEqual([])
  })

  it('変異: 介助者メニューの説明の句点を消すと検出される', () => {
    const noKuten = caregiverMenuSrc.replace(
      'ここで変える設定はありません。',
      'ここで変える設定はありません',
    )
    expect(noKuten).not.toBe(caregiverMenuSrc)
    const v = jsxViolations(scanJsx('CaregiverMenu.tsx', noKuten))
    expect(v.length).toBeGreaterThanOrEqual(1)
  })

  it('変異: ボタンのラベルに句点を付けると検出される', () => {
    const mutated = caregiverMenuSrc.replace("{t('閉じる')}", "{t('閉じる。')}")
    expect(mutated).not.toBe(caregiverMenuSrc)
    expect(jsxViolations(scanJsx('CaregiverMenu.tsx', mutated)).length).toBe(1)
  })
})
