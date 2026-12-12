import { t } from './i18n'
// 入力テスト(介助者メニュー)の記録と整形。副作用なし(時刻は引数で受け取る)。
// 正本: docs/platforms.md / Issue #7
//
// Bluetooth リモコンなどのキーが Libra に届くか・何のキーか・押下から解放までの時間を確認するための診断。
// 受けたキーの記録だけをして、スキャン・選択・モールスなどは実行しない。

export interface InputTestRecord {
  /** KeyboardEvent.key */
  key: string
  /** KeyboardEvent.code */
  code: string
  /** 直近の keydown が OS のキーリピートだったか */
  repeat: boolean
  /** keydown から keyup までの時間(ms)。まだ離していない・離しを受けていないときは null */
  holdMs: number | null
  /** keydown を受けた回数(リピートを除く) */
  count: number
}

export interface InputTestState {
  /** 最後に受けたキー。まだ何も受けていなければ null */
  last: InputTestRecord | null
  /** 最初のリピートでない keydown の時刻。押下中でなければ null */
  downAt: number | null
}

export const INITIAL_INPUT_TEST: InputTestState = { last: null, downAt: null }

export function recordKeyDown(
  state: InputTestState,
  event: { key: string; code: string; repeat: boolean },
  now: number,
): InputTestState {
  const isNewPress = !event.repeat || state.downAt === null
  return {
    last: {
      key: event.key,
      code: event.code,
      repeat: event.repeat,
      holdMs: null,
      count: (state.last?.count ?? 0) + (isNewPress ? 1 : 0),
    },
    downAt: isNewPress ? now : state.downAt,
  }
}

export function recordKeyUp(
  state: InputTestState,
  event: { key: string; code: string },
  now: number,
): InputTestState {
  const prev = state.last
  // keydown を受けずに keyup だけ届いた場合も、キーは届いているので記録する(時間は不明)
  if (!prev) {
    return {
      last: { key: event.key, code: event.code, repeat: false, holdMs: null, count: 0 },
      downAt: null,
    }
  }
  // 時間は、押したキー(直近の keydown)と同じ code の keyup のときだけ出す。別のキーの keyup は記録するが、時間は取り違えない
  const holdMs =
    state.downAt === null || event.code !== prev.code
      ? null
      : Math.max(0, Math.round(now - state.downAt))
  return { last: { ...prev, key: event.key, code: event.code, holdMs }, downAt: null }
}

/** 押下中の状態だけを解放する(keyup を取りこぼしても「押している間」が出続けないように) */
export function releaseInputTest(state: InputTestState): InputTestState {
  return state.downAt === null ? state : { ...state, downAt: null }
}

/** Tab はフォーカス移動に使うので、入力テストでは記録しない */
export const isInputTestIgnoredKey = (key: string) => key === 'Tab'

/** key の表示。空白(Space)や空は見えないので名前で示す */
export function formatKeyName(key: string): string {
  if (key === '') return t('なし')
  if (key === ' ') return 'Space'
  return key
}

export function formatHold(holdMs: number | null, pressing: boolean): string {
  if (holdMs !== null) return `${holdMs} ms`
  return pressing ? t('押している間') : t('不明')
}

// ---- ポインター(マウス・ペン・タッチ)の押下。Issue #180 ----
// 無線マウスなどを入力に使うとき、どのボタンが届くかを確かめるための記録。キーと同じ形(最後の1件・押下時間・回数)。
// 押下は pointerId とボタンの組で数える(マウスの複数ボタンや、複数の指が同時に触れた場合も取り違えない)。

export interface PointerTestRecord {
  /** PointerEvent.pointerId */
  pointerId: number
  /** PointerEvent.button(0 左・1 中央・2 右・3 戻る・4 進む・5 ペンの消しゴム) */
  button: number
  /** PointerEvent.pointerType(mouse / touch / pen。空のこともある) */
  pointerType: string
  /** pointerdown から pointerup までの時間(ms)。押している間・不明・取り消しのときは null */
  holdMs: number | null
  /** pointerdown を受けた回数 */
  count: number
  /** pointercancel で終わったか(離したのではなく、OS やブラウザが押下を取り消した) */
  canceled: boolean
}

export interface PointerTestState {
  /** 最後に受けた押下・解放。まだ何も受けていなければ null */
  last: PointerTestRecord | null
  /** 押下中のもの。キーは `${pointerId}:${button}`、値は pointerdown の時刻 */
  downs: Record<string, number>
}

export const INITIAL_POINTER_TEST: PointerTestState = { last: null, downs: {} }

const downKey = (pointerId: number, button: number) => `${pointerId}:${button}`

export function recordPointerDown(
  state: PointerTestState,
  event: { pointerId: number; button: number; pointerType: string },
  now: number,
): PointerTestState {
  return {
    last: {
      pointerId: event.pointerId,
      button: event.button,
      pointerType: event.pointerType,
      holdMs: null,
      count: (state.last?.count ?? 0) + 1,
      canceled: false,
    },
    downs: { ...state.downs, [downKey(event.pointerId, event.button)]: now },
  }
}

export function recordPointerUp(
  state: PointerTestState,
  event: { pointerId: number; button: number; pointerType: string },
  now: number,
): PointerTestState {
  // 同じ pointerId・ボタンの押下を探す。マウスの同時押しは、ブラウザによって最後の解放だけが
  // 最初のボタンの番号で届くことがあるので、見つからなければ同じ pointerId の押下で補う
  let key: string | undefined = downKey(event.pointerId, event.button)
  if (!(key in state.downs)) {
    key = Object.keys(state.downs).find((k) => k.startsWith(`${event.pointerId}:`))
  }
  const downAt = key === undefined ? undefined : state.downs[key]
  const downs = { ...state.downs }
  if (key !== undefined) delete downs[key]
  return {
    last: {
      pointerId: event.pointerId,
      button: event.button,
      pointerType: event.pointerType,
      holdMs: downAt === undefined ? null : Math.max(0, Math.round(now - downAt)),
      count: state.last?.count ?? 0,
      canceled: false,
    },
    downs,
  }
}

/** 取り消された押下(pointercancel)。離した時間は出さず、「取り消し」と示す */
export function recordPointerCancel(
  state: PointerTestState,
  event: { pointerId: number; button: number; pointerType: string },
): PointerTestState {
  const prefix = `${event.pointerId}:`
  const downs = Object.fromEntries(
    Object.entries(state.downs).filter(([k]) => !k.startsWith(prefix)),
  )
  // pointercancel の button は -1 になりうる。取り消されたポインターの押下中のキー(`${pointerId}:${button}`)から
  // ボタンを復元する(複数ポインターで last が別のポインターでも取り違えない)。無ければ直前の記録、それも無ければ event
  const pressed = Object.keys(state.downs).find((k) => k.startsWith(prefix))
  const button =
    pressed !== undefined
      ? Number(pressed.slice(prefix.length))
      : state.last?.pointerId === event.pointerId
        ? state.last.button
        : event.button
  return {
    last: {
      pointerId: event.pointerId,
      button,
      pointerType: event.pointerType,
      holdMs: null,
      count: state.last?.count ?? 0,
      canceled: true,
    },
    downs,
  }
}

/** 押下中の状態だけを解放する(pointerup を取りこぼしても「押している間」が出続けないように) */
export function releasePointerTest(state: PointerTestState): PointerTestState {
  return Object.keys(state.downs).length === 0 ? state : { ...state, downs: {} }
}

/** 表示中の記録(last)のポインターがまだ押されているか。ほかの指が押されているだけでは「押している間」にしない */
export const isPointerPressing = (state: PointerTestState) =>
  state.last !== null &&
  Object.keys(state.downs).some((k) => k.startsWith(`${state.last?.pointerId}:`))

/** ボタンの表示。マウスの左・右・中央・戻る・進む。タッチとペン先は button 0 なので種別で示す */
export function formatPointerButton(button: number, pointerType: string): string {
  if (button === 0) {
    if (pointerType === 'touch') return t('タッチ')
    if (pointerType === 'pen') return t('ペン先')
    return t('左')
  }
  if (button === 1) return t('中央')
  if (button === 2) return pointerType === 'pen' ? t('ペンの右ボタン') : t('右')
  if (button === 3) return t('戻る')
  if (button === 4) return t('進む')
  if (button === 5 && pointerType === 'pen') return t('ペンの消しゴム')
  if (button === -1) return t('ボタンなし')
  return t('そのほかのボタン {button}', { button })
}

export function formatPointerType(pointerType: string): string {
  if (pointerType === 'mouse') return t('マウス')
  if (pointerType === 'touch') return t('タッチ')
  if (pointerType === 'pen') return t('ペン')
  return pointerType === '' ? t('なし') : pointerType
}

export function formatPointerHold(record: PointerTestRecord, pressing: boolean): string {
  if (record.canceled) return t('取り消し')
  return formatHold(record.holdMs, pressing)
}
