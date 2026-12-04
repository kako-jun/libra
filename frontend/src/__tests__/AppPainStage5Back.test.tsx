// #203 段階 5: 痛みの強さの画面の「戻る」は、場所を選んだ画面へ戻る。
// 胸は 痛い › 胸 › 強さ(4 回押し)で親は痛い場所の画面、細かい部位は
// 痛い › まとまり › 部位 › 強さ(5 回押し)で親はまとまりの画面(menu-tree.md §2・§8 段階 5)。
// 静的な親(painLocation)へ一律に戻すと、部位から来たときに来た画面へ戻れない。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from '@solidjs/testing-library'
import App from '../App'
import { setupApp, tap, teardownApp, tileLabels } from './appTestKit'

beforeEach(setupApp)
afterEach(teardownApp)

describe('段階 5: 痛みの強さの「戻る」は選んだ画面へ戻る', () => {
  // App の描画が重いので、段階 5 のほかの重いテストと同じく明示的なタイムアウト(60 秒)を付ける
  it('細かい部位(頭・首 › 頭)から来たら、まとまりの部位一覧へ戻る', { timeout: 60_000 }, () => {
    const { container } = render(() => <App />)
    tap(container, '不快')
    tap(container, '痛い')
    tap(container, '頭・首')
    tap(container, '頭')
    // 強さの画面にいる
    expect(tileLabels(container)).toEqual(['戻る', '緊急', '場所だけ', '少し', 'かなり', 'とても'])
    tap(container, '戻る')
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      '頭',
      '顔',
      '目',
      '耳',
      '口・歯',
      '首・のど',
    ])
  })

  it('胸から来たら、痛い場所の画面へ戻る', { timeout: 60_000 }, () => {
    const { container } = render(() => <App />)
    tap(container, '不快')
    tap(container, '痛い')
    tap(container, '胸')
    expect(tileLabels(container)).toEqual(['戻る', '緊急', '場所だけ', '少し', 'かなり', 'とても'])
    tap(container, '戻る')
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      '頭・首',
      '胸',
      '肩・背中・腰',
      'おなか・お尻',
      '腕・手',
      '脚・足',
    ])
  })
})
