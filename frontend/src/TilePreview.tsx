import { For, createEffect, createMemo, createSignal, on, onCleanup, onMount } from 'solid-js'

/** 2 行の高さを比べるときの、丸め誤差の許容(px) */
const HEIGHT_SLACK_PX = 1.5

/**
 * 下の画面へ進むタイルの予告。「・」の後ろにだけ改行できる場所(<wbr>)を置く(2 行の予告は
 * word-break: keep-all なので、Safari でも語の途中では改行しない)。
 *
 * 2 行に入らないときは、入る項目までにして「…」を付ける。CSS の省略(line-clamp)に任せると、
 * 中央揃えでは「…」が右へはみ出して欠け、3 行目の字の上端が下に点のように残るので、自分で詰める。
 * 1 行の予告(低いセル)は CSS の text-overflow に任せる。
 */
export default function TilePreview(props: { text: string }) {
  const parts = createMemo(() => props.text.split(/(?<=・)/))
  const [count, setCount] = createSignal(Number.POSITIVE_INFINITY)
  const shown = createMemo(() => {
    const all = parts()
    if (count() >= all.length) return all
    const kept = all.slice(0, count())
    kept[kept.length - 1] = `${kept[kept.length - 1].replace(/[・…]$/, '')}…`
    return kept
  })

  let element!: HTMLSpanElement
  const fit = () => {
    setCount(Number.POSITIVE_INFINITY)
    const style = getComputedStyle(element)
    const lineHeight = parseFloat(style.lineHeight)
    if (style.whiteSpace === 'nowrap' || !(lineHeight > 0)) return
    let next = parts().length
    while (next > 1 && element.scrollHeight > lineHeight * 2 + HEIGHT_SLACK_PX) {
      next -= 1
      setCount(next)
    }
  }

  onMount(() => {
    createEffect(on(() => props.text, fit))
    // タイルの大きさ・予告の文字の大きさ・1 行か 2 行かが変わったときだけ詰め直す
    let lastKey = ''
    const refit = () => {
      const tile = element.parentElement
      const style = getComputedStyle(element)
      const key = `${tile?.clientWidth}x${tile?.clientHeight}/${style.fontSize}/${style.whiteSpace}`
      if (key === lastKey) return
      lastKey = key
      fit()
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(refit) : null
    if (element.parentElement) observer?.observe(element.parentElement)
    observer?.observe(element)
    // 書体が読み込まれると字の幅が変わる
    const fonts = document.fonts
    fonts?.addEventListener?.('loadingdone', fit)
    void fonts?.ready.then(() => {
      if (element.isConnected) fit()
    })
    onCleanup(() => {
      observer?.disconnect()
      fonts?.removeEventListener?.('loadingdone', fit)
    })
  })

  return (
    <span class="tile-preview" ref={element}>
      <For each={shown()}>
        {(part) => (
          <>
            {part}
            <wbr />
          </>
        )}
      </For>
    </span>
  )
}
