// Issue #139: 無操作で起きる自動操作を右下の円で示す。円の値と、実際に動きが起きる時刻が一致することを
// 偽の時計で確かめる(円は 100ms ごとに描き直すので、時刻の許容はその 1 回ぶん)。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import { MORSE_IDLE_EXIT_MS } from '../lib/morse'
import {
  closeCaregiverMenu,
  isHome,
  menuOpen,
  openCaregiverMenu,
  pressSwitch,
  scanningLabel,
  selectCaregiverTab,
  setSettings,
  setupApp,
  tap,
  teardownApp,
  tileLabels,
} from './appTestKit'

const REFRESH_MS = 100

const selfRing = (c: HTMLElement) => c.querySelector('.app-shell > .idle-ring-slot')
const menuRing = (c: HTMLElement) => c.querySelector('.caregiver-panel > .idle-ring-slot')
const progressOf = (slot: Element | null): number => {
  expect(slot, '円').not.toBeNull()
  return Number(slot?.querySelector('.idle-ring')?.getAttribute('data-progress'))
}

/** ホームへ戻る直前まで時間を進め、最後に見えた円の値と、戻るまでにかかった時間を返す */
function runUntilHome(c: HTMLElement, stepMs = 10) {
  let elapsed = 0
  let last = progressOf(selfRing(c))
  const seen: number[] = [last]
  while (!isHome(c)) {
    last = progressOf(selfRing(c))
    seen.push(last)
    vi.advanceTimersByTime(stepMs)
    elapsed += stepMs
    expect(elapsed).toBeLessThan(600_000)
  }
  return { elapsed, last, seen }
}

beforeEach(setupApp)
afterEach(() => {
  teardownApp()
  vi.unstubAllGlobals()
})

describe('Issue #139: 本人画面の円(下位画面の無入力 3 周)', () => {
  it('ホームには円が無く、下位画面にだけ出る', () => {
    const { container } = render(() => <App />)
    expect(container.querySelector('.idle-ring-slot')).toBeNull()
    expect(container.querySelector('.app-shell')?.classList.contains('has-idle-ring')).toBe(false)
    tap(container, '不快')
    expect(selfRing(container)).not.toBeNull()
    expect(container.querySelector('.app-shell')?.classList.contains('has-idle-ring')).toBe(true)
    tap(container, '戻る')
    expect(container.querySelector('.idle-ring-slot')).toBeNull()
  })

  it('円は支援技術に出さず、ボタンでもない。読み上げる要素や文字を足さない', () => {
    const { container } = render(() => <App />)
    tap(container, '不快')
    const slot = selfRing(container) as HTMLElement
    expect(slot.getAttribute('aria-hidden')).toBe('true')
    expect(slot.textContent).toBe('')
    expect(slot.querySelector('[role], [aria-live], button, [tabindex]')).toBeNull()
  })

  it('戻る瞬間にちょうど満ちる。それまで減らず、戻るまでの時間は「先頭待機＋残りの項目×間隔」', () => {
    const { container } = render(() => <App />)
    tap(container, '不快')
    const items = tileLabels(container).length
    vi.advanceTimersByTime(REFRESH_MS - 10)
    const { elapsed, last, seen } = runUntilHome(container)
    // 既定: 先頭待機 2000ms、間隔 1500ms。項目数×3 回目に進む時刻で戻る
    const total = 2000 + (items * 3 - 1) * 1500
    expect(elapsed + REFRESH_MS - 10).toBeGreaterThanOrEqual(total)
    expect(elapsed + REFRESH_MS - 10).toBeLessThanOrEqual(total + 100)
    for (let i = 1; i < seen.length; i += 1) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1])
    // どの時点でも経過時間に比例する(差は描き直し 1 回ぶんと、表示の丸め以内)
    seen.forEach((value, i) => {
      const at = (REFRESH_MS - 10 + i * 10) / total
      expect(Math.abs(value - Math.min(1, at))).toBeLessThanOrEqual(REFRESH_MS / total + 0.001)
    })
    // 直前の値は、描き直し 1 回ぶん以内
    expect(last).toBeGreaterThanOrEqual(1 - REFRESH_MS / total - 0.001)
    expect(selfRing(container)).toBeNull()
  })

  it('途中の入力で 0 に戻り、そこから 3 周ぶんで戻る', () => {
    const { container } = render(() => <App />)
    tap(container, '不快')
    vi.advanceTimersByTime(8000)
    const before = progressOf(selfRing(container))
    expect(before).toBeGreaterThan(0.1)
    // 画面を変えないキー入力(くり返し)
    fireEvent.keyDown(window, { key: 'Shift', code: 'ShiftLeft', repeat: true })
    fireEvent.keyUp(window, { key: 'Shift', code: 'ShiftLeft' })
    vi.advanceTimersByTime(REFRESH_MS)
    expect(isHome(container)).toBe(false)
    expect(progressOf(selfRing(container))).toBeLessThan(0.03)
    const items = tileLabels(container).length
    const { elapsed } = runUntilHome(container)
    expect(elapsed + REFRESH_MS).toBeGreaterThan((items * 3 - 1) * 1500)
    expect(elapsed + REFRESH_MS).toBeLessThanOrEqual(items * 3 * 1500 + 100)
  })

  it('押している間は進まない(0 のまま)。離してから進み始める', () => {
    setSettings({ activateOn: 'release', minHoldMs: 100 })
    const { container } = render(() => <App />)
    // 離して決定なので、下限より長く押してから離して下位画面を開く
    const discomfort = Array.from(container.querySelectorAll('.tile')).find(
      (el) => el.getAttribute('aria-label') === '不快',
    ) as Element
    fireEvent.pointerDown(discomfort, { pointerId: 1, pointerType: 'touch' })
    vi.advanceTimersByTime(200)
    fireEvent.pointerUp(discomfort, { pointerId: 1, pointerType: 'touch' })
    expect(isHome(container)).toBe(false)
    vi.advanceTimersByTime(8000)
    expect(progressOf(selfRing(container))).toBeGreaterThan(0.1)
    // 取り消される押下(決定しない)で確かめる
    fireEvent.keyDown(window, { key: ' ' })
    for (let t = 0; t < 120_000; t += 5000) {
      vi.advanceTimersByTime(5000)
      expect(progressOf(selfRing(container))).toBe(0)
      expect(isHome(container)).toBe(false)
    }
    fireEvent.blur(window)
    vi.advanceTimersByTime(3000)
    expect(progressOf(selfRing(container))).toBeGreaterThan(0)
  })

  it('円の場所の押下は、ボタン以外の押下として黄色のパネルを選ぶ', () => {
    const { container } = render(() => <App />)
    tap(container, '不快')
    vi.advanceTimersByTime(600)
    expect(scanningLabel(container)).toBe('戻る')
    const circle = selfRing(container)?.querySelector('circle') as Element
    fireEvent.pointerDown(circle, { pointerId: 7, pointerType: 'touch', button: 0 })
    fireEvent.pointerUp(circle, { pointerId: 7, pointerType: 'touch' })
    expect(isHome(container)).toBe(true)
  })

  it('緊急中の案内の帯と並んでも、帯は盤面の直後のまま', () => {
    const { container } = render(() => <App />)
    tap(container, '緊急')
    const notes = container.querySelector('.screen-notes') as HTMLElement
    expect(notes.previousElementSibling?.classList.contains('grid-board')).toBe(true)
    expect(notes.nextElementSibling).toBe(selfRing(container))
  })

  it('盤面の右下が空きマスの画面は空きマスの中に置き、空きが無い画面と案内の帯がある画面は置かない', () => {
    const { container } = render(() => <App />)
    const inEmptyCell = () => selfRing(container)?.classList.contains('in-empty-cell')
    tap(container, '不快')
    expect(container.querySelector('.tile-empty')).toBeNull()
    expect(inEmptyCell()).toBe(false)
    tap(container, '戻る')
    tap(container, 'その他')
    tap(container, '文字盤')
    expect(container.querySelector('.tile-empty')).not.toBeNull()
    expect(inEmptyCell()).toBe(true)
    // 緊急中は案内の帯が出る。空きマスがある文字盤でも、円は空きマスに置かない
    tap(container, '戻る')
    tap(container, '緊急')
    tap(container, '戻る')
    tap(container, 'その他')
    tap(container, '文字盤')
    expect(container.querySelector('.screen-notes')).not.toBeNull()
    expect(container.querySelector('.tile-empty')).not.toBeNull()
    expect(inEmptyCell()).toBe(false)
  })

  it('画面が見えない間は描き直さず、見えると時刻どおりの値に追いつく', () => {
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    vi.advanceTimersByTime(6000)
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    vi.advanceTimersByTime(24_000)
    expect(progressOf(menuRing(container))).toBeCloseTo(0.1, 2)
    hidden.mockReturnValue(false)
    vi.advanceTimersByTime(REFRESH_MS)
    expect(progressOf(menuRing(container))).toBeCloseTo(0.5, 2)
  })

  it('動きを減らす設定の問い合わせは円ごとに一度だけ作る', () => {
    const matchMedia = vi.fn((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    vi.stubGlobal('matchMedia', matchMedia)
    const { container } = render(() => <App />)
    tap(container, '不快')
    vi.advanceTimersByTime(5000)
    const calls = matchMedia.mock.calls.filter(([q]) => q.includes('prefers-reduced-motion'))
    expect(calls).toHaveLength(1)
  })

  it('動きを減らす設定では、8 段階で進む', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const { container } = render(() => <App />)
    tap(container, '不快')
    const { seen } = runUntilHome(container, 100)
    const values = new Set(seen)
    expect(values.size).toBeGreaterThan(4)
    expect(values.size).toBeLessThanOrEqual(8)
    for (const value of values) expect(Number.isInteger(value * 8)).toBe(true)
  })
})

describe('Issue #139: モールス入力の無操作での復帰', () => {
  const openMorse = () => {
    setSettings({ morseEnabled: true })
    const rendered = render(() => <App />)
    tap(rendered.container, 'その他')
    tap(rendered.container, '文字盤')
    tap(rendered.container, 'モールス')
    expect(rendered.container.querySelector('.morse-panel')).not.toBeNull()
    return rendered
  }

  it('30 秒で満ちる時刻に、スキャンへ戻る', () => {
    const { container } = openMorse()
    // モールスの時計は画面に入った時点から
    vi.advanceTimersByTime(MORSE_IDLE_EXIT_MS / 2)
    expect(progressOf(selfRing(container))).toBeCloseTo(0.5, 1)
    vi.advanceTimersByTime(MORSE_IDLE_EXIT_MS / 2 - 200)
    expect(isHome(container)).toBe(false)
    expect(progressOf(selfRing(container))).toBeGreaterThan(0.98)
    vi.advanceTimersByTime(200)
    expect(isHome(container)).toBe(true)
    expect(selfRing(container)).toBeNull()
  })

  it('押している間は 0。離して符号が入ると、その時刻から数え直す', () => {
    const { container } = openMorse()
    vi.advanceTimersByTime(10_000)
    fireEvent.keyDown(window, { key: ' ' })
    vi.advanceTimersByTime(1000)
    expect(progressOf(selfRing(container))).toBe(0)
    fireEvent.keyUp(window, { key: ' ' })
    vi.advanceTimersByTime(3000)
    expect(progressOf(selfRing(container))).toBeCloseTo(0.1, 2)
  })

  it('短すぎて符号にならない押下は数え直さないので、円も元の起点のまま', () => {
    setSettings({ morseEnabled: true, minHoldMs: 500 })
    const { container } = render(() => <App />)
    fireEvent.click(
      Array.from(container.querySelectorAll('.tile')).find(
        (el) => el.getAttribute('aria-label') === 'その他',
      ) as Element,
    )
    vi.advanceTimersByTime(1000)
    fireEvent.click(
      Array.from(container.querySelectorAll('.tile')).find(
        (el) => el.getAttribute('aria-label') === '文字盤',
      ) as Element,
    )
    vi.advanceTimersByTime(1000)
    fireEvent.click(
      Array.from(container.querySelectorAll('.tile')).find(
        (el) => el.getAttribute('aria-label') === 'モールス',
      ) as Element,
    )
    vi.advanceTimersByTime(15_000)
    pressSwitch()
    vi.advanceTimersByTime(REFRESH_MS)
    expect(progressOf(selfRing(container))).toBeCloseTo(0.5, 1)
  })
})

describe('Issue #139: 介助者メニューの円(60 秒で閉じる)', () => {
  it('開いてから満ちていき、満ちる時刻に閉じる', () => {
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    expect(progressOf(menuRing(container))).toBe(0)
    vi.advanceTimersByTime(30_000)
    expect(progressOf(menuRing(container))).toBeCloseTo(0.5, 2)
    vi.advanceTimersByTime(29_900)
    expect(menuOpen(container)).toBe(true)
    expect(progressOf(menuRing(container))).toBeCloseTo(0.998, 2)
    vi.advanceTimersByTime(100)
    expect(menuOpen(container)).toBe(false)
    expect(container.querySelector('.idle-ring-slot')).toBeNull()
  })

  it.each(['.caregiver-tabpanel', '.caregiver-panel > .idle-ring-slot'])(
    'パネル内(%s)のタップで 0 に戻り、そこから 60 秒で閉じる',
    (selector) => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      vi.advanceTimersByTime(45_000)
      fireEvent.pointerDown(container.querySelector(selector) as Element, {
        pointerId: 3,
        pointerType: 'touch',
      })
      vi.advanceTimersByTime(REFRESH_MS)
      expect(progressOf(menuRing(container))).toBeLessThan(0.01)
      vi.advanceTimersByTime(60_000 - REFRESH_MS - 100)
      expect(menuOpen(container)).toBe(true)
      expect(progressOf(menuRing(container))).toBeGreaterThan(0.99)
      vi.advanceTimersByTime(100)
      expect(menuOpen(container)).toBe(false)
    },
  )

  it('開き直すと 0 から。下位画面から開いている間、背後の円は 0', () => {
    const { container } = render(() => <App />)
    tap(container, '不快')
    vi.advanceTimersByTime(5000)
    openCaregiverMenu(container)
    vi.advanceTimersByTime(20_000)
    expect(progressOf(selfRing(container))).toBe(0)
    closeCaregiverMenu(container)
    openCaregiverMenu(container)
    expect(progressOf(menuRing(container))).toBe(0)
  })
})

describe('Issue #191: 円の隣の説明文', () => {
  const CAPTION = '操作しないまま60秒たつと、ホームに戻ります。'
  const TABS = [
    '使用準備',
    '選び方',
    '音と振動',
    '表示',
    'パネル',
    'モールス',
    '入力テスト',
    '設定の保存',
    'クレジット',
    'このアプリ',
  ]

  it('介助者メニューは、入力テストを含む全タブで円の隣に同じ文言が出て、読み上げの対象になる', () => {
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    for (const label of TABS) {
      selectCaregiverTab(container, label)
      const slot = menuRing(container)
      expect(slot, label).not.toBeNull()
      expect(slot?.querySelector('.idle-ring-caption')?.textContent, label).toBe(CAPTION)
      expect(slot?.getAttribute('aria-hidden'), label).toBeNull()
      expect(slot?.querySelector('.idle-ring')?.getAttribute('aria-hidden'), label).toBe('true')
    }
  })

  it('文節は 3 つに分かれ、改行できる場所は文節の間だけ', () => {
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    const phrases = Array.from(
      menuRing(container)?.querySelectorAll('.idle-ring-caption-phrase') ?? [],
    ).map((e) => e.textContent)
    expect(phrases).toEqual(['操作しないまま', '60秒たつと、', 'ホームに戻ります。'])
  })

  it('本人画面の円には説明文が出ず、円ごと読み上げの対象外のまま', () => {
    const { container } = render(() => <App />)
    tap(container, '不快')
    const slot = selfRing(container)
    expect(slot).not.toBeNull()
    expect(slot?.querySelector('.idle-ring-caption')).toBeNull()
    expect(slot?.getAttribute('aria-hidden')).toBe('true')
  })
})
