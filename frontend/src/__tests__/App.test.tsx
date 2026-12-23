import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import App, { transmissionGuardFallbackMs } from '../App'
import * as wakeLockModule from '../lib/wakeLock'
import * as offlineReadyModule from '../lib/offlineReady'
import { chooseRadio, radioByName } from './appTestKit'
import { savePanels, savedPhrases } from '../lib/__tests__/panelKit'
import { resumeToneAudioContext } from '../lib/tone'
import { HAPTIC_PATTERNS, feedbackPattern } from '../lib/feedback'

// requirements.md 既定値: intervalMs=1500, headHoldMultiplier=4/3(=headHoldMs 2000), debounceMs=500
const HEAD_HOLD_MS = 2000
const INTERVAL_MS = 1500

// createOscillator が呼ばれる = 実際に音を鳴らそうとした回数(緊急中に鳴らないことの確認用)
let oscillatorStartCount = 0

class MockAudioContext {
  state: 'running' | 'suspended' = 'running'
  currentTime = 0
  destination = {}
  resume = vi.fn().mockResolvedValue(undefined)
  createOscillator() {
    oscillatorStartCount += 1
    return {
      type: '',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }
  }
  createGain() {
    return {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }
  }
}

function tileLabels(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('.tile-label')).map((el) => el.textContent ?? '')
}

function scanningLabel(container: HTMLElement): string | null {
  const el = container.querySelector('.tile.scanning .tile-label')
  return el ? el.textContent : null
}

function h1Text(container: HTMLElement): string | null {
  const emergency = container.querySelector('.emergency-status-message')
  if (emergency) return emergency.textContent
  return container.querySelector('h1')?.textContent ?? null
}

/** 緊急の帯の右端の解除ボタンを 2 回押す(#203。2 回目は 1 回目から 0.5 秒以上・5 秒以内) */
function clearByBand(container: HTMLElement) {
  const clear = container.querySelector('.emergency-clear') as HTMLElement
  fireEvent.click(clear)
  vi.advanceTimersByTime(600)
  fireEvent.click(clear)
}

describe('App', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    window.localStorage.clear()
    oscillatorStartCount = 0
    ;(window as unknown as { AudioContext?: unknown }).AudioContext = MockAudioContext
    ;(navigator as unknown as { vibrate?: unknown }).vibrate = vi.fn()
    ;(window as unknown as { speechSynthesis?: unknown }).speechSynthesis = {
      cancel: vi.fn(),
      speak: vi.fn(),
    }
    ;(globalThis as unknown as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance =
      class {
        lang = ''
        rate = 1
        pitch = 1
        constructor(public text: string) {}
      }
    // PR#11 3巡目 should-B: 介助者メニューを開くたびに実装(recheckOfflineReady)を呼ぶが、
    // 個別にその呼び出し自体を検証するテスト以外では、jsdom上でのcaches/serviceWorker
    // 未実装への実際の問い合わせ(非同期)が他のテストの検証タイミングに影響しないよう、
    // 既定では何もしないモックにしておく
    vi.spyOn(offlineReadyModule, 'recheckOfflineReady').mockResolvedValue(undefined)
    // Issue #22: 見出しフィットが canvas を使う。jsdom は getContext 未実装で警告を出すので
    // 「canvas 不可(測れない)」として黙らせる(フィット自体の検証は fitHeading のテスト側)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
    window.localStorage.clear()
  })

  it('起動直後は先頭待機中のためカーソルは index 0 のまま', () => {
    const { container } = render(() => <App />)
    expect(scanningLabel(container)).toBe('緊急')
    vi.advanceTimersByTime(HEAD_HOLD_MS - 1)
    expect(scanningLabel(container)).toBe('緊急')
  })

  it('先頭待機の経過後は interval ごとにカーソルが進む', () => {
    const { container } = render(() => <App />)
    vi.advanceTimersByTime(HEAD_HOLD_MS)
    expect(scanningLabel(container)).toBe('もう一度')
    vi.advanceTimersByTime(INTERVAL_MS)
    expect(scanningLabel(container)).toBe('はい')
    vi.advanceTimersByTime(INTERVAL_MS)
    expect(scanningLabel(container)).toBe('いいえ')
  })

  it('Space キーでカーソル位置の項目が実行される', () => {
    const { container } = render(() => <App />)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // カーソルは「はい」(index1 は「もう一度」)
    fireEvent.keyDown(window, { key: ' ' })
    expect(h1Text(container)).toBe('はい。')
  })

  it('タイルの直接クリック（pointerdown）はスキャン位置でなく押したタイルを実行する', () => {
    const { container } = render(() => <App />)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // カーソルは「はい」
    const tiles = container.querySelectorAll('.grid-board .tile')
    fireEvent.pointerDown(tiles[3]) // 「いいえ」。カーソルの「はい」ではなく押したタイル
    expect(h1Text(container)).not.toBe('はい。')
    expect(h1Text(container)).not.toBe('選んだ内容がここに大きく出ます。')
  })

  it('画面背景（タイル以外）のタップは黄色のタイルを実行する(Issue #134)', () => {
    const { container } = render(() => <App />)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // カーソルは「はい」
    expect(scanningLabel(container)).toBe('はい')
    const board = container.querySelector('.grid-board') as HTMLElement
    fireEvent.pointerDown(board)
    expect(h1Text(container)).toBe('はい。')
  })

  it('event.repeat の keydown は無視される', () => {
    const { container } = render(() => <App />)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // カーソルは「はい」
    fireEvent.keyDown(window, { key: ' ', repeat: true })
    expect(h1Text(container)).not.toBe('はい。')
    expect(scanningLabel(container)).toBe('はい')
  })

  it('連打無視区間内の2回目の押下では二重に遷移しない', () => {
    const { container } = render(() => <App />)
    // 「その他」ナビへ進める(ホーム index7。段階 6 で文字盤は その他 の中へ移った)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS * 6)
    expect(scanningLabel(container)).toBe('その他')
    fireEvent.keyDown(window, { key: ' ' }) // その他 画面へ遷移
    // 文字盤は index7(#239 段 3 で、その前に「私の言葉」が入った)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS * 6)
    expect(scanningLabel(container)).toBe('文字盤')
    fireEvent.keyDown(window, { key: ' ' }) // letters 画面へ遷移
    expect(container.querySelector('.letter-strip')).not.toBeNull()

    // letters 画面(行段階): index0=戻る, index1=緊急, index2=1字消す, index3=あ行(Issue #121)
    vi.advanceTimersByTime(HEAD_HOLD_MS) // index1(緊急)
    vi.advanceTimersByTime(INTERVAL_MS) // index2(1字消す)
    vi.advanceTimersByTime(INTERVAL_MS) // index3(あ行)
    fireEvent.keyDown(window, { key: ' ' }) // 1回目: あ行へ(文字段階)
    fireEvent.keyDown(window, { key: ' ' }) // 2回目: 連打無視区間内なので無視されるはず
    expect(h1Text(container)).not.toBe('緊急です。来てください。') // 文字段階も戻る→緊急の順。先頭の戻るでは緊急を実行しない
    expect(scanningLabel(container)).toBe('戻る') // 文字段階の先頭
    const output = container.querySelector('.letter-strip output')
    expect(output?.textContent).toBe('文字を選んでください。')
  })

  // 文字盤(#4): Space キー1種だけで「めかね」を入力・確定できる
  function selectByScan(container: HTMLElement, label: string) {
    // 先頭待機が間隔の整数倍でない(既定 2.0 秒 / 間隔 1.5 秒)ので、連打無視を先に過ぎてから 100ms ずつ進めて目的の項目で押す
    vi.advanceTimersByTime(600)
    for (let i = 0; i < 400 && scanningLabel(container) !== label; i += 1)
      vi.advanceTimersByTime(100)
    expect(scanningLabel(container)).toBe(label)
    fireEvent.keyDown(window, { key: ' ' })
  }

  it('Issue #4: Space キーだけで「めかね」を入力・確定できる', () => {
    const { container } = render(() => <App />)
    selectByScan(container, 'その他')
    selectByScan(container, '文字盤')
    for (const [row, char] of [
      ['ま行', 'め'],
      ['か行', 'か'],
      ['な行', 'ね'],
    ]) {
      selectByScan(container, row)
      selectByScan(container, char)
    }
    expect(container.querySelector('.letter-strip output')?.textContent).toBe('めかね')

    // #239 段 3: 確定でできた文の画面へ進み、「伝える」で伝わる
    selectByScan(container, '確定')
    expect(container.querySelector('.letter-strip output')?.textContent).toBe('めかね')
    selectByScan(container, '伝える')
    expect(h1Text(container)).toBe('めかね')
    expect(container.querySelector('.letter-strip')).toBeNull()
    expect(scanningLabel(container)).toBe('緊急') // ホームの先頭から再開する
  })

  it('Issue #4: ホームではいで答えて文字盤に戻っても入力途中の文字列が保持される', () => {
    const { container } = render(() => <App />)
    selectByScan(container, 'その他')
    selectByScan(container, '文字盤')
    selectByScan(container, 'あ行')
    selectByScan(container, 'あ')
    expect(container.querySelector('.letter-strip output')?.textContent).toBe('あ')

    // 戻るを繰り返してホームへ戻る(文字盤・文字の段階 → 文字盤 → その他 → ホーム)
    const atHome = () =>
      container.querySelector('.screen-breadcrumb')?.textContent?.trim() === 'ホーム'
    for (let i = 0; i < 4 && !atHome(); i += 1) selectByScan(container, '戻る')
    expect(atHome()).toBe(true)
    selectByScan(container, 'はい')
    expect(h1Text(container)).toBe('はい。')
    selectByScan(container, 'その他')
    selectByScan(container, '文字盤')
    expect(container.querySelector('.letter-strip output')?.textContent).toBe('あ')
  })

  it('Issue #40: 文字入力の途中でも2番目に緊急があり、1周以内に届く', () => {
    const { container } = render(() => <App />)
    selectByScan(container, 'その他')
    selectByScan(container, '文字盤')
    selectByScan(container, 'わ行')
    expect(scanningLabel(container)).toBe('戻る')
    // 文字段階の2番目が緊急。戻るの次の1ステップで届く
    vi.advanceTimersByTime(HEAD_HOLD_MS)
    expect(scanningLabel(container)).toBe('緊急')
    fireEvent.keyDown(window, { key: ' ' })
    expect(h1Text(container)).toBe('緊急です。来てください。')
    expect(scanningLabel(container)).toBe('戻る')
  })

  it('緊急選択で確認なしに即「緊急です。来てください。」を表示し緊急詳細画面へ遷移する', () => {
    const { container } = render(() => <App />)
    fireEvent.keyDown(window, { key: ' ' }) // index0=緊急
    expect(h1Text(container)).toBe('緊急です。来てください。')
    expect(container.querySelector('.grid-board')?.getAttribute('aria-label')).toContain('緊急')
  })

  it('Issue #44: 緊急中の「はい」は緊急状態と混ぜず「直前に伝えたこと」へ出る', () => {
    const { container } = render(() => <App />)
    fireEvent.keyDown(window, { key: ' ' }) // 緊急選択 → urgentDetail
    selectByLabel(container, '戻る') // urgentDetail の先頭から home へ戻る
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // home index2=はい(index1 は「もう一度」)
    expect(scanningLabel(container)).toBe('はい')
    fireEvent.keyDown(window, { key: ' ' }) // はい を選択
    expect(h1Text(container)).toBe('緊急です。来てください。')
    expect(container.querySelector('.message-panel-label')?.textContent).toBe('直前に伝えたこと')
    expect(container.querySelector('.message-panel h1')?.textContent).toBe('はい。')
    expect(container.querySelector('.emergency-sub')).toBeNull()
  })

  it('Issue #44: 緊急状態・画面案内・直前の伝達は別領域を保ち、通常伝達だけを更新する', () => {
    const { container } = render(() => <App />)
    fireEvent.keyDown(window, { key: ' ' }) // 緊急 → urgentDetail
    selectByLabel(container, '苦しい') // 緊急詳細へ追記 → home
    selectByLabel(container, 'はい') // 緊急中の通常伝達

    const emergencyStatus = container.querySelector('.emergency-status') as HTMLElement
    const screenGuide = container.querySelector('.screen-guide') as HTMLElement
    const messagePanel = container.querySelector('.message-panel') as HTMLElement

    expect(emergencyStatus.textContent).toContain('緊急です。来てください。')
    expect(emergencyStatus.textContent).toContain('伝えた状態:')
    expect(emergencyStatus.textContent).toContain('苦しい')
    expect(emergencyStatus.textContent).not.toContain('はい')
    expect(emergencyStatus.textContent).not.toContain('伝えたいことを選んでください。')

    expect(screenGuide.querySelector('.screen-breadcrumb')?.textContent).toBe('ホーム')
    expect(screenGuide.querySelector('h2')?.textContent).toBe('伝えたいことを選んでください。')
    expect(screenGuide.textContent).not.toContain('緊急です。来てください。')
    expect(screenGuide.textContent).not.toContain('苦しい')
    expect(screenGuide.textContent).not.toContain('はい')

    expect(messagePanel.getAttribute('aria-label')).toBe('直前に伝えたこと')
    expect(messagePanel.querySelector('h1')?.textContent).toBe('はい。')
    expect(messagePanel.textContent).not.toContain('緊急です。来てください。')
    expect(messagePanel.textContent).not.toContain('苦しい')
    expect(messagePanel.textContent).not.toContain('伝えたいことを選んでください。')

    const emergencyBefore = emergencyStatus.textContent
    const guidanceBefore = screenGuide.querySelector('h2')?.textContent
    selectByLabel(container, 'いいえ')

    expect(container.querySelector('.emergency-status')?.textContent).toBe(emergencyBefore)
    expect(container.querySelector('.screen-guide h2')?.textContent).toBe(guidanceBefore)
    expect(container.querySelector('.message-panel h1')?.textContent).toBe('いいえ。')
    expect(JSON.parse(window.localStorage.getItem('libra:emergency') as string)).toEqual({
      active: true,
      details: ['苦しい'],
      sub: 'いいえ。',
    })
  })

  it('Issue #44: 緊急状態・選択済み詳細・画面案内・候補を分離したまま画面移動できる', () => {
    const { container } = render(() => <App />)
    fireEvent.keyDown(window, { key: ' ' }) // 緊急 → urgentDetail

    expect(container.querySelector('.emergency-status-message')?.textContent).toBe(
      '緊急です。来てください。',
    )
    expect(container.querySelector('.screen-guide h2')?.textContent).toBe(
      '緊急です。いま伝えたい状態を選んでください。',
    )
    expect(tileLabels(container)).not.toContain('緊急')

    selectByLabel(container, '苦しい') // 選択済み詳細へ移し、home
    expect(container.querySelector('.emergency-detail-label')?.textContent).toBe('伝えた状態: ')
    expect(container.querySelector('.emergency-details')?.textContent).toContain('苦しい')

    selectByLabel(container, '緊急') // urgentDetail を再度開く
    expect(tileLabels(container)).not.toContain('苦しい') // 状態と候補を重複させない
    selectByLabel(container, '戻る')
    selectByLabel(container, '不快')
    expect(container.querySelector('.screen-guide h2')?.textContent).toBe(
      'つらいことを選んでください。',
    )
    expect(container.querySelector('.emergency-status-message')).not.toBeNull()
    expect(container.querySelector('.emergency-details')?.textContent).toContain('苦しい')
  })

  it('Issue #37: 選択後の現在地をパンくずに表示し、戻ると親画面へ追従する', () => {
    const { container } = render(() => <App />)
    selectByLabel(container, '不快')
    expect(container.querySelector('.screen-breadcrumb')?.textContent).toContain('ホーム')
    expect(container.querySelector('.screen-breadcrumb')?.textContent).toContain('不快')

    selectByLabel(container, '痛い')
    expect(container.querySelector('.screen-breadcrumb')?.textContent).toContain('痛い場所')

    selectByLabel(container, '胸')
    expect(container.querySelector('.screen-breadcrumb')?.textContent).toContain('胸')
    expect(container.querySelector('.screen-breadcrumb')?.textContent).toContain('痛みの強さ')

    selectByLabel(container, '戻る')
    expect(container.querySelector('.screen-breadcrumb')?.textContent).toContain('痛い場所')
    expect(container.querySelector('.screen-breadcrumb')?.textContent).not.toContain('痛みの強さ')
  })

  it('Issue #37: 開発用の直接番号入力でも現在地が更新される', () => {
    window.history.replaceState({}, '', '/?dev')
    const { container } = render(() => <App />)
    window.history.replaceState({}, '', '/')
    fireEvent.keyDown(window, { key: '6' }) // home の6番目=不快(緊急 → もう一度 → はい → いいえ → 快 → 不快。Issue #93/#123)
    expect(container.querySelector('.screen-breadcrumb')?.textContent).toContain('不快')
  })

  it('Issue #37: 通常伝達・緊急詳細は専用領域だけを使う', () => {
    const { container } = render(() => <App />)
    selectByLabel(container, 'はい')
    expect(container.querySelector('.selection-confirmation')).toBeNull()
    expect(container.querySelector('.message-panel h1')?.textContent).toBe('はい。')

    selectByLabel(container, '緊急')
    selectByLabel(container, '苦しい')
    expect(container.querySelector('.selection-confirmation')).toBeNull()
    expect(container.querySelector('.emergency-status')?.textContent).toContain('苦しい')
  })

  it('Issue #37: 全画面で現在地の完全な経路と最終項目のaria-currentを示す', () => {
    const { container } = render(() => <App />)
    const breadcrumb = () =>
      Array.from(container.querySelectorAll('.screen-breadcrumb li')).map((item) => ({
        text: item.textContent,
        current: item.getAttribute('aria-current'),
      }))
    const expectPath = (path: string[]) => {
      expect(breadcrumb().map((item) => item.text)).toEqual(path)
      expect(breadcrumb().map((item) => item.current)).toEqual(
        path.map((_item, index) => (index === path.length - 1 ? 'location' : null)),
      )
    }

    expectPath(['ホーム'])
    selectByLabel(container, '不快')
    expectPath(['ホーム', '不快'])
    selectByLabel(container, '痛い')
    expectPath(['ホーム', '不快', '痛い場所'])
    selectByLabel(container, '胸')
    expectPath(['ホーム', '不快', '胸', '痛みの強さ'])
    expect(container.querySelector('.screen-guide nav')?.getAttribute('aria-label')).toBe('現在地')

    selectByLabel(container, '戻る')
    expectPath(['ホーム', '不快', '痛い場所'])
    selectByLabel(container, '戻る')
    selectByLabel(container, '戻る')
    selectByLabel(container, 'その他')
    selectByLabel(container, '文字盤')
    expectPath(['ホーム', 'その他', '文字盤'])
    selectByLabel(container, 'わ行')
    expectPath(['ホーム', 'その他', '文字盤', 'わ行', '文字盤・文字'])
    expect(container.querySelector('.screen-guide')?.getAttribute('aria-label')).toBe('現在の画面')
  })

  it('Issue #75: 「選択:」の帯は廃止。遷移・選択・伝達・緊急のどれでも出ず、現在地と専用領域だけが示す', () => {
    const { container } = render(() => <App />)
    const confirmation = () =>
      container.querySelector('.selection-confirmation')?.textContent ?? null
    const expectNoStrip = () => expect(confirmation()).toBeNull()

    selectByLabel(container, '不快')
    expectNoStrip() // navigate
    selectByLabel(container, '痛い')
    expectNoStrip() // painLocation
    selectByLabel(container, '胸')
    expectNoStrip() // pain location selected; intensity is not yet transmitted
    selectByLabel(container, '戻る')
    expectNoStrip() // back
    selectByLabel(container, '戻る')
    selectByLabel(container, '戻る')
    selectByLabel(container, 'その他')
    selectByLabel(container, '文字盤')
    expectNoStrip() // navigate
    selectByLabel(container, 'あ行')
    expectNoStrip() // letterRow
    selectByLabel(container, 'あ')
    expectNoStrip() // letterAppend
    // 選んだ文字は文字盤の入力欄に出る(帯の代わり)
    expect(container.querySelector('.letter-strip')?.textContent).toContain('あ')

    selectByLabel(container, '確定')
    expect(confirmation()).toBeNull() // letterCommit (#239 段 3: できた文の画面へ)
    selectByLabel(container, '伝える')
    expect(confirmation()).toBeNull() // sentenceTell; message panel owns the transmission
    expect(container.querySelector('.message-panel h1')?.textContent).toBe('あ')
    selectByLabel(container, 'はい')
    expect(confirmation()).toBeNull() // ordinary message
    expect(container.querySelector('.message-panel h1')?.textContent).toBe('はい。')

    selectByLabel(container, '緊急') // emergency
    expect(confirmation()).toBeNull()
    expect(container.querySelector('.emergency-status')?.textContent).toContain(
      '緊急です。来てください。',
    )
    selectByLabel(container, '苦しい') // emergency detail
    expect(confirmation()).toBeNull()
    expect(container.querySelector('.emergency-status')?.textContent).toContain('苦しい')
  })

  it('Issue #75: .app-shell の直下には許可された領域しかなく、帯が別名で再導入されない', () => {
    // 新しい領域を足すときはここへ追記する(帯の再導入を別のクラス名で許さないための許可リスト)
    const ALLOWED = new Set([
      'emergency-status',
      'screen-guide',
      'message-panel',
      'hold-progress',
      'letter-strip',
      'morse-panel',
      'grid-board',
      'screen-notes',
      'idle-ring-slot', // Issue #139: 無操作で戻るまでの円(戻る動きがある画面だけ。帯ではない)
      'caregiver-overlay',
    ])
    const { container } = render(() => <App />)
    const seen = new Set<string>()
    const collect = () => {
      const shell = container.querySelector('.app-shell')
      for (const child of Array.from(shell?.children ?? [])) {
        seen.add(child.className.split(/\s+/)[0] ?? '')
      }
    }
    collect()
    selectByLabel(container, '不快')
    selectByLabel(container, '痛い')
    selectByLabel(container, '胸')
    collect()
    selectByLabel(container, '戻る')
    selectByLabel(container, '戻る')
    selectByLabel(container, '戻る')
    selectByLabel(container, 'その他')
    selectByLabel(container, '文字盤')
    selectByLabel(container, 'あ行')
    selectByLabel(container, 'あ')
    collect()
    selectByLabel(container, '確定')
    selectByLabel(container, '緊急')
    selectByLabel(container, '苦しい')
    collect()
    expect(seen.size).toBeGreaterThan(3)
    const unexpected = [...seen].filter((c) => !ALLOWED.has(c))
    expect(unexpected).toEqual([])
  })

  // 段階 5 で経路が 1 手増えて重くなったので、段階 5 のほかの重いテストと同じく明示的なタイムアウト(60 秒)を付ける
  it(
    'Issue #37: 選んだ場所・文字行を再選択すると案内とパンくずの動的値も切り替わる',
    { timeout: 60_000 },
    () => {
      const { container } = render(() => <App />)
      selectByLabel(container, '不快')
      selectByLabel(container, '痛い')
      selectByLabel(container, '頭・首')
      selectByLabel(container, '頭')
      expect(
        Array.from(container.querySelectorAll('.screen-breadcrumb li')).map(
          (item) => item.textContent,
        ),
      ).toEqual(['ホーム', '不快', '頭', '痛みの強さ'])
      expect(container.querySelector('.screen-guide h2')?.textContent).toBe(
        '頭の痛みの強さを選んでください。',
      )
      selectByLabel(container, '戻る')
      // 段階 5(#203)では強さの「戻る」は部位を選んだまとまりの画面(頭・首)へ戻るので、
      // 胸を選ぶにはもう一度戻って痛い場所の画面へ行く(旧仕様は強さから痛い場所へ直接戻れた)
      selectByLabel(container, '戻る')
      selectByLabel(container, '胸')
      expect(
        Array.from(container.querySelectorAll('.screen-breadcrumb li')).map(
          (item) => item.textContent,
        ),
      ).toEqual(['ホーム', '不快', '胸', '痛みの強さ'])
      expect(container.querySelector('.screen-guide h2')?.textContent).toBe(
        '胸の痛みの強さを選んでください。',
      )

      selectByLabel(container, '戻る')
      selectByLabel(container, '戻る')
      selectByLabel(container, '戻る')
      selectByLabel(container, 'その他')
      selectByLabel(container, '文字盤')
      selectByLabel(container, 'あ行')
      expect(
        Array.from(container.querySelectorAll('.screen-breadcrumb li')).map(
          (item) => item.textContent,
        ),
      ).toEqual(['ホーム', 'その他', '文字盤', 'あ行', '文字盤・文字'])
      selectByLabel(container, '戻る')
      selectByLabel(container, 'わ行')
      expect(
        Array.from(container.querySelectorAll('.screen-breadcrumb li')).map(
          (item) => item.textContent,
        ),
      ).toEqual(['ホーム', 'その他', '文字盤', 'わ行', '文字盤・文字'])
    },
  )

  it('緊急中のホームも通常と同じ 8 項目(Issue #125/#127)', () => {
    const { container } = render(() => <App />)
    const normal = tileLabels(container)
    fireEvent.keyDown(window, { key: ' ' }) // 緊急選択
    vi.advanceTimersByTime(HEAD_HOLD_MS)
    fireEvent.keyDown(window, { key: ' ' }) // 戻る → home
    expect(tileLabels(container)).toEqual(normal)
  })

  it('伝達してもホームの項目は変わらず、取り消しは出ない。2周しても同じ並びを巡る(Issue #125)', () => {
    const { container } = render(() => <App />)
    const home = ['緊急', 'もう一度', 'はい', 'いいえ', '返事', '不快', '要望', 'その他']
    expect(tileLabels(container)).toEqual(home)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // home index2=はい
    fireEvent.keyDown(window, { key: ' ' }) // はい を選択 → home に戻る
    expect(h1Text(container)).toBe('はい。')
    expect(tileLabels(container)).toEqual(home)
    expect(scanningLabel(container)).toBe('緊急')
    vi.advanceTimersByTime(HEAD_HOLD_MS)
    const seen = [scanningLabel(container)]
    for (let i = 1; i < home.length * 2; i += 1) {
      vi.advanceTimersByTime(INTERVAL_MS)
      seen.push(scanningLabel(container))
      expect(tileLabels(container)).toEqual(home)
    }
    expect(seen).toEqual([...home.slice(1), ...home, home[0]])
  })

  it('介助者ボタンの mouse pointerdown で直ちにメニューが開き、スイッチ扱いにならない', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button, { pointerId: 1, pointerType: 'mouse' })
    expect(container.querySelector('.caregiver-overlay')).not.toBeNull()
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
    expect(scanningLabel(container)).toBe('緊急')
  })

  it('Issue #22: 介助者ボタンは「介助者用」と表示され、介助者メニューを開くことを示す', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    expect(button.textContent?.trim()).toBe('介助者用')
    expect(button.getAttribute('aria-label')).toBe('介助者メニューを開く')
  })

  it('介助者ボタンの touch pointerdown で直ちにメニューが開く', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button, { pointerId: 1, pointerType: 'touch' })
    expect(container.querySelector('.caregiver-overlay')).not.toBeNull()
  })

  it('介助者ボタンの pointerdown は window まで伝播しても開いたメニューを閉じない', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button, { pointerId: 1, pointerType: 'mouse' })
    expect(container.querySelector('.caregiver-overlay')).not.toBeNull()
  })

  it('介助者ボタンの pointerdown に続く click でも開いたメニューを閉じない', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button, { pointerId: 1, pointerType: 'touch' })
    fireEvent.click(button)
    expect(container.querySelector('.caregiver-overlay')).not.toBeNull()
  })

  it.each(['Enter', ' '])(
    '介助者ボタンへフォーカスした %s は本人スキャンを実行せず、既定の click でメニューを開ける',
    (key) => {
      const { container } = render(() => <App />)
      const button = container.querySelector('.caregiver-button') as HTMLButtonElement
      button.focus()

      fireEvent.keyDown(button, { key })
      expect(h1Text(container)).not.toBe('緊急です。来てください。')
      fireEvent.click(button) // ブラウザが Enter / Space の既定動作として発火する click

      expect(container.querySelector('.caregiver-overlay')).not.toBeNull()
    },
  )

  it.each(['a', 'AudioVolumeUp'])(
    '介助者ボタンへフォーカスした %s は本人の任意キー入力としてスキャンを決定する',
    (key) => {
      const { container } = render(() => <App />)
      const button = container.querySelector('.caregiver-button') as HTMLButtonElement
      button.focus()

      fireEvent.keyDown(button, { key })

      expect(h1Text(container)).toBe('緊急です。来てください。')
      expect(container.querySelector('.caregiver-overlay')).toBeNull()
    },
  )

  it('介助者メニュー中はパネル内の操作ではスイッチとして効かず、メニューは開いたまま', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.click(button)
    const before = h1Text(container)

    const panel = container.querySelector('.caregiver-panel') as HTMLElement
    fireEvent.pointerDown(panel)
    vi.advanceTimersByTime(10000) // スキャンが進むはずの時間(メニュー中は止まっている)

    expect(container.querySelector('.caregiver-overlay')).not.toBeNull()
    expect(h1Text(container)).toBe(before)
    expect(scanningLabel(container)).toBe('緊急')
  })

  it('M3(b): 介助者メニュー中の keydown はメニューを閉じてホーム先頭から再開する(項目は実行しない)', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.click(button)

    fireEvent.keyDown(window, { key: ' ' })

    expect(container.querySelector('.caregiver-overlay')).toBeNull()
    // その keydown 自体では項目(緊急)は実行されない
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
    // ホーム先頭から再開している(先頭待機中なのでまだ緊急のまま)
    expect(scanningLabel(container)).toBe('緊急')
  })

  it('M3(b): 介助者メニューのパネル外(オーバーレイ背景)へのタップはメニューを閉じてホーム先頭から再開する', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.click(button)

    const overlay = container.querySelector('.caregiver-overlay') as HTMLElement
    fireEvent.pointerDown(overlay)

    expect(container.querySelector('.caregiver-overlay')).toBeNull()
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
    expect(scanningLabel(container)).toBe('緊急')
  })

  it('M3(a): 介助者メニューの無操作タイマーは59,999msでは閉じない', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.click(button)
    expect(container.querySelector('.caregiver-overlay')).not.toBeNull()

    vi.advanceTimersByTime(59999)
    expect(container.querySelector('.caregiver-overlay')).not.toBeNull()
  })

  it('M3(a): 介助者メニューの無操作タイマーは60,000msで閉じ、スキャンを再開する', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.click(button)

    vi.advanceTimersByTime(60000)
    expect(container.querySelector('.caregiver-overlay')).toBeNull()

    // 閉じた後はホーム先頭待機を経てスキャンが進む(index1 は「もう一度」)
    vi.advanceTimersByTime(HEAD_HOLD_MS)
    expect(scanningLabel(container)).toBe('もう一度')
  })

  it('M3(a): パネル内操作があれば60秒の無操作タイマーが延長される', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.click(button)

    vi.advanceTimersByTime(50000)
    const panel = container.querySelector('.caregiver-panel') as HTMLElement
    fireEvent.pointerDown(panel) // 操作でタイマーが延長される

    vi.advanceTimersByTime(50000) // 合計100秒経過だが最後の操作から50秒しか経っていない
    expect(container.querySelector('.caregiver-overlay')).not.toBeNull()
  })

  it('帯の解除ボタンを 2 回押すと緊急表示が消える(#203。介助者メニューを開かずに押せる)', () => {
    const { container } = render(() => <App />)
    fireEvent.keyDown(window, { key: ' ' }) // 緊急選択
    expect(h1Text(container)).toBe('緊急です。来てください。')

    const clearButton = container.querySelector('.emergency-clear') as HTMLElement
    expect(clearButton.textContent).toBe('解除')
    clearByBand(container)

    expect(container.querySelector('.emergency-status')).toBeNull()
    expect(container.querySelector('.emergency-sub')).toBeNull()
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
  })

  // Issue #8: スキャンで目的の項目まで進めて選ぶ(連打無視を過ぎてから押す)
  function selectByLabel(container: HTMLElement, label: string) {
    // 先頭待機が間隔の整数倍でない(既定 2.0 秒 / 間隔 1.5 秒)ので、連打無視を先に過ぎてから 100ms ずつ進めて目的の項目で押す
    vi.advanceTimersByTime(600)
    for (let i = 0; i < 400 && scanningLabel(container) !== label; i += 1)
      vi.advanceTimersByTime(100)
    expect(scanningLabel(container)).toBe(label)
    fireEvent.keyDown(window, { key: ' ' })
  }

  function openCaregiverMenu(container: HTMLElement) {
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.click(button)
  }

  function selectCaregiverTab(root: Element, label: string) {
    const tab = Array.from(root.querySelectorAll('[role="tab"]')).find(
      (t) => t.textContent === label,
    ) as HTMLElement
    expect(tab).toBeTruthy()
    fireEvent.click(tab)
  }

  function clickButton(root: Element, text: string) {
    const target = Array.from(root.querySelectorAll('button')).find((b) =>
      b.textContent?.includes(text),
    ) as HTMLElement
    expect(target).toBeTruthy()
    fireEvent.click(target)
  }

  it('Issue #8: 介助者が追加したフレーズはスキャンで選べ、再読み込み後も保持される', () => {
    const first = render(() => <App />)
    openCaregiverMenu(first.container)
    selectCaregiverTab(first.container, 'フレーズ')
    const editor = first.container.querySelector('.phrase-editor') as HTMLElement
    chooseRadio(editor, '要望')
    clickButton(editor, 'フレーズを追加')
    const rows = editor.querySelectorAll('.phrase-row')
    const inputs = rows[rows.length - 1].querySelectorAll('input')
    fireEvent.input(inputs[0], { target: { value: 'テレビ' } })
    fireEvent.input(inputs[1], { target: { value: 'テレビを見たいです' } })
    // 入力欄での打鍵では介助者メニューが閉じない
    fireEvent.keyDown(inputs[0], { key: 'a' })
    expect(first.container.querySelector('.caregiver-panel')).not.toBeNull()
    clickButton(first.container.querySelector('.caregiver-panel') as HTMLElement, '閉じる')
    first.unmount()
    cleanup()

    const second = render(() => <App />)
    selectByLabel(second.container, '要望')
    selectByLabel(second.container, 'テレビ')
    expect(h1Text(second.container)).toBe('テレビを見たいです')
  })

  it('TC-33 (#203 段階 3): 返事 3 グループへ介助者が足したフレーズは、本人画面の道順で選んで伝えられる', () => {
    const additions: { group: string; label: string; text: string; path: string[] }[] = [
      { group: '返事', label: 'テスト返事', text: 'テスト返事です。', path: ['返事'] },
      {
        group: '返事 › その他',
        label: 'テストその他',
        text: 'テストその他です。',
        path: ['返事', 'その他'],
      },
      {
        group: '返事 › その他 › その他',
        label: 'テスト奥',
        text: 'テスト奥です。',
        path: ['返事', 'その他', 'その他'],
      },
    ]
    const first = render(() => <App />)
    openCaregiverMenu(first.container)
    selectCaregiverTab(first.container, 'フレーズ')
    const editor = first.container.querySelector('.phrase-editor') as HTMLElement
    for (const { group, label, text } of additions) {
      chooseRadio(editor, group)
      clickButton(editor, 'フレーズを追加')
      const rows = editor.querySelectorAll('.phrase-row')
      const inputs = rows[rows.length - 1].querySelectorAll('input')
      fireEvent.input(inputs[0], { target: { value: label } })
      fireEvent.input(inputs[1], { target: { value: text } })
    }
    clickButton(first.container.querySelector('.caregiver-panel') as HTMLElement, '閉じる')
    first.unmount()
    cleanup()

    const second = render(() => <App />)
    for (const { label, text, path } of additions) {
      for (const step of path) selectByLabel(second.container, step)
      selectByLabel(second.container, label)
      expect(h1Text(second.container), label).toBe(text)
    }
  })

  // 入力欄にフォーカスが残ったまま本人がスイッチを押しても、介助者メニューに取り残さない
  function openEditorWithFocusedInput() {
    const view = render(() => <App />)
    openCaregiverMenu(view.container)
    selectCaregiverTab(view.container, 'フレーズ')
    const editor = view.container.querySelector('.phrase-editor') as HTMLElement
    chooseRadio(editor, '要望')
    const input = editor.querySelector('.phrase-row input') as HTMLInputElement
    input.focus()
    return { ...view, input }
  }

  it.each(['a', 'あ', 'Backspace', 'ArrowLeft'])(
    'Issue #8: 入力欄で「%s」を打っても介助者メニューは閉じない',
    (key) => {
      const { container, input } = openEditorWithFocusedInput()
      fireEvent.keyDown(input, { key })
      expect(container.querySelector('.caregiver-panel')).not.toBeNull()
    },
  )

  it.each(['Enter', ' ', 'Tab', 'AudioVolumeUp', 'Escape', 'Unidentified', 'MediaPlayPause'])(
    'Issue #8: 入力欄にフォーカスが残っていても、本人のスイッチ(%s)でメニューは閉じる',
    (key) => {
      const { container, input } = openEditorWithFocusedInput()
      fireEvent.keyDown(input, { key })
      expect(container.querySelector('.caregiver-panel')).toBeNull()
    },
  )

  it('Issue #8: 入力欄での打鍵では無操作60秒の自動クローズを延ばさない', () => {
    const { container, input } = openEditorWithFocusedInput()
    for (let i = 0; i < 8; i += 1) {
      vi.advanceTimersByTime(10000)
      fireEvent.keyDown(input, { key: 'a' })
    }
    expect(container.querySelector('.caregiver-panel')).toBeNull() // 80秒後には閉じている
  })

  it('Issue #8: 表示に使えない言葉は、編集画面に理由が出て、パネル定義には保存しない', () => {
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    selectCaregiverTab(container, 'フレーズ')
    const editor = container.querySelector('.phrase-editor') as HTMLElement
    chooseRadio(editor, '要望')
    const input = editor.querySelector('.phrase-row label:first-child input') as HTMLInputElement
    fireEvent.input(input, { target: { value: 'はい' } })
    expect(editor.querySelector('.caregiver-status[role="note"]')?.textContent).toContain(
      '表示されません',
    )
    // 編集している間は一覧に残るが、保存したパネル定義には入らない(Issue #239 段 2)
    expect(
      (editor.querySelector('.phrase-row label:first-child input') as HTMLInputElement).value,
    ).toBe('はい')
    expect(savedPhrases('requests')?.map((p) => p.label)).not.toContain('はい')
  })

  it('Issue #8/#40: 編集しても戻る・緊急の位置は固定される', () => {
    savePanels({ moodRequest: [{ id: 'c1', label: 'テレビ', text: 'テレビ' }] })
    const { container } = render(() => <App />)
    selectByLabel(container, '要望')
    expect(scanningLabel(container)).toBe('戻る')
    expect(tileLabels(container).slice(0, 3)).toEqual(['戻る', '緊急', 'テレビ'])
  })

  it('Issue #154: 分類ごとの初期化ボタンは無く、フレーズタブの「初期値に戻す」で全分類の編集が戻る', () => {
    const custom = (id: string) => [{ id, label: 'テレビ', text: 'テレビ' }]
    savePanels({
      discomfort: custom('c1'),
      discomfortOther: custom('c2'),
      painLocation: custom('c3'),
      moodRequest: custom('c4'),
      feelings: custom('c5'),
      reply: custom('c6'),
      replyMore: custom('c7'),
      replyMore2: custom('c8'),
    })
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    selectCaregiverTab(container, 'フレーズ')
    const editor = () => container.querySelector('.phrase-editor') as HTMLElement
    const labels = () =>
      Array.from(editor().querySelectorAll('.phrase-row label:first-child input')).map(
        (i) => (i as HTMLInputElement).value,
      )
    const groups = [
      '返事',
      '返事 › その他',
      '返事 › その他 › その他',
      'その他 › 気持ち',
      '不快',
      '不快 › 痛い',
      '不快 › その他',
      '要望',
    ]
    for (const g of groups) {
      chooseRadio(editor(), g)
      expect(labels(), g).toEqual(['テレビ'])
      expect(editor().textContent).not.toContain('この画面を初期値に戻す')
    }
    const reset = () => container.querySelector('.caregiver-reset-button') as HTMLElement
    fireEvent.click(reset())
    fireEvent.click(reset())
    // パネル定義の保存が消え、標準ツリーに戻る(Issue #239 段 2)
    expect(window.localStorage.getItem('libra:panels')).toBeNull()
    for (const g of groups) {
      chooseRadio(editor(), g)
      // 不快 › 痛い(painLocation)の既定は、段階 5 から胸の 1 件だけ(部位はまとまりごとのグループへ)
      expect(labels().length, g).toBeGreaterThanOrEqual(g === '不快 › 痛い' ? 1 : 2)
      expect(labels(), g).not.toContain('テレビ')
    }
  })

  it('Issue #239 段 2: 8 マスを超えるパネル定義は読み込まず、標準ツリーで開く', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({
      id: `c${i}`,
      label: `L${i}`,
      text: `T${i}`,
    }))
    // savePanels は検査をしない。読み込むとき(起動のたび)の検査で落ちる
    savePanels({ moodRequest: many })
    const { container } = render(() => <App />)
    selectByLabel(container, '要望')
    expect(tileLabels(container)).not.toContain('L0')
    expect(tileLabels(container)).toContain('トイレ')
  })

  it('Issue #6: 下限0.5秒で、0.2秒のキー押下は無視され0.6秒の押下は下限到達時点で決定される', () => {
    window.localStorage.setItem('libra', JSON.stringify({ minHoldMs: 500 }))
    const { container } = render(() => <App />)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(200)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(1000)
    expect(h1Text(container)).not.toBe('緊急です。来てください。')

    // カーソルはまだ先頭(緊急)。押し始めの項目が下限に達した時点(keyUp より前)で決定される
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(499)
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
    vi.advanceTimersByTime(1)
    expect(h1Text(container)).toBe('緊急です。来てください。')
  })

  it('Issue #6: タップ(pointerdown/pointerup)にも同じ下限が効く', () => {
    window.localStorage.setItem('libra', JSON.stringify({ minHoldMs: 500 }))
    const { container } = render(() => <App />)
    const emergencyTile = container.querySelector('.tile-emergency') as HTMLElement
    fireEvent.pointerDown(emergencyTile, { pointerId: 1 })
    vi.advanceTimersByTime(200)
    fireEvent.pointerUp(document.body, { pointerId: 1 })
    vi.advanceTimersByTime(1000)
    expect(h1Text(container)).not.toBe('緊急です。来てください。')

    fireEvent.pointerDown(emergencyTile, { pointerId: 1 })
    vi.advanceTimersByTime(600)
    fireEvent.pointerUp(document.body, { pointerId: 1 })
    expect(h1Text(container)).toBe('緊急です。来てください。')
  })

  it('Issue #6: 離して決定モードで blur すると、離しても決定しない', () => {
    window.localStorage.setItem('libra', JSON.stringify({ activateOn: 'release' }))
    const { container } = render(() => <App />)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    fireEvent.blur(window)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
  })

  it('Issue #6: 押している間に項目の並びが変わったら、同じ位置の別の項目を実行せず無視する', () => {
    window.localStorage.setItem('libra', JSON.stringify({ activateOn: 'release' }))
    const { container } = render(() => <App />)
    // 押している指/キーと別の入力(タイルの直接タップ)で画面を進める
    const tapTile = (label: string) => {
      vi.advanceTimersByTime(600) // 連打無視を超える
      const target = Array.from(container.querySelectorAll<HTMLElement>('.tile')).find(
        (el) => el.querySelector('.tile-label')?.textContent === label,
      ) as HTMLElement
      fireEvent.pointerDown(target, { pointerId: 7 })
      fireEvent.pointerUp(target.isConnected ? target : document.body, { pointerId: 7 })
    }
    tapTile('緊急') // → 緊急詳細: 戻る,息ができない,胸が痛い,…
    vi.advanceTimersByTime(HEAD_HOLD_MS) // index1=息ができない
    expect(scanningLabel(container)).toBe('息ができない')
    fireEvent.keyDown(window, { key: ' ', code: 'Space' }) // 息ができない(index1)で押し始める
    tapTile('息ができない') // 別の入力で息ができないを伝える → home
    tapTile('緊急') // 同じ緊急詳細へ戻る。息ができないは候補から消え、index1 は「胸が痛い」
    expect(tileLabels(container).slice(0, 2)).toEqual(['戻る', '胸が痛い'])
    vi.advanceTimersByTime(600)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    expect(container.querySelector('.emergency-details')?.textContent).not.toContain('胸が痛い')
    expect(tileLabels(container).slice(0, 2)).toEqual(['戻る', '胸が痛い']) // 画面も変わらない
  })

  it('Issue #6: 離して決定モードでは押下中は実行されず、離した時点で実行される', () => {
    window.localStorage.setItem('libra', JSON.stringify({ activateOn: 'release' }))
    const { container } = render(() => <App />)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' }) // index0=緊急
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
    vi.advanceTimersByTime(100)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    expect(h1Text(container)).toBe('緊急です。来てください。')
  })

  // Issue #12: 痛みの強さ・快/要望・気分
  it('Issue #12/#203: 不快→痛い→胸→とても は、緊急に合流して帯に「胸がとても痛い」が入る(伝達欄は変わらない)', () => {
    const { container } = render(() => <App />)
    selectByLabel(container, '不快')
    selectByLabel(container, '痛い')
    selectByLabel(container, '胸')
    expect(tileLabels(container)).toEqual(['戻る', '緊急', '場所だけ', '少し', 'かなり', 'とても'])
    expect(container.querySelector('.emergency-status')).toBeNull() // まだ緊急ではない
    selectByLabel(container, 'とても')
    expect(h1Text(container)).toBe('緊急です。来てください。')
    expect(container.querySelector('.emergency-details')?.textContent).toBe('胸がとても痛い')
    expect(document.documentElement.dataset.messageTone).toBe('neutral') // 伝達欄は赤くならない
    expect(scanningLabel(container)).toBe('緊急') // ホーム先頭に戻る
  })

  it('Issue #12: 場所だけでも伝達できる(強さを選ばなくてよい)', () => {
    const { container } = render(() => <App />)
    selectByLabel(container, '不快')
    selectByLabel(container, '痛い')
    selectByLabel(container, '頭・首')
    selectByLabel(container, '頭')
    selectByLabel(container, '場所だけ')
    expect(h1Text(container)).toBe('頭が痛いです。')
  })

  it('Issue #12/#44/#203: 緊急中の赤い痛みは緊急状態の詳細に足され、直前の伝達は変わらない', () => {
    const { container } = render(() => <App />)
    fireEvent.keyDown(window, { key: ' ' }) // 緊急
    selectByLabel(container, '戻る') // home へ
    selectByLabel(container, '不快')
    selectByLabel(container, '痛い')
    selectByLabel(container, '胸')
    selectByLabel(container, 'とても')
    expect(h1Text(container)).toBe('緊急です。来てください。')
    expect(container.querySelector('.emergency-details')?.textContent).toBe('胸がとても痛い')
    expect((container.querySelector('.message-panel h1') as HTMLElement).hidden).toBe(true)
  })

  // 段階 5 で戻るが 2 回になったぶん重いので、明示的なタイムアウト(60 秒)を付ける
  it('Issue #12/#40: 強さの画面は戻るが先頭で、痛い場所へ戻れる', { timeout: 60_000 }, () => {
    const { container } = render(() => <App />)
    selectByLabel(container, '不快')
    selectByLabel(container, '痛い')
    selectByLabel(container, 'おなか・お尻')
    selectByLabel(container, 'おなか')
    expect(scanningLabel(container)).toBe('戻る')
    selectByLabel(container, '戻る')
    // 段階 5(#203)では強さの「戻る」は部位を選んだまとまりの画面へ戻る(旧仕様は痛い場所へ直接)。
    // 痛い場所の画面へは、そこからもう一度戻る
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      'みぞおち',
      'おなか',
      '下腹',
      'お尻',
      '陰部',
      '管・傷のところ',
    ])
    selectByLabel(container, '戻る')
    expect(tileLabels(container)).toContain('おなか・お尻') // 痛い場所の一覧(まとまり)
  })

  it('Issue #12/#93・#203 段階 3: 返事の「続けて」を選ぶと伝わる', () => {
    const { container } = render(() => <App />)
    selectByLabel(container, '返事')
    selectByLabel(container, '続けて')
    expect(h1Text(container)).toBe('続けてください。')
  })

  it('Issue #12/#93・#203 段階 3: 返事 → その他 → 大丈夫 の順で伝わる(大丈夫は要望から移った)', () => {
    const first = render(() => <App />)
    selectByLabel(first.container, '返事')
    selectByLabel(first.container, 'その他')
    selectByLabel(first.container, '大丈夫')
    expect(h1Text(first.container)).toBe('大丈夫です。')
    first.unmount()
    cleanup()
    // 気分(不安・さみしい・落ち着かない)は段階 6 で その他 › 気持ち へ移るまで画面への入口が無いため、
    // ここでは辿らない(画面・フレーズ自体は menus/phrases のテストで残っていることを確かめる)
  })

  // Issue #13: 本人への触覚フィードバック(はい/いいえ・緊急・解除が区別できる)
  const vibrateMock = () => (navigator as unknown as { vibrate: ReturnType<typeof vi.fn> }).vibrate
  const lastVibration = () => {
    const calls = vibrateMock().mock.calls
    return calls[calls.length - 1]?.[0]
  }

  it('Issue #219: はい・いいえを選んでも振動しない(自分の操作への合図は出さない)', () => {
    const { container } = render(() => <App />)
    vibrateMock().mockClear()
    selectByLabel(container, 'はい')
    expect(vibrateMock()).not.toHaveBeenCalled()
    vi.advanceTimersByTime(HEAD_HOLD_MS)
    selectByLabel(container, 'いいえ')
    expect(vibrateMock()).not.toHaveBeenCalled()
  })

  it('Issue #219: 画面遷移(受理)では振動せず、緊急は専用パターン', () => {
    const { container } = render(() => <App />)
    vibrateMock().mockClear()
    selectByLabel(container, '不快')
    expect(vibrateMock()).not.toHaveBeenCalled()
    selectByLabel(container, '緊急')
    expect(lastVibration()).toEqual(HAPTIC_PATTERNS.emergency)
  })

  it('Issue #219: 黄色い枠が移るたびに合図が出る(既定は音だけ。振動は出ない)', () => {
    const { container } = render(() => <App />)
    resumeToneAudioContext() // 実アプリは最初の pointerdown で呼ぶ
    oscillatorStartCount = 0
    vibrateMock().mockClear()
    vi.advanceTimersByTime(HEAD_HOLD_MS) // 緊急 → もう一度
    expect(oscillatorStartCount).toBeGreaterThan(0)
    expect(vibrateMock()).not.toHaveBeenCalled()
    expect(scanningLabel(container)).toBe('もう一度')
  })

  it('Issue #219: 知らせ方「音の代わりに振動」では、枠が移るたびに振動し、音は出ない', () => {
    window.localStorage.setItem('libra', JSON.stringify({ scanSignalMode: 'vibration' }))
    const { container } = render(() => <App />)
    resumeToneAudioContext()
    oscillatorStartCount = 0
    vibrateMock().mockClear()
    vi.advanceTimersByTime(HEAD_HOLD_MS) // 緊急 → もう一度
    expect(lastVibration()).toEqual(HAPTIC_PATTERNS.scanMove)
    expect(oscillatorStartCount).toBe(0)
    expect(scanningLabel(container)).toBe('もう一度')
  })

  it('Issue #219: 知らせ方「知らせない」では、枠が移っても音も振動も出ない', () => {
    window.localStorage.setItem('libra', JSON.stringify({ scanSignalMode: 'off' }))
    render(() => <App />)
    resumeToneAudioContext()
    oscillatorStartCount = 0
    vibrateMock().mockClear()
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS)
    expect(oscillatorStartCount).toBe(0)
    expect(vibrateMock()).not.toHaveBeenCalled()
  })

  it('Issue #219: 緊急の間は、枠が移っても合図を出さない(周期の振動だけ)', () => {
    window.localStorage.setItem('libra', JSON.stringify({ scanSignalMode: 'both' }))
    const { container } = render(() => <App />)
    resumeToneAudioContext()
    fireEvent.keyDown(window, { key: ' ' }) // 緊急
    oscillatorStartCount = 0
    vibrateMock().mockClear()
    vi.advanceTimersByTime(HEAD_HOLD_MS) // 枠は移るが、合図は出ない
    expect(oscillatorStartCount).toBe(0)
    expect(vibrateMock()).not.toHaveBeenCalled()
    expect(scanningLabel(container)).not.toBe('戻る')
  })

  it('Issue #13: 緊急の呼び出し中は警告音と同じ周期で振動し、解除で専用パターンが出て止まる', () => {
    const { container } = render(() => <App />)
    fireEvent.keyDown(window, { key: ' ' }) // 緊急
    vibrateMock().mockClear()
    vi.advanceTimersByTime(3000)
    expect(lastVibration()).toEqual(HAPTIC_PATTERNS.emergencyActive)

    clearByBand(container)
    expect(lastVibration()).toEqual(HAPTIC_PATTERNS.cleared)
    vibrateMock().mockClear()
    vi.advanceTimersByTime(10000)
    expect(vibrateMock()).not.toHaveBeenCalled()
  })

  it('Issue #13・#219: 緊急中に本人が「はい」を選んでも振動は出ず、入力の直後は周期の振動も重ならない', () => {
    const { container } = render(() => <App />)
    fireEvent.keyDown(window, { key: ' ' }) // 緊急 → urgentDetail
    selectByLabel(container, '戻る') // home へ
    vibrateMock().mockClear()
    selectByLabel(container, 'はい')
    // はいを選んでも振動は出ない(自分の操作への合図は無い)。出るのは緊急まわりの振動だけ
    for (const call of vibrateMock().mock.calls) {
      expect([HAPTIC_PATTERNS.emergency, HAPTIC_PATTERNS.emergencyActive]).toContainEqual(call[0])
    }
    vi.advanceTimersByTime(2900) // 周期(3秒)が来ても、本人の入力の直後には出さない
    expect(lastVibration()).not.toEqual(HAPTIC_PATTERNS.emergencyActive)
    vi.advanceTimersByTime(3200)
    expect(lastVibration()).toEqual(HAPTIC_PATTERNS.emergencyActive) // その後は周期の振動に戻る
  })

  it('Issue #13: 設定の強さが緊急の振動パターンに反映され、OFF なら緊急でも振動しない', () => {
    window.localStorage.setItem('libra', JSON.stringify({ hapticsStrength: 'strong' }))
    const strong = render(() => <App />)
    selectByLabel(strong.container, '緊急')
    expect(lastVibration()).toEqual(feedbackPattern('emergency', 'strong'))
    strong.unmount()
    cleanup()

    window.localStorage.setItem('libra', JSON.stringify({ hapticsEnabled: false }))
    vibrateMock().mockClear()
    const off = render(() => <App />)
    selectByLabel(off.container, '緊急')
    expect(vibrateMock()).not.toHaveBeenCalled()
  })

  it('Issue #219: 触覚OFFで音声モードが「効果音だけ」でも、伝達では振動しない(旧来の 35ms の振動は廃止)', () => {
    window.localStorage.setItem(
      'libra',
      JSON.stringify({ hapticsEnabled: false, voiceMode: 'tone' }),
    )
    const { container } = render(() => <App />)
    vibrateMock().mockClear()
    selectByLabel(container, 'はい')
    expect(vibrateMock()).not.toHaveBeenCalled()
  })

  it('Issue #219: 触覚ONでは、音声モード「効果音だけ」でもはい/いいえで振動しない', () => {
    window.localStorage.setItem('libra', JSON.stringify({ voiceMode: 'tone' }))
    const { container } = render(() => <App />)
    vibrateMock().mockClear()
    selectByLabel(container, 'はい')
    expect(vibrateMock()).not.toHaveBeenCalled()
  })

  it('知らせ方: 振動 OFF でも「音と振動」タブに知らせ方の欄が出て、隠れるのは振動の強さだけ', () => {
    window.localStorage.setItem('libra', JSON.stringify({ hapticsEnabled: false }))
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    selectCaregiverTab(container, '音と振動')
    const panel = container.querySelector('.caregiver-tabpanel') as HTMLElement
    const groups = Array.from(panel.querySelectorAll('[role="radiogroup"]'))
    const groupLabels = groups.map(
      (g) => document.getElementById(g.getAttribute('aria-labelledby') ?? '')?.textContent,
    )
    expect(groupLabels).toContain('音声モード')
    expect(groupLabels).toContain('枠が移るときの知らせ方')
    expect(groupLabels).not.toContain('振動の強さ')
    const signalGroup = groups.find(
      (g) =>
        document.getElementById(g.getAttribute('aria-labelledby') ?? '')?.textContent ===
        '枠が移るときの知らせ方',
    ) as HTMLElement
    expect(signalGroup.querySelectorAll('input[type="radio"]')).toHaveLength(4)
    // チェックボックスは「振動を使う」の 1 つだけ
    expect(panel.querySelectorAll('input[type="checkbox"]')).toHaveLength(1)
    chooseRadio(signalGroup, '知らせない')
    const s = JSON.parse(window.localStorage.getItem('libra') ?? '{}')
    expect(s.scanSignalMode).toBe('off')
    expect(s.hapticsEnabled).toBe(false)
  })

  it('知らせ方「音の代わりに振動」: 振動できない端末では、枠が移ると音で代替する', () => {
    window.localStorage.setItem(
      'libra',
      JSON.stringify({ voiceMode: 'off', scanSignalMode: 'vibration' }),
    )
    delete (navigator as unknown as { vibrate?: unknown }).vibrate
    resumeToneAudioContext()
    render(() => <App />)
    oscillatorStartCount = 0
    vi.advanceTimersByTime(HEAD_HOLD_MS) // 枠が移る
    expect(oscillatorStartCount).toBeGreaterThan(0)
  })

  it('知らせ方「知らせない」: 振動できない端末でも枠の移動で音は鳴らず、伝達の読み上げはされる', () => {
    window.localStorage.setItem(
      'libra',
      JSON.stringify({ voiceMode: 'full', scanSignalMode: 'off' }),
    )
    delete (navigator as unknown as { vibrate?: unknown }).vibrate
    resumeToneAudioContext()
    const { container } = render(() => <App />)
    oscillatorStartCount = 0
    const speak = (window as unknown as { speechSynthesis: { speak: ReturnType<typeof vi.fn> } })
      .speechSynthesis.speak
    speak.mockClear()
    selectByLabel(container, 'はい')
    expect(oscillatorStartCount).toBe(0)
    expect(speak).toHaveBeenCalled()
  })

  it('旧キーだけの保存値で設定を変えると、保存される JSON に旧キーが残らない', () => {
    window.localStorage.setItem(
      'libra',
      JSON.stringify({
        hapticSoundMode: 'never',
        hapticSoundAlso: true,
        hapticSoundWhenVoiceOff: true,
      }),
    )
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    selectCaregiverTab(container, '音と振動')
    const panel = container.querySelector('.caregiver-tabpanel') as HTMLElement
    chooseRadio(panel, '全部読む')
    const s = JSON.parse(window.localStorage.getItem('libra') ?? '{}')
    // Issue #219: 旧 hapticSoundMode は引き継がない(後方互換なし)。既定の sound から始める
    expect(s.scanSignalMode).toBe('sound')
    expect(s).not.toHaveProperty('hapticSoundMode')
    expect(s).not.toHaveProperty('hapticSoundAlso')
    expect(s).not.toHaveProperty('hapticSoundWhenVoiceOff')
  })

  // Issue #14: モールス。押している長さが符号になる(短い=・、長い=－)
  function tap(ms: number) {
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(ms)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(150)
  }
  const DOT = 100
  const DASH = 600
  function sendCode(code: string) {
    for (const symbol of code) tap(symbol === '.' ? DOT : DASH)
  }
  function enterMorse() {
    window.localStorage.setItem('libra', JSON.stringify({ morseEnabled: true }))
    const view = render(() => <App />)
    selectByLabel(view.container, 'その他')
    selectByLabel(view.container, '文字盤')
    selectByLabel(view.container, 'モールス')
    expect(view.container.querySelector('.morse-panel')).not.toBeNull()
    return view
  }
  const morseTextOf = (container: HTMLElement) =>
    container.querySelector('.morse-text')?.textContent ?? ''

  it('Issue #14: 既定ではホームにモールスの入口が出ない', () => {
    const { container } = render(() => <App />)
    expect(tileLabels(container)).not.toContain('モールス')
  })

  it('Issue #14: ON にすると入口が出て、短押し・長押しで「めかね」を入力できる', () => {
    const { container } = enterMorse()
    for (const code of ['-...-', '.-..', '--.-']) {
      sendCode(code)
      vi.advanceTimersByTime(1600) // 文字の確定
    }
    expect(morseTextOf(container)).toBe('めかね')
  })

  it('Issue #14: モールス中はスキャンのカーソルが動かず、押下は項目を選ばない', () => {
    const { container } = enterMorse()
    const before = scanningLabel(container)
    vi.advanceTimersByTime(10000)
    expect(scanningLabel(container)).toBe(before) // カーソルは動かない
    expect(container.querySelector('.grid-board.is-hidden')).not.toBeNull()
    sendCode('.-')
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
    expect(container.querySelector('.morse-panel')).not.toBeNull()
  })

  it('Issue #57: SOS(・・・－－－・・・)で、確定を待たず即緊急(警告音は鳴らない)', () => {
    const { container } = enterMorse()
    oscillatorStartCount = 0
    sendCode('...---..')
    expect(h1Text(container)).not.toBe('緊急です。来てください。') // 8つではまだ
    sendCode('.')
    expect(h1Text(container)).toBe('緊急です。来てください。')
    expect(oscillatorStartCount).toBe(0)
    expect(container.querySelector('.morse-panel')).toBeNull() // スキャンの緊急詳細へ
    expect(scanningLabel(container)).toBe('戻る')
  })

  it('Issue #14: ゆっくり押す人(0.9秒押して0.7秒空ける)でも、SOSで緊急に届く', () => {
    const { container } = enterMorse()
    for (const symbol of '...---...') {
      fireEvent.keyDown(window, { key: ' ', code: 'Space' })
      vi.advanceTimersByTime(symbol === '-' ? 900 : 100)
      fireEvent.keyUp(window, { key: ' ', code: 'Space' })
      vi.advanceTimersByTime(700)
    }
    expect(h1Text(container)).toBe('緊急です。来てください。')
  })

  it('Issue #14: 介助者メニューを開いている間は、裏で語の区切りが入ったり自動復帰したりしない', () => {
    const { container } = enterMorse()
    sendCode('.-')
    vi.advanceTimersByTime(1500) // 文字を確定してからメニューを開く
    openCaregiverMenu(container)
    expect(morseTextOf(container)).toBe('い')
    vi.advanceTimersByTime(40000) // 語の区切り(4秒)も無操作の復帰(30秒)も、裏では進まない
    expect(morseTextOf(container)).toBe('い')
    expect(container.querySelector('.morse-panel')).not.toBeNull()
  })

  it('Issue #14: 直前に誤って符号が入って確定されていても、続けてSOSで緊急になる', () => {
    const { container } = enterMorse()
    sendCode('-.')
    vi.advanceTimersByTime(1600) // 誤符号を確定(文字の切れ目)
    sendCode('...---...')
    expect(h1Text(container)).toBe('緊急です。来てください。')
  })

  it('Issue #57: 前の符号から休まず続けた「誤符号+SOS」でも、緊急になる(確定を待たなくてよい)', () => {
    const { container } = enterMorse()
    sendCode('-.')
    sendCode('...---...')
    expect(h1Text(container)).toBe('緊急です。来てください。')
  })

  it('Issue #57: 「かぜ」(か・せ・゛)を打っても、符号の連結が SOS を含むだけでは緊急にならない', () => {
    const { container } = enterMorse()
    for (const code of ['.-..', '.---.', '..']) {
      sendCode(code)
      vi.advanceTimersByTime(1600)
    }
    expect(morseTextOf(container).trim()).toBe('かぜ')
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
  })

  it('Issue #57: 文字ごとに休んで(確定して)打った SOS(ら・れ・ら)は数えず、緊急にならない', () => {
    const { container } = enterMorse()
    for (const code of ['...', '---', '...']) {
      sendCode(code)
      vi.advanceTimersByTime(1600)
    }
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
    expect(morseTextOf(container).replace('　', '')).toBe('られら')
    expect(container.querySelector('.morse-panel')).not.toBeNull()
  })

  it('Issue #57: 誤符号を休んで確定したあとの SOS で緊急になり、確定済みの文字は残る', () => {
    const { container } = enterMorse()
    sendCode('.-')
    vi.advanceTimersByTime(1600)
    expect(morseTextOf(container).trim()).toBe('い')
    sendCode('...---...')
    expect(h1Text(container)).toBe('緊急です。来てください。')
    selectByLabel(container, '戻る')
    selectByLabel(container, 'その他')
    selectByLabel(container, '文字盤')
    selectByLabel(container, 'モールス')
    expect(morseTextOf(container).trim()).toBe('い')
  })

  it('Issue #14: 短押し5つ+待つ でスキャンへ戻り、入力途中の文字列は残る', () => {
    const { container } = enterMorse()
    sendCode('.-')
    vi.advanceTimersByTime(1600)
    expect(morseTextOf(container)).toBe('い')
    sendCode('.....')
    vi.advanceTimersByTime(1600)
    expect(container.querySelector('.morse-panel')).toBeNull()
    expect(scanningLabel(container)).toBe('緊急') // スキャンが再開している
    selectByLabel(container, 'その他')
    selectByLabel(container, '文字盤')
    selectByLabel(container, 'モールス')
    expect(morseTextOf(container)).toBe('い')
  })

  it('Issue #14: 無操作が続くと、本人が取り残されずスキャンへ戻る', () => {
    const { container } = enterMorse()
    vi.advanceTimersByTime(30500)
    expect(container.querySelector('.morse-panel')).toBeNull()
    expect(scanningLabel(container)).toBe('緊急')
  })

  it('Issue #14: 確定の符号で入力した文字列を伝達として表示しホームへ戻る', () => {
    const { container } = enterMorse()
    sendCode('.-')
    vi.advanceTimersByTime(1600)
    sendCode('.-.-.-')
    vi.advanceTimersByTime(1600)
    expect(h1Text(container)).toBe('い')
    expect(container.querySelector('.morse-panel')).toBeNull()
  })

  it('Issue #14: 押している間は符号の見込みを表示する', () => {
    const { container } = enterMorse()
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(700)
    expect(container.querySelector('.morse-code.holding')).not.toBeNull()
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    expect(container.querySelector('.morse-code.holding')).toBeNull()
  })

  it('Issue #14: 介助者メニューにモールスの設定が出る(ON のときだけ時間の設定)', () => {
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    selectCaregiverTab(container, 'モールス')
    const panel = container.querySelector('.caregiver-panel') as HTMLElement
    expect(panel.textContent).toContain('モールス入力を使う')
    expect(panel.textContent).not.toContain('長押しの境目')
    const checkbox = Array.from(panel.querySelectorAll('label'))
      .find((l) => l.textContent?.includes('モールス入力を使う'))
      ?.querySelector('input') as HTMLInputElement
    fireEvent.click(checkbox)
    expect(panel.textContent).toContain('長押しの境目')
    expect(JSON.parse(window.localStorage.getItem('libra') ?? '{}').morseEnabled).toBe(true)
  })

  // Issue #57: 緊急=SOS。案内は常時表示し、時間は設定値に追従する
  function enterMorseWith(settings: Record<string, unknown>) {
    window.localStorage.setItem('libra', JSON.stringify({ morseEnabled: true, ...settings }))
    const view = render(() => <App />)
    selectByLabel(view.container, 'その他')
    selectByLabel(view.container, '文字盤')
    selectByLabel(view.container, 'モールス')
    expect(view.container.querySelector('.morse-panel')).not.toBeNull()
    return view
  }
  // 空白(全角含む)の幅の違いは見ない
  const legendOf = (container: HTMLElement) =>
    (container.querySelector('.morse-legend')?.textContent ?? '').replace(/\s+/g, ' ')

  it('Issue #57: モールス画面の案内は押下なしで常時表示され、全項目の文言がある(既定値)', () => {
    const { container } = enterMorse()
    const text = legendOf(container)
    for (const phrase of [
      '短く押す＝短点「・」',
      '0.5秒以上押す＝長点「－」',
      '緊急＝SOS ・・・ －－－ ・・・。休まず続けて打つと、待たずにすぐ緊急になる。1.5秒休むと、最初から数え直す。',
      '・・・・・ ・を5つ → 待つとパネルで選ぶ画面へ戻る',
      '・・・・・・ ・を6つ → 待つと1字消す',
      '・－・－・－ → 待つと確定して伝える',
      '1.5秒押さないと、1文字が決まる',
      '4.0秒押さないと、語の区切りが入る',
      '30秒何も押さないと、パネルで選ぶ画面へ戻る',
      '10秒を超えて押しっぱなしの入力は、数えない',
    ]) {
      expect(text).toContain(phrase)
    }
    expect(container.querySelectorAll('.morse-legend li').length).toBe(9)
    expect(text).not.toContain('押下は数えない') // 押す時間の下限(#6)が0のときは出さない
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u) // 絵文字なし
  })

  it('Issue #57: 案内は入力中・押下中・時間経過のあとも隠れない', () => {
    const { container } = enterMorse()
    const before = legendOf(container)
    sendCode('.-')
    expect(legendOf(container)).toBe(before)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(700)
    expect(legendOf(container)).toBe(before)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(5000)
    expect(legendOf(container)).toBe(before)
    // 時間経過で文字(・－ + 押下中の－ = や)が確定しても、案内は文字列に置き換わらず併存する
    expect(morseTextOf(container).trim()).toBe('や')
  })

  it('Issue #57: 設定(文字確定・語の区切り・長押しの境目)を変えると、案内の秒数が追従する', () => {
    const { container } = enterMorseWith({
      morseDashMs: 800,
      morseLetterGapMs: 2500,
      morseWordGapMs: 6000,
    })
    const text = legendOf(container)
    expect(text).toContain('0.8秒以上押す＝長点「－」')
    expect(text).toContain('2.5秒押さないと、1文字が決まる')
    expect(text).toContain('2.5秒休むと、最初から数え直す') // SOS の数え直しも文字の確定時間に追従
    expect(text).toContain('6.0秒押さないと、語の区切りが入る')
    expect(text).not.toContain('0.5秒以上押す')
    expect(text).toContain('緊急＝SOS') // 設定を変えても緊急の案内は消えない
  })

  it('Issue #57: 押す時間の下限(#6)が大きいと、長押しの境目の秒数はそれに従って長く表示される', () => {
    // 下限 1 秒では、スキャンの選択も 1 秒以上押す必要がある
    window.localStorage.setItem('libra', JSON.stringify({ morseEnabled: true, minHoldMs: 1000 }))
    const { container } = render(() => <App />)
    // 先頭待機が間隔の整数倍でないので、100ms ずつ進めて目的の項目で押す
    vi.advanceTimersByTime(600)
    // モールスは #239 段 3 で「その他」› 文字盤 の中へ移ったので、まず「その他」、次に「文字盤」を選ぶ(下限以上の長押しで)
    for (let i = 0; i < 400 && scanningLabel(container) !== 'その他'; i += 1)
      vi.advanceTimersByTime(100)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(1100)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(600)
    for (let i = 0; i < 400 && scanningLabel(container) !== '文字盤'; i += 1)
      vi.advanceTimersByTime(100)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(1100)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(600)
    for (let i = 0; i < 400 && scanningLabel(container) !== 'モールス'; i += 1)
      vi.advanceTimersByTime(100)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(1100)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(100)
    expect(container.querySelector('.morse-panel')).not.toBeNull()
    // 実効の境目 = 1000 + 100ms
    expect(legendOf(container)).toContain('1.1秒以上押す＝長点「－」')
  })

  it('Issue #57: 押す時間の下限(#6)があるときだけ「◯秒未満の短押しは数えない」が出て、設定に追従する', () => {
    window.localStorage.setItem('libra', JSON.stringify({ morseEnabled: true, minHoldMs: 800 }))
    const { container } = render(() => <App />)
    // 先頭待機が間隔の整数倍でないので、100ms ずつ進めて目的の項目で押す
    vi.advanceTimersByTime(600)
    // モールスは #239 段 3 で「その他」› 文字盤 の中へ移ったので、まず「その他」、次に「文字盤」を選ぶ(下限以上の長押しで)
    for (let i = 0; i < 400 && scanningLabel(container) !== 'その他'; i += 1)
      vi.advanceTimersByTime(100)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(900)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(600)
    for (let i = 0; i < 400 && scanningLabel(container) !== '文字盤'; i += 1)
      vi.advanceTimersByTime(100)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(900)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(600)
    for (let i = 0; i < 400 && scanningLabel(container) !== 'モールス'; i += 1)
      vi.advanceTimersByTime(100)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(900)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    vi.advanceTimersByTime(100)
    expect(container.querySelector('.morse-panel')).not.toBeNull()
    expect(legendOf(container)).toContain('0.8秒未満の短押しは数えない')
    expect(container.querySelectorAll('.morse-legend li').length).toBe(10)
  })

  it('Issue #57: 語の区切りの設定は文字確定+0.5秒以上に補正され、案内もそれに従う', () => {
    const { container } = enterMorseWith({ morseLetterGapMs: 3000, morseWordGapMs: 1500 })
    expect(legendOf(container)).toContain('3.0秒押さないと、1文字が決まる')
    expect(legendOf(container)).toContain('3.5秒押さないと、語の区切りが入る')
  })

  it('Issue #57: SOS の途中で文字の確定時間の手前(1.4秒)まで休んでも、続きで緊急になる', () => {
    const { container } = enterMorse()
    sendCode('...')
    vi.advanceTimersByTime(1250) // sendCode 末尾の 150ms と合わせて 1.4 秒
    expect(morseTextOf(container).trim()).toBe('')
    sendCode('---...')
    expect(h1Text(container)).toBe('緊急です。来てください。')
  })

  it('Issue #57: 文字の確定時間(1.5秒)を超えて休むと数え直しになり、続きだけでは緊急にならない', () => {
    const { container } = enterMorse()
    sendCode('...')
    vi.advanceTimersByTime(1600)
    expect(morseTextOf(container)).toBe('ら')
    sendCode('---...')
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
    expect(container.querySelector('.morse-panel')).not.toBeNull()
  })

  it('Issue #57: 旧・緊急の「－」5つでは緊急にならない', () => {
    const { container } = enterMorse()
    sendCode('-----')
    vi.advanceTimersByTime(1600)
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
    expect(container.querySelector('.morse-panel')).not.toBeNull()
  })

  it('Issue #57: ・6つ(1字消す)を確定した直後の「---...」では緊急にならない', () => {
    const { container } = enterMorse()
    sendCode('.-')
    vi.advanceTimersByTime(1600)
    sendCode('......')
    vi.advanceTimersByTime(1600)
    expect(morseTextOf(container).trim()).toBe('')
    sendCode('---...')
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
    expect(container.querySelector('.morse-panel')).not.toBeNull()
  })

  it('Issue #57: 介助者メニューのモールス注意書きに、SOSも出せない旨がある', () => {
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    selectCaregiverTab(container, 'モールス')
    const panel = container.querySelector('.caregiver-panel') as HTMLElement
    expect(panel.textContent).toContain('緊急のSOSも出せません')
  })

  it('?dev なしでは数字キー "3" はカーソル位置の項目を実行する(直接ジャンプしない)', () => {
    const { container } = render(() => <App />)
    // カーソルは index0(緊急)。"3"キーは index2(いいえ)への直接ジャンプではなく
    // カーソル位置(緊急)を実行するはず
    fireEvent.keyDown(window, { key: '3' })
    expect(h1Text(container)).toBe('緊急です。来てください。')
  })

  it('M1: 押下→画面遷移→連打無視区間内の2回目は遷移先の先頭を誤って実行しない', () => {
    const { container } = render(() => <App />)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // home index2=はい
    fireEvent.keyDown(window, { key: ' ' }) // はい選択 → home先頭(緊急)へ遷移
    expect(h1Text(container)).toBe('はい。')

    vi.advanceTimersByTime(100) // debounceMs(500)未満
    fireEvent.keyDown(window, { key: ' ' }) // 連打: 遷移先の先頭(緊急)を誤って実行してはいけない
    expect(h1Text(container)).toBe('はい。')
    expect(h1Text(container)).not.toBe('緊急です。来てください。')
  })

  it('S4/#40: 聴覚スキャンON時、画面遷移直後に先頭項目(通常は戻る)を読む', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button)
    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000) // メニューが開く
    selectCaregiverTab(container, '選び方')
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement
    fireEvent.click(checkbox) // 聴覚スキャンON
    const closeButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === '閉じる',
    ) as HTMLElement
    fireEvent.click(closeButton) // home へ戻る(この goTo は検証対象外)

    const speak = (window as unknown as { speechSynthesis: { speak: ReturnType<typeof vi.fn> } })
      .speechSynthesis.speak as ReturnType<typeof vi.fn>
    speak.mockClear()

    // home: 0緊急,1もう一度,2はい,3いいえ,4快→,5不快→,... index5まで進めて不快へ遷移する
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS * 4)
    expect(scanningLabel(container)).toBe('不快')
    fireEvent.keyDown(window, { key: ' ' }) // discomfort へ遷移(goTo)

    expect(speak).toHaveBeenCalled()
    const lastUtterance = speak.mock.calls[speak.mock.calls.length - 1][0] as { text: string }
    expect(lastUtterance.text).toBe('戻る')
  })

  it('Issue #3 追加指示: navigate タイルの聴覚スキャン読み上げはラベルのみ(山形アイコン・予告の記号は読まない)', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button)
    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000)
    selectCaregiverTab(container, '選び方')
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement
    fireEvent.click(checkbox) // 聴覚スキャンON
    const closeButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === '閉じる',
    ) as HTMLElement
    fireEvent.click(closeButton) // home へ戻る

    const speak = (window as unknown as { speechSynthesis: { speak: ReturnType<typeof vi.fn> } })
      .speechSynthesis.speak as ReturnType<typeof vi.fn>
    speak.mockClear()

    // home: 0緊急,1もう一度,2はい,3いいえ,4快,5不快(navigate) までカーソルを進める
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS * 4)
    expect(scanningLabel(container)).toBe('不快')

    expect(speak).toHaveBeenCalled()
    const lastUtterance = speak.mock.calls[speak.mock.calls.length - 1][0] as { text: string }
    expect(lastUtterance.text).toBe('不快')
    expect(lastUtterance.text).not.toContain('→')
    expect(lastUtterance.text).not.toContain('…')
    expect(lastUtterance.text).not.toContain('・')
  })

  it('Issue #101: 伝達の読み上げはスキャン読み上げに一切打ち切られず、保留分は伝達の終了後に読まれる', () => {
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button)
    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000) // メニューが開く
    selectCaregiverTab(container, '選び方')
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement
    fireEvent.click(checkbox) // 聴覚スキャンON
    selectCaregiverTab(container, '音と振動')
    chooseRadio(container, '全部読む') // 音声モードを全部読むに(伝達自体も読み上げさせる)
    const closeButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === '閉じる',
    ) as HTMLElement
    fireEvent.click(closeButton) // home へ戻る(この goTo は検証対象外)

    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // home index2=はい(カーソル移動の読み上げも入る)

    const speak = (window as unknown as { speechSynthesis: { speak: ReturnType<typeof vi.fn> } })
      .speechSynthesis.speak as ReturnType<typeof vi.fn>
    const cancel = (window as unknown as { speechSynthesis: { cancel: ReturnType<typeof vi.fn> } })
      .speechSynthesis.cancel as ReturnType<typeof vi.fn>
    const calls: string[] = []
    const utterances: { text: string; onend?: () => void }[] = []
    speak.mockImplementation((utterance: { text: string; onend?: () => void }) => {
      calls.push(`speak:${utterance.text}`)
      utterances.push(utterance)
    })
    cancel.mockImplementation(() => calls.push('cancel'))

    fireEvent.keyDown(window, { key: ' ' }) // はい選択(announce) → home先頭(緊急)へ遷移(goTo)

    // announce('はい') 自身の cancel + speak だけ。goTo 直後の先頭読み上げ(緊急)は
    // 伝達の発話中なので、cancel されず speak もされず保留される
    expect(calls).toEqual(['cancel', 'speak:はい。'])
    const transmission = utterances[utterances.length - 1]
    expect(transmission.text).toBe('はい。')

    // 先頭待機が明けてカーソルが進んでも(もう一度 → はい)、伝達の発話中は一切割り込まない。
    // カーソル自体の進行(タイミング)は従来どおり
    vi.advanceTimersByTime(HEAD_HOLD_MS)
    expect(scanningLabel(container)).toBe('もう一度')
    vi.advanceTimersByTime(INTERVAL_MS)
    expect(scanningLabel(container)).toBe('はい')
    expect(calls).toEqual(['cancel', 'speak:はい。'])

    // 伝達が終わると、保留されていた最新の項目(はい)が読まれる
    transmission.onend?.()
    expect(calls[calls.length - 2]).toBe('cancel')
    expect(calls[calls.length - 1]).toBe('speak:はい')

    // その後は通常のスキャン読み上げに戻る(次のカーソル移動は cancel + speak)
    vi.advanceTimersByTime(INTERVAL_MS)
    expect(calls[calls.length - 2]).toBe('cancel')
    expect(calls[calls.length - 1]).toBe('speak:いいえ')
  })

  it('Issue #101: 伝達の終了イベントが来なくても、保険の上限でスキャン読み上げが再開する(デッドロックしない)', () => {
    const { container } = render(() => <App />)
    enableAuditoryScanAndFullVoice(container)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // home index2=はい

    const { calls } = captureSpeechCalls()
    fireEvent.keyDown(window, { key: ' ' }) // はい選択(announce)。この utterance の onend は発火させない
    expect(calls).toEqual(['cancel', 'speak:はい。'])

    // 上限(「はい。」= 3字 → 15秒の下限)を超えると保留が解け、スキャン読み上げが再開する
    vi.advanceTimersByTime(16_000)
    expect(calls.length).toBeGreaterThan(2)
    const callsAfterFallback = calls.length
    vi.advanceTimersByTime(INTERVAL_MS)
    expect(calls.length).toBeGreaterThan(callsAfterFallback)
    expect(calls[calls.length - 2]).toBe('cancel')
  })

  it('Issue #101: 保険でガードが解除された後に遅れて来た伝達の onend/onerror では、保留分は二度読まれない', () => {
    const { container } = render(() => <App />)
    enableAuditoryScanAndFullVoice(container)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // home index2=はい

    const { calls, utterances } = captureSpeechCalls()
    fireEvent.keyDown(window, { key: ' ' }) // はい選択(announce)。先頭項目(緊急)が保留される
    expect(calls).toEqual(['cancel', 'speak:はい。'])
    const transmission = utterances[utterances.length - 1]
    expect(transmission.text).toBe('はい。')

    // 伝達の発話中はカーソルが進んでも一切割り込まず、最新の項目(はい)まで保留が差し替わる
    vi.advanceTimersByTime(HEAD_HOLD_MS)
    expect(scanningLabel(container)).toBe('もう一度')
    vi.advanceTimersByTime(INTERVAL_MS)
    expect(scanningLabel(container)).toBe('はい')
    expect(calls).toEqual(['cancel', 'speak:はい。'])

    // 終了イベントを発火させないまま保険の上限(「はい。」= 3字 → 15秒)まで進めると、
    // ガードが解除され、その時点の最新の保留項目(もう一度)がちょうど1回だけ読まれる。
    // (上限までの残り時間の間にカーソルは いいえ→返事→不快→要望→その他→緊急→もう一度 と進む)
    vi.advanceTimersByTime(transmissionGuardFallbackMs(3) - (HEAD_HOLD_MS + INTERVAL_MS))
    expect(calls).toEqual(['cancel', 'speak:はい。', 'cancel', 'speak:もう一度'])
    expect(calls.filter((c) => c === 'speak:もう一度')).toHaveLength(1)

    // ここへ遅れて伝達の onend / onerror が来ても、保留分は二度読まれない。
    // 呼び出し列そのもの(順序と回数)が変わらないことを見る
    const callsAfterFallback = [...calls]
    transmission.onend?.()
    expect(calls).toEqual(callsAfterFallback)
    transmission.onerror?.()
    expect(calls).toEqual(callsAfterFallback)
    expect(calls.filter((c) => c === 'speak:もう一度')).toHaveLength(1)

    // identity check(releaseTransmissionGuard が自分の伝達でない終了イベントを弾くこと)自体を
    // 固定する部分: 保留の消費だけなら上の検証は通ってしまうので、新しい伝達の保留中に
    // 古い伝達の終了イベントが再び遅れて来ても、新しい保留が解けないことを確かめる。
    // カーソルは「もう一度」にいるので、そのまま押すと「はい。」がもう一度伝達される
    fireEvent.keyDown(window, { key: ' ' }) // 2回目の伝達(もう一度)
    expect(calls).toEqual([...callsAfterFallback, 'cancel', 'speak:はい。'])
    const secondTransmission = utterances[utterances.length - 1]
    expect(secondTransmission.text).toBe('はい。')
    expect(secondTransmission).not.toBe(transmission)

    vi.advanceTimersByTime(HEAD_HOLD_MS)
    expect(scanningLabel(container)).toBe('もう一度')
    vi.advanceTimersByTime(INTERVAL_MS)
    expect(scanningLabel(container)).toBe('はい')
    const callsDuringSecond = [...calls]
    transmission.onend?.() // 古い伝達の終了イベント(遅延・重複)
    expect(calls).toEqual(callsDuringSecond) // 新しい保留(はい)はまだ読まれない
    transmission.onerror?.()
    expect(calls).toEqual(callsDuringSecond)

    // 新しい伝達自身が終わると、保留されていた最新の項目(はい)が1回だけ読まれる
    secondTransmission.onend?.()
    expect(calls).toEqual([...callsDuringSecond, 'cancel', 'speak:はい'])
  })

  it('Issue #101: 伝達の onerror でもガードが解除され、保留されていた最新の項目が読まれる', () => {
    const { container } = render(() => <App />)
    enableAuditoryScanAndFullVoice(container)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // home index2=はい

    const { calls, utterances } = captureSpeechCalls()
    fireEvent.keyDown(window, { key: ' ' }) // はい選択(announce) → home先頭(緊急)へ遷移(goTo)
    expect(calls).toEqual(['cancel', 'speak:はい。'])
    const transmission = utterances[utterances.length - 1]
    expect(transmission.text).toBe('はい。')

    // 伝達の発話中はカーソルが進んでも一切割り込まない(onend のテストと同じ前提)
    vi.advanceTimersByTime(HEAD_HOLD_MS)
    expect(scanningLabel(container)).toBe('もう一度')
    vi.advanceTimersByTime(INTERVAL_MS)
    expect(scanningLabel(container)).toBe('はい')
    expect(calls).toEqual(['cancel', 'speak:はい。'])

    // onend ではなく onerror が来ても、ガードは解けて保留されていた最新の項目(はい)が読まれる
    transmission.onerror?.()
    expect(calls[calls.length - 2]).toBe('cancel')
    expect(calls[calls.length - 1]).toBe('speak:はい')

    // その後は通常のスキャン読み上げに戻る
    vi.advanceTimersByTime(INTERVAL_MS)
    expect(calls[calls.length - 2]).toBe('cancel')
    expect(calls[calls.length - 1]).toBe('speak:いいえ')
  })

  it('Issue #101: 保留中に聴覚スキャンを OFF にすると、保留分は伝達の終了時に読まれない', () => {
    const { container } = render(() => <App />)
    enableAuditoryScanAndFullVoice(container)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // home index2=はい

    const { calls, utterances } = captureSpeechCalls()
    fireEvent.keyDown(window, { key: ' ' }) // はい選択(announce)。先頭項目(緊急)が保留される
    expect(calls).toEqual(['cancel', 'speak:はい。'])
    const transmission = utterances[utterances.length - 1]

    // 伝達の発話中に介助者メニューを開き、聴覚スキャンを OFF にして閉じる
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button)
    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000) // メニューが開く
    selectCaregiverTab(container, '選び方')
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement
    fireEvent.click(checkbox) // 聴覚スキャンOFF
    const closeButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === '閉じる',
    ) as HTMLElement
    fireEvent.click(closeButton) // home へ戻る(聴覚スキャンOFFなので先頭読み上げは無い)

    // メニューを閉じた時点で flush 判定の条件(メニュー表示中)は外れているので、
    // ここで読まれないのは聴覚スキャン OFF の判定によるものだけになる
    const callsBeforeEnd = [...calls]
    transmission.onend?.()
    expect(calls).toEqual(callsBeforeEnd) // 保留されていた緊急は読まれない
  })

  it('Issue #101: 介助者メニューを開いている間に伝達が終わっても、保留分は読まれない', () => {
    const { container } = render(() => <App />)
    enableAuditoryScanAndFullVoice(container)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // home index2=はい

    const { calls, utterances } = captureSpeechCalls()
    fireEvent.keyDown(window, { key: ' ' }) // はい選択(announce)。先頭項目(緊急)が保留される
    expect(calls).toEqual(['cancel', 'speak:はい。'])
    const transmission = utterances[utterances.length - 1]

    // 介助者メニューを開いたまま伝達を終わらせる(メニュー表示中はスキャンの読み上げをしない)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button)
    fireEvent.click(button)
    vi.advanceTimersByTime(2000) // メニューが開く
    expect(container.querySelector('.caregiver-panel')).not.toBeNull()

    const callsBeforeEnd = [...calls]
    transmission.onend?.()
    expect(calls).toEqual(callsBeforeEnd) // 保留されていた緊急は読まれない
  })

  it('Issue #101: 保険の上限 transmissionGuardFallbackMs は 10秒+1秒/字、下限15秒・上限120秒', () => {
    expect(transmissionGuardFallbackMs(0)).toBe(15_000) // 10秒+0字 では下限15秒に張り付く
    expect(transmissionGuardFallbackMs(5)).toBe(15_000) // ちょうど下限(10秒+5秒)
    expect(transmissionGuardFallbackMs(6)).toBe(16_000) // 公式どおり 10秒+6秒
    expect(transmissionGuardFallbackMs(50)).toBe(60_000) // 公式どおり 10秒+50秒
    expect(transmissionGuardFallbackMs(110)).toBe(120_000) // ちょうど上限(10秒+110秒)
    expect(transmissionGuardFallbackMs(200)).toBe(120_000) // 上限120秒に張り付く
  })

  it('Issue #101: 保留中の2回目の伝達が優先され、古い伝達の終了イベントでは保留は解けない', () => {
    const { container } = render(() => <App />)
    enableAuditoryScanAndFullVoice(container)
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // home index2=はい

    const { calls, utterances } = captureSpeechCalls()
    fireEvent.keyDown(window, { key: ' ' }) // はい選択(1回目の伝達)
    expect(calls).toEqual(['cancel', 'speak:はい。'])
    const firstTransmission = utterances[utterances.length - 1]

    // 保留中に、先頭の「緊急」を選ぶ(2回目の伝達=緊急)。伝達側は前の伝達を cancel してよい
    vi.advanceTimersByTime(600) // 連打無視を超える。カーソルはまだ先頭(緊急)
    fireEvent.keyDown(window, { key: ' ' })
    const emergencyIndex = calls.indexOf('speak:緊急です。来てください。')
    expect(emergencyIndex).toBeGreaterThanOrEqual(0)
    expect(calls[emergencyIndex - 1]).toBe('cancel')
    const secondTransmission = utterances[utterances.length - 1]
    expect(secondTransmission.text).toBe('緊急です。来てください。')

    // 古い伝達の onend が遅れて来ても、新しい伝達のガードは解けない(何も読まれない)
    const callsBeforeStaleEnd = calls.length
    firstTransmission.onend?.()
    expect(calls.length).toBe(callsBeforeStaleEnd)

    // 新しい伝達が終わると、保留されていた最新の項目(緊急詳細の先頭=戻る)が読まれる
    secondTransmission.onend?.()
    expect(calls[calls.length - 1]).toBe('speak:戻る')
  })

  it('Issue #101: 伝達が無いときのスキャン読み上げは従来どおり(進むたびに cancel + speak)', () => {
    const { container } = render(() => <App />)
    enableAuditoryScanAndFullVoice(container)

    const { calls } = captureSpeechCalls()
    vi.advanceTimersByTime(HEAD_HOLD_MS) // 先頭待機明け: index1=もう一度
    expect(calls[calls.length - 2]).toBe('cancel')
    expect(calls[calls.length - 1]).toBe('speak:もう一度')
    vi.advanceTimersByTime(INTERVAL_MS)
    expect(calls[calls.length - 2]).toBe('cancel')
    expect(calls[calls.length - 1]).toBe('speak:はい')
  })

  // 聴覚スキャンON + 音声モード全部読む にして介助者メニューを閉じるところまでの共通セットアップ
  function enableAuditoryScanAndFullVoice(container: HTMLElement) {
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button)
    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000)
    selectCaregiverTab(container, '選び方')
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement
    fireEvent.click(checkbox)
    selectCaregiverTab(container, '音と振動')
    chooseRadio(container, '全部読む')
    const closeButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === '閉じる',
    ) as HTMLElement
    fireEvent.click(closeButton) // home へ戻る(この goTo は検証対象外)
  }

  type CapturedUtterance = { text: string; onend?: () => void; onerror?: () => void }

  function captureSpeechCalls(): { calls: string[]; utterances: CapturedUtterance[] } {
    const speak = (window as unknown as { speechSynthesis: { speak: ReturnType<typeof vi.fn> } })
      .speechSynthesis.speak as ReturnType<typeof vi.fn>
    const cancel = (window as unknown as { speechSynthesis: { cancel: ReturnType<typeof vi.fn> } })
      .speechSynthesis.cancel as ReturnType<typeof vi.fn>
    const calls: string[] = []
    const utterances: CapturedUtterance[] = []
    speak.mockImplementation((utterance: CapturedUtterance) => {
      calls.push(`speak:${utterance.text}`)
      utterances.push(utterance)
    })
    cancel.mockImplementation(() => calls.push('cancel'))
    return { calls, utterances }
  }

  it('S-new-6 / Issue #101: 緊急詳細の読み上げは先頭読み上げに打ち切られず、先頭項目は伝達の終了後に読まれる', () => {
    const { container } = render(() => <App />)
    enableAuditoryScanAndFullVoice(container)

    fireEvent.keyDown(window, { key: ' ' }) // home index0=緊急 → urgentDetail

    // urgentDetail: 0戻る,1息ができない（成立済みの緊急タイルは重複させない）
    vi.advanceTimersByTime(HEAD_HOLD_MS) // index1=息ができない

    const { calls, utterances } = captureSpeechCalls()
    fireEvent.keyDown(window, { key: ' ' }) // 息ができない選択(announce) → home先頭(緊急)へ遷移(goTo)

    const detailIndex = calls.findIndex((c) => c === 'speak:緊急です。来てください。息ができない')
    expect(detailIndex).toBeGreaterThanOrEqual(0)
    // 伝達の発話中は先頭項目(緊急)はまだ読まれない(保留)
    expect(calls[detailIndex + 1]).toBeUndefined()
    // 伝達が終わってから先頭項目が読まれる
    utterances.find((u) => u.text === '緊急です。来てください。息ができない')?.onend?.()
    expect(calls[calls.length - 1]).toBe('speak:緊急')
  })

  it('S-new-6 / Issue #101: 緊急中の伝達(はい等)の読み上げも先頭読み上げに打ち切られない', () => {
    const { container } = render(() => <App />)
    enableAuditoryScanAndFullVoice(container)

    fireEvent.keyDown(window, { key: ' ' }) // home index0=緊急 → urgentDetail
    vi.advanceTimersByTime(600) // 連打無視を超える。urgentDetail index0=戻る
    fireEvent.keyDown(window, { key: ' ' }) // home へ戻る(緊急は継続)

    // home: 0緊急,1もう一度,2はい,3いいえ,...
    vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // index2=はい

    const { calls, utterances } = captureSpeechCalls()
    fireEvent.keyDown(window, { key: ' ' }) // はい選択(emergencyActive分岐のannounce) → home先頭(緊急)へ

    const yesIndex = calls.indexOf('speak:はい。')
    expect(yesIndex).toBeGreaterThanOrEqual(0)
    expect(calls[yesIndex + 1]).toBeUndefined()
    utterances.find((u) => u.text === 'はい。')?.onend?.()
    expect(calls[calls.length - 1]).toBe('speak:緊急')
  })

  it('S1: 緊急詳細は積み上げ式で表示され、緊急の再選択でも消えない', () => {
    const { container } = render(() => <App />)
    fireEvent.keyDown(window, { key: ' ' }) // home index0=緊急 → urgentDetail
    expect(scanningLabel(container)).toBe('戻る')

    // urgentDetail: 0戻る,1息ができない,2胸が痛い,...
    vi.advanceTimersByTime(HEAD_HOLD_MS) // index1=息ができない
    expect(scanningLabel(container)).toBe('息ができない')
    fireEvent.keyDown(window, { key: ' ' }) // 息ができない選択 → home
    expect(container.querySelector('.emergency-details')?.textContent).toContain('息ができない')

    // 緊急を再選択しても詳細は消えない(home index0はまだ先頭待機中)
    vi.advanceTimersByTime(600) // 連打無視(500ms)を超えて次の押下を有効にする
    fireEvent.keyDown(window, { key: ' ' })
    expect(h1Text(container)).toBe('緊急です。来てください。')
    expect(container.querySelector('.emergency-details')?.textContent).toContain('息ができない')

    // 別の詳細(胸が痛い)を追加すると積み上がる
    vi.advanceTimersByTime(HEAD_HOLD_MS) // 選択済みの息ができないは除外され、index1=胸が痛い
    expect(scanningLabel(container)).toBe('胸が痛い')
    fireEvent.keyDown(window, { key: ' ' })
    const detailsText = container.querySelector('.emergency-details')?.textContent
    expect(detailsText).toContain('息ができない')
    expect(detailsText).toContain('胸が痛い')
  })

  it('Issue #43: 緊急選択・緊急中の周期経過・解除のどれでも音(oscillator)が鳴らない', () => {
    // 枠の移動の合図は切っておく(このテストは緊急が音を出さないことの確認。#219)
    window.localStorage.setItem('libra', JSON.stringify({ scanSignalMode: 'off' }))
    const { container } = render(() => <App />)
    expect(oscillatorStartCount).toBe(0)
    fireEvent.keyDown(window, { key: ' ' }) // 緊急選択
    expect(oscillatorStartCount).toBe(0)
    vi.advanceTimersByTime(10000) // 旧警告音の周期を何度も進める
    expect(oscillatorStartCount).toBe(0)
    expect(container.querySelector('.emergency-status-message')).not.toBeNull() // 静かな視覚表示は残る

    clearByBand(container)
    vi.advanceTimersByTime(10000)
    expect(oscillatorStartCount).toBe(0)
  })

  it('Issue #5: 介助者メニューに Wake Lock 取得中の状態が表示される', () => {
    vi.spyOn(wakeLockModule, 'initWakeLock').mockImplementation((notify) => {
      notify?.('active')
      return () => {}
    })
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button)
    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000) // メニュー開く

    const status = container.querySelector('.caregiver-status') as HTMLElement
    expect(status.querySelector('.caregiver-status-text')?.textContent).toBe(
      '画面を消さない設定: できています',
    )
    expect(status.classList.contains('warn')).toBe(false)
  })

  it('Issue #5: Wake Lock が非対応/失敗のときは端末の自動ロック解除を促す表示になる', () => {
    vi.spyOn(wakeLockModule, 'initWakeLock').mockImplementation((notify) => {
      notify?.('unsupported')
      return () => {}
    })
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button)
    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000)

    const status = container.querySelector('.caregiver-status') as HTMLElement
    // 状態と対応は別の span で出す(Issue #111)
    const spans = Array.from(status.querySelectorAll('.caregiver-status-text > span'))
    expect(spans.map((span) => span.textContent)).toEqual([
      '画面を消さない設定: できていません',
      '端末の設定で、画面が自動で消えないようにしてください。',
    ])
    expect(status.classList.contains('warn')).toBe(true)
  })

  it('Issue #119: Fullscreen API が使える環境でも、介助者メニューに「全画面にする」ボタンは無い', () => {
    const original = document.documentElement.requestFullscreen
    const requestFullscreen = vi.fn().mockResolvedValue(undefined)
    document.documentElement.requestFullscreen = requestFullscreen
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button)
    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000)

    expect(container.querySelector('.caregiver-overlay')).not.toBeNull()
    expect(
      Array.from(container.querySelectorAll('.caregiver-overlay button')).some((el) =>
        el.textContent?.includes('全画面'),
      ),
    ).toBe(false)
    expect(requestFullscreen).not.toHaveBeenCalled()
    document.documentElement.requestFullscreen = original
  })

  it('PR#11 should-1: 介助者メニューにオフライン準備完了の状態が表示される', () => {
    vi.spyOn(offlineReadyModule, 'initOfflineReadyWatch').mockImplementation((notify) => {
      notify?.('ready')
      return () => {}
    })
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button)
    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000)

    const statuses = Array.from(container.querySelectorAll('.caregiver-status'))
    const offlineStatus = statuses.find((el) => el.textContent?.includes('通信なしで使える準備'))
    expect(offlineStatus?.querySelector('.caregiver-status-text')?.textContent).toBe(
      '通信なしで使える準備: できています',
    )
    expect(offlineStatus?.classList.contains('warn')).toBe(false)
  })

  it('PR#11 should-1: オフライン未準備のときは警告表示になる', () => {
    vi.spyOn(offlineReadyModule, 'initOfflineReadyWatch').mockImplementation((notify) => {
      notify?.('not-ready')
      return () => {}
    })
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button)
    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000)

    const statuses = Array.from(container.querySelectorAll('.caregiver-status'))
    const offlineStatus = statuses.find((el) => el.textContent?.includes('通信なしで使える準備'))
    expect(
      Array.from(offlineStatus?.querySelectorAll('.caregiver-status-text > span') ?? []).map(
        (span) => span.textContent,
      ),
    ).toEqual([
      '通信なしで使える準備: できていません',
      '通信できる場所で、このページを開き直してください。',
    ])
    expect(offlineStatus?.classList.contains('warn')).toBe(true)
  })

  it('nit-3: display-mode:fullscreen で起動済み(PWA)のときも「全画面にする」ボタンを出さない', () => {
    const requestFullscreen = vi.fn().mockResolvedValue(undefined)
    document.documentElement.requestFullscreen = requestFullscreen
    const matchMedia = vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
    ;(window as unknown as { matchMedia: typeof window.matchMedia }).matchMedia = matchMedia
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button)
    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000)

    const fullscreenButton = Array.from(container.querySelectorAll('.caregiver-action')).find(
      (el) => el.textContent?.includes('全画面'),
    )
    expect(fullscreenButton).toBeUndefined()
  })

  it('PR#11 must-4: スキャン対象が変わるたびに scrollIntoView が呼ばれる', () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    render(() => <App />)
    scrollIntoView.mockClear()

    vi.advanceTimersByTime(HEAD_HOLD_MS) // 先頭待機終了、index1へ進む
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
  })

  it('PR#11 3巡目 should-B: 介助者メニューを開くたびにオフライン準備状態を再計算する', () => {
    const recheck = vi.spyOn(offlineReadyModule, 'recheckOfflineReady').mockResolvedValue(undefined)
    const { container } = render(() => <App />)
    const button = container.querySelector('.caregiver-button') as HTMLElement

    fireEvent.pointerDown(button)

    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000)
    expect(recheck).toHaveBeenCalledTimes(1)

    // オーバーレイ外タップで閉じてホームへ戻り、もう一度開くと再度呼ぶ
    const overlay = container.querySelector('.caregiver-overlay') as HTMLElement
    fireEvent.pointerDown(overlay)
    fireEvent.pointerDown(button)
    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000)
    expect(recheck).toHaveBeenCalledTimes(2)
  })

  it('設定変更がリロード相当（再マウント）後も localStorage から復元される', () => {
    const first = render(() => <App />)
    const button = first.container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button)
    fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000)
    selectCaregiverTab(first.container, '選び方')
    const slider = first.container.querySelector(
      'input[type="range"][min="500"]',
    ) as HTMLInputElement
    fireEvent.input(slider, { target: { value: '2500' } })
    first.unmount()

    const second = render(() => <App />)
    const button2 = second.container.querySelector('.caregiver-button') as HTMLElement
    fireEvent.pointerDown(button2)
    fireEvent.click(button2) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
    vi.advanceTimersByTime(2000)
    selectCaregiverTab(second.container, '選び方')
    expect(second.container.textContent).toContain('枠が移る間隔: 2.5 秒')
  })

  describe('libra#17: 緊急状態の保存と再起動後の復元', () => {
    const KEY = 'libra:emergency'
    const stored = () => {
      const raw = window.localStorage.getItem(KEY)
      return raw === null ? null : JSON.parse(raw)
    }
    const clearEmergencyViaMenu = (container: HTMLElement) => clearByBand(container)
    const closeCaregiverMenu = (container: HTMLElement) => {
      const closeButton = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent === '閉じる',
      ) as HTMLElement
      fireEvent.click(closeButton)
    }

    it('緊急を選ぶと保存され、通常起動では何も保存されない', () => {
      const { container } = render(() => <App />)
      expect(window.localStorage.getItem(KEY)).toBeNull()
      fireEvent.keyDown(window, { key: ' ' }) // 緊急
      expect(h1Text(container)).toBe('緊急です。来てください。')
      expect(stored()).toEqual({ active: true, details: [], sub: null })
    })

    it('詳細・副表示ごと再マウントで復元され、警告音は鳴らず、振動・読み上げは出ない', () => {
      const first = render(() => <App />)
      fireEvent.keyDown(window, { key: ' ' }) // 緊急 → urgentDetail
      vi.advanceTimersByTime(HEAD_HOLD_MS) // index1=息ができない
      fireEvent.keyDown(window, { key: ' ' }) // 息ができない → home
      vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // home index2=はい
      fireEvent.keyDown(window, { key: ' ' }) // はい → 副表示
      expect(stored()).toEqual({ active: true, details: ['息ができない'], sub: 'はい。' })
      first.unmount()
      cleanup()
      // 復元で urgent が立つことを確認するため、前回の値を消しておく
      delete document.documentElement.dataset.messageTone

      oscillatorStartCount = 0
      const vibrate = vi.fn()
      ;(navigator as unknown as { vibrate?: unknown }).vibrate = vibrate
      const speak = vi.fn()
      ;(window as unknown as { speechSynthesis?: unknown }).speechSynthesis = {
        cancel: vi.fn(),
        speak,
      }

      const second = render(() => <App />)
      expect(h1Text(second.container)).toBe('緊急です。来てください。')
      expect(document.documentElement.dataset.messageTone).toBe('neutral')
      expect(second.container.querySelector('.emergency-details')?.textContent).toContain(
        '息ができない',
      )
      expect(second.container.querySelector('.message-panel-label')?.textContent).toBe(
        '直前に伝えたこと',
      )
      expect(second.container.querySelector('.message-panel h1')?.textContent).toBe('はい。')
      expect(oscillatorStartCount).toBe(0)
      expect(vibrate).not.toHaveBeenCalled() // 復元の直後に、緊急発生時の振動は出さない
      vi.advanceTimersByTime(3000)
      vi.advanceTimersByTime(3000)
      expect(oscillatorStartCount).toBe(0)
      // 呼び出し中の周期の振動(#13)だけが一定周期で出る
      expect(vibrate).toHaveBeenCalled()
      for (const call of vibrate.mock.calls) {
        expect(call[0]).toEqual(HAPTIC_PATTERNS.emergencyActive)
      }
      expect(speak).not.toHaveBeenCalled()
    })

    it('解除→伝達でも、緊急でないのに赤い緊急文言は戻らない', () => {
      const { container } = render(() => <App />)
      fireEvent.keyDown(window, { key: ' ' }) // 緊急 → urgentDetail
      expect(h1Text(container)).toBe('緊急です。来てください。')
      vi.advanceTimersByTime(HEAD_HOLD_MS)
      fireEvent.keyDown(window, { key: ' ' }) // 戻る → home
      clearEmergencyViaMenu(container)
      vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // home index2=はい
      fireEvent.keyDown(window, { key: ' ' }) // はい
      expect(h1Text(container)).toBe('はい。')
      expect(document.documentElement.dataset.messageTone).toBe('neutral')
    })

    it('緊急なしでは解除ボタンが出ない(A→メニュー開閉→B)', () => {
      const { container } = render(() => <App />)
      vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // home index2=はい
      fireEvent.keyDown(window, { key: ' ' }) // はい (A)
      expect(h1Text(container)).toBe('はい。')
      fireEvent.click(container.querySelector('.caregiver-button') as HTMLElement)
      expect(container.querySelector('.caregiver-panel')).not.toBeNull()
      expect(container.querySelector('.caregiver-emergency-clear')).toBeNull()
      expect(h1Text(container)).toBe('はい。') // 直前の伝達は消えない
      closeCaregiverMenu(container)
      vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS * 2) // 緊急→もう一度→はい→いいえ
      fireEvent.keyDown(window, { key: ' ' }) // いいえ (B)
      expect(h1Text(container)).toBe('いいえ。')
    })

    it('帯の解除ボタンで保存が消え、再マウントで通常起動・警告音なし', () => {
      const first = render(() => <App />)
      fireEvent.keyDown(window, { key: ' ' })
      expect(stored()).not.toBeNull()
      clearEmergencyViaMenu(first.container)
      expect(window.localStorage.getItem(KEY)).toBeNull()
      first.unmount()
      cleanup()

      oscillatorStartCount = 0
      // 枠の移動の合図は切っておく(このテストは警告音が無いことの確認。#219)
      window.localStorage.setItem('libra', JSON.stringify({ scanSignalMode: 'off' }))
      const second = render(() => <App />)
      expect(h1Text(second.container)).toBe('選んだ内容がここに大きく出ます。')
      expect(second.container.querySelector('.emergency-details')).toBeNull()
      vi.advanceTimersByTime(10000)
      expect(oscillatorStartCount).toBe(0)
    })

    it('壊れた保存値では通常起動する(例外で落ちない)', () => {
      window.localStorage.setItem(KEY, '{broken')
      const { container } = render(() => <App />)
      expect(h1Text(container)).toBe('選んだ内容がここに大きく出ます。')
      expect(oscillatorStartCount).toBe(0)
    })

    it('緊急の保存・解除は設定(libra)の保存と干渉しない', () => {
      const first = render(() => <App />)
      const button = first.container.querySelector('.caregiver-button') as HTMLElement
      fireEvent.pointerDown(button)
      fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
      vi.advanceTimersByTime(2000)
      selectCaregiverTab(first.container, '選び方')
      const slider = first.container.querySelector(
        'input[type="range"][min="500"]',
      ) as HTMLInputElement
      fireEvent.input(slider, { target: { value: '2500' } })
      const settingsBefore = window.localStorage.getItem('libra')
      expect(settingsBefore).not.toBeNull()
      const closeButton = Array.from(first.container.querySelectorAll('button')).find(
        (b) => b.textContent === '閉じる',
      ) as HTMLElement
      fireEvent.click(closeButton)
      fireEvent.keyDown(window, { key: ' ' }) // 緊急
      expect(window.localStorage.getItem('libra')).toBe(settingsBefore)
      clearEmergencyViaMenu(first.container)
      expect(window.localStorage.getItem('libra')).toBe(settingsBefore)
      expect(window.localStorage.getItem(KEY)).toBeNull()
    })
  })

  describe('Issue #3 追加指示: 表示テーマ(ライト/ダーク/OSの設定)・文字サイズ・高コントラスト', () => {
    // window.matchMedia の複雑なモック。複数のクエリ(prefers-color-scheme, display-mode)を
    // 個別に扱い、addEventListener で登録されたリスナーを trigger() で発火できるようにする。
    // App.tsx は起動時に matchMedia を同期的に呼ぶため、render() より前に呼び出しておく。
    function mockMatchMedia(initial: Record<string, boolean> = {}) {
      const instances = new Map<
        string,
        Array<{ mql: { matches: boolean }; listeners: Set<(e: { matches: boolean }) => void> }>
      >()
      const matchMediaFn = vi.fn((query: string) => {
        const listeners = new Set<(e: { matches: boolean }) => void>()
        const mql = {
          matches: initial[query] ?? false,
          media: query,
          addEventListener: (_event: string, cb: (e: { matches: boolean }) => void) =>
            listeners.add(cb),
          removeEventListener: (_event: string, cb: (e: { matches: boolean }) => void) =>
            listeners.delete(cb),
        }
        if (!instances.has(query)) instances.set(query, [])
        instances.get(query)?.push({ mql, listeners })
        return mql
      })
      ;(window as unknown as { matchMedia: typeof window.matchMedia }).matchMedia =
        matchMediaFn as unknown as typeof window.matchMedia
      return {
        trigger(query: string, matches: boolean) {
          for (const entry of instances.get(query) ?? []) {
            entry.mql.matches = matches
            for (const cb of entry.listeners) cb({ matches })
          }
        },
      }
    }

    afterEach(() => {
      delete document.documentElement.dataset.theme
      delete document.documentElement.dataset.fontSize
      delete document.documentElement.dataset.highContrast
    })

    it('theme=auto(既定)かつ OS がライトの設定なら data-theme は light になる', () => {
      mockMatchMedia({ '(prefers-color-scheme: dark)': false })
      render(() => <App />)
      expect(document.documentElement.dataset.theme).toBe('light')
    })

    it('theme=auto(既定)かつ OS が暗い設定なら data-theme は dark になる', () => {
      mockMatchMedia({ '(prefers-color-scheme: dark)': true })
      render(() => <App />)
      expect(document.documentElement.dataset.theme).toBe('dark')
    })

    it('auto中にOSのテーマ変更(matchMediaのchangeイベント)が来ると即座に data-theme が追従する', () => {
      const media = mockMatchMedia({ '(prefers-color-scheme: dark)': false })
      render(() => <App />)
      expect(document.documentElement.dataset.theme).toBe('light')
      media.trigger('(prefers-color-scheme: dark)', true)
      expect(document.documentElement.dataset.theme).toBe('dark')
      media.trigger('(prefers-color-scheme: dark)', false)
      expect(document.documentElement.dataset.theme).toBe('light')
    })

    it('介助者メニューで表示「ダーク」を選ぶと、OSがライトでも data-theme は dark に固定される', () => {
      mockMatchMedia({ '(prefers-color-scheme: dark)': false })
      const { container } = render(() => <App />)
      const button = container.querySelector('.caregiver-button') as HTMLElement
      fireEvent.pointerDown(button)
      fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
      vi.advanceTimersByTime(2000)
      selectCaregiverTab(container, '表示')
      chooseRadio(container, '暗い')
      expect(document.documentElement.dataset.theme).toBe('dark')
    })

    it('介助者メニューで表示「ライト」を選ぶと、OSが暗くても data-theme は light に固定される', () => {
      mockMatchMedia({ '(prefers-color-scheme: dark)': true })
      const { container } = render(() => <App />)
      const button = container.querySelector('.caregiver-button') as HTMLElement
      fireEvent.pointerDown(button)
      fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
      vi.advanceTimersByTime(2000)
      selectCaregiverTab(container, '表示')
      chooseRadio(container, '明るい')
      expect(document.documentElement.dataset.theme).toBe('light')
    })

    it('起動直後は文字サイズ standard・高コントラスト false が data 属性に反映される', () => {
      render(() => <App />)
      expect(document.documentElement.dataset.fontSize).toBe('standard')
      expect(document.documentElement.dataset.highContrast).toBe('false')
    })

    it('介助者メニューで文字サイズ「特大」を選ぶと data-font-size が xlarge になる', () => {
      const { container } = render(() => <App />)
      const button = container.querySelector('.caregiver-button') as HTMLElement
      fireEvent.pointerDown(button)
      fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
      vi.advanceTimersByTime(2000)
      selectCaregiverTab(container, '表示')
      chooseRadio(container, '特大')
      expect(document.documentElement.dataset.fontSize).toBe('xlarge')
    })

    it('介助者メニューで高コントラストを ON にすると data-high-contrast が true になる', () => {
      const { container } = render(() => <App />)
      const button = container.querySelector('.caregiver-button') as HTMLElement
      fireEvent.pointerDown(button)
      fireEvent.click(button) // 開いたタップの click は、開いた直後のパネルへは届かない(Issue #112)
      vi.advanceTimersByTime(2000)
      selectCaregiverTab(container, '表示')
      const checkboxes = Array.from(
        container.querySelectorAll('input[type="checkbox"]'),
      ) as HTMLInputElement[]
      const highContrastCheckbox = checkboxes.find(
        (input) => input.closest('label')?.textContent === '色をはっきりさせる',
      ) as HTMLInputElement
      fireEvent.click(highContrastCheckbox)
      expect(document.documentElement.dataset.highContrast).toBe('true')
    })
  })

  describe('Issue #3 追加指示: navigate タイルの山形アイコン・予告表示', () => {
    it('不快タイル(navigate)には山形アイコンと予告が表示され、ラベルに矢印文字は含まない', () => {
      const { container } = render(() => <App />)
      const tiles = Array.from(container.querySelectorAll('.tile'))
      const discomfortTile = tiles.find(
        (tile) => tile.querySelector('.tile-label')?.textContent === '不快',
      ) as HTMLElement
      expect(discomfortTile.querySelector('.tile-label')?.textContent).not.toContain('→')
      expect(discomfortTile.querySelector('.tile-chevron')).not.toBeNull()
      expect(discomfortTile.querySelector('.tile-preview')?.textContent).toContain('痛い')
    })

    it('はい(message)タイルには山形アイコン・予告が表示されない', () => {
      const { container } = render(() => <App />)
      const tiles = Array.from(container.querySelectorAll('.tile'))
      const yesTile = tiles.find(
        (tile) => tile.querySelector('.tile-label')?.textContent === 'はい',
      ) as HTMLElement
      expect(yesTile.querySelector('.tile-chevron')).toBeNull()
      expect(yesTile.querySelector('.tile-preview')).toBeNull()
    })
  })

  describe('PR#16 Opus レビュー should-4: Issue #47: ビューポートの向き → 固定格子', () => {
    // jsdom には ResizeObserver が無いため、App.tsx の `new ResizeObserver(cb)` を
    // 差し替えて捕まえ、trigger() で実測イベントを手動発火できるようにする
    class MockResizeObserver {
      static instances: MockResizeObserver[] = []
      callback: (entries: unknown[]) => void
      constructor(callback: (entries: unknown[]) => void) {
        this.callback = callback
        MockResizeObserver.instances.push(this)
      }
      observe() {}
      unobserve() {}
      disconnect() {}
      trigger(width: number, height: number) {
        this.callback([
          {
            contentBoxSize: [{ inlineSize: width, blockSize: height }],
            contentRect: { width, height },
          },
        ])
      }
    }

    beforeEach(() => {
      MockResizeObserver.instances = []
      ;(window as unknown as { ResizeObserver: unknown }).ResizeObserver = MockResizeObserver
    })

    const setViewport = (width: number, height: number) => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
      window.dispatchEvent(new Event('resize'))
    }

    it('Issue #127: 横長でホーム 8 項目は固定の 4列×2行で空きセルが無い', () => {
      const { container } = render(() => <App />)
      expect(tileLabels(container)).toHaveLength(8)
      setViewport(1000, 500)
      const board = container.querySelector('.grid-board') as HTMLElement
      expect(board.classList.contains('grid-fill')).toBe(true)
      expect(board.classList.contains('grid-home')).toBe(true)
      expect(board.style.getPropertyValue('--cols')).toBe('4')
      expect(board.style.getPropertyValue('--rows')).toBe('2')
      const tiles = Array.from(container.querySelectorAll('.tile'))
      expect(tiles.every((tile) => (tile as HTMLElement).style.gridColumn === '')).toBe(true)
      expect(container.querySelectorAll('.tile-empty')).toHaveLength(0)
    })

    it('モールス使用でも横長ホームは 8 項目・4列×2行で、空きセルは無い(#203 段階 6。旧 Issue #127 の 9 項目は廃止)', () => {
      window.localStorage.setItem('libra', JSON.stringify({ morseEnabled: true }))
      const { container } = render(() => <App />)
      setViewport(1000, 500)
      expect(tileLabels(container)).toHaveLength(8)
      const board = container.querySelector('.grid-board') as HTMLElement
      expect(board.style.getPropertyValue('--cols')).toBe('4')
      expect(board.style.getPropertyValue('--rows')).toBe('2')
      expect(container.querySelectorAll('.tile-empty')).toHaveLength(0)
    })

    it('向きが変わると固定格子が切り替わる(8 項目のホームも下位画面も 横長 4列×2行 / 縦長 2列×4行)', () => {
      const { container } = render(() => <App />)

      setViewport(1000, 500)
      const board = container.querySelector('.grid-board') as HTMLElement
      expect(board.style.getPropertyValue('--cols')).toBe('4')
      expect(board.style.getPropertyValue('--rows')).toBe('2')

      setViewport(500, 1000)
      expect(board.style.getPropertyValue('--cols')).toBe('2')
      expect(board.style.getPropertyValue('--rows')).toBe('4')

      // 下位画面(不快)は標準の8セル格子
      selectByLabel(container, '不快')
      expect(board.classList.contains('grid-home')).toBe(false)
      expect(board.style.getPropertyValue('--cols')).toBe('2')
      expect(board.style.getPropertyValue('--rows')).toBe('4')
      setViewport(1000, 500)
      expect(board.style.getPropertyValue('--cols')).toBe('4')
      expect(board.style.getPropertyValue('--rows')).toBe('2')
    })
  })

  // Issue #31: 介助者メニューの上部カテゴリタブ(ARIA tablist)
  describe('Issue #31: 介助者メニューのカテゴリタブ', () => {
    const TAB_LABELS = [
      '使用準備',
      '選び方',
      '音と振動',
      '表示',
      'フレーズ',
      'モールス',
      '入力テスト',
      'データ',
      'クレジット',
      'このアプリ',
    ]
    const IDLE_MS = 60000

    function tabs(container: HTMLElement): HTMLElement[] {
      return Array.from(container.querySelectorAll('[role="tab"]')) as HTMLElement[]
    }
    function tabByLabel(container: HTMLElement, label: string): HTMLElement {
      return tabs(container).find((t) => t.textContent === label) as HTMLElement
    }
    function selectedLabel(container: HTMLElement): string | undefined {
      return (
        tabs(container).find((t) => t.getAttribute('aria-selected') === 'true')?.textContent ??
        undefined
      )
    }
    function menuOpen(container: HTMLElement): boolean {
      return container.querySelector('.caregiver-panel') !== null
    }
    function openAndFocus(label: string) {
      const view = render(() => <App />)
      openCaregiverMenu(view.container)
      if (label !== '使用準備') selectCaregiverTab(view.container, label)
      const tab = tabByLabel(view.container, label)
      tab.focus()
      return { ...view, tab }
    }
    function buttonByText(container: HTMLElement, text: string): HTMLElement {
      return Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(text),
      ) as HTMLElement
    }
    function activateEmergency() {
      fireEvent.keyDown(window, { key: ' ' }) // 先頭の「緊急」を選ぶ
    }

    it('tablist は 1 つで、tab が 10 個決まった順序で並ぶ', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      expect(container.querySelectorAll('[role="tablist"]').length).toBe(1)
      expect(tabs(container).map((t) => t.textContent)).toEqual(TAB_LABELS)
    })

    it('開いた直後は「使用準備」だけが選択され tabindex=0、他 8 つは未選択で tabindex=-1', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      tabs(container).forEach((t) => {
        const isStatus = t.textContent === '使用準備'
        expect(t.getAttribute('aria-selected')).toBe(String(isStatus))
        expect(t.getAttribute('tabindex')).toBe(isStatus ? '0' : '-1')
      })
    })

    it('tabpanel は同時に 1 つで、選択中 tab と aria-labelledby / aria-controls で相互に結ばれる', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      for (const label of TAB_LABELS) {
        selectCaregiverTab(container, label)
        const panels = container.querySelectorAll('[role="tabpanel"]')
        expect(panels.length).toBe(1)
        const selected = tabByLabel(container, label)
        expect(panels[0].getAttribute('aria-labelledby')).toBe(selected.id)
        expect(selected.getAttribute('aria-controls')).toBe(panels[0].id)
      }
    })

    it('タブをクリックすると aria-selected / tabindex / active クラス / 表示パネルが切り替わる', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      selectCaregiverTab(container, '選び方')
      const scan = tabByLabel(container, '選び方')
      const status = tabByLabel(container, '使用準備')
      expect(scan.getAttribute('aria-selected')).toBe('true')
      expect(scan.getAttribute('tabindex')).toBe('0')
      expect(scan.classList.contains('active')).toBe(true)
      expect(status.getAttribute('aria-selected')).toBe('false')
      expect(status.getAttribute('tabindex')).toBe('-1')
      expect(status.classList.contains('active')).toBe(false)
      expect(container.querySelector('[role="tabpanel"]')?.textContent).toContain('枠が移る間隔')
    })

    it.each([
      ['ArrowRight', '使用準備', '選び方'],
      ['ArrowLeft', '選び方', '使用準備'],
      ['Home', '表示', '使用準備'],
      ['End', '使用準備', 'このアプリ'],
    ])(
      'タブにフォーカス中の %s で選択とフォーカスが移り、メニューは開いたまま・既定動作は止める(%s→%s)',
      (key, from, to) => {
        const { container, tab } = openAndFocus(from)
        const notPrevented = fireEvent.keyDown(tab, { key })
        expect(notPrevented).toBe(false)
        expect(menuOpen(container)).toBe(true)
        expect(selectedLabel(container)).toBe(to)
        expect(document.activeElement).toBe(tabByLabel(container, to))
      },
    )

    it('末尾で ArrowRight は先頭へ、先頭で ArrowLeft は末尾へ循環する', () => {
      const last = openAndFocus('このアプリ')
      fireEvent.keyDown(last.tab, { key: 'ArrowRight' })
      expect(selectedLabel(last.container)).toBe('使用準備')
      cleanup()
      const first = openAndFocus('使用準備')
      fireEvent.keyDown(first.tab, { key: 'ArrowLeft' })
      expect(selectedLabel(first.container)).toBe('このアプリ')
    })

    it('矢印キー 1 回でタブは 1 つだけ進む(二重移動しない)', () => {
      const { container, tab } = openAndFocus('使用準備')
      fireEvent.keyDown(tab, { key: 'ArrowRight' })
      expect(selectedLabel(container)).toBe('選び方')
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight' })
      expect(selectedLabel(container)).toBe('音と振動')
    })

    it.each(['Enter', ' '])(
      'タブにフォーカス中の「%s」は本人のスイッチ入力として閉じ、項目は実行されない',
      (key) => {
        const { container, tab } = openAndFocus('使用準備')
        fireEvent.keyDown(tab, { key })
        expect(menuOpen(container)).toBe(false)
        expect(h1Text(container)).toBe('選んだ内容がここに大きく出ます。')
      },
    )

    it.each(['Escape', 'Tab', 'ArrowDown', 'a', 'AudioVolumeUp'])(
      'Issue #30 回帰: タブにフォーカスがあっても「%s」では閉じる(タブ移動の例外は左右/Home/End だけ)',
      (key) => {
        const { container, tab } = openAndFocus('使用準備')
        fireEvent.keyDown(tab, { key })
        expect(menuOpen(container)).toBe(false)
      },
    )

    it.each([
      ['閉じるボタン', (c: HTMLElement) => buttonByText(c, '閉じる')],
      ['tabpanel', (c: HTMLElement) => c.querySelector('[role="tabpanel"]') as HTMLElement],
    ])('タブ以外(%s)にフォーカスした ArrowRight は本人入力として閉じる', (_name, pick) => {
      const { container } = render(() => <App />)
      activateEmergency() // 緊急中でも(帯の解除ボタンは本人入力で押さない)同じ
      openCaregiverMenu(container)
      const target = pick(container)
      target.focus()
      const tabBefore = selectedLabel(container)
      fireEvent.keyDown(target, { key: 'ArrowRight' })
      expect(menuOpen(container)).toBe(false)
      expect(tabBefore).toBe('使用準備')
    })

    it('フォーカス無し(window)の ArrowRight でも閉じる', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      expect(menuOpen(container)).toBe(false)
    })

    it('メニューが閉じているときの ArrowRight はタブ状態に影響せず従来どおりスイッチ入力になる', () => {
      const { container } = render(() => <App />)
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      expect(h1Text(container)).toBe('緊急です。来てください。') // Space と同じく先頭項目を選ぶスイッチ扱い
      openCaregiverMenu(container)
      expect(selectedLabel(container)).toBe('使用準備')
    })

    it('入力欄での ArrowLeft は閉じず、タブも動かない', () => {
      const { container, input } = openEditorWithFocusedInput()
      expect(selectedLabel(container)).toBe('フレーズ')
      fireEvent.keyDown(input, { key: 'ArrowLeft' })
      expect(menuOpen(container)).toBe(true)
      expect(selectedLabel(container)).toBe('フレーズ')
    })

    it('タブのキー移動では無操作タイマーを延ばさない(キー連打でも最後の pointerdown から 60 秒で閉じる)', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container) // 開いた時刻(t=0)
      vi.advanceTimersByTime(20000)
      fireEvent.pointerDown(tabByLabel(container, '使用準備')) // 最後の延長(t=20s)
      const tab = tabByLabel(container, '使用準備')
      tab.focus()
      let focused: HTMLElement = tab
      for (let i = 0; i < 5; i += 1) {
        vi.advanceTimersByTime(10000)
        fireEvent.keyDown(focused, { key: 'ArrowRight' })
        focused = document.activeElement as HTMLElement
      }
      expect(menuOpen(container)).toBe(true) // pointerdown から 50 秒時点では開いたまま
      vi.advanceTimersByTime(IDLE_MS - 50000 - 1)
      expect(menuOpen(container)).toBe(true) // pointerdown から 59,999ms
      vi.advanceTimersByTime(1)
      expect(menuOpen(container)).toBe(false) // pointerdown から 60,000ms(キー移動で延びていれば 110 秒後)
    })

    it('タブのクリック(pointerdown)でも無操作タイマーが延長される', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      vi.advanceTimersByTime(30000)
      fireEvent.pointerDown(tabByLabel(container, '選び方'))
      vi.advanceTimersByTime(IDLE_MS - 1)
      expect(menuOpen(container)).toBe(true)
      vi.advanceTimersByTime(1)
      expect(menuOpen(container)).toBe(false)
    })

    it('フレーズタブで閉じて開き直すと「使用準備」タブから始まる', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      selectCaregiverTab(container, 'フレーズ')
      fireEvent.click(buttonByText(container, '閉じる'))
      openCaregiverMenu(container)
      expect(selectedLabel(container)).toBe('使用準備')
    })

    it('無操作の自動クローズ後に開き直しても「使用準備」タブから始まる', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      selectCaregiverTab(container, '表示')
      vi.advanceTimersByTime(IDLE_MS)
      expect(menuOpen(container)).toBe(false)
      openCaregiverMenu(container)
      expect(selectedLabel(container)).toBe('使用準備')
    })

    it('介助者ボタンの pointerdown と click が両方発火しても「使用準備」タブに固定される', () => {
      const { container } = render(() => <App />)
      const button = container.querySelector('.caregiver-button') as HTMLElement
      fireEvent.pointerDown(button)
      fireEvent.click(button)
      expect(container.querySelectorAll('.caregiver-panel').length).toBe(1)
      expect(selectedLabel(container)).toBe('使用準備')
    })

    it('他タブを選んだ後に介助者ボタンを押しても「使用準備」へ戻らない', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      selectCaregiverTab(container, '表示')
      fireEvent.click(container.querySelector('.caregiver-button') as HTMLElement)
      expect(selectedLabel(container)).toBe('表示')
    })

    it('緊急中も、全 10 タブで「閉じる」が常設され、「緊急を解除」はメニューに無い(#203: 帯のボタンへ移った)', () => {
      const { container } = render(() => <App />)
      activateEmergency()
      openCaregiverMenu(container)
      for (const label of TAB_LABELS) {
        selectCaregiverTab(container, label)
        expect(buttonByText(container, '閉じる')).toBeTruthy()
        expect(
          Array.from(container.querySelectorAll('.caregiver-panel button')).some(
            (b) => b.textContent?.trim() === '緊急を解除',
          ),
        ).toBe(false)
      }
    })

    it('データタブを開いたままでも、帯の解除ボタンで緊急が解除され、メニューは「閉じる」で閉じる', () => {
      const { container } = render(() => <App />)
      activateEmergency()
      expect(h1Text(container)).toBe('緊急です。来てください。')
      expect(container.querySelector('.emergency-status')).not.toBeNull()
      openCaregiverMenu(container)
      selectCaregiverTab(container, 'データ')
      clearByBand(container)
      expect(container.querySelector('.emergency-status')).toBeNull()
      expect(h1Text(container)).not.toBe('緊急です。来てください。')
      fireEvent.click(buttonByText(container, '閉じる'))
      expect(menuOpen(container)).toBe(false)
    })

    it('緊急状態であっても介助者メニューは「使用準備」タブから開く', () => {
      const { container } = render(() => <App />)
      activateEmergency()
      openCaregiverMenu(container)
      expect(selectedLabel(container)).toBe('使用準備')
    })

    it('他のタブへ移ると「使用準備」の内容は DOM から消え、フレーズ以外では .phrase-editor も無い', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      expect(container.querySelector('.caregiver-panel')?.textContent).toContain(
        '画面を消さない設定',
      )
      for (const label of ['選び方', 'モールス', '音と振動', '表示']) {
        selectCaregiverTab(container, label)
        expect(container.querySelector('.caregiver-panel')?.textContent).not.toContain(
          '画面を消さない設定',
        )
        expect(container.querySelector('.phrase-editor')).toBeNull()
      }
      selectCaregiverTab(container, 'フレーズ')
      expect(container.querySelector('.phrase-editor')).not.toBeNull()
      selectCaregiverTab(container, 'データ')
      expect(container.querySelector('.phrase-editor')).toBeNull()
      expect(container.querySelector('.data-section')).not.toBeNull()
    })

    it('書き出し/取り込みはデータタブにあり、フレーズタブには無い。貼り付け欄は無い', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      selectCaregiverTab(container, 'フレーズ')
      expect(buttonByText(container, 'ファイルに保存')).toBeUndefined()
      expect(buttonByText(container, 'ファイルを選んで取り込み')).toBeUndefined()
      selectCaregiverTab(container, 'データ')
      expect(buttonByText(container, 'ファイルに保存')).toBeTruthy()
      expect(buttonByText(container, 'ファイルを選んで取り込み')).toBeTruthy()
      expect(container.querySelector('textarea')).toBeNull()
      expect(container.querySelector('input[type="file"]')).not.toBeNull()
    })

    it('スキャンタブのスライダー値は別タブへ移って戻っても保持される', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      selectCaregiverTab(container, '選び方')
      const slider = container.querySelector('input[type="range"][min="500"]') as HTMLInputElement
      fireEvent.input(slider, { target: { value: '2500' } })
      selectCaregiverTab(container, '表示')
      selectCaregiverTab(container, '選び方')
      expect(container.textContent).toContain('枠が移る間隔: 2.5 秒')
      expect(
        (container.querySelector('input[type="range"][min="500"]') as HTMLInputElement).value,
      ).toBe('2500')
    })

    it('仕様固定: タブを切り替えるとフレーズのグループ選択は破棄される', () => {
      const activeGroup = (c: HTMLElement) =>
        c
          .querySelector('.phrase-editor [role="radiogroup"] input:checked')
          ?.getAttribute('aria-label')
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      selectCaregiverTab(container, 'フレーズ')
      const initialGroup = activeGroup(container)
      chooseRadio(container.querySelector('.phrase-editor') as HTMLElement, '要望')
      expect(activeGroup(container)).toBe('要望')
      selectCaregiverTab(container, '表示')
      selectCaregiverTab(container, 'フレーズ')
      expect(activeGroup(container)).toBe(initialGroup)
    })

    it('全 10 タブのクリック巡回と矢印巡回で console.error / console.warn が出ない', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      for (const label of TAB_LABELS) selectCaregiverTab(container, label)
      tabByLabel(container, '使用準備').focus()
      selectCaregiverTab(container, '使用準備')
      for (let i = 0; i < TAB_LABELS.length + 1; i += 1) {
        fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight' })
      }
      expect(error).not.toHaveBeenCalled()
      expect(warn).not.toHaveBeenCalled()
    })

    // Issue #151: 選んだタブは全体が見える位置へ動かす。jsdom は寸法を持たないので、幅 200px の表示範囲に
    // 幅 100px のタブが並ぶとして矩形と scrollLeft を差し替える(矢印の出入りで幅が変わる実描画は e2e)
    function stubTabRects(container: HTMLElement) {
      const list = container.querySelector('.caregiver-tablist') as HTMLElement
      let left = 0
      Object.defineProperty(list, 'scrollLeft', {
        configurable: true,
        get: () => left,
        set: (value: number) => {
          left = Math.max(0, Math.min(800, value))
        },
      })
      Object.defineProperty(list, 'scrollWidth', { configurable: true, value: 1000 })
      Object.defineProperty(list, 'clientWidth', { configurable: true, value: 200 })
      list.getBoundingClientRect = () => ({ left: 0, right: 200 }) as DOMRect
      list.scrollTo = ((options: ScrollToOptions) => {
        list.scrollLeft = options.left ?? 0
      }) as typeof list.scrollTo
      tabs(container).forEach((tab, i) => {
        tab.getBoundingClientRect = () =>
          ({ left: i * 100 - left, right: (i + 1) * 100 - left }) as DOMRect
      })
      return list
    }
    const visible = (list: HTMLElement, tab: HTMLElement) => {
      const box = tab.getBoundingClientRect()
      const range = list.getBoundingClientRect()
      return box.left >= range.left && box.right <= range.right
    }

    it('矢印/Home/End でタブを移すと、選んだタブ全体が見える位置へ動く', () => {
      const { container, tab } = openAndFocus('使用準備')
      const list = stubTabRects(container)
      fireEvent.keyDown(tab, { key: 'End' })
      expect(visible(list, tabByLabel(container, 'このアプリ'))).toBe(true)
      expect(list.scrollLeft).toBe(800)
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowLeft' })
      expect(visible(list, tabByLabel(container, 'クレジット'))).toBe(true)
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Home' })
      expect(list.scrollLeft).toBe(0)
    })

    it('一部だけ見えるタブを押しても全体が見える位置へ動く(選択済みのタブを押したときも)', () => {
      const { container } = openAndFocus('使用準備')
      const list = stubTabRects(container)
      list.scrollLeft = 50 // 3 番目のタブは左の半分だけ見える
      const third = tabs(container)[2]
      expect(visible(list, third)).toBe(false)
      fireEvent.click(third)
      expect(list.scrollLeft).toBe(100)
      list.scrollLeft = 250 // 選択中のまま、矢印で左半分が隠れた
      expect(visible(list, third)).toBe(false)
      fireEvent.click(third)
      expect(list.scrollLeft).toBe(200)
      expect(visible(list, third)).toBe(true)
    })

    it('矢印で表示範囲を動かす操作は、選択中のタブへ引き戻さない', async () => {
      const { container } = openAndFocus('使用準備')
      await Promise.resolve() // メニューを開いた直後の位置合わせを先に済ませる
      const list = stubTabRects(container)
      fireEvent.scroll(list) // 差し替えた寸法で矢印の出し分けを取り直す
      const next = container.querySelector('[aria-label="次のタブを表示"]') as HTMLElement
      fireEvent.click(next)
      fireEvent.scroll(list)
      await Promise.resolve()
      expect(list.scrollLeft).toBe(140)
    })

    it.each(['ctrlKey', 'altKey', 'metaKey'])(
      '%s 付きの ArrowRight はタブ移動の例外にせず、ブラウザ/OS ショートカット扱いで従来どおり閉じる',
      (modifier) => {
        const { container, tab } = openAndFocus('使用準備')
        fireEvent.keyDown(tab, { key: 'ArrowRight', [modifier]: true })
        expect(menuOpen(container)).toBe(false)
      },
    )
  })

  // Issue #117(旧 Issue #53): 各タブ末尾の「<タブ名>タブの設定を初期値に戻す」(2 段階確認)。
  // 設定全体を一括で戻す「データ」タブのボタンは廃止し、開いているタブの設定だけを戻す。
  //
  // デシジョンテーブル(確認状態 × 押したボタン → 結果)
  //   なし      × 戻す   → 確認中へ(設定不変)
  //   確認中    × 戻す   → 実行(そのタブの設定だけ初期値へ)・確認解除
  //   確認中    × やめる → 確認解除(設定不変)
  //   確認中    × タブ切替 / メニュー閉→再開 → なし(次の1回目は確認に戻る)
  describe('Issue #117: タブごとに設定を初期値に戻す', () => {
    const RESET = (tab: string) => `「${tab}」タブの設定を初期値に戻す`
    const ARMED = 'もう一度押すと初期値に戻す'
    const saved = () => JSON.parse(window.localStorage.getItem('libra') ?? '{}')
    const resetButton = (root: Element) =>
      root.querySelector('.caregiver-reset-button') as HTMLElement
    const cancelButton = (root: Element) =>
      root.querySelector('.caregiver-reset-cancel') as HTMLElement | null
    const clearRootDataset = () => {
      delete document.documentElement.dataset.theme
      delete document.documentElement.dataset.fontSize
      delete document.documentElement.dataset.highContrast
    }
    const originalMatchMedia = window.matchMedia
    afterEach(() => {
      clearRootDataset()
      ;(window as unknown as { matchMedia: unknown }).matchMedia = originalMatchMedia
    })
    const openTab = (tab: string, stored: object = { intervalMs: 3000 }) => {
      window.localStorage.setItem('libra', JSON.stringify(stored))
      const view = render(() => <App />)
      openCaregiverMenu(view.container)
      selectCaregiverTab(view.container, tab)
      const panel = view.container.querySelector('.caregiver-tabpanel') as HTMLElement
      return { ...view, panel }
    }

    it('1 回目の押下では設定が変わらず、確認文言・「やめる」・ボタン表記の変化だけが出る', () => {
      const { panel } = openTab('選び方')
      expect(resetButton(panel).textContent).toBe(RESET('選び方'))
      expect(cancelButton(panel)).toBeNull()
      fireEvent.click(resetButton(panel))
      expect(saved().intervalMs).toBe(3000)
      expect(panel.textContent).toContain('もう一度押してください')
      expect(panel.textContent).toContain('ほかのタブの設定は変わりません')
      expect(resetButton(panel).textContent).toBe(ARMED)
      expect(cancelButton(panel)).not.toBeNull()
    })

    it('2 回目の押下でそのタブの設定だけが初期値に戻り、ほかのタブの設定は変わらない', () => {
      const { panel } = openTab('選び方', {
        intervalMs: 3000,
        headHoldMultiplier: 4,
        activateOn: 'release',
        fontSize: 'xlarge',
      })
      fireEvent.click(resetButton(panel))
      fireEvent.click(resetButton(panel))
      const s = saved()
      expect(s.intervalMs).toBe(1500)
      expect(s.headHoldMultiplier).toBe(4 / 3)
      expect(s.activateOn).toBe('press')
      expect(s.fontSize).toBe('xlarge') // 表示タブの設定は戻らない
      expect(panel.textContent).toContain('「選び方」タブの設定を初期値に戻しました')
      expect(resetButton(panel).textContent).toBe(RESET('選び方')) // 確認状態は解除される
    })

    it.each([
      ['モールス', { morseEnabled: true, morseDashMs: 900 }, 'morseEnabled', false],
      ['音と振動', { hapticsStrength: 'strong', intervalMs: 3000 }, 'hapticsStrength', 'standard'],
      ['音と振動', { scanSignalMode: 'off', intervalMs: 3000 }, 'scanSignalMode', 'sound'],
    ] as const)('「%s」タブも、そのタブの設定だけを初期値に戻す', (tab, stored, key, expected) => {
      const { panel } = openTab(tab, stored)
      fireEvent.click(resetButton(panel))
      fireEvent.click(resetButton(panel))
      const s = saved()
      expect(s[key]).toBe(expected)
      if ('intervalMs' in stored) expect(s.intervalMs).toBe(3000)
    })

    it('音と振動タブの確認文言には、対象として知らせ方が含まれる', () => {
      const { panel } = openTab('音と振動', { scanSignalMode: 'off' })
      fireEvent.click(resetButton(panel))
      expect(panel.textContent).toContain(
        '対象は音声モード・振動を使う・振動の強さ・枠が移るときの知らせ方',
      )
    })

    it('編集済みのフレーズも、フレーズタブのリセットで既定のプリセットへ戻る', () => {
      savePanels({ moodRequest: [{ id: 'c1', label: 'ユニーク印', text: 'x' }] })
      const { container } = openTab('フレーズ', {})
      const labels = () =>
        Array.from(
          container.querySelectorAll('.phrase-editor .phrase-row label:first-child input'),
        ).map((i) => (i as HTMLInputElement).value)
      chooseRadio(container.querySelector('.phrase-editor') as HTMLElement, '要望')
      expect(labels()).toContain('ユニーク印')
      const panel = container.querySelector('.caregiver-tabpanel') as HTMLElement
      fireEvent.click(resetButton(panel))
      fireEvent.click(resetButton(panel))
      expect(window.localStorage.getItem('libra:panels') ?? '').not.toContain('ユニーク印')
      chooseRadio(container.querySelector('.phrase-editor') as HTMLElement, '要望')
      expect(labels().length).toBeGreaterThan(0)
      expect(labels()).not.toContain('ユニーク印')
    })

    it('実行後もメニューは開いたまま、同じタブに留まる', () => {
      const { container, panel } = openTab('選び方')
      fireEvent.click(resetButton(panel))
      fireEvent.click(resetButton(panel))
      expect(container.querySelector('.caregiver-panel')).not.toBeNull()
      expect(
        Array.from(container.querySelectorAll('[role="tab"]')).find(
          (t) => t.getAttribute('aria-selected') === 'true',
        )?.textContent,
      ).toBe('選び方')
    })

    it('表示タブのリセットは、文字サイズ・高コントラスト・テーマの既定値を即座に画面へ反映する', () => {
      // OS はライトの設定。他テストの matchMedia モックに依存しないよう明示する
      ;(window as unknown as { matchMedia: unknown }).matchMedia = vi.fn().mockReturnValue({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })
      const { panel } = openTab('表示', { fontSize: 'xlarge', highContrast: true, theme: 'dark' })
      const root = document.documentElement.dataset
      expect(root.fontSize).toBe('xlarge')
      expect(root.highContrast).toBe('true')
      expect(root.theme).toBe('dark')
      fireEvent.click(resetButton(panel))
      expect(root.fontSize).toBe('xlarge') // 1 回目ではまだ変わらない
      fireEvent.click(resetButton(panel))
      expect(root.fontSize).toBe('standard')
      expect(root.highContrast).toBe('false')
      expect(root.theme).toBe('light') // 既定は auto(OS 設定に追従)
    })

    it('確認中に「やめる」を押すと確認が解除され、設定は変わらない', () => {
      const { panel } = openTab('選び方')
      fireEvent.click(resetButton(panel))
      fireEvent.click(cancelButton(panel) as HTMLElement)
      expect(cancelButton(panel)).toBeNull()
      expect(resetButton(panel).textContent).toBe(RESET('選び方'))
      expect(saved().intervalMs).toBe(3000)
      // 次の押下は 1 回目に戻る(実行されない)
      fireEvent.click(resetButton(panel))
      expect(saved().intervalMs).toBe(3000)
      expect(resetButton(panel).textContent).toBe(ARMED)
    })

    it('確認中にタブを切り替えて戻ると確認が解除され、1 回目に戻る', () => {
      const { container, panel } = openTab('選び方')
      fireEvent.click(resetButton(panel))
      selectCaregiverTab(container, '表示')
      selectCaregiverTab(container, '選び方')
      const fresh = container.querySelector('.caregiver-tabpanel') as HTMLElement
      expect(resetButton(fresh).textContent).toBe(RESET('選び方'))
      fireEvent.click(resetButton(fresh))
      expect(saved().intervalMs).toBe(3000)
    })

    it('確認中にメニューを閉じて開き直すと確認が解除され、1 回目に戻る', () => {
      const { container, panel } = openTab('選び方')
      fireEvent.click(resetButton(panel))
      clickButton(container.querySelector('.caregiver-panel') as HTMLElement, '閉じる')
      openCaregiverMenu(container)
      selectCaregiverTab(container, '選び方')
      const fresh = container.querySelector('.caregiver-tabpanel') as HTMLElement
      expect(resetButton(fresh).textContent).toBe(RESET('選び方'))
      fireEvent.click(resetButton(fresh))
      expect(saved().intervalMs).toBe(3000)
    })

    it('設定全体を一括で戻すボタンは無い。データタブ・使用準備・このアプリにはリセットが出ない', () => {
      const { container } = openTab('データ')
      expect(container.querySelector('.caregiver-reset')).toBeNull()
      expect(container.textContent).not.toContain('設定を既定に戻す')
      for (const label of ['使用準備', 'このアプリ']) {
        selectCaregiverTab(container, label)
        expect(container.querySelector('.caregiver-reset')).toBeNull()
      }
      for (const label of ['選び方', 'モールス', '音と振動', '表示', 'フレーズ']) {
        selectCaregiverTab(container, label)
        expect(resetButton(container).textContent).toBe(RESET(label))
      }
    })

    it('緊急中でもリセットで緊急表示は維持され、libra:emergency は消えない', () => {
      window.localStorage.setItem('libra', JSON.stringify({ intervalMs: 3000 }))
      const { container } = render(() => <App />)
      fireEvent.keyDown(window, { key: ' ' }) // 緊急
      expect(h1Text(container)).toBe('緊急です。来てください。')
      openCaregiverMenu(container)
      selectCaregiverTab(container, '選び方')
      const panel = container.querySelector('.caregiver-tabpanel') as HTMLElement
      fireEvent.click(resetButton(panel))
      fireEvent.click(resetButton(panel))
      expect(saved().intervalMs).toBe(1500)
      expect(h1Text(container)).toBe('緊急です。来てください。')
      expect(JSON.parse(window.localStorage.getItem('libra:emergency') ?? 'null')).toEqual({
        active: true,
        details: [],
        sub: null,
      })
    })

    it('localStorage が使えなくても例外にならず、画面上の設定は既定に戻る', () => {
      const { container, panel } = openTab('表示', { fontSize: 'xlarge' })
      const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('quota')
      })
      try {
        expect(() => {
          fireEvent.click(resetButton(panel))
          fireEvent.click(resetButton(panel))
        }).not.toThrow()
        expect(panel.textContent).toContain('初期値に戻しました')
        expect(document.documentElement.dataset.fontSize).toBe('standard')
        expect(container.querySelector('.caregiver-panel')).not.toBeNull()
      } finally {
        spy.mockRestore()
      }
    })

    it('初期値のまま 2 回続けて実行しても壊れず、初期値のまま保存される(冪等)', () => {
      const { panel } = openTab('選び方', {})
      for (let i = 0; i < 2; i += 1) {
        fireEvent.click(resetButton(panel))
        fireEvent.click(resetButton(panel))
      }
      expect(saved().intervalMs).toBe(1500)
      expect(panel.textContent).toContain('初期値に戻しました')
    })
  })
})
