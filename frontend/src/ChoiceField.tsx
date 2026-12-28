import { For, createUniqueId } from 'solid-js'

interface ChoiceFieldProps<T extends string> {
  label: string
  options: readonly T[]
  labels: Record<T, string>
  value: T
  /** 列の幅の決め方。'equal'(既定)は等幅。'content' は名前の長さに合わせ、余りを均等に配る */
  columns?: 'equal' | 'content'
  /**
   * 並べ方。'row'(既定)は 1 段。'stack' は縦に積む(名前が長く、狭い幅で 1 段に入らない欄。Issue #181)。
   * 'pairs' は 2 列に折り返す(4 択で、1 段だと文字が 12px を割る欄。Issue #239)
   */
  layout?: 'row' | 'stack' | 'pairs'
  onSelect: (value: T) => void
}

/**
 * 値を 1 つ選ぶ欄(Issue #147・#148)。実行する操作と見分けられるよう、ボタンではなくラジオボタンにする。
 * 選択肢は折り返さず 1 段に並べる。列は既定で等幅。名前の長さがそろわず、等幅だと全部が小さくなる欄は
 * columns="content" にする。--choices(個数)、--choice-chars(いちばん長い名前の幅)、--total-chars
 * (全部の名前の幅の合計)は、狭い幅で文字の大きさを決める式(globals.css の .caregiver-radio)が使う。
 * 幅の単位は全角 1 文字分(em)。半角の英数字と空白は全角より狭いので 0.55 と数える
 */
const emWidth = (text: string) =>
  Array.from(text).reduce((sum, char) => sum + (char.charCodeAt(0) < 0x2000 ? 0.55 : 1), 0)

export default function ChoiceField<T extends string>(props: ChoiceFieldProps<T>) {
  const id = createUniqueId()
  const lengths = () => props.options.map((option) => emWidth(props.labels[option]))
  const longest = () => Math.max(...lengths())
  const total = () => lengths().reduce((sum, length) => sum + length, 0)
  return (
    <div class="caregiver-field">
      <span id={`${id}-label`}>{props.label}</span>
      <div
        class="caregiver-radios"
        classList={{
          'is-content-width': props.columns === 'content',
          'is-stacked': props.layout === 'stack',
          'is-pairs': props.layout === 'pairs',
        }}
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        style={{
          '--choices': String(props.options.length),
          '--choice-chars': String(longest()),
          '--total-chars': String(total()),
        }}
      >
        <For each={props.options}>
          {(option) => (
            <label class="caregiver-radio">
              <input
                type="radio"
                name={id}
                value={option}
                checked={props.value === option}
                onChange={() => props.onSelect(option)}
              />
              <span>{props.labels[option]}</span>
            </label>
          )}
        </For>
      </div>
    </div>
  )
}
