import { For, createUniqueId } from 'solid-js'

interface ChoiceFieldProps<T extends string> {
  label: string
  options: readonly T[]
  labels: Record<T, string>
  value: T
  /** 列の幅の決め方。'equal'(既定)は等幅。'content' は名前の長さに合わせ、余りを均等に配る */
  columns?: 'equal' | 'content'
  /** 並べ方。'row'(既定)は 1 段。'stack' は縦に積む(名前が長く、狭い幅で 1 段に入らない欄。Issue #181) */
  layout?: 'row' | 'stack'
  onSelect: (value: T) => void
}

/**
 * 値を 1 つ選ぶ欄(Issue #147・#148)。実行する操作と見分けられるよう、ボタンではなくラジオボタンにする。
 * 選択肢は折り返さず 1 段に並べる。列は既定で等幅。名前の長さがそろわず、等幅だと全部が小さくなる欄は
 * columns="content" にする。--choices(個数)、--choice-chars(いちばん長い名前の文字数)、--total-chars
 * (全部の名前の文字数の合計)は、狭い幅で文字の大きさを決める式(globals.css の .caregiver-radio)が使う
 */
export default function ChoiceField<T extends string>(props: ChoiceFieldProps<T>) {
  const id = createUniqueId()
  const lengths = () => props.options.map((option) => Array.from(props.labels[option]).length)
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
