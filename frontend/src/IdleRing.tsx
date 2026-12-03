import { createSignal, For, onCleanup, Show } from 'solid-js'

/** 円を描き直す間隔(ms) */
const REFRESH_MS = 100
/** 動きを減らす設定では、なめらかに動かさず、この数の段階で進める */
const REDUCED_MOTION_STAGES = 8

/**
 * 無操作で起きる自動操作までの進み具合を示す、満たされていく円(Issue #139)。
 * 見るだけの表示で、ボタンではない(本人画面でここを押すと、ほかの場所と同じく黄色のパネルを選ぶ)。
 * 読み上げの邪魔をしないよう、支援技術には出さない。
 */
export default function IdleRing(props: {
  progress: () => number
  inEmptyCell?: boolean
  /** 円の隣に常時出す説明文(文節の並び。改行は文節の間だけ。Issue #191)。あれば読み上げにも出す */
  caption?: readonly string[]
}) {
  // 一度作って、描き直すたびに matches を読む(設定の切り替えにも追従する)
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  const read = () => {
    const value = props.progress()
    return reducedMotion?.matches === true
      ? Math.floor(value * REDUCED_MOTION_STAGES) / REDUCED_MOTION_STAGES
      : value
  }
  const has = () => (props.caption?.length ?? 0) > 0
  const [value, setValue] = createSignal(read())
  const id = window.setInterval(() => {
    // 画面が見えない間は描き直さない。値は時刻から出すので、見えたときの描き直しで追いつく
    if (!document.hidden) setValue(read())
  }, REFRESH_MS)
  onCleanup(() => window.clearInterval(id))

  return (
    <div
      class="idle-ring-slot"
      classList={{ 'in-empty-cell': props.inEmptyCell === true }}
      aria-hidden={has() ? undefined : 'true'}
    >
      <Show when={has() ? props.caption : undefined}>
        {(phrases) => (
          <p class="idle-ring-caption">
            <For each={phrases()}>
              {(phrase) => (
                <>
                  <span class="idle-ring-caption-phrase">{phrase}</span>
                  <wbr />
                </>
              )}
            </For>
          </p>
        )}
      </Show>
      <svg
        class="idle-ring"
        aria-hidden="true"
        viewBox="0 0 24 24"
        data-progress={value().toFixed(3)}
      >
        <circle class="idle-ring-edge" cx="12" cy="12" r="11" />
        {/* 半径の太さの線で円を描くと、線の長さの割合がそのまま扇形の割合になる */}
        <circle
          class="idle-ring-fill"
          cx="12"
          cy="12"
          r="5.5"
          pathLength="100"
          stroke-dasharray={`${(value() * 100).toFixed(2)} 100`}
          transform="rotate(-90 12 12)"
        />
      </svg>
    </div>
  )
}
