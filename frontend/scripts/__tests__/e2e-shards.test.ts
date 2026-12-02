// @vitest-environment node
// Issue #186: layout の e2e を CI で複数ジョブに分けても、全検査がちょうど 1 回ずつ実行されること。
//
// 観点
//   assignShards | 各検査がちょうど 1 つの分割に入る(漏れ・重複なし)。入力が同じなら割り当ても同じ。重みの大きい検査が散る
//   parseShard   | i/N(1 <= i <= N)だけ受け付ける
//   CI の定義    | ci.yml の layout の shard が 1/N..N/N の全部あり、N が一種類だけ(分割の足し引きで検査が落ちない)
//   layout 検査  | layout.e2e.mjs の全検査(名前)が weight を持ち、名前が重複しない(未割当・重複を検出)
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
// @ts-expect-error JS モジュール(型定義なし)
import { assignShards, parseShard } from '../../e2e/lib.mjs'

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')

// layout.e2e.mjs の runChecks に渡す検査の並び(`{ name: '…', weight: n, run: … }`)を読む
const layoutChecks = [
  ...read('../../e2e/layout.e2e.mjs').matchAll(
    /\{ name: '([^']+)',(?: fast: true,)? weight: (\d+), run: /g,
  ),
].map((m) => ({ name: m[1], weight: Number(m[2]) }))

describe('assignShards', () => {
  it('どの分割数でも、各検査がちょうど 1 つの分割に入る', () => {
    for (let count = 1; count <= 8; count += 1) {
      const names = (assignShards(layoutChecks, count) as string[][]).flat()
      expect([...names].sort()).toEqual(layoutChecks.map((c) => c.name).sort())
    }
  })

  it('入力が同じなら割り当ても同じ(ジョブごとに別々に計算しても食い違わない)', () => {
    expect(assignShards(layoutChecks, 4)).toEqual(assignShards(layoutChecks, 4))
  })

  it('重いものから順に、いまいちばん軽い分割へ入れる', () => {
    const checks = [
      { name: 'a', weight: 5 },
      { name: 'b', weight: 4 },
      { name: 'c', weight: 3 },
      { name: 'd', weight: 3 },
    ]
    expect(assignShards(checks, 2)).toEqual([
      ['a', 'd'],
      ['b', 'c'],
    ])
  })

  it('重みが無い検査は 1 として数える', () => {
    expect(assignShards([{ name: 'x' }, { name: 'y' }, { name: 'z' }], 2)).toEqual([
      ['x', 'z'],
      ['y'],
    ])
  })
})

describe('parseShard', () => {
  it('i/N を読む', () => {
    expect(parseShard('2/4')).toEqual({ index: 2, count: 4 })
  })
  it.each(['0/4', '5/4', '1/0', 'a/b', '1', '', '1/2/3'])('%s は不正', (value) => {
    expect(() => parseShard(value)).toThrow()
  })
})

describe('layout の検査と CI の分割', () => {
  it('layout.e2e.mjs の全検査が weight を持ち、名前が重複しない', () => {
    const declared = [...read('../../e2e/layout.e2e.mjs').matchAll(/^\s+\{ name: '/gm)].length
    expect(layoutChecks.length).toBe(declared)
    expect(new Set(layoutChecks.map((c) => c.name)).size).toBe(layoutChecks.length)
  })

  it('ci.yml の layout の分割が 1/N..N/N の全部ある', () => {
    const ci = read('../../../.github/workflows/ci.yml')
    const shards = [...ci.matchAll(/suite: layout,[^}]*shard: '(\d+)\/(\d+)'/g)].map((m) => ({
      index: Number(m[1]),
      count: Number(m[2]),
    }))
    expect(shards.length).toBeGreaterThan(0)
    const count = shards[0].count
    expect(shards.every((s) => s.count === count)).toBe(true)
    expect(shards.map((s) => s.index).sort((a, b) => a - b)).toEqual(
      Array.from({ length: count }, (_, i) => i + 1),
    )
    // layout を分割せず丸ごと回す行が残っていない(二重実行・実行漏れを防ぐ)
    expect(ci).not.toMatch(/suite: layout, label: layout \}/)
    expect(ci).not.toMatch(/suite: \[offline, navigation, layout, theme, font\]/)
  })
})
