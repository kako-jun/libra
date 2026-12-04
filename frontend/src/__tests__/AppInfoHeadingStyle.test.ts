// Issue #215: 「このアプリ」の見出し(dt)の高さは、リンク・値でそろえる。
// リンクには 48px のタップ領域が要る(Issue #191)ので、その高さを見出し(dt)自体の
// 共通ルールにし、文字は上下中央に置く。これが無いと値の見出しだけ 1 行分の高さに
// なり、見出しから値までの見た目の距離がリンク項目より詰まって見える。
// globals.css を静的に読み、規則を機械的に縛る(ThemeColorsOnly と同じ再帰パーサで
// @media の中まで見る)。
import { beforeAll, describe, expect, it } from 'vitest'

let css = ''
beforeAll(async () => {
  // @ts-expect-error node:fs の型定義は無い(実行時には存在する)
  const fs = (await import('node:fs')) as { readFileSync: (path: string, enc: string) => string }
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  css = fs.readFileSync(`${cwd}/src/styles/globals.css`, 'utf8')
})

type Decl = { prop: string; value: string }
type Rule = { selector: string; decls: Decl[]; media: string | null }

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '')

/** at-rule の入れ子を再帰して読む簡易パーサ。media には at-rule の連鎖(例 `@media (...) > @supports (...)`)が入る */
function parseRules(src: string): Rule[] {
  const rules: Rule[] = []
  const text = stripComments(src)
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
        // @media / @supports / @container / @layer など、どの at-rule の中も再帰して読む(入れ子の連鎖を media に持つ)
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

const rules = () => parseRules(css)

/** セレクタが完全一致する規則 */
const bySelector = (selector: string): Rule[] => rules().filter((r) => r.selector === selector)

/** 規則が prop: value を宣言しているか */
const declares = (rule: Rule, prop: string, value: string): boolean =>
  rule.decls.some((d) => d.prop === prop && d.value === value)

describe('Issue #215: 「このアプリ」の見出しの高さをリンク・値でそろえる', () => {
  // NEW-1c(空振り防止): パーサが .app-info 系の規則を実際に拾えていること。
  // これが崩れると、他のケースが「規則が無い」ことで空振りに合格しかねない。
  it('NEW-1c: .app-info 系の規則が 5 つ以上ある(解析が空振りしていない)', () => {
    const family = rules().filter((r) => r.selector.includes('.app-info'))
    expect(family.length).toBeGreaterThanOrEqual(5)
    const sels = family.map((r) => r.selector)
    expect(sels).toContain('.app-info')
    expect(sels).toContain('.app-info dt')
    expect(sels).toContain('.app-info dt a')
    expect(sels).toContain('.app-info dd')
    expect(sels).toContain('.app-info .app-facts-start')
  })

  // NEW-1a: 見出し(dt)自体の共通ルールが、@media の外にちょうど 1 つあり、
  // リンクと同じ 48px の高さで文字を上下中央に置く。
  it('NEW-1a: `.app-info dt` は @media の外に 1 つだけあり、display: flex / align-items: center / min-height: 48px を宣言する', () => {
    const dt = bySelector('.app-info dt')
    expect(dt).toHaveLength(1)
    expect(dt[0].media).toBeNull()
    expect(declares(dt[0], 'display', 'flex'), 'display: flex').toBe(true)
    expect(declares(dt[0], 'align-items', 'center'), 'align-items: center').toBe(true)
    expect(declares(dt[0], 'min-height', '48px'), 'min-height: 48px').toBe(true)
  })

  // NEW-1b: 値ごとの見た目の指定は置かない。利用回数・バージョンのクラスは
  // テスト用の目印(フック)専用で、セレクタに使ってはいけない。
  it('NEW-1b: `.app-usage-count` / `.app-version` を含むセレクタの規則は globals.css のどこにも無い', () => {
    const offenders = rules()
      .filter((r) => r.selector.includes('.app-usage-count') || r.selector.includes('.app-version'))
      .map((r) => `${r.media ? `${r.media} ` : ''}${r.selector}`)
    expect(offenders).toEqual([])
  })

  // NEW-1d: Issue #191 のリンクのタップ領域(48px)は、dt 側に共通化しても残す。
  it('NEW-1d: `.app-info dt a` は min-height: 48px を宣言する(Issue #191 のタップ領域)', () => {
    const link = bySelector('.app-info dt a')
    expect(link.length).toBeGreaterThanOrEqual(1)
    expect(
      link.some((r) => declares(r, 'min-height', '48px')),
      '.app-info dt a の min-height: 48px',
    ).toBe(true)
  })

  // NEW-1e: 項目どうしの間隔と、リンク項目のまとまりから事実項目までの余白は現行のまま。
  it('NEW-1e: `.app-info` は gap: 16px、`.app-info .app-facts-start` は margin-top: 1.5em を宣言する', () => {
    const info = bySelector('.app-info')
    expect(info.length).toBeGreaterThanOrEqual(1)
    expect(
      info.some((r) => declares(r, 'gap', '16px')),
      '.app-info の gap: 16px',
    ).toBe(true)

    const factsStart = bySelector('.app-info .app-facts-start')
    expect(factsStart.length).toBeGreaterThanOrEqual(1)
    expect(
      factsStart.some((r) => declares(r, 'margin-top', '1.5em')),
      '.app-info .app-facts-start の margin-top: 1.5em',
    ).toBe(true)
  })
})
