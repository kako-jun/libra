// @vitest-environment node
// Issue #186: layout の e2e を CI で複数ジョブに分けても、全検査がちょうど 1 回ずつ実行されること。
//
// 観点
//   assignShards | 各検査がちょうど 1 つの分割に入る(漏れ・重複なし)。入力が同じなら割り当ても同じ。重みの大きい検査が散る
//   parseShard   | i/N(1 <= i <= N)だけ受け付ける
//   CI の定義    | ci.yml の layout の shard が 1/N..N/N の全部あり、N が一種類だけ(分割の足し引きで検査が落ちない)
//   layout 検査  | layout.e2e.mjs が export する 20 本が weight を持ち重複しない。CI の分割数で全部が 1 回ずつ走る。fast の matrix と fast: true の種類が一致する
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
// @ts-expect-error JS モジュール(型定義なし)
import { assignShards, mapLimit, parseShard } from '../../e2e/lib.mjs'
// @ts-expect-error JS モジュール(型定義なし)
import { layoutChecks as _layoutChecks } from '../../e2e/layout.e2e.mjs'

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')

// layout.e2e.mjs が export する検査の宣言をそのまま読む(正規表現で拾わない)
const layoutChecks = (_layoutChecks as { name: string; weight?: number; fast?: boolean }[]).map(
  (c) => ({ name: c.name, weight: c.weight, fast: c.fast === true }),
)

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

describe('mapLimit', () => {
  it('結果は入力の並びのまま返る', async () => {
    const out = await mapLimit(
      [30, 1, 10],
      async (ms: number) => {
        await new Promise((r) => setTimeout(r, ms))
        return ms
      },
      3,
    )
    expect(out).toEqual([30, 1, 10])
  })

  it('失敗したら最初のエラーを投げ、走っている分は待ち、残りは始めない', async () => {
    const started: number[] = []
    let finishedSlow = false
    await expect(
      mapLimit(
        [0, 1, 2, 3, 4],
        async (n: number) => {
          started.push(n)
          if (n === 0) throw new Error('first')
          if (n === 1) {
            await new Promise((r) => setTimeout(r, 20))
            finishedSlow = true
            throw new Error('second')
          }
        },
        2,
      ),
    ).rejects.toThrow('first')
    expect(finishedSlow).toBe(true)
    expect(started).toEqual([0, 1])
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
  it('layout.e2e.mjs の全検査(20 本)が weight を持ち、名前が重複しない', () => {
    expect(layoutChecks.length).toBe(20)
    expect(layoutChecks.every((c) => Number.isInteger(c.weight) && (c.weight as number) > 0)).toBe(
      true,
    )
    expect(new Set(layoutChecks.map((c) => c.name)).size).toBe(layoutChecks.length)
  })

  it('CI の分割どおりに全 shard を合わせると、全検査がちょうど 1 回ずつ走る', () => {
    const ci = read('../../../.github/workflows/ci.yml')
    const count = Number(/suite: layout,[^}]*shard: '\d+\/(\d+)'/.exec(ci)?.[1])
    const ran = (assignShards(layoutChecks, count) as string[][]).flat()
    expect(ran.sort()).toEqual(layoutChecks.map((c) => c.name).sort())
  })

  it('fast の matrix が、fast: true を持つ種類(layout 含む)と一致する', () => {
    const ci = read('../../../.github/workflows/ci.yml')
    const matrix = /suite: \[([^\]]+)\]/.exec(ci.slice(ci.indexOf('e2e-fast:')))?.[1] ?? ''
    const inMatrix = matrix
      .split(',')
      .map((x) => x.trim())
      .sort()
    const withFast = ['offline', 'navigation', 'layout', 'theme', 'font']
      .filter((suite) =>
        suite === 'layout'
          ? layoutChecks.some((c) => c.fast)
          : /fast: true/.test(read(`../../e2e/${suite}.e2e.mjs`)),
      )
      .sort()
    expect(inMatrix).toEqual(withFast)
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
