// 定型フレーズの検査(phraseProblem)と、伝える文の組み立て(痛みの強さ)。
// 言葉そのものの正本は標準ツリー(Issue #239 段 2。panelTree.test.ts)
import { describe, expect, it } from 'vitest'
import { composePainText, phraseProblem } from '../phrases'
import { PAIN_SCREENS } from '../panelTree'
import { buildMenu } from '../menus'
import { DEFAULT_PHRASES, LEGACY_GROUPS, standardPhrases, treeWith } from './panelKit'

describe('緊急と取り違える項目(フレーズ編集で表示に使えない言葉)', () => {
  it.each([
    ['緊急です', 'x'],
    ['緊急!', 'x'],
    ['緊 急', 'x'],
    ['緊急', 'x'],
    ['きんきゅう', 'x'],
    ['キンキュウ', 'x'],
    ['戻る', 'x'],
    ['はい', 'x'],
    ['ｲｲｴ', ''],
    ['テレビ', '緊急です。来てください。'],
    ['テレビ', '緊急です。来て ください'],
  ])('ラベル「%s」/ 全文「%s」は表示に使えない', (label, text) => {
    expect(phraseProblem({ label, text }, 'ja')).not.toBeNull()
  })

  it('全角のはい・いいえも予約ラベルとして弾く', () => {
    expect(phraseProblem({ label: 'はい', text: 'x' }, 'ja')).not.toBeNull()
    expect(phraseProblem({ label: ' いいえ ', text: 'x' }, 'ja')).not.toBeNull()
  })

  it('「取り消し」は予約ラベルではない。その名前のフレーズを作れて、画面の項目になる(Issue #125)', () => {
    const phrase = { id: 'custom-1', label: '取り消し', text: 'さっきのは取り消します。' }
    expect(phraseProblem(phrase, 'ja')).toBeNull()
    const tree = treeWith({ moodRequest: [phrase] })
    const item = buildMenu('requests', { tree }).find((i) => i.label === '取り消し')
    expect(item?.action).toEqual({ type: 'message', text: 'さっきのは取り消します。' })
  })

  it('普通のフレーズは使える', () => {
    expect(phraseProblem({ label: 'テレビ', text: 'テレビを見たいです' }, 'ja')).toBeNull()
  })
})

describe('編集しても戻る・緊急の位置が固定される(安全の優先順位 §2・§4.1)', () => {
  // パネル定義は検査で上限(8 マス)を守るので、上限いっぱい・予約名の id・空の画面で確かめる
  const hostile = treeWith({
    discomfort: [],
    discomfortOther: Array.from({ length: 5 }, (_, i) => ({
      id: `c${i}`,
      label: `L${i}`,
      text: `T${i}`,
    })),
    moodRequest: [{ id: 'emergency', label: 'はい', text: 'はい' }],
  })

  it.each([
    'discomfort',
    'discomfortOther',
    'painLocation',
    'reply',
    'replyMore',
    'replyMore2',
    'requests',
    // 気持ちの画面 ID は保存キー feelings と衝突させないため feelingsMain(#203 段階 6)
    'feelingsMain',
  ] as const)('%s: 空・予約の id・上限いっぱいでも items[0]=戻る, items[1]=緊急', (screen) => {
    for (const tree of [undefined, hostile]) {
      const items = buildMenu(screen, { tree })
      expect(items[0].action).toEqual({ type: 'back' })
      expect(items[1].action).toEqual({ type: 'emergency' })
    }
  })

  it('ホームの並び(緊急→もう一度→はい→いいえ→…)はフレーズ編集の影響を受けない', () => {
    const items = buildMenu('home', { tree: hostile })
    expect(items.slice(0, 4).map((i) => i.label)).toEqual(['緊急', 'もう一度', 'はい', 'いいえ'])
  })

  it('追加したフレーズはその画面の項目になり、不快の遷移項目は固定位置のまま', () => {
    const tree = treeWith({
      discomfort: [{ id: 'custom-1', label: 'のど', text: 'のどが痛いです' }],
    })
    const labels = buildMenu('discomfort', { tree }).map((i) => i.label)
    expect(labels).toEqual(['戻る', '緊急', '痛い', 'のど', 'その他'])
  })

  it('下位画面へ進むタイルの予告に、編集後のフレーズが反映される', () => {
    const tree = treeWith({
      moodRequest: [{ id: 'a', label: 'テレビ', text: 'テレビを見たいです' }],
    })
    const home = buildMenu('home', { tree })
    // 要望の画面には末尾に「その他」への遷移項目が付くため、予告にも並ぶ(段階 4)
    expect(home.find((i) => i.id === 'requests-nav')?.preview).toBe('テレビ・その他')
  })
})

describe('composePainText(痛みの強さ)', () => {
  it('「痛いです」の前に強さを入れる', () => {
    expect(composePainText('胸が痛いです', 'very')).toBe('胸がとても痛いです')
    expect(composePainText('背中・腰が痛いです', 'quite')).toBe('背中・腰がかなり痛いです')
    expect(composePainText('頭が痛いです', 'little')).toBe('頭が少し痛いです')
  })

  it('「痛いです」を含まない(介助者が編集した)全文は、末尾に強さを足す', () => {
    expect(composePainText('首が重い', 'very')).toBe('首が重い、とても')
  })

  it('既定の痛い場所はすべて強さを入れられる(「痛いです」を含む)', () => {
    // 胸(painLocation)と細かい部位 30 か所の全部(#203 段階 5)
    for (const group of PAIN_SCREENS) {
      for (const p of standardPhrases(group))
        expect(p.text, `${group}/${p.id}`).toContain('痛いです')
    }
  })

  it('#77: 既定フレーズに positive / calm は残っていない', () => {
    for (const group of LEGACY_GROUPS) {
      for (const p of DEFAULT_PHRASES[group]) expect(['positive', 'calm']).not.toContain(p.tone)
    }
  })
})
