import { createEffect, on, onCleanup, onMount } from 'solid-js'

/** 行の高さを比べるときの、丸め誤差の許容(px) */
const HEIGHT_SLACK_PX = 1.5
/** 字が箱の左右からはみ出すかを調べるときの、丸め誤差の許容(px) */
const EDGE_SLACK_PX = 0.25

/**
 * 項目の単位(区切りを後ろに付けたまま)に分ける。区切りは日本語の「・」と、
 * 英語の予告(menus.ts の buildPreview が tx('・') で繋ぐ)で使う ', ' の両方に対応する。
 * どちらの区切りも含まなければ全体が 1 項目。
 */
export function splitPreviewItems(text: string): string[] {
  if (text.includes('・')) return text.split(/(?<=・)/).filter((part) => part !== '')
  if (text.includes(', ')) return text.split(/(?<=, )/).filter((part) => part !== '')
  return text === '' ? [] : [text]
}

/** 項目の末尾の区切り(「・」/ ', ')と省略の「…」を落とす */
const stripItemTail = (item: string): string => {
  if (item.endsWith('…')) return item.slice(0, -1)
  if (item.endsWith('・')) return item.slice(0, -1)
  if (item.endsWith(', ')) return item.slice(0, -2)
  return item
}

/**
 * 予告の見える文字列の候補を作る。全部、項目の単位で省いた形、次の項目を文字の途中まで見せる形の 3 つ。
 * 返すのは「改行できる場所(<wbr>)で区切った文字列の並び」。
 */
export function previewCandidates(items: string[]) {
  const dot = (item: string) => stripItemTail(item)
  return {
    /** 全部 */
    full: items,
    /** 先頭から n 個の項目を残し、最後の「・」を「…」に替える(1 <= n < items.length) */
    items(n: number): string[] {
      const kept = items.slice(0, n)
      kept[n - 1] = `${dot(kept[n - 1])}…`
      return kept
    },
    /** 先頭から n 個の項目を残し、次の項目の先頭 chars 文字と「…」を足す */
    partial(n: number, chars: number): string[] {
      return [...items.slice(0, n), `${Array.from(dot(items[n])).slice(0, chars).join('')}…`]
    },
  }
}

/**
 * 下の画面へ進むタイルの予告。
 *
 * - 見える文字列(aria-hidden): 項目の断片(splitPreviewItems が区切りを後ろに付けたまま分けた
 *   単位)の後ろすべてに改行できる場所(<wbr>)を置く。区切りは日本語の「・」と英語の ', ' の
 *   両方(2 行の予告は word-break: keep-all なので、Safari でも語の途中では改行しない)。
 *   入りきらないときは、入る項目までにして「…」を付ける。1 行(低いセル)でも 2 行でも同じ規則。
 *   CSS の省略(line-clamp / text-overflow)に任せると、中央揃えで「…」が右へはみ出して欠け、
 *   3 行目の字の上端が点のように残り、1 行では語の途中で切れる。
 * - 既知の制限(Issue #208): 区切りで分ける方式のため、英語のラベル自体に ', ' を含む項目
 *   (例: "Shoulders, back and waist")は、項目の途中でも別の項目のように分割される。
 *   表示が項目の途中で改行・省略されうるだけで、全文は下の見えない要素にそのまま残る。
 * - 1〜2 項目しか入らないとき(長いフレーズを編集したとき)は、次の項目を文字の途中まで見せる。
 * - 全文は、見えない要素に 1 回だけ持つ(省いた分も読み上げ・支援技術から読める。見える方は読ませない)。
 *
 * 見える文字列は DOM を直接書き換えて同期的に測る(リアクティブな更新のまとめ処理に左右されない)。
 */
export default function TilePreview(props: { text: string }) {
  let visible!: HTMLSpanElement

  const render = (pieces: string[]) => {
    const nodes: Node[] = []
    for (const piece of pieces) {
      nodes.push(document.createTextNode(piece), document.createElement('wbr'))
    }
    visible.replaceChildren(...nodes)
  }

  const fit = () => {
    const items = splitPreviewItems(props.text)
    const candidates = previewCandidates(items)
    render(candidates.full)
    const style = getComputedStyle(visible)
    const lineHeight = parseFloat(style.lineHeight)
    if (!(lineHeight > 0) || visible.clientWidth <= 0) return
    const lines = style.whiteSpace === 'nowrap' ? 1 : 2
    const fits = (pieces: string[]) => {
      render(pieces)
      if (visible.scrollHeight > lineHeight * lines + HEIGHT_SLACK_PX) return false
      // 字の範囲そのもので、箱の左右からはみ出さないことを確かめる(scrollWidth は整数に丸まる)
      const box = visible.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(visible)
      return [...range.getClientRects()].every(
        (rect) => rect.left >= box.left - EDGE_SLACK_PX && rect.right <= box.right + EDGE_SLACK_PX,
      )
    }
    if (items.length <= 1) {
      // 項目が 1 つ: 入らなければ文字の途中まで
      render(candidates.full)
      if (fits(candidates.full)) return
      const chars = Array.from(items[0] ?? '').length
      for (let c = chars - 1; c >= 1; c -= 1) if (fits(candidates.partial(0, c))) return
      return
    }
    if (fits(candidates.full)) return
    let kept = 0
    for (let n = items.length - 1; n >= 1; n -= 1) {
      if (fits(candidates.items(n))) {
        kept = n
        break
      }
    }
    // 2 項目以上入れば、項目の単位のまま。1 項目以下しか入らないときは、次の項目を文字の途中まで見せる
    if (kept >= 2) {
      render(candidates.items(kept))
      return
    }
    const next = Array.from(stripItemTail(items[kept])).length
    for (let c = next - 1; c >= 2; c -= 1) {
      if (fits(candidates.partial(kept, c))) return
    }
    render(kept >= 1 ? candidates.items(kept) : candidates.partial(0, 1))
  }

  onMount(() => {
    fit()
    createEffect(on(() => props.text, fit, { defer: true }))
    // タイルの大きさ・予告の文字の大きさ・1 行か 2 行かが変わったときだけ、描画の直前に詰め直す
    let lastKey = ''
    let frame: number | undefined
    const refit = () => {
      const tile = visible.parentElement
      const style = getComputedStyle(visible)
      const key = `${tile?.clientWidth}x${tile?.clientHeight}/${style.fontSize}/${style.whiteSpace}`
      if (key === lastKey) return
      lastKey = key
      fit()
    }
    const schedule = () => {
      if (frame !== undefined) return
      frame = window.requestAnimationFrame(() => {
        frame = undefined
        refit()
      })
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    if (visible.parentElement) observer?.observe(visible.parentElement)
    observer?.observe(visible)
    // 書体が読み込まれると字の幅が変わる
    const fonts = document.fonts
    const onFonts = () => {
      lastKey = ''
      schedule()
    }
    fonts?.addEventListener?.('loadingdone', onFonts)
    void fonts?.ready.then(() => {
      if (visible.isConnected) onFonts()
    })
    onCleanup(() => {
      observer?.disconnect()
      fonts?.removeEventListener?.('loadingdone', onFonts)
      if (frame !== undefined) window.cancelAnimationFrame(frame)
    })
  })

  return (
    <>
      <span class="tile-preview" aria-hidden="true" ref={visible} />
      <span class="tile-preview-full">{props.text}</span>
    </>
  )
}
