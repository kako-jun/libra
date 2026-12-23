// #203 段階 2: 赤いパネル＝緊急への合流（raiseEmergency の共通化）と、帯の解除ボタン。
// 正本: docs/menu-tree.md §4（赤いパネル）・§5（帯の解除ボタン）、docs/requirements.md §4.3
//
// 観点（合流）
//   入口の共通化     | ホームの緊急・緊急の詳細・SOS・赤い定型文・赤い痛みの強さが、全部 raiseEmergency を通る
//   行き先           | 詳細なし（ホームの緊急・SOS）= 緊急の詳細の画面 / 詳細あり（詳細・赤い定型文）= ホーム
//   帯の文言         | 主文は固定。押した言葉は「伝えた状態:」へ。痛みは「です」を除いた形（胸がとても痛い）
//   二重に積まない   | 同じ言葉は 1 回だけ。緊急の詳細の画面の候補からも消える
//   保存・復元       | 固定の詳細に限らず、赤い定型文のラベル・編集後のラベルも再読み込みの後に帯へ残る
//   振動             | 新しく緊急 = emergency、すでに緊急で詳細を足す = 振動なし(読み上げだけ。#219)、その後 3 秒ごとに emergencyActive
//   もう一度         | 詳細を足したあとは、古い通常の伝達ではなく帯（緊急＋詳細）を伝え直す
//   全部集めて押す   | 全画面から赤い定型文を機械的に集め、全部押すと緊急になる
//
// 観点（帯の解除ボタン）
//   2 回押し         | 1 回目で「もう一度押すと解除します」。0.5 秒未満の 2 回目は数えず、0.5 秒〜5 秒で解除
//   戻る契機         | 5 秒超・キー・背景の押下・パネルの押下・画面の移動・介助者メニューを開く・詳細が足された
//   スキャン         | 格子に入らず、押しても黄色を選ばない。キーでは押せない（tabindex=-1・data-caregiver-control なし）
//   解除の中身       | clearEmergency と同じ（帯・保存・周期の振動が止まり、500ms の振動）
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import { CLEAR_CONFIRM_MAX_MS, CLEAR_CONFIRM_MIN_MS } from '../App'
import { HAPTIC_PATTERNS } from '../lib/feedback'
import { PATIENT_SCREEN_IDS, buildMenu, type ScreenId } from '../lib/menus'
import { DEFAULT_PHRASES, savePanels } from '../lib/__tests__/panelKit'
import {
  EMERGENCY_MESSAGE,
  bandClearButton,
  breadcrumb,
  clearByBandButton,
  clearDeviceCalls,
  isEmergency,
  isHome,
  lastVibration,
  openCaregiverMenu,
  pointerClick,
  pressSwitch,
  scanningLabel,
  setSettings,
  setupApp,
  shownMessage,
  spoken,
  tap,
  teardownApp,
  tile,
  tileLabels,
  vibrations,
} from './appTestKit'

const STORAGE_KEY = 'libra:emergency'
const savedDetails = (): string[] | null => {
  const raw = window.localStorage.getItem(STORAGE_KEY)
  return raw === null ? null : (JSON.parse(raw) as { details: string[] }).details
}
const bandDetails = (c: HTMLElement): string[] =>
  Array.from(c.querySelectorAll('.emergency-details li')).map((li) => li.textContent ?? '')
const clearLabel = (c: HTMLElement) => bandClearButton(c)?.textContent ?? null

describe('#203 段階 2: 赤いパネルは緊急に合流する', () => {
  beforeEach(() => {
    setupApp()
    setSettings({ voiceMode: 'full' })
  })
  afterEach(teardownApp)

  describe('入口の共通化と行き先', () => {
    it('ホームの緊急: 帯が立ち、緊急の詳細の画面へ移る（振動 emergency・主文を読み上げ）', () => {
      const { container } = render(() => <App />)
      clearDeviceCalls()
      tap(container, '緊急')
      expect(isEmergency(container)).toBe(true)
      expect(breadcrumb(container)).toEqual(['ホーム', '緊急'])
      expect(vibrations()).toContainEqual(HAPTIC_PATTERNS.emergency)
      expect(spoken()).toEqual([EMERGENCY_MESSAGE])
    })

    it('緊急の詳細: 帯に足され、ホームへ戻る（すでに緊急なら、詳細を足しても振動は出さない。#219）', () => {
      const { container } = render(() => <App />)
      tap(container, '緊急')
      clearDeviceCalls()
      tap(container, '管が抜けた')
      expect(bandDetails(container)).toEqual(['管が抜けた'])
      expect(isHome(container)).toBe(true)
      // 詳細を足すのは自分の操作なので合図は出さない。出るのは緊急まわりの振動だけ
      for (const pattern of vibrations()) {
        expect([HAPTIC_PATTERNS.emergency, HAPTIC_PATTERNS.emergencyActive]).toContainEqual(pattern)
      }
    })

    it('赤い定型文: 帯が立ち、ホームへ戻る。伝達欄は変わらない。履歴に呼び出しと詳細が積まれる', () => {
      const { container } = render(() => <App />)
      clearDeviceCalls()
      tap(container, '不快')
      tap(container, '苦しい')
      expect(isEmergency(container)).toBe(true)
      expect(isHome(container)).toBe(true)
      expect(container.querySelector('.emergency-status-message')?.textContent).toBe(
        EMERGENCY_MESSAGE,
      )
      expect(bandDetails(container)).toEqual(['苦しい'])
      expect(document.documentElement.dataset.messageTone).toBe('neutral')
      expect(shownMessage(container)).toBeNull()
      // 新しく緊急になったので、長い 3 回の振動。主文と詳細を 1 つの文で読む
      expect(vibrations()).toContainEqual(HAPTIC_PATTERNS.emergency)
      expect(spoken()).toEqual([`${EMERGENCY_MESSAGE}苦しい`])
      // 履歴: 緊急の呼び出し → 詳細
      fireEvent.click(
        container.querySelector('.history-nav[aria-label="前の伝達を表示"]') as HTMLElement,
      )
      expect(shownMessage(container)).toBe(`${EMERGENCY_MESSAGE}苦しい`)
    })

    it('痛みの帯の文は「です」を除いた形（胸 › 場所だけ = 胸が痛い、とても = 胸がとても痛い）', () => {
      const { container } = render(() => <App />)
      for (const label of ['不快', '痛い', '胸', '場所だけ']) tap(container, label)
      expect(bandDetails(container)).toEqual(['胸が痛い'])
      for (const label of ['不快', '痛い', '頭・首', '頭', 'とても']) tap(container, label)
      expect(bandDetails(container)).toEqual(['胸が痛い', '頭がとても痛い'])
      // 赤でない痛み（頭の 場所だけ・少し・かなり）は緊急にしない
    })

    it('赤でない痛み（頭の 場所だけ）は緊急にならず、通常の伝達', () => {
      const { container } = render(() => <App />)
      for (const label of ['不快', '痛い', '頭・首', '頭', '場所だけ']) tap(container, label)
      expect(isEmergency(container)).toBe(false)
      expect(shownMessage(container)).toBe('頭が痛いです。')
    })

    it('モールスの SOS: 緊急の詳細の画面へ移る（詳細なしの入口）', () => {
      setSettings({ morseEnabled: true })
      const { container } = render(() => <App />)
      tap(container, 'その他')
      tap(container, '文字盤')
      tap(container, 'モールス')
      for (const symbol of '...---...') {
        fireEvent.keyDown(window, { key: ' ' })
        vi.advanceTimersByTime(symbol === '-' ? 600 : 100)
        fireEvent.keyUp(window, { key: ' ' })
        vi.advanceTimersByTime(150)
      }
      expect(isEmergency(container)).toBe(true)
      expect(breadcrumb(container)).toEqual(['ホーム', '緊急'])
    })
  })

  describe('同じ言葉は二重に積まない', () => {
    it('不快の「苦しい」を押したあと、緊急の詳細の「苦しい」は候補から消えている。苦しいを何度押しても 1 件', () => {
      const { container } = render(() => <App />)
      tap(container, '不快')
      tap(container, '苦しい')
      tap(container, '不快')
      tap(container, '苦しい') // 同じ言葉をもう一度
      expect(bandDetails(container)).toEqual(['苦しい'])
      tap(container, '緊急')
      expect(tileLabels(container)).not.toContain('苦しい')
      expect(tileLabels(container)).toContain('息ができない')
    })

    it('緊急の詳細で「胸が痛い」を選んだあと、胸の 場所だけ（同じ文）を押しても増えない', () => {
      const { container } = render(() => <App />)
      tap(container, '緊急')
      tap(container, '胸が痛い')
      for (const label of ['不快', '痛い', '胸', '場所だけ']) tap(container, label)
      expect(bandDetails(container)).toEqual(['胸が痛い'])
    })
  })

  describe('保存と復元', () => {
    it('赤い定型文の詳細も保存され、再読み込みの後も帯に残る', () => {
      const first = render(() => <App />)
      tap(first.container, '不快')
      tap(first.container, '苦しい')
      for (const label of ['不快', '痛い', '胸', 'とても']) tap(first.container, label)
      expect(savedDetails()).toEqual(['苦しい', '胸がとても痛い'])
      first.unmount()
      cleanup()
      const second = render(() => <App />)
      expect(isEmergency(second.container)).toBe(true)
      expect(bandDetails(second.container)).toEqual(['苦しい', '胸がとても痛い'])
    })

    it('介助者が編集した赤い定型文のラベルも、再読み込みの後に帯へ残る（固定の詳細のラベルに限らない）', () => {
      savePanels({
        discomfort: DEFAULT_PHRASES.discomfort.map((p) =>
          p.id === 'suffering' ? { ...p, label: '息がしづらい', text: '息がしづらいです。' } : p,
        ),
      })
      const first = render(() => <App />)
      tap(first.container, '不快')
      tap(first.container, '息がしづらい')
      expect(bandDetails(first.container)).toEqual(['息がしづらい'])
      first.unmount()
      cleanup()
      const second = render(() => <App />)
      expect(bandDetails(second.container)).toEqual(['息がしづらい'])
    })

    it('復元した緊急は、新しい詳細を足しても二重に積まない', () => {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ active: true, details: ['苦しい'], sub: null }),
      )
      const { container } = render(() => <App />)
      tap(container, '不快')
      tap(container, '苦しい')
      expect(bandDetails(container)).toEqual(['苦しい'])
    })
  })

  describe('振動', () => {
    it('赤い定型文で緊急になったあと、3 秒ごとに周期の振動が続く', () => {
      const { container } = render(() => <App />)
      tap(container, '不快')
      tap(container, '苦しい')
      clearDeviceCalls()
      vi.advanceTimersByTime(3000)
      expect(lastVibration()).toEqual(HAPTIC_PATTERNS.emergencyActive)
      clearDeviceCalls()
      vi.advanceTimersByTime(3000)
      expect(lastVibration()).toEqual(HAPTIC_PATTERNS.emergencyActive)
    })
  })

  describe('「もう一度」の対象', () => {
    it('すでに緊急で、通常の伝達（はい）のあとに赤い言葉を足すと、「もう一度」は帯（緊急＋詳細）を伝え直す', () => {
      const { container } = render(() => <App />)
      tap(container, '緊急')
      tap(container, '戻る')
      tap(container, 'はい')
      expect(shownMessage(container)).toBe('はい。')
      tap(container, '不快')
      tap(container, '苦しい')
      clearDeviceCalls()
      tap(container, 'もう一度')
      expect(spoken()).toEqual([`${EMERGENCY_MESSAGE}苦しい`])
      expect(vibrations()).toContainEqual(HAPTIC_PATTERNS.emergency)
      // 新しい通常の伝達をすると、その伝達が対象に戻る
      tap(container, 'いいえ')
      clearDeviceCalls()
      tap(container, 'もう一度')
      expect(spoken()).toEqual(['いいえ。'])
    })
  })

  describe('赤い定型文を全部集めて押すと緊急になる', () => {
    /** ホームから、赤い message(tone: urgent)に着くまでに押すラベルの列を、全画面から機械的に集める */
    function collectRedRoutes(): string[][] {
      const routes: string[][] = []
      const seen = new Set<string>()
      const visit = (
        screen: ScreenId,
        path: string[],
        pain?: { label: string; text: string; tone?: 'urgent' | 'neutral' },
      ) => {
        const key = `${screen}:${pain?.label ?? ''}`
        if (seen.has(key)) return
        seen.add(key)
        for (const item of buildMenu(screen, { pain, morseEnabled: true })) {
          const next = [...path, item.label]
          const action = item.action
          if (action.type === 'navigate') visit(action.screen, next)
          else if (action.type === 'painLocation') {
            visit('painIntensity', next, {
              label: action.label,
              text: action.text,
              tone: action.tone,
            })
          } else if (action.type === 'message' && action.tone === 'urgent') routes.push(next)
        }
      }
      visit('home', [])
      return routes
    }

    it(
      '全画面から集めた赤い定型文は、どれを押しても帯が立ち、詳細に入り、ホームへ戻る',
      { timeout: 60_000 },
      () => {
        const routes = collectRedRoutes()
        // 既定の赤: 不快の 苦しい・息ができない / 不快 › その他の 気分が悪い・吐きそう・管が抜けた・落ちそう /
        // 要望の 来てほしい・助けて(#203 段階 4)/ 気持ちの 助けて(#203 段階 6)/ 胸の 場所だけ・少し・かなり・とても /
        // 細かい部位 30 か所それぞれの とても(#203 段階 5)
        const painSiteCount = (
          ['painHead', 'painBack', 'painBelly', 'painArm', 'painLeg'] as const
        ).reduce((n, g) => n + DEFAULT_PHRASES[g].length, 0)
        expect(painSiteCount).toBe(30)
        expect(routes.length).toBe(9 + 4 + painSiteCount)
        for (const route of routes) {
          window.localStorage.clear()
          const view = render(() => <App />)
          for (const label of route) tap(view.container, label)
          expect(isEmergency(view.container), route.join(' → ')).toBe(true)
          expect(bandDetails(view.container).length, route.join(' → ')).toBe(1)
          expect(isHome(view.container), route.join(' → ')).toBe(true)
          expect(document.documentElement.dataset.messageTone).toBe('neutral')
          view.unmount()
          cleanup()
        }
      },
    )

    it('赤フラグは tone: urgent だけ。赤い項目は帯に入れる文（detail）を必ず持つ', () => {
      for (const route of collectRedRoutes()) {
        expect(route.length).toBeGreaterThan(0)
      }
      const items = buildMenu('painIntensity', {
        pain: { label: '胸', text: '胸が痛いです。', tone: 'urgent' },
      })
      for (const item of items.filter((i) => i.action.type === 'message')) {
        const action = item.action as { tone?: string; detail?: string }
        expect(action.tone === 'urgent', item.label).toBe(action.detail !== undefined)
      }
    })
  })
})

describe('#203 段階 2: 帯の解除ボタン', () => {
  beforeEach(() => {
    setupApp()
    setSettings({ voiceMode: 'full' })
  })
  afterEach(teardownApp)

  const startEmergency = () => {
    const view = render(() => <App />)
    tap(view.container, '緊急')
    tap(view.container, '戻る')
    return view
  }

  it('緊急中だけ帯の右端に出て、ふだんの文字は「解除」。緊急でなければ出ない', () => {
    const { container } = render(() => <App />)
    expect(bandClearButton(container)).toBeNull()
    tap(container, '緊急')
    const button = bandClearButton(container) as HTMLElement
    expect(button.textContent).toBe('解除')
    expect(button.closest('.emergency-status')).not.toBeNull()
    expect(button.tagName).toBe('BUTTON')
  })

  it('1 回目で文が「もう一度押すと解除します」に変わり、読み上げない・振動しない', () => {
    const { container } = startEmergency()
    clearDeviceCalls()
    fireEvent.click(bandClearButton(container) as HTMLElement)
    expect(clearLabel(container)).toBe('もう一度押すと解除します')
    expect(bandClearButton(container)?.classList.contains('is-armed')).toBe(true)
    expect(spoken()).toEqual([])
    expect(vibrations()).toEqual([])
    expect(isEmergency(container)).toBe(true)
  })

  it(`0.5 秒未満の 2 回目は数えず、1 回目の状態は続く。${CLEAR_CONFIRM_MIN_MS}ms 以上で解除する`, () => {
    const { container } = startEmergency()
    const button = bandClearButton(container) as HTMLElement
    fireEvent.click(button)
    vi.advanceTimersByTime(CLEAR_CONFIRM_MIN_MS - 1)
    fireEvent.click(button) // 跳ね・二度押し: 無視
    fireEvent.click(button)
    expect(isEmergency(container)).toBe(true)
    expect(clearLabel(container)).toBe('もう一度押すと解除します')
    vi.advanceTimersByTime(1) // 1 回目から ちょうど 0.5 秒
    fireEvent.click(button)
    expect(isEmergency(container)).toBe(false)
  })

  it('5 秒たつと「解除」に戻り、その後の 1 回押しは解除せず、また 1 回目になる', () => {
    const { container } = startEmergency()
    fireEvent.click(bandClearButton(container) as HTMLElement)
    vi.advanceTimersByTime(CLEAR_CONFIRM_MAX_MS + 1)
    expect(clearLabel(container)).toBe('解除')
    fireEvent.click(bandClearButton(container) as HTMLElement)
    expect(isEmergency(container)).toBe(true)
    expect(clearLabel(container)).toBe('もう一度押すと解除します')
  })

  // 窓の時刻は単調時計(performance.now)で判定する。fake timers の Date.now は凍結されたままなので、
  // performance.now だけを動かし、Date.now が動いても動かなくても結果が変わらないことで固定する
  const clickAfter = (elapsedMs: number) => {
    const { container } = startEmergency()
    const button = bandClearButton(container) as HTMLElement
    const base = performance.now()
    fireEvent.click(button)
    const now = vi.spyOn(performance, 'now')
    const date = vi.spyOn(Date, 'now')
    try {
      now.mockReturnValue(base + elapsedMs) // タイマーは発火させない
      date.mockReturnValue(1_000_000) // 壁時計は動かない(または逆向きに進む)
      fireEvent.click(button)
    } finally {
      now.mockRestore()
      date.mockRestore()
    }
    return container
  }

  it(`窓の上限: ${CLEAR_CONFIRM_MAX_MS}ms ちょうどは解除でき、1ms 過ぎると解除せず新しい 1 回目になる`, () => {
    expect(isEmergency(clickAfter(CLEAR_CONFIRM_MAX_MS))).toBe(false)
    const late = clickAfter(CLEAR_CONFIRM_MAX_MS + 1)
    expect(isEmergency(late)).toBe(true)
    expect(clearLabel(late)).toBe('もう一度押すと解除します')
  })

  it('窓の下限・上限は単調時計で決まる: 壁時計が動かなくても、単調時計が窓の中なら解除する', () => {
    expect(isEmergency(clickAfter(CLEAR_CONFIRM_MIN_MS))).toBe(false)
    expect(isEmergency(clickAfter(CLEAR_CONFIRM_MIN_MS - 1))).toBe(true)
  })

  it('キーの押下だけ(OS のリピート。選択は動かない)でも「解除」に戻る', () => {
    const { container } = startEmergency()
    fireEvent.click(bandClearButton(container) as HTMLElement)
    expect(clearLabel(container)).toBe('もう一度押すと解除します')
    fireEvent.keyDown(window, { key: ' ', repeat: true }) // 押し続けたリピート: 実行も画面の移動も起きない
    expect(clearLabel(container)).toBe('解除')
    expect(isHome(container)).toBe(true)
  })

  it('本人のスイッチ入力（キー）・パネルの押下・背景の押下で「解除」に戻る', () => {
    const { container } = startEmergency()
    const arm = () => fireEvent.click(bandClearButton(container) as HTMLElement)

    arm()
    expect(clearLabel(container)).toBe('もう一度押すと解除します')
    vi.advanceTimersByTime(600) // 連打無視を過ぎてから
    pressSwitch() // キー(黄色の緊急が実行され、緊急の詳細の画面へ移る)
    expect(clearLabel(container)).toBe('解除')
    if (!isHome(container)) tap(container, '戻る')

    vi.advanceTimersByTime(600)
    arm()
    fireEvent.pointerDown(container.querySelector('.message-panel') as HTMLElement, {
      pointerId: 3,
      pointerType: 'touch',
    }) // 背景
    expect(clearLabel(container)).toBe('解除')
    fireEvent.pointerUp(document.body, { pointerId: 3, pointerType: 'touch' })
    pointerClick(document.body, 3)
    if (!isHome(container)) tap(container, '戻る') // 背景の押下は黄色のパネルを実行する

    vi.advanceTimersByTime(600)
    arm()
    tap(container, 'はい') // パネル
    expect(clearLabel(container)).toBe('解除')
  })

  it('画面の移動・介助者メニューを開く・詳細が足されたときも「解除」に戻る', () => {
    const { container } = startEmergency()
    const arm = () => fireEvent.click(bandClearButton(container) as HTMLElement)

    arm()
    tap(container, '不快') // 画面の移動
    expect(clearLabel(container)).toBe('解除')

    vi.advanceTimersByTime(600)
    arm()
    tap(container, '苦しい') // 詳細が足される
    expect(clearLabel(container)).toBe('解除')

    vi.advanceTimersByTime(600)
    arm()
    openCaregiverMenu(container)
    expect(clearLabel(container)).toBe('解除')
  })

  it('解除すると clearEmergency と同じ: 帯・保存・周期の振動が止まり、500ms の振動。解除の文は伝達欄に出さない', () => {
    const { container } = startEmergency()
    tap(container, '不快')
    tap(container, '苦しい')
    expect(savedDetails()).toEqual(['苦しい'])
    clearDeviceCalls()
    clearByBandButton(container)
    expect(lastVibration()).toEqual(HAPTIC_PATTERNS.cleared)
    expect(isEmergency(container)).toBe(false)
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(bandClearButton(container)).toBeNull()
    clearDeviceCalls()
    vi.advanceTimersByTime(10_000)
    expect(vibrations()).toEqual([])
    expect(shownMessage(container)).toBeNull()
  })

  it('スキャンに入らない: ボタンは格子の外。画面の項目・黄色の順番は緊急中も変わらない', () => {
    const { container } = startEmergency()
    const button = bandClearButton(container) as HTMLElement
    expect(container.querySelector('.grid-board')?.contains(button)).toBe(false)
    expect(tileLabels(container).slice(0, 4)).toEqual(['緊急', 'もう一度', 'はい', 'いいえ'])
    expect(tileLabels(container)).not.toContain('解除')
    expect(scanningLabel(container)).toBe('緊急')
  })

  it('押しても黄色のパネルを選ばない（ボタンなので背景の押下に数えない）', () => {
    const { container } = startEmergency()
    vi.advanceTimersByTime(3500) // 黄色が「はい」へ進む
    const before = scanningLabel(container)
    const button = bandClearButton(container) as HTMLElement
    fireEvent.pointerDown(button, { pointerId: 5, pointerType: 'touch' })
    fireEvent.pointerUp(button, { pointerId: 5, pointerType: 'touch' })
    pointerClick(button, 5)
    expect(shownMessage(container)).toBeNull() // 「はい」は伝わらない
    expect(isHome(container)).toBe(true)
    expect(scanningLabel(container)).toBe(before)
    expect(clearLabel(container)).toBe('もう一度押すと解除します')
  })

  it('タップ・クリックだけで押せる: tabindex=-1・data-caregiver-control なし。キー（Enter）では押せず本人のスイッチ入力になる', () => {
    const { container } = startEmergency()
    const button = bandClearButton(container) as HTMLElement
    expect(button.getAttribute('tabindex')).toBe('-1')
    expect(button.hasAttribute('data-caregiver-control')).toBe(false)
    expect(button.closest('[data-caregiver-control]')).toBeNull()
    button.focus()
    vi.advanceTimersByTime(600)
    // フォーカスが残っていても、Enter は解除ボタンを押さず、スイッチ入力（黄色のパネルの実行）になる
    const entered = fireEvent.keyDown(button, { key: 'Enter' })
    expect(entered).toBe(false) // preventDefault された
    fireEvent.keyUp(button, { key: 'Enter' })
    expect(clearLabel(container)).toBe('解除')
    expect(isEmergency(container)).toBe(true)
  })

  it('本人のスイッチの経路（緊急 → 緊急を解除 → 解除する）は今のまま残る', () => {
    const { container } = startEmergency()
    tap(container, '緊急')
    tap(container, '緊急を解除')
    tap(container, '解除する')
    expect(isEmergency(container)).toBe(false)
  })

  it('緊急の詳細の画面でも帯のボタンは同じ場所にあり、画面の並び（戻る・詳細・緊急を解除）は変わらない', () => {
    const { container } = render(() => <App />)
    tap(container, '緊急')
    expect(bandClearButton(container)).not.toBeNull()
    expect(tileLabels(container)).toEqual([
      '戻る',
      '息ができない',
      '胸が痛い',
      '苦しい',
      '吐きそう',
      '痛い',
      '管が抜けた',
      '緊急を解除',
    ])
    expect(tile(container, '戻る')).toBeTruthy()
  })
})

// 緊急の詳細の画面の 8 項目を、ホームの基本の時間と一緒に確かめる（基本の検査）
describe('#203 段階 2: 基本の時間の検査', () => {
  beforeEach(setupApp)
  afterEach(teardownApp)

  const ADVANCE: Record<string, number> = { 緊急: 0, もう一度: 2000, はい: 3500, いいえ: 5000 }

  it.each([false, true])(
    'ホームの 緊急・もう一度・はい・いいえ は 0・2.0・3.5・5.0 秒（緊急中=%s）',
    (emergency) => {
      if (emergency) {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ active: true, details: ['苦しい', '胸がとても痛い'], sub: null }),
        )
      }
      const { container } = render(() => <App />)
      expect(tileLabels(container).slice(0, 4)).toEqual(['緊急', 'もう一度', 'はい', 'いいえ'])
      let elapsed = 0
      for (const [label, at] of Object.entries(ADVANCE)) {
        vi.advanceTimersByTime(at - elapsed)
        elapsed = at
        expect(scanningLabel(container), `${at}ms`).toBe(label)
      }
    },
  )

  it('下の画面の 0・1 は 戻る・緊急。1 画面は 8 項目以下', () => {
    const { container } = render(() => <App />)
    // TC-15: 対象画面は PATIENT_SCREEN_IDS から導出する(手書きの一覧だと画面追加時に漏れる)。
    // 除外: home(先頭は緊急)、urgentDetail / emergencyRelease(成立済みの緊急タイルを置かない)、
    // letters(14 項目の専用格子で 8 項目以下ではない)
    const screens = PATIENT_SCREEN_IDS.filter(
      (s): s is ScreenId =>
        s !== 'home' && s !== 'urgentDetail' && s !== 'emergencyRelease' && s !== 'letters',
    )
    expect(screens.length).toBeGreaterThan(0)
    for (const screen of screens) {
      const items = buildMenu(screen, {})
      expect(
        items.slice(0, 2).map((i) => i.label),
        screen,
      ).toEqual(['戻る', '緊急'])
      expect(items.length, screen).toBeLessThanOrEqual(8)
    }
    // 緊急の詳細は 戻る が先頭で、全部選んでも 8 項目以内
    expect(buildMenu('urgentDetail', {}).length).toBeLessThanOrEqual(8)
    expect(container).toBeTruthy()
  })
})
