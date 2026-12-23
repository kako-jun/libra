// Issue #136 / #203: 色の付くパネル(.tile-urgent)は「押すと緊急に合流するパネル」とちょうど一致する。
// 全画面の全パネルを実際に押して、緊急の詳細が帯に積まれたか(緊急に合流したか)と照合する。
// 赤いパネルは伝達欄を赤くしない(伝達欄の色は変わらない)。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from '@solidjs/testing-library'
import App from '../App'
import { PATIENT_SCREEN_IDS, buildMenu, transmissionTone } from '../lib/menus'
import type { ScreenId } from '../lib/menus'
import { DEFAULT_PHRASES, savePanels, treeWith, type TestPhrase } from '../lib/__tests__/panelKit'
import { setSettings, setupApp, tap, teardownApp, tile } from './appTestKit'

/** 利用者が追加したフレーズ(編集画面で足すものは tone を持たない)と、取り込みで tone:urgent を持つもの。
 *  1 画面 8 マスに収まるよう、既定の言葉の一部を差し替えて足す(Issue #239 段 2) */
const CUSTOM: Record<string, TestPhrase[]> = {
  discomfort: [
    ...DEFAULT_PHRASES.discomfort.slice(0, 2),
    { id: 'custom-5', label: '追加の訴え', text: '追加の訴えです。' },
    { id: 'custom-6', label: '急ぎの追加', text: '急ぎです。', tone: 'urgent' },
  ],
  feelings: [{ id: 'custom-1', label: '追加の気分', text: '気分です。', tone: 'urgent' }],
  // 返事3グループにも、編集・取り込みで足したフレーズを入れる(#203 段階 3)。
  // tone:'urgent' を持つのは replyMore の「急ぎの返事」だけ。それ以外(既定・追加とも)は
  // 緊急に合流しないことを、経路ごとの照合で固定する(§4.4: tone は編集・取り込みでも保たれ、赤の印になる)
  reply: [
    ...DEFAULT_PHRASES.reply.slice(0, 1),
    { id: 'custom-reply-1', label: '追加の返事', text: '追加の返事です。' },
  ],
  replyMore: [
    ...DEFAULT_PHRASES.replyMore.slice(0, 4),
    { id: 'custom-reply-more-1', label: '急ぎの返事', text: '急ぎの返事です。', tone: 'urgent' },
  ],
  replyMore2: [
    ...DEFAULT_PHRASES.replyMore2.slice(0, 5),
    { id: 'custom-reply-more2-1', label: '追加の返事その他', text: '追加の返事その他です。' },
  ],
  // 痛い場所の細かい部位は、まとまりごとのグループで編集する(#203 段階 5)。
  // 頭・首のまとまりに、tone を持たない追加の部位「首」を入れる
  painHead: [
    ...DEFAULT_PHRASES.painHead.slice(0, 5),
    { id: 'custom-7', label: '首', text: '首が痛いです。' },
  ],
}

/** ホームからその画面へ行くまでに押すラベル(痛みの強さは場所ごと) */
const ROUTES: { path: string[]; urgent: string[] }[] = [
  { path: [], urgent: [] },
  { path: ['不快'], urgent: ['苦しい', '息ができない', '急ぎの追加'] },
  {
    path: ['不快', 'その他'],
    urgent: ['気分が悪い', '吐きそう', '管が抜けた', '落ちそう'],
  },
  { path: ['不快', 'その他', 'その他'], urgent: [] },
  { path: ['不快', '痛い'], urgent: [] },
  { path: ['不快', '痛い', '頭・首', '頭'], urgent: ['とても'] },
  { path: ['不快', '痛い', '胸'], urgent: ['場所だけ', '少し', 'かなり', 'とても'] },
  { path: ['不快', '痛い', '頭・首', '首'], urgent: ['とても'] },
  { path: ['返事'], urgent: [] },
  { path: ['返事', 'その他'], urgent: ['急ぎの返事'] },
  { path: ['返事', 'その他', 'その他'], urgent: [] },
  // 気分(気持ち)の App レベルの経路の照合は、段階 6 で その他 › 気持ち へ移って画面への入口が
  // 戻ったときに復活させる。それまで気分は画面への入口が無いため、経路の照合から外す(#203 段階 3)
  { path: ['要望'], urgent: ['来てほしい', '助けて'] },
  { path: ['要望', 'その他'], urgent: [] },
  { path: ['要望', 'その他', 'その他'], urgent: [] },
  { path: ['その他', '文字盤'], urgent: [] },
  { path: ['その他', '文字盤', 'あ行'], urgent: [] },
  { path: ['緊急'], urgent: [] },
  { path: ['緊急', '緊急を解除'], urgent: [] },
]

describe('Issue #136: 色の付くパネルと伝達欄の色は同じ tone の指定から決まる', () => {
  beforeEach(setupApp)
  afterEach(teardownApp)

  const open = (path: string[]) => {
    window.localStorage.clear()
    delete document.documentElement.dataset.messageTone
    setSettings({ intervalMs: 600000 })
    savePanels(CUSTOM)
    const view = render(() => <App />)
    for (const label of path) tap(view.container, label)
    return view
  }
  const labels = (c: HTMLElement, selector: string) =>
    Array.from(c.querySelectorAll(`.grid-board ${selector} .tile-label`)).map(
      (el) => el.textContent ?? '',
    )

  for (const { path, urgent } of ROUTES) {
    // 経路をたどる描画は遅い環境では既定の 5 秒を超えるので、明示的なタイムアウトを付ける(#203、8af14e9 と同じ流儀)
    it(
      `${path.join(' → ') || 'ホーム'}: 色の付くパネルは [${urgent.join('・')}]`,
      { timeout: 60_000 },
      () => {
        const view = open(path)
        expect(labels(view.container, '.tile-urgent')).toEqual(urgent)
      },
    )

    // 緊急の詳細の画面では、もともと全部の詳細が緊急に積まれる(色は付けない)ので、この照合から外す
    const pressIt = it.skipIf(path[0] === '緊急')
    pressIt(
      `${path.join(' → ') || 'ホーム'}: 各パネルを押して緊急に合流するのは、色の付くパネルだけ`,
      { timeout: 60_000 },
      () => {
        const first = open(path)
        const all = labels(first.container, '.tile')
        first.unmount()
        expect(all.length).toBeGreaterThan(0)
        for (const label of all) {
          const view = open(path)
          const colored = tile(view.container, label).classList.contains('tile-urgent')
          tap(view.container, label)
          const merged = view.container.querySelector('.emergency-details li') !== null
          expect(merged, label).toBe(colored)
          if (colored) {
            // 合流したあとはホームへ戻り、伝達欄は赤くならない
            expect(view.container.querySelector('.screen-breadcrumb li')?.textContent).toBe(
              'ホーム',
            )
            expect(document.documentElement.dataset.messageTone, label).not.toBe('urgent')
          }
          view.unmount()
        }
      },
    )
  }

  it('緊急中でも、色の付くパネルを押すと詳細に足され、伝達欄は赤くならない', () => {
    const view = open(['緊急', '戻る', '不快'])
    expect(labels(view.container, '.tile-urgent')).toEqual(['苦しい', '息ができない', '急ぎの追加'])
    tap(view.container, '苦しい')
    expect(view.container.querySelector('.emergency-details')?.textContent).toBe('苦しい')
    expect(document.documentElement.dataset.messageTone).not.toBe('urgent')
  })

  it('transmissionTone が urgent になるのは伝える項目(message)だけ(全画面のメニュー定義)', () => {
    for (const screen of PATIENT_SCREEN_IDS as ScreenId[]) {
      const items = buildMenu(screen, {
        morseEnabled: true,
        tree: treeWith(CUSTOM),
        pain: { label: '胸', text: '胸が痛いです。', tone: 'urgent' },
      })
      for (const item of items) {
        if (transmissionTone(item.action) === 'urgent') {
          expect(item.action.type, `${screen} ${item.label}`).toBe('message')
        }
      }
    }
  })
})
