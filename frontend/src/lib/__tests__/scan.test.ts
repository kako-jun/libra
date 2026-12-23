import { describe, expect, it } from 'vitest'
import { press, resync, startScan, tick, type ScanConfig } from '../scan'

const config: ScanConfig = { intervalMs: 1000, headHoldMs: 2000, debounceMs: 500 }

describe('startScan', () => {
  it('nextAdvanceAt は now + headHoldMs になる', () => {
    const state = startScan(1000, config)
    expect(state).toEqual({ index: 0, nextAdvanceAt: 3000, lastPressAt: null })
  })

  it('headHoldMs=0 のとき nextAdvanceAt は now と同じになる', () => {
    const state = startScan(1000, { ...config, headHoldMs: 0 })
    expect(state.nextAdvanceAt).toBe(1000)
  })

  it('headHoldMs が負値のときは 0 に丸められる', () => {
    const state = startScan(1000, { ...config, headHoldMs: -500 })
    expect(state.nextAdvanceAt).toBe(1000)
  })

  it('M1: 引数を省略すると lastPressAt は null になる(初回起動時)', () => {
    const state = startScan(1000, config)
    expect(state.lastPressAt).toBeNull()
  })

  it('M1: 3引数目に前の画面での lastPressAt を渡すと引き継がれる(連打無視が画面遷移でリセットされない)', () => {
    const state = startScan(1000, config, 700)
    expect(state.lastPressAt).toBe(700)
  })

  it('M1: 引き継いだ lastPressAt は連打無視の判定にそのまま使われる', () => {
    const state = startScan(1000, config, 700)
    // 直前の押下(700ms)から300ms(debounceMs=500未満)しか経っていないので無視される
    const result = press(state, 3, 1000, config)
    expect(result.activatedIndex).toBeNull()
  })
})

describe('tick', () => {
  it('now = nextAdvanceAt-1 のときカーソルは進まない', () => {
    const state = { index: 0, nextAdvanceAt: 1000, lastPressAt: null }
    const next = tick(state, 3, 999, config)
    expect(next).toBe(state)
  })

  it('now = nextAdvanceAt のときカーソルが1つ進む', () => {
    const state = { index: 0, nextAdvanceAt: 1000, lastPressAt: null }
    const next = tick(state, 3, 1000, config)
    expect(next.index).toBe(1)
  })

  it('now = nextAdvanceAt+1 のときもカーソルが1つ進む', () => {
    const state = { index: 0, nextAdvanceAt: 1000, lastPressAt: null }
    const next = tick(state, 3, 1001, config)
    expect(next.index).toBe(1)
  })

  it('末尾の項目から進むと先頭(0)にラップする', () => {
    const state = { index: 2, nextAdvanceAt: 1000, lastPressAt: null }
    const next = tick(state, 3, 1000, config)
    expect(next.index).toBe(0)
  })

  it('itemCount<=0 のときは状態を変えない', () => {
    const state = { index: 0, nextAdvanceAt: 1000, lastPressAt: null }
    const next = tick(state, 0, 1000, config)
    expect(next).toBe(state)
  })

  it('intervalMs が 0 でも次の進行間隔は最低 1ms になる', () => {
    const state = { index: 0, nextAdvanceAt: 1000, lastPressAt: null }
    const next = tick(state, 3, 1000, { ...config, intervalMs: 0 })
    expect(next.nextAdvanceAt).toBe(1001)
  })

  it('isStop が false の項目(空きマス)は飛ばし、次に止まれる項目へ進む(飛ばした項目に時間は使わない)', () => {
    const stops = [true, true, false, false, true]
    const isStop = (i: number) => stops[i]
    const state = { index: 1, nextAdvanceAt: 1000, lastPressAt: null }
    const next = tick(state, 5, 1000, config, isStop)
    expect(next.index).toBe(4)
    expect(next.nextAdvanceAt).toBe(2000)
    // 末尾が空きマスなら、先頭へラップする
    const tail = tick(
      { index: 0, nextAdvanceAt: 0, lastPressAt: null },
      3,
      0,
      config,
      (i) => i !== 1 && i !== 2,
    )
    expect(tail.index).toBe(0)
    expect(
      tick({ index: 1, nextAdvanceAt: 0, lastPressAt: null }, 3, 0, config, (i) => i !== 2).index,
    ).toBe(0)
  })

  it('isStop を渡さなければ、どの項目にも止まる(今までと同じ)', () => {
    const state = { index: 1, nextAdvanceAt: 1000, lastPressAt: null }
    expect(tick(state, 3, 1000, config).index).toBe(2)
  })

  it('intervalMs が負値でも次の進行間隔は最低 1ms になる', () => {
    const state = { index: 0, nextAdvanceAt: 1000, lastPressAt: null }
    const next = tick(state, 3, 1000, { ...config, intervalMs: -100 })
    expect(next.nextAdvanceAt).toBe(1001)
  })
})

describe('press', () => {
  it('連打無視の境界: debounceMs-1 経過では無視される', () => {
    const state = { index: 1, nextAdvanceAt: 5000, lastPressAt: 1000 }
    const result = press(state, 3, 1000 + config.debounceMs - 1, config)
    expect(result.activatedIndex).toBeNull()
  })

  it('連打無視の境界: debounceMs ちょうど経過では実行される', () => {
    const state = { index: 1, nextAdvanceAt: 5000, lastPressAt: 1000 }
    const result = press(state, 3, 1000 + config.debounceMs, config)
    expect(result.activatedIndex).toBe(1)
  })

  it('連打無視の境界: debounceMs+1 経過でも実行される', () => {
    const state = { index: 1, nextAdvanceAt: 5000, lastPressAt: 1000 }
    const result = press(state, 3, 1000 + config.debounceMs + 1, config)
    expect(result.activatedIndex).toBe(1)
  })

  it('lastPressAt が null なら（初回押下）常に実行される', () => {
    const state = { index: 2, nextAdvanceAt: 5000, lastPressAt: null }
    const result = press(state, 3, 1000, config)
    expect(result.activatedIndex).toBe(2)
  })

  it('debounceMs=0 のときは直前と同時刻でも実行される', () => {
    const state = { index: 0, nextAdvanceAt: 5000, lastPressAt: 1000 }
    const result = press(state, 3, 1000, { ...config, debounceMs: 0 })
    expect(result.activatedIndex).toBe(0)
  })

  it('itemCount<=0 のときは activatedIndex が null になる', () => {
    const state = { index: 0, nextAdvanceAt: 5000, lastPressAt: null }
    const result = press(state, 0, 1000, config)
    expect(result.activatedIndex).toBeNull()
  })

  it('連打無視で無視されたとき lastPressAt は更新されない', () => {
    const state = { index: 0, nextAdvanceAt: 5000, lastPressAt: 1000 }
    const result = press(state, 3, 1100, config)
    expect(result.state.lastPressAt).toBe(1000)
  })

  it('Issue #6: targetIndex を渡すとカーソルでなくその項目を実行対象にする', () => {
    const state = { index: 2, nextAdvanceAt: 0, lastPressAt: null }
    expect(press(state, 3, 1000, config, 1).activatedIndex).toBe(1)
  })

  it('Issue #6: targetIndex が範囲外なら何も実行しない(別項目・緊急へずらさない)', () => {
    const state = { index: 0, nextAdvanceAt: 0, lastPressAt: null }
    const result = press(state, 3, 1000, config, 5)
    expect(result.activatedIndex).toBeNull()
    expect(result.state).toBe(state)
  })
})

describe('resync', () => {
  it('index が itemCount 以上なら itemCount-1 に補正される', () => {
    const state = { index: 5, nextAdvanceAt: 1000, lastPressAt: null }
    const next = resync(state, 3)
    expect(next.index).toBe(2)
  })

  it('index が範囲内なら状態は変わらない', () => {
    const state = { index: 1, nextAdvanceAt: 1000, lastPressAt: null }
    const next = resync(state, 3)
    expect(next).toBe(state)
  })

  it('itemCount=0 のとき index は 0 に補正される', () => {
    const state = { index: 4, nextAdvanceAt: 1000, lastPressAt: null }
    const next = resync(state, 0)
    expect(next.index).toBe(0)
  })

  it('末尾へ寄せた先が止まれない項目(空きマス)なら、前へ戻っていちばん近い止まれる項目に置く', () => {
    const state = { index: 6, nextAdvanceAt: 1000, lastPressAt: null }
    // 0,1,2 は止まれる、3,4 は空きマス
    const next = resync(state, 5, (i) => i <= 2)
    expect(next.index).toBe(2)
    expect(next.nextAdvanceAt).toBe(1000)
  })

  it('末尾へ寄せた先が止まれる項目なら、末尾のまま', () => {
    const state = { index: 6, nextAdvanceAt: 1000, lastPressAt: null }
    expect(resync(state, 5, (i) => i !== 2).index).toBe(4)
  })

  it('範囲内なら、今の項目が空きマスでも動かさない(進めるのは tick)', () => {
    const state = { index: 3, nextAdvanceAt: 1000, lastPressAt: null }
    expect(resync(state, 5, (i) => i <= 2)).toBe(state)
  })

  it('止まれる項目が 1 つも無ければ、末尾のまま', () => {
    const state = { index: 6, nextAdvanceAt: 1000, lastPressAt: null }
    expect(resync(state, 5, () => false).index).toBe(4)
  })
})
