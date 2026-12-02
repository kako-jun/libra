import type { BusyLevel } from '../appBusy'
import { describe, expect, it, vi } from 'vitest'
import {
  DEFER_CHECK_INTERVAL_MS,
  MAX_DEFER_MS,
  OVERLAY_DELAY_MS,
  OVERLAY_WATCH_INTERVAL_MS,
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_COOLDOWN_MS,
  canStartUpdateFlow,
  createUpdateFlow,
  isEditingElement,
  isUnsavedDraftElement,
  isUpdateCooldownActive,
  shouldContinueDeferring,
  showUpdateOverlay,
  watchServiceWorkerUpdate,
} from '../pwaUpdate'

describe('isUpdateCooldownActive', () => {
  it('未更新・期間経過後は false、期間内は true、未来時刻は false', () => {
    expect(isUpdateCooldownActive(null, 1000)).toBe(false)
    expect(isUpdateCooldownActive(1000, 1000 + UPDATE_COOLDOWN_MS - 1)).toBe(true)
    expect(isUpdateCooldownActive(1000, 1000 + UPDATE_COOLDOWN_MS)).toBe(false)
    expect(isUpdateCooldownActive(5000, 1000)).toBe(false) // 未来時刻は cooldown としない
  })
})

describe('isUnsavedDraftElement', () => {
  const mk = (html: string) => {
    const d = document.createElement('div')
    d.innerHTML = html
    return d.firstElementChild as Element
  }
  it('data-draft があり値が非空の text 入力・textarea だけ true', () => {
    expect(isUnsavedDraftElement(null)).toBe(false)
    const ta = mk('<textarea data-draft></textarea>') as HTMLTextAreaElement
    expect(isUnsavedDraftElement(ta)).toBe(false) // 値が空
    ta.value = 'x'
    expect(isUnsavedDraftElement(ta)).toBe(true)
    const input = mk('<input type="text" data-draft value="a">')
    expect(isUnsavedDraftElement(input)).toBe(true)
    expect(isUnsavedDraftElement(mk('<input type="text" data-draft>'))).toBe(false)
  })
  it('data-draft が無ければ値があっても false。text 入力でない要素も false', () => {
    const ta = mk('<textarea></textarea>') as HTMLTextAreaElement
    ta.value = 'x'
    expect(isUnsavedDraftElement(ta)).toBe(false)
    expect(isUnsavedDraftElement(mk('<input type="range" data-draft value="3">'))).toBe(false)
    expect(isUnsavedDraftElement(mk('<button data-draft></button>'))).toBe(false)
  })
  it('contentEditable は data-draft があっても value が無いので false', () => {
    const ce = mk('<div data-draft></div>') as HTMLElement
    Object.defineProperty(ce, 'isContentEditable', { value: true })
    expect(isUnsavedDraftElement(ce)).toBe(false)
  })
  it('フォーカスの有無は要素の判定に影響しない（フォーカス中かは呼び出し側が activeElement で渡す）', () => {
    const ta = mk('<textarea data-draft></textarea>') as HTMLTextAreaElement
    ta.value = 'x'
    document.body.appendChild(ta)
    expect(isUnsavedDraftElement(ta)).toBe(true)
    ta.focus()
    expect(isUnsavedDraftElement(document.activeElement)).toBe(true)
    ta.blur()
    expect(isUnsavedDraftElement(document.activeElement)).toBe(false) // body
    ta.remove()
  })
})

describe('isEditingElement / shouldContinueDeferring', () => {
  it('textarea・text 系 input・contentEditable は入力中、range/checkbox/button は違う', () => {
    const mk = (html: string) => {
      const d = document.createElement('div')
      d.innerHTML = html
      return d.firstElementChild as Element
    }
    expect(isEditingElement(null)).toBe(false)
    expect(isEditingElement(mk('<textarea></textarea>'))).toBe(true)
    expect(isEditingElement(mk('<input type="text">'))).toBe(true)
    expect(isEditingElement(mk('<input>'))).toBe(true)
    expect(isEditingElement(mk('<input type="range">'))).toBe(false)
    expect(isEditingElement(mk('<input type="checkbox">'))).toBe(false)
    expect(isEditingElement(mk('<button></button>'))).toBe(false)
    const ce = mk('<div></div>') as HTMLElement
    Object.defineProperty(ce, 'isContentEditable', { value: true })
    expect(isEditingElement(ce)).toBe(true)
  })

  it('入力中でも上限に達したら待たない', () => {
    const ta = document.createElement('textarea')
    const st = (el: Element | null, busy: BusyLevel = 'none', emergency = false) => ({ el, busy, emergency })
    expect(shouldContinueDeferring(st(ta), 0)).toBe(true)
    expect(shouldContinueDeferring(st(ta), MAX_DEFER_MS - 1)).toBe(true)
    expect(shouldContinueDeferring(st(ta), MAX_DEFER_MS)).toBe(false)
    expect(shouldContinueDeferring(st(null), 0)).toBe(false)
  })

  it('soft busy は上限で進む。hard busy・緊急は上限なしで待つ', () => {
    const st = (busy: BusyLevel, emergency: boolean) => ({ el: null, busy, emergency })
    expect(shouldContinueDeferring(st('soft', false), MAX_DEFER_MS - 1)).toBe(true)
    expect(shouldContinueDeferring(st('soft', false), MAX_DEFER_MS)).toBe(false)
    expect(shouldContinueDeferring(st('hard', false), MAX_DEFER_MS * 100)).toBe(true)
    expect(shouldContinueDeferring(st('none', true), MAX_DEFER_MS * 100)).toBe(true)
    expect(shouldContinueDeferring(st('none', false), 0)).toBe(false)
  })

  it('canStartUpdateFlow は進行中なら false', () => {
    expect(canStartUpdateFlow(false)).toBe(true)
    expect(canStartUpdateFlow(true)).toBe(false)
  })
})

function makeFlow(
  overrides: {
    active?: () => Element | null
    busy?: () => BusyLevel
    inputActive?: () => boolean
    emergency?: () => boolean
    last?: number | null
  } = {},
) {
  vi.useFakeTimers()
  let last: number | null = overrides.last ?? null
  const calls = { overlay: 0, hidden: 0, reload: 0, marks: [] as number[] }
  const flow = createUpdateFlow({
    getActiveElement: overrides.active ?? (() => null),
    isBusy: overrides.busy ?? (() => 'none'),
    isEmergency: overrides.emergency ?? (() => false),
    isInputActive: overrides.inputActive,
    now: () => Date.now(),
    readLastUpdatedAt: () => last,
    markUpdated: (at) => {
      last = at
      calls.marks.push(at)
    },
    showOverlay: () => void calls.overlay++,
    hideOverlay: () => void calls.hidden++,
    reload: () => void calls.reload++,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
  })
  return { flow, calls }
}

describe('createUpdateFlow', () => {
  it('入力中でなければ overlay を出し、猶予後に 1 回だけ reload する', () => {
    const { flow, calls } = makeFlow()
    expect(flow.trigger()).toBe(true)
    expect(calls.overlay).toBe(1)
    expect(calls.reload).toBe(0)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    vi.advanceTimersByTime(60_000)
    expect(calls.reload).toBe(1)
    vi.useRealTimers()
  })

  it('進行中の二重起動は無視する', () => {
    const { flow, calls } = makeFlow()
    expect(flow.trigger()).toBe(true)
    expect(flow.trigger()).toBe(false)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    expect(calls.overlay).toBe(1)
    vi.useRealTimers()
  })

  it('cooldown 中は開始しない（reload ループ防止）', () => {
    vi.useFakeTimers()
    vi.setSystemTime(100_000)
    const { flow, calls } = makeFlow({ last: Date.now() - 1000 })
    expect(flow.trigger()).toBe(false)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS * 2)
    expect(calls.overlay).toBe(0)
    expect(calls.reload).toBe(0)
    vi.useRealTimers()
  })

  it('入力中は overlay も reload も出さず、入力が終わってから進む', () => {
    let el: Element | null = document.createElement('textarea')
    const { flow, calls } = makeFlow({ active: () => el })
    flow.trigger()
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS * 3)
    expect(calls.overlay).toBe(0)
    expect(calls.reload).toBe(0)
    el = null
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS)
    expect(calls.overlay).toBe(1)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    vi.useRealTimers()
  })

  it('入力中が続いても上限で強制的に進む', () => {
    const { flow, calls } = makeFlow({ active: () => document.createElement('input') })
    flow.trigger()
    vi.advanceTimersByTime(MAX_DEFER_MS + DEFER_CHECK_INTERVAL_MS)
    expect(calls.overlay).toBe(1)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    vi.useRealTimers()
  })

  it('cooldown は reload の直前に記録する（検知時・defer 中は記録しない）', () => {
    const { flow, calls } = makeFlow({ active: () => document.createElement('textarea') })
    flow.trigger()
    expect(calls.marks).toHaveLength(0)
    vi.advanceTimersByTime(MAX_DEFER_MS + DEFER_CHECK_INTERVAL_MS + OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    expect(calls.marks).toHaveLength(1)
    vi.useRealTimers()
  })

  it('cooldown 中の更新は捨てず、明けたら 1 回だけ再試行して reload する', () => {
    vi.useFakeTimers()
    vi.setSystemTime(100_000)
    const { flow, calls } = makeFlow({ last: Date.now() - 1000 })
    expect(flow.trigger()).toBe(false)
    expect(flow.trigger()).toBe(false)
    vi.advanceTimersByTime(UPDATE_COOLDOWN_MS)
    expect(calls.overlay).toBe(1)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    vi.useRealTimers()
  })

  it('アプリ状態が busy の間は overlay も reload も出さず、空いてから進む', () => {
    let busy: BusyLevel = 'soft'
    const { flow, calls } = makeFlow({ busy: () => busy })
    flow.trigger()
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS * 5)
    expect(calls.overlay).toBe(0)
    expect(calls.reload).toBe(0)
    busy = 'none'
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS)
    expect(calls.overlay).toBe(1)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    vi.useRealTimers()
  })

  it('soft busy が続いても上限で進む', () => {
    const { flow, calls } = makeFlow({ busy: () => 'soft' })
    flow.trigger()
    vi.advanceTimersByTime(MAX_DEFER_MS + DEFER_CHECK_INTERVAL_MS + OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    vi.useRealTimers()
  })

  it('緊急中は上限なしで待ち、overlay も reload も出さない。解除後に進む', () => {
    let emergency = true
    const { flow, calls } = makeFlow({ emergency: () => emergency })
    flow.trigger()
    vi.advanceTimersByTime(MAX_DEFER_MS * 10)
    expect(calls.overlay).toBe(0)
    expect(calls.reload).toBe(0)
    emergency = false
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS)
    expect(calls.overlay).toBe(1)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    vi.useRealTimers()
  })

  it('hard busy（未送信テキスト等）は上限なしで待ち、解除後に進む', () => {
    let busy: BusyLevel = 'hard'
    const { flow, calls } = makeFlow({ busy: () => busy })
    flow.trigger()
    vi.advanceTimersByTime(MAX_DEFER_MS * 10)
    expect(calls.overlay).toBe(0)
    expect(calls.reload).toBe(0)
    busy = 'none'
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS)
    expect(calls.overlay).toBe(1)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    vi.useRealTimers()
  })

  it('緊急が長引いたあとの解除直後でも soft busy が再び効く（待ち時間を数えない）', () => {
    let emergency = true
    let busy: BusyLevel = 'soft'
    const { flow, calls } = makeFlow({ emergency: () => emergency, busy: () => busy })
    flow.trigger()
    vi.advanceTimersByTime(MAX_DEFER_MS * 5)
    emergency = false
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS * 3)
    expect(calls.overlay).toBe(0) // 解除直後は soft busy で再び待つ
    expect(calls.reload).toBe(0)
    busy = 'none'
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS)
    expect(calls.overlay).toBe(1)
    vi.useRealTimers()
  })

  it('overlay 表示中に緊急が成立したら overlay を外して待機に戻り、解除後に再度進む', () => {
    let emergency = false
    const { flow, calls } = makeFlow({ emergency: () => emergency })
    flow.trigger()
    expect(calls.overlay).toBe(1)
    emergency = true
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(calls.hidden).toBe(1)
    expect(calls.reload).toBe(0)
    vi.advanceTimersByTime(MAX_DEFER_MS * 5)
    expect(calls.reload).toBe(0)
    emergency = false
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS)
    expect(calls.overlay).toBe(2)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    vi.useRealTimers()
  })

  it('overlay 表示中に hard busy になったら外して待機に戻る。activate は 1 回だけ', () => {
    let busy: BusyLevel = 'none'
    const { flow, calls } = makeFlow({ busy: () => busy })
    const activate = vi.fn()
    flow.trigger(activate)
    busy = 'hard'
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(calls.hidden).toBe(1)
    expect(calls.reload).toBe(0)
    busy = 'none'
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS + OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    expect(activate).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('overlay 表示中に緊急が成立したら、最終タイマーを待たず監視間隔内に overlay を外す', () => {
    let emergency = false
    const { flow, calls } = makeFlow({ emergency: () => emergency })
    const activate = vi.fn()
    flow.trigger(activate)
    expect(calls.overlay).toBe(1)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS / 2)
    emergency = true
    vi.advanceTimersByTime(OVERLAY_WATCH_INTERVAL_MS)
    expect(calls.hidden).toBe(1) // 1.5 秒を待たずに外れている
    expect(calls.reload).toBe(0)
    vi.advanceTimersByTime(MAX_DEFER_MS * 5)
    expect(calls.reload).toBe(0)
    emergency = false
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS)
    expect(calls.overlay).toBe(2)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    expect(activate).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('overlay 表示中に hard になっても監視間隔内に外す', () => {
    let busy: BusyLevel = 'none'
    const { flow, calls } = makeFlow({ busy: () => busy })
    flow.trigger()
    busy = 'hard'
    vi.advanceTimersByTime(OVERLAY_WATCH_INTERVAL_MS)
    expect(calls.hidden).toBe(1)
    vi.useRealTimers()
  })

  it('最終確認で soft（上限未満）なら overlay を外して待機に戻り、空いたら進む', () => {
    let busy: BusyLevel = 'none'
    const { flow, calls } = makeFlow({ busy: () => busy })
    const activate = vi.fn()
    flow.trigger(activate)
    busy = 'soft'
    vi.advanceTimersByTime(OVERLAY_WATCH_INTERVAL_MS * 3) // soft は途中では外さない
    expect(calls.hidden).toBe(0)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(calls.hidden).toBe(1)
    expect(calls.reload).toBe(0)
    busy = 'none'
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS + OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    expect(activate).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('直近入力が続く間は soft の経過を進めず、止まってから上限まで数える', () => {
    let inputActive = true
    const { flow, calls } = makeFlow({ busy: () => 'soft', inputActive: () => inputActive })
    flow.trigger()
    vi.advanceTimersByTime(MAX_DEFER_MS * 3)
    expect(calls.overlay).toBe(0) // 入力が続く間は上限を過ぎても進まない
    inputActive = false
    vi.advanceTimersByTime(MAX_DEFER_MS - DEFER_CHECK_INTERVAL_MS)
    expect(calls.overlay).toBe(0)
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS * 2)
    expect(calls.overlay).toBe(1)
    vi.useRealTimers()
  })

  it('未確定 draft を持つフォーカス中の text 入力は hard 相当で上限なしに待つ', () => {
    const ta = document.createElement('textarea')
    ta.setAttribute('data-draft', '')
    ta.value = '{"a":1}'
    const { flow, calls } = makeFlow({ active: () => ta })
    flow.trigger()
    vi.advanceTimersByTime(MAX_DEFER_MS * 5)
    expect(calls.overlay).toBe(0)
    ta.value = ''
    vi.advanceTimersByTime(MAX_DEFER_MS + DEFER_CHECK_INTERVAL_MS) // 空なら通常の text 入力（上限あり）
    expect(calls.overlay).toBe(1)
    vi.useRealTimers()
  })

  it('最終確認の直前に本人が入力を始めたら、overlay を外して待機に戻り reload しない', () => {
    let inputActive = false
    const { flow, calls } = makeFlow({ inputActive: () => inputActive })
    flow.trigger()
    expect(calls.overlay).toBe(1)
    vi.advanceTimersByTime(OVERLAY_DELAY_MS - OVERLAY_WATCH_INTERVAL_MS * 2)
    inputActive = true
    vi.advanceTimersByTime(OVERLAY_WATCH_INTERVAL_MS * 2)
    expect(calls.reload).toBe(0)
    expect(calls.hidden).toBe(1)
    inputActive = false
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS + OVERLAY_DELAY_MS)
    expect(calls.reload).toBe(1)
    vi.useRealTimers()
  })

  it('dispose 後は reload しない（待機中・猶予中とも）', () => {
    const a = makeFlow({ active: () => document.createElement('textarea') })
    a.flow.trigger()
    a.flow.dispose()
    vi.advanceTimersByTime(MAX_DEFER_MS * 2)
    expect(a.calls.overlay).toBe(0)
    expect(a.calls.reload).toBe(0)
    vi.useRealTimers()

    const b = makeFlow()
    b.flow.trigger()
    b.flow.dispose()
    vi.advanceTimersByTime(OVERLAY_DELAY_MS)
    expect(b.calls.reload).toBe(0)
    expect(a.flow.trigger()).toBe(false)
    vi.useRealTimers()
  })

  it('activate は overlay 表示時（入力が終わってから）に呼ぶ', () => {
    let el: Element | null = document.createElement('textarea')
    const { flow } = makeFlow({ active: () => el })
    const activate = vi.fn()
    flow.trigger(activate)
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS)
    expect(activate).not.toHaveBeenCalled()
    el = null
    vi.advanceTimersByTime(DEFER_CHECK_INTERVAL_MS)
    expect(activate).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})

describe('showUpdateOverlay', () => {
  it('日本語の文言を 1 つだけ表示する', () => {
    showUpdateOverlay()
    showUpdateOverlay()
    const els = document.querySelectorAll('#pwa-update-overlay')
    expect(els).toHaveLength(1)
    expect(els[0].textContent).toBe('新しいバージョンがあります。再起動します...')
    // 色・寸法は直書きせず globals.css のクラスに乗せる
    expect(els[0].className).toBe('pwa-update-overlay')
    expect((els[0] as HTMLElement).getAttribute('style')).toBeNull()
    els[0].remove()
  })
})

describe('watchServiceWorkerUpdate', () => {
  function setup(
    hasController: boolean,
    waiting: ServiceWorker | null = null,
    hadControllerAtStart?: boolean,
  ) {
    const container = new EventTarget() as EventTarget & { controller: unknown }
    container.controller = hasController ? {} : null
    const registration = Object.assign(new EventTarget(), {
      waiting,
      installing: null,
      update: vi.fn().mockResolvedValue(undefined),
    })
    const flow = { trigger: vi.fn(), dispose: vi.fn() }
    const stop = watchServiceWorkerUpdate(
      registration as unknown as ServiceWorkerRegistration,
      flow,
      container as unknown as ServiceWorkerContainer,
      hadControllerAtStart ?? hasController,
    )
    return { container, registration, flow, stop }
  }

  it('起動時に update() を呼ぶ（失敗しても例外にしない）', async () => {
    const { registration } = setup(true)
    expect(registration.update).toHaveBeenCalledTimes(1)
    registration.update.mockRejectedValue(new Error('offline'))
  })

  it('元から controller があれば controllerchange で更新フローを起動する', () => {
    const { container, flow } = setup(true)
    container.dispatchEvent(new Event('controllerchange'))
    expect(flow.trigger).toHaveBeenCalledTimes(1)
  })

  it('初回 install（controller なし）の controllerchange では reload しない。その後の更新は拾う', () => {
    const { container, flow } = setup(false)
    container.dispatchEvent(new Event('controllerchange'))
    expect(flow.trigger).not.toHaveBeenCalled()
    container.dispatchEvent(new Event('controllerchange'))
    expect(flow.trigger).toHaveBeenCalledTimes(1)
  })

  it('既に waiting な SW があれば起動し、activate で SKIP_WAITING を送る', () => {
    const worker = { postMessage: vi.fn() }
    const { flow } = setup(true, worker as unknown as ServiceWorker)
    expect(flow.trigger).toHaveBeenCalledTimes(1)
    flow.trigger.mock.calls[0][0]()
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })

  it('controller が無いときの waiting は無視する', () => {
    const { flow } = setup(false, { postMessage: vi.fn() } as unknown as ServiceWorker)
    expect(flow.trigger).not.toHaveBeenCalled()
  })

  it('register() 前に読んだ controller の有無を使う（登録後に controller があっても、初回なら reload しない）', () => {
    const { container, flow } = setup(true, null, false)
    container.dispatchEvent(new Event('controllerchange'))
    expect(flow.trigger).not.toHaveBeenCalled()
  })

  it('1 時間ごと・visible 復帰時に update() を呼ぶ。hidden では呼ばない。解除で止まる', () => {
    vi.useFakeTimers()
    const { registration, stop } = setup(true)
    expect(registration.update).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS)
    expect(registration.update).toHaveBeenCalledTimes(2)
    const vis = vi.spyOn(document, 'visibilityState', 'get')
    vis.mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(registration.update).toHaveBeenCalledTimes(2)
    vis.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(registration.update).toHaveBeenCalledTimes(3)
    stop()
    vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS * 2)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(registration.update).toHaveBeenCalledTimes(3)
    vi.useRealTimers()
  })

  it('解除後は controllerchange に反応しない', () => {
    const { container, flow, stop } = setup(true)
    stop()
    container.dispatchEvent(new Event('controllerchange'))
    expect(flow.trigger).not.toHaveBeenCalled()
  })
})

describe('.pwa-update-overlay の CSS', () => {
  it('本人のタップを飲まない（pointer-events: none）', async () => {
    // @ts-expect-error node:fs の型定義は無い（実行時には存在する）
    const fs = (await import('node:fs')) as { readFileSync: (path: string, enc: string) => string }
    const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
    const css = fs.readFileSync(`${cwd}/src/styles/globals.css`, 'utf8')
    const rule = css.match(/\.pwa-update-overlay\s*\{[^}]*\}/)?.[0] ?? ''
    expect(rule).toMatch(/pointer-events:\s*none/)
  })
})
