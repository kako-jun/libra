// @vitest-environment node
// Issue #239 段 2: ビルドの始めに標準ツリー(docs/masumel)を検査し、だめならビルドを止める。
//
// 観点
//   checkStandardTrees | 同梱の 2 つは通る。取り違える言葉・壊れた木の YAML は、理由の文を並べて投げる
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkStandardTrees, masumelStandardCheckPlugin } from '../masumel-yaml-plugin.mjs'

const STANDARD_JA = new URL('../../../docs/masumel/libra-standard.ja.yaml', import.meta.url)

const dirs: string[] = []
function brokenCopy(edit: (text: string) => string): string {
  const dir = mkdtempSync(join(tmpdir(), 'libra-masumel-'))
  dirs.push(dir)
  const file = join(dir, 'ja.yaml')
  writeFileSync(file, edit(readFileSync(STANDARD_JA, 'utf8')))
  return file
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('masumelStandardCheckPlugin', () => {
  it('ビルドのときだけ動く', () => {
    expect(masumelStandardCheckPlugin().apply).toBe('build')
  })

  it('同梱の標準ツリーは通る', async () => {
    await expect(checkStandardTrees()).resolves.toBeUndefined()
  }, 30000)

  it('取り違える言葉があれば、理由の文を出して止める', async () => {
    const file = brokenCopy((text) =>
      text.replace('label: 要望, icon: requests', 'label: はい, icon: requests'),
    )
    await expect(checkStandardTrees({ ja: file })).rejects.toThrow(
      'ja: 画面『ホーム』（home）の 3 番目のパネル: ラベル「はい」は、はい・いいえ・戻るの固定のマスと取り違えるので使えません。',
    )
  }, 30000)

  it('行き先の無い画面があれば、理由の文を出して止める', async () => {
    const file = brokenCopy((text) => text.replace('to: requestsMore2,', 'to: nowhere,'))
    await expect(checkStandardTrees({ ja: file })).rejects.toThrow(
      'ja: 画面『その他』（requestsMore）の 6 番目のパネル: 行き先の画面 nowhere が、このファイルにありません。',
    )
  }, 30000)

  it('エラーが無くても、警告があれば止める', async () => {
    const file = brokenCopy((text) => text.replace('icon: toilet', 'icon: toilet-big'))
    await expect(checkStandardTrees({ ja: file })).rejects.toThrow(/toilet-big/)
  }, 30000)
})
