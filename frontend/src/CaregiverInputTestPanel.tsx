import { Show } from 'solid-js'
import {
  formatHold,
  formatKeyName,
  formatPointerButton,
  formatPointerHold,
  formatPointerType,
  isPointerPressing,
  type InputTestState,
  type PointerTestState,
} from './lib/inputTest'

/**
 * 介助者用メニュー「入力テスト」タブの中身(Issue #7)。Bluetooth リモコン等のキーが届くかの診断。
 * 記録は App のキー入力処理が行い、ここは表示だけ。この画面ではスキャン・選択・モールスを実行しない
 */
export default function CaregiverInputTestPanel(props: {
  state: InputTestState
  pointerState: PointerTestState
  onClear: () => void
}) {
  return (
    <div
      class="caregiver-tabpanel"
      role="tabpanel"
      id="caregiver-tabpanel"
      aria-labelledby="caregiver-tab-inputtest"
      tabindex="0"
    >
      <p class="caregiver-lead">
        リモコンやキーボードのボタンを押してください。受けたキーを表示します。マウス・ペン・タッチの押下も、下に表示します。この画面では、押しても選択や読み上げは実行されません。矢印キーや
        Home / End もタブ移動には使わず、記録します（タブはタップで切り替えます）。
      </p>
      <div class="caregiver-item" role="status" aria-live="off" id="input-test-result">
        <Show
          when={props.state.last}
          fallback={<p id="input-test-empty">まだ何も受けていません。</p>}
        >
          {(last) => (
            <dl class="input-test-list">
              <dt>key</dt>
              <dd id="input-test-key">{formatKeyName(last().key)}</dd>
              <dt>code</dt>
              <dd id="input-test-code">{last().code || '(なし)'}</dd>
              <dt>押してから離すまで</dt>
              <dd id="input-test-hold">{formatHold(last().holdMs, props.state.downAt !== null)}</dd>
              <dt>押しっぱなしの繰り返し</dt>
              <dd id="input-test-repeat">{last().repeat ? 'あり' : 'なし'}</dd>
              {/* keyup だけを受けたとき(回数 0)は、数えていないので行ごと出さない */}
              <Show when={last().count > 0}>
                <dt>受けた回数</dt>
                <dd id="input-test-count">{last().count} 回</dd>
              </Show>
            </dl>
          )}
        </Show>
      </div>
      <div class="caregiver-item" role="status" aria-live="off" id="input-test-pointer-result">
        <Show
          when={props.pointerState.last}
          fallback={
            <p id="input-test-pointer-empty">
              ポインター（マウス・ペン・タッチ）は、まだ何も受けていません。
            </p>
          }
        >
          {(last) => (
            <dl class="input-test-list">
              <dt>ボタン</dt>
              <dd id="input-test-pointer-button">
                {formatPointerButton(last().button, last().pointerType)}
              </dd>
              <dt>ポインター種別</dt>
              <dd id="input-test-pointer-type">{formatPointerType(last().pointerType)}</dd>
              <dt>押してから離すまで</dt>
              <dd id="input-test-pointer-hold">
                {formatPointerHold(last(), isPointerPressing(props.pointerState))}
              </dd>
              {/* 離しだけを受けたとき(回数 0)は、数えていないので行ごと出さない */}
              <Show when={last().count > 0}>
                <dt>受けた回数</dt>
                <dd id="input-test-pointer-count">{last().count} 回</dd>
              </Show>
            </dl>
          )}
        </Show>
      </div>
      <button type="button" class="caregiver-action" onClick={() => props.onClear()}>
        表示を消す
      </button>
    </div>
  )
}
