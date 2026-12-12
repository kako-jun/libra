// Issue #174: タイルの予告。項目の単位の候補と、見える文字列(aria-hidden)と読み上げ用の全文の構造を縛る。
// 実際に何項目入るかは寸法に依るので、実ブラウザの e2e(layout の wrapping)で確かめる。
import { describe, expect, it } from 'vitest'
import { cleanup, render } from '@solidjs/testing-library'
import TilePreview, { previewCandidates, splitPreviewItems } from '../TilePreview'

describe('予告の候補(項目の単位)', () => {
  const items = splitPreviewItems('痛い・苦しい・痰を取ってほしい・その他')

  it('「・」を後ろに付けたまま項目に分ける', () => {
    expect(items).toEqual(['痛い・', '苦しい・', '痰を取ってほしい・', 'その他'])
    expect(splitPreviewItems('あ行・か行…')).toEqual(['あ行・', 'か行…'])
    expect(splitPreviewItems('')).toEqual([])
  })

  it('項目の単位で省くときは、最後の「・」を「…」に替える', () => {
    const c = previewCandidates(items)
    expect(c.full.join('')).toBe('痛い・苦しい・痰を取ってほしい・その他')
    expect(c.items(2).join('')).toBe('痛い・苦しい…')
    expect(c.items(3).join('')).toBe('痛い・苦しい・痰を取ってほしい…')
  })

  it('次の項目を文字の途中まで見せる形は、前の項目をそのまま残して「…」を付ける', () => {
    const c = previewCandidates(['痛い・', 'あいうえおかきくけこ・', 'その他'])
    expect(c.partial(1, 4).join('')).toBe('痛い・あいうえ…')
    expect(c.partial(0, 1).join('')).toBe('痛…')
  })

  it('末尾が「…」の項目でも二重に「…」を付けない', () => {
    expect(previewCandidates(['あ行・', 'か行…']).items(2).join('')).toBe('あ行・か行…')
  })

  // 既知の制限: ラベル自体に ', ' を含む英語項目(例: "Shoulders, back and waist")も
  // 区切りで分割され、疑似項目として扱われる(区切り方式に固有。TilePreview.tsx の doc 参照)
  it('英語の予告は ", " を後ろに付けたまま項目に分け、項目の単位で省ける(Issue #208)', () => {
    const enItems = splitPreviewItems('It hurts, I feel very ill, Clear my phlegm, More')
    expect(enItems).toEqual(['It hurts, ', 'I feel very ill, ', 'Clear my phlegm, ', 'More'])
    const c = previewCandidates(enItems)
    expect(c.full.join('')).toBe('It hurts, I feel very ill, Clear my phlegm, More')
    expect(c.items(2).join('')).toBe('It hurts, I feel very ill…')
    expect(c.partial(1, 4).join('')).toBe('It hurts, I fe…')
    // buildPreview が省略した形(末尾の「…」)も項目として扱える
    expect(splitPreviewItems('It hurts, I feel very ill…')).toEqual([
      'It hurts, ',
      'I feel very ill…',
    ])
  })
})

describe('予告の DOM(レイアウトの無い jsdom では全文を出す)', () => {
  it('見える方は aria-hidden で、全文は読み上げ用に 1 回だけある', () => {
    const { container } = render(() => <TilePreview text="痛い・苦しい・その他" />)
    const visible = container.querySelector('.tile-preview')
    const full = container.querySelectorAll('.tile-preview-full')
    expect(visible?.getAttribute('aria-hidden')).toBe('true')
    expect(visible?.textContent).toBe('痛い・苦しい・その他')
    expect(full.length).toBe(1)
    expect(full[0].textContent).toBe('痛い・苦しい・その他')
    expect(full[0].getAttribute('aria-hidden')).toBeNull()
    cleanup()
  })

  it('改行できる場所(<wbr>)は項目の後ろだけにある', () => {
    const { container } = render(() => <TilePreview text="痛い・苦しい・その他" />)
    const visible = container.querySelector('.tile-preview') as HTMLElement
    expect(visible.querySelectorAll('wbr').length).toBe(3)
    expect(visible.innerHTML).toBe('痛い・<wbr>苦しい・<wbr>その他<wbr>')
    cleanup()
  })
})
