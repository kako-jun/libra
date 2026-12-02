// 入力テスト(介助者用メニュー)の記録と整形。副作用なし(時刻は引数で受け取る)。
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
  if (key === '') return '(なし)'
  if (key === ' ') return 'Space'
  return key
}

export function formatHold(holdMs: number | null, pressing: boolean): string {
  if (holdMs !== null) return `${holdMs} ms`
  return pressing ? '押している間' : '不明'
}
