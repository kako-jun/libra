// Issue #58/#79: 常時案内(.screen-notes / スキャンタブの各設定の下の「いまの動作」)の App 結合テスト。
// 文言と条件の表引きは lib/__tests__/guidance.test.ts。ここは「実際の状態遷移・設定変更・
// DOM 上の場所」に案内が追従すること(隠せない・場所固定)を確認する。
//
// デシジョンテーブル(App 結合):
//   操作/状態                         | 観測
//   起動直後(既定)・通常時の全画面    | .screen-notes は DOM に無い(帯の高さ0)
//   緊急開始(urgentDetail)            | .screen-notes に振動案内だけ → 解除で帯ごと消える
//   緊急復元+振動ON                   | 再起動後の振動注意 → 画面に触れると消える
//   緊急復元+振動OFF                  | 帯ごと出ない
//   介助者メニュー「スキャン」タブ   | 各設定の下の説明(Issue #111)が現在の設定値に追従(連打無視・押し方・読み上げ割り込み)
//   介助者メニュー表示中            | 上部の固定説明は出さない(Issue #138)。60秒で閉じる等の動きは変わらない
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import { chooseRadio, editorOpenPanel, editorOpenScreen, openPanelEditor } from './appTestKit'
import * as offlineReadyModule from '../lib/offlineReady'
import { DEFAULT_SETTINGS } from '../lib/settings'

const HEAD_HOLD_MS = 2000
const INTERVAL_MS = 1500

class MockAudioContext {
  state: 'running' | 'suspended' = 'running'
  currentTime = 0
  destination = {}
  resume = vi.fn().mockResolvedValue(undefined)
  createOscillator() {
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

const VIBRATION_FRAGMENT = '3秒ごとに振動'
const AWAIT_TOUCH = '画面に触れるかキーを押すと、振動を再開します。'
const AUDITORY_FRAGMENT =
  '伝えたことの読み上げは、途中で切れません。枠が移るたびの読み上げは、伝えたことの読み上げが終わってから始まります。ただし、読み上げがとても長く続くときは、安全のため、途中で終わることがあります。'
const SCREEN_CHANGE =
  '押している間に画面やパネルの並びが変わると、その押し方は数えません。モールス入力には当てはまりません。'

function tileLabels(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('.tile-label')).map((el) => el.textContent ?? '')
}
function scanningLabel(container: HTMLElement): string | null {
  return container.querySelector('.tile.scanning .tile-label')?.textContent ?? null
}
function selectByLabel(container: HTMLElement, label: string) {
  // 先頭待機が間隔の整数倍でない(既定 2.0 秒 / 間隔 1.5 秒)ので、連打無視を先に過ぎてから 100ms ずつ進めて目的の項目で押す
  vi.advanceTimersByTime(600)
  for (let i = 0; i < 400 && scanningLabel(container) !== label; i += 1) vi.advanceTimersByTime(100)
  expect(scanningLabel(container)).toBe(label)
  fireEvent.keyDown(window, { key: ' ' })
}
function screenNotes(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('.screen-notes li')).map(
    (li) => li.textContent ?? '',
  )
}
function notesText(container: HTMLElement): string {
  return screenNotes(container).join('\n')
}
/** 介助者メニュー「スキャン」タブの、各設定の下の説明(.caregiver-behavior。Issue #111) */
function behaviorNotes(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('p.caregiver-hint.caregiver-behavior')).map(
    (p) => p.textContent ?? '',
  )
}
function openCaregiverMenu(container: HTMLElement) {
  fireEvent.click(container.querySelector('.caregiver-button') as HTMLElement)
}
function closeCaregiverMenu(container: HTMLElement) {
  const close = Array.from(container.querySelectorAll('button')).find(
    (b) => b.textContent === '閉じる',
  ) as HTMLElement
  fireEvent.click(close)
}
function selectCaregiverTab(container: HTMLElement, label: string) {
  const tab = Array.from(container.querySelectorAll('[role="tab"]')).find(
    (t) => t.textContent === label,
  ) as HTMLElement
  expect(tab).toBeTruthy()
  fireEvent.click(tab)
}
function setSlider(container: HTMLElement, labelStart: string, value: number) {
  const field = Array.from(container.querySelectorAll('.caregiver-range')).find((l) =>
    l.textContent?.startsWith(labelStart),
  )
  const input = field?.querySelector('input[type="range"]') as HTMLInputElement
  expect(input).toBeTruthy()
  fireEvent.input(input, { target: { value: String(value) } })
}
function withSettings(settings: Record<string, unknown>) {
  window.localStorage.setItem('libra', JSON.stringify(settings))
}
/** 設定→閉じる(閉じるとスキャンがホーム先頭から再開する) */
function changeSettingsViaMenu(container: HTMLElement, change: () => void) {
  openCaregiverMenu(container)
  change()
  closeCaregiverMenu(container)
}
/** メニューを開いてスキャンタブの各設定の下の説明を読み、閉じる */
function readBehavior(container: HTMLElement): string {
  openCaregiverMenu(container)
  selectCaregiverTab(container, '選び方')
  const text = behaviorNotes(container).join('\n')
  closeCaregiverMenu(container)
  return text
}

describe('Issue #58: 常時案内(App 結合)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    window.localStorage.clear()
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
    vi.spyOn(offlineReadyModule, 'recheckOfflineReady').mockResolvedValue(undefined)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
    window.localStorage.clear()
  })

  describe('通常時は帯を出さない', () => {
    it('起動直後(既定)のホームに .screen-notes は無い(連打無視・先頭待機の案内も本人画面に出さない)', () => {
      const { container } = render(() => <App />)
      expect(container.querySelector('.screen-notes')).toBeNull()
    })

    it('伝達直後・下位画面・文字盤でも .screen-notes は無い', () => {
      const { container } = render(() => <App />)
      vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS) // index1 は「もう一度」、index2 が「はい」
      fireEvent.keyDown(window, { key: ' ' }) // はい → home
      expect(container.querySelector('.message-panel h1')?.textContent).toBe('はい。')
      expect(container.querySelector('.screen-notes')).toBeNull()
      selectByLabel(container, 'その他')
      selectByLabel(container, '文字盤')
      expect(container.querySelector('.screen-notes')).toBeNull()
    })

    it('設定を変えても(連打無視・押し方・聴覚スキャン)通常時は .screen-notes が無い', () => {
      withSettings({
        debounceMs: 800,
        minHoldMs: 800,
        activateOn: 'release',
        auditoryScan: true,
        voiceMode: 'short',
      })
      const { container } = render(() => <App />)
      expect(container.querySelector('.screen-notes')).toBeNull()
    })
  })

  describe('緊急の案内', () => {
    // 帯の右端の解除ボタンを 2 回押す(#203。2 回目は 1 回目から 0.5 秒以上・5 秒以内)
    function clearEmergencyViaMenu(container: HTMLElement) {
      const clear = container.querySelector('.emergency-clear') as HTMLElement
      fireEvent.click(clear)
      vi.advanceTimersByTime(600)
      fireEvent.click(clear)
    }

    it('緊急開始で振動の案内が出て、解除で消える', () => {
      const { container } = render(() => <App />)
      expect(notesText(container)).not.toContain(VIBRATION_FRAGMENT)
      fireEvent.keyDown(window, { key: ' ' }) // 緊急(urgentDetail へ)
      expect(notesText(container)).toContain(VIBRATION_FRAGMENT)
      clearEmergencyViaMenu(container)
      expect(container.querySelector('.screen-notes')).toBeNull()
    })

    it('緊急中のホームでも出るのは振動の1行だけ(押し方・先頭待機は書かない)。解除で帯ごと消える', () => {
      const { container } = render(() => <App />)
      fireEvent.keyDown(window, { key: ' ' }) // 緊急
      vi.advanceTimersByTime(HEAD_HOLD_MS)
      fireEvent.keyDown(window, { key: ' ' }) // 戻る → home
      expect(screenNotes(container)).toHaveLength(1)
      expect(notesText(container)).toContain(VIBRATION_FRAGMENT)
      clearEmergencyViaMenu(container)
      expect(container.querySelector('.screen-notes')).toBeNull()
    })

    it('振動OFFなら緊急中でも振動の案内は出ない', () => {
      withSettings({ hapticsEnabled: false })
      const { container } = render(() => <App />)
      fireEvent.keyDown(window, { key: ' ' })
      expect(container.querySelector('.screen-notes')).toBeNull()
    })

    it('緊急復元かつ振動ONでだけ再起動後の注意が出て、画面に触れると消える', () => {
      window.localStorage.setItem(
        'libra:emergency',
        JSON.stringify({ active: true, details: [], sub: null }),
      )
      const { container } = render(() => <App />)
      expect(notesText(container)).toContain(VIBRATION_FRAGMENT)
      expect(notesText(container)).toContain(AWAIT_TOUCH)
      fireEvent.pointerDown(document.body)
      vi.advanceTimersByTime(1) // 解除はブラウザの操作判定(次のタスク)に合わせる
      expect(notesText(container)).not.toContain(AWAIT_TOUCH)
      expect(notesText(container)).toContain(VIBRATION_FRAGMENT) // 振動の案内は緊急中は残る
    })

    it('緊急復元でもキー入力で触れた扱いになり、注意が消える', () => {
      window.localStorage.setItem(
        'libra:emergency',
        JSON.stringify({ active: true, details: [], sub: null }),
      )
      const { container } = render(() => <App />)
      expect(notesText(container)).toContain(AWAIT_TOUCH)
      fireEvent.keyDown(window, { key: 'a' })
      vi.advanceTimersByTime(1)
      expect(notesText(container)).not.toContain(AWAIT_TOUCH)
    })

    it('緊急復元でも振動OFFなら振動案内も再起動後の注意も出ない', () => {
      withSettings({ hapticsEnabled: false })
      window.localStorage.setItem(
        'libra:emergency',
        JSON.stringify({ active: true, details: [], sub: null }),
      )
      const { container } = render(() => <App />)
      expect(container.querySelector('.screen-notes')).toBeNull()
    })

    it('緊急でない通常起動では再起動後の注意は出ない', () => {
      const { container } = render(() => <App />)
      expect(container.querySelector('.screen-notes')).toBeNull()
    })
  })

  describe('設定への追従(スキャンタブの各設定の下の説明)', () => {
    it('保存済み設定で起動すると、押し方の文言がその値になる(先頭待機は書かない)', () => {
      withSettings({
        debounceMs: 0,
        minHoldMs: 800,
        activateOn: 'release',
        intervalMs: 2000,
        headHoldMultiplier: 3,
      })
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      selectCaregiverTab(container, '選び方')
      // 保存値の 0 は下限の 0.1 秒として読み込む(Issue #164)
      expect(behaviorNotes(container)).toEqual([
        '0.1秒以内に続けて押しても数えません。うっかり二度押しするのを防ぐためです。画面が切り替わった直後も同じです。モールス入力には当てはまりません。',
        `0.8秒以上押し続けて離すと決まります。短く押しただけでは数えません。${SCREEN_CHANGE}`,
      ])
    })

    it('既定では連打無視の説明だけが、連打無視の設定のすぐ下に読める。「いまの動作」の見出しは無い(Issue #111)', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      selectCaregiverTab(container, '選び方')
      expect(behaviorNotes(container)).toEqual([
        '0.5秒以内に続けて押しても数えません。うっかり二度押しするのを防ぐためです。画面が切り替わった直後も同じです。モールス入力には当てはまりません。',
      ])
      const hint = container.querySelector('p.caregiver-behavior') as HTMLElement
      expect(hint.previousElementSibling?.textContent).toContain('連打を数えない時間')
      expect(container.querySelector('.caregiver-section-title')).toBeNull()
      expect(container.querySelector('.caregiver-panel')?.textContent).not.toContain('いまの動作')
    })

    it('スキャンタブ以外(使用準備など)には設定の下の説明は出ない', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      for (const label of ['使用準備', 'モールス', '音と振動', '表示']) {
        selectCaregiverTab(container, label)
        expect(container.querySelector('.caregiver-behavior'), label).toBeNull()
      }
    })

    it('連打無視は 0.1 秒より下げられない: スライダーを 0 にしても下限になり、その説明と保存値が残る(Issue #164)', () => {
      const { container } = render(() => <App />)
      expect(readBehavior(container)).toContain('0.5秒以内に続けて押しても数えません')
      changeSettingsViaMenu(container, () => {
        selectCaregiverTab(container, '選び方')
        const slider = Array.from(container.querySelectorAll('.caregiver-field'))
          .find((field) => field.textContent?.includes('連打を数えない時間'))
          ?.querySelector('input') as HTMLInputElement
        expect(slider.min).toBe('100')
        expect(slider.max).toBe('3000')
        setSlider(container, '連打を数えない時間', 0)
      })
      expect(readBehavior(container)).toContain('0.1秒以内に続けて押しても数えません')
      expect(JSON.parse(window.localStorage.getItem('libra') as string).debounceMs).toBe(100)
    })

    it('押す時間の下限・決定のタイミングを変えると、押し方の行が追従する', () => {
      const { container } = render(() => <App />)
      expect(readBehavior(container)).not.toContain('押し続け')
      changeSettingsViaMenu(container, () => {
        selectCaregiverTab(container, '選び方')
        setSlider(container, '押したと数える長さ', 700)
      })
      expect(readBehavior(container)).toContain(
        `0.7秒以上押し続けると決まります。短く押しただけでは数えません。${SCREEN_CHANGE}`,
      )
      changeSettingsViaMenu(container, () => {
        selectCaregiverTab(container, '選び方')
        chooseRadio(container, '離した瞬間')
      })
      expect(readBehavior(container)).toContain(
        `0.7秒以上押し続けて離すと決まります。短く押しただけでは数えません。${SCREEN_CHANGE}`,
      )
      changeSettingsViaMenu(container, () => {
        selectCaregiverTab(container, '選び方')
        setSlider(container, '押したと数える長さ', 0)
      })
      expect(readBehavior(container)).toContain(
        `押して離すと決まります。押した瞬間は決まりません。${SCREEN_CHANGE}`,
      )
    })

    it('先頭待機の設定は実際の秒数を併記し、既定 2.0 秒でスライダーが既定位置(丸めでずれない)・倍率と間隔の変更に追従する(Issue #92)', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      selectCaregiverTab(container, '選び方')
      const field = () =>
        Array.from(container.querySelectorAll('.caregiver-range')).find((l) =>
          l.textContent?.startsWith('最初のパネルの長さ'),
        ) as HTMLElement
      const slider = () => field().querySelector('input[type="range"]') as HTMLInputElement
      expect(field().textContent).toContain('間隔の 1.3 倍で、約 2.0 秒')
      expect(slider().value).toBe('4')
      setSlider(container, '最初のパネルの長さ', 6) // 6/3 = 2
      expect(field().textContent).toContain('間隔の 2 倍で、約 3.0 秒')
      expect(slider().value).toBe('6')
      setSlider(container, '枠が移る間隔', 2000)
      expect(field().textContent).toContain('間隔の 2 倍で、約 4.0 秒')
    })

    it('枠が移る間隔と最初のパネルの長さを変えても先頭待機の文言はどこにも出ない', () => {
      const { container } = render(() => <App />)
      changeSettingsViaMenu(container, () => {
        selectCaregiverTab(container, '選び方')
        setSlider(container, '枠が移る間隔', 2000)
        setSlider(container, '最初のパネルの長さ', 8)
      })
      expect(readBehavior(container)).not.toContain('先頭')
      expect(container.querySelector('.screen-notes')).toBeNull()
    })

    it('聴覚スキャンを ON にしたときだけ読み上げ割り込み抑止の案内が出る(音声モードが読み上げのとき)', () => {
      withSettings({ voiceMode: 'short' })
      const { container } = render(() => <App />)
      expect(readBehavior(container)).not.toContain(AUDITORY_FRAGMENT)
      openCaregiverMenu(container)
      selectCaregiverTab(container, '選び方') // 聴覚スキャンはスキャンタブにある(Issue #111)
      const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement
      fireEvent.click(checkbox)
      closeCaregiverMenu(container)
      expect(readBehavior(container)).toContain(AUDITORY_FRAGMENT)
      openCaregiverMenu(container)
      selectCaregiverTab(container, '選び方')
      fireEvent.click(container.querySelector('input[type="checkbox"]') as HTMLInputElement)
      closeCaregiverMenu(container)
      expect(readBehavior(container)).not.toContain(AUDITORY_FRAGMENT)
    })

    it('音声モードが OFF のままなら、聴覚スキャン ON でも読み上げ割り込み抑止の案内は出ない', () => {
      withSettings({ auditoryScan: true, voiceMode: 'off' })
      const { container } = render(() => <App />)
      expect(readBehavior(container)).not.toContain(AUDITORY_FRAGMENT)
    })

    it('タブを切り替えても外枠(パネル・ヘッダ・タブ列)の親子関係は変わらない', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      const panel = container.querySelector('.caregiver-panel') as HTMLElement
      const children = () =>
        Array.from(panel.children).map((el) => el.className.toString().split(' ')[0])
      selectCaregiverTab(container, '使用準備')
      const before = children()
      for (const label of ['選び方', '使用準備', 'モールス', '使用準備']) {
        selectCaregiverTab(container, label)
        expect(children()).toEqual(before)
      }
    })

    it('振動をメニューで OFF にすると、緊急中の振動案内が帯ごと消える', () => {
      const { container } = render(() => <App />)
      fireEvent.keyDown(window, { key: ' ' }) // 緊急
      expect(notesText(container)).toContain(VIBRATION_FRAGMENT)
      openCaregiverMenu(container)
      selectCaregiverTab(container, '音と振動')
      const checkbox = Array.from(container.querySelectorAll('label.caregiver-checkbox')).find(
        (l) => l.textContent?.includes('振動を使う'),
      )?.firstElementChild as HTMLInputElement
      fireEvent.click(checkbox)
      closeCaregiverMenu(container)
      expect(container.querySelector('.screen-notes')).toBeNull()
    })
  })

  describe('場所の固定と隠せないこと', () => {
    it('モールス画面(通常)には .screen-notes が無く、モールス凡例は従来どおり出る', () => {
      withSettings({ morseEnabled: true })
      const { container } = render(() => <App />)
      selectByLabel(container, 'その他')
      selectByLabel(container, '文字盤')
      selectByLabel(container, 'モールス')
      expect(container.querySelector('.morse-panel')).not.toBeNull()
      expect(container.querySelector('.screen-notes')).toBeNull()
      const legend = container.querySelector('.morse-legend')
      expect(legend).not.toBeNull()
      expect(legend?.textContent).toContain('短く押す')
    })

    it('モールス画面でも緊急中は振動の案内だけ出る', () => {
      withSettings({ morseEnabled: true })
      window.localStorage.setItem(
        'libra:emergency',
        JSON.stringify({ active: true, details: [], sub: null }),
      )
      const { container } = render(() => <App />)
      selectByLabel(container, 'その他')
      selectByLabel(container, '文字盤')
      selectByLabel(container, 'モールス')
      vi.advanceTimersByTime(1)
      expect(container.querySelector('.morse-panel')).not.toBeNull()
      expect(container.querySelector('.emergency-status')).not.toBeNull()
      const notes = screenNotes(container)
      // モールスへ入るキー操作で「触れた」扱いなので注意は消え、振動だけ
      expect(notes).toHaveLength(1)
      expect(notes[0]).toContain(VIBRATION_FRAGMENT)
    })

    it('.screen-notes は(緊急中)本人画面で同じ親(app-shell)・盤面の直後・aria-label付きに出る', () => {
      withSettings({ morseEnabled: true })
      window.localStorage.setItem(
        'libra:emergency',
        JSON.stringify({ active: true, details: [], sub: null }),
      )
      const { container } = render(() => <App />)
      const shell = container.querySelector('main.app-shell') as HTMLElement
      const placement = () => {
        const el = container.querySelector('.screen-notes') as HTMLElement | null
        if (!el) return null
        return {
          parentIsShell: el.parentElement === shell,
          afterBoard: el.previousElementSibling?.classList.contains('grid-board') ?? false,
          tag: el.tagName,
          label: el.getAttribute('aria-label'),
        }
      }
      const expected = {
        parentIsShell: true,
        afterBoard: true,
        tag: 'SECTION',
        label: '操作と自動で起きること',
      }
      expect(placement()).toEqual(expected) // home
      selectByLabel(container, 'その他')
      selectByLabel(container, '文字盤') // letters
      expect(placement()).toEqual(expected)
      selectByLabel(container, '戻る') // その他 へ
      selectByLabel(container, '戻る') // home へ
      expect(placement()).toEqual(expected)
    })

    it('設定項目にも画面にも、案内を隠す・切り替える操作が無い', () => {
      expect(Object.keys(DEFAULT_SETTINGS).filter((k) => /guid|note|hint|案内/i.test(k))).toEqual(
        [],
      )
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      const tabs = Array.from(container.querySelectorAll('[role="tab"]')) as HTMLElement[]
      for (const tab of tabs) {
        fireEvent.click(tab)
        const controls = Array.from(
          container.querySelectorAll('.caregiver-panel label, .caregiver-panel button'),
        ).map((el) => el.textContent ?? '')
        for (const text of controls) {
          expect(text).not.toMatch(/案内.*(非表示|隠|表示)|(非表示|隠す).*案内/)
        }
      }
      // 画面側にも閉じる/隠すボタンは無い
      closeCaregiverMenu(container)
      expect(container.querySelector('.screen-notes button')).toBeNull()
    })

    it('案内に絵文字が含まれない(画面・介助者メニュー)', () => {
      const emoji = /\p{Extended_Pictographic}/u
      const { container } = render(() => <App />)
      fireEvent.keyDown(window, { key: ' ' }) // 緊急で行を増やす
      expect(emoji.test(notesText(container))).toBe(false)
      openCaregiverMenu(container)
      expect(emoji.test(behaviorNotes(container).join(''))).toBe(false)
    })

    it('既存の .screen-guide は壊れておらず、常時案内の文言を含まない', () => {
      const { container } = render(() => <App />)
      const guide = container.querySelector('.screen-guide') as HTMLElement
      expect(guide).not.toBeNull()
      expect(guide.textContent?.length).toBeGreaterThan(0)
      expect(container.querySelector('.screen-notes')).toBeNull()
      expect(guide.textContent).not.toContain('連打は数えません')
    })
  })

  describe('介助者メニューの上部の固定説明は無い(Issue #138。自動で閉じる動きは変えない)', () => {
    it('どのタブでも上部の固定説明(枠ごと)が無く、ヘッダの直後はタブ列', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      const tabs = Array.from(container.querySelectorAll('[role="tab"]')) as HTMLElement[]
      expect(tabs.length).toBe(10)
      for (const tab of tabs) {
        fireEvent.click(tab)
        expect(container.querySelector('.caregiver-notes')).toBeNull()
        const header = container.querySelector('.caregiver-header') as HTMLElement
        expect(header.nextElementSibling?.className).toBe('caregiver-tabs')
        const panel = container.querySelector('.caregiver-panel')?.textContent ?? ''
        expect(panel).not.toContain('秒タップしないと')
        expect(panel).not.toContain('キーやスイッチを押すと閉じて')
        expect(panel).not.toContain('開いている間は、スキャン')
        expect(panel).not.toContain('周するとホームに戻ります')
      }
    })

    it('60 秒の無操作で閉じる', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      vi.advanceTimersByTime(59999)
      expect(container.querySelector('.caregiver-panel')).not.toBeNull()
      vi.advanceTimersByTime(1)
      expect(container.querySelector('.caregiver-panel')).toBeNull()
    })
  })

  describe('介助者メニューと本人画面の実挙動', () => {
    it('60秒の自動クローズ: パネルの編集画面の入力欄の打鍵では延びず、パネル内のタップでだけ延びる', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      const editor = openPanelEditor(container)
      editorOpenScreen(editor, '要望')
      editorOpenPanel(editor, 'トイレ')
      // 画面とパネルを選んだ click は pointerdown ではないので、時間は開いたときから数える
      const field = container.querySelector(
        '.caregiver-panel textarea, .caregiver-panel input[type="text"]',
      ) as HTMLElement
      expect(field).toBeTruthy()
      vi.advanceTimersByTime(40000)
      fireEvent.keyDown(field, { key: 'a' }) // 打鍵(編集)は閉じないが、タイマーも延ばさない
      expect(container.querySelector('.caregiver-panel')).not.toBeNull()
      vi.advanceTimersByTime(21000) // 開いてから 61 秒
      expect(container.querySelector('.caregiver-panel')).toBeNull()
    })

    it('パネル内のタップ(pointerdown)は60秒を延ばす', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      vi.advanceTimersByTime(40000)
      fireEvent.pointerDown(container.querySelector('.caregiver-tabpanel') as HTMLElement)
      vi.advanceTimersByTime(40000) // 開いてから 80 秒だが、タップから 40 秒
      expect(container.querySelector('.caregiver-panel')).not.toBeNull()
    })

    it('タブ上の←/→/Home/End はタブ移動で閉じず、他のキーは閉じる', () => {
      const { container } = render(() => <App />)
      openCaregiverMenu(container)
      const tab = container.querySelector('[role="tab"]') as HTMLElement
      tab.focus()
      fireEvent.keyDown(tab, { key: 'ArrowRight' })
      expect(container.querySelector('.caregiver-panel')).not.toBeNull()
      fireEvent.keyDown(tab, { key: 'a' }) // それ以外のキーは本人入力として閉じる
      expect(container.querySelector('.caregiver-panel')).toBeNull()
    })

    it('聴覚スキャンの読み上げ: 伝達の発話中は割り込まず、伝達が終わってから読み上げる(Issue #101)', () => {
      withSettings({ auditoryScan: true, voiceMode: 'short' })
      const { container } = render(() => <App />)
      const synth = (
        window as unknown as {
          speechSynthesis: { cancel: ReturnType<typeof vi.fn>; speak: ReturnType<typeof vi.fn> }
        }
      ).speechSynthesis
      for (let i = 0; i < 40 && scanningLabel(container) !== 'はい'; i += 1) {
        vi.advanceTimersByTime(INTERVAL_MS)
      }
      synth.cancel.mockClear()
      synth.speak.mockClear()
      fireEvent.keyDown(window, { key: ' ' }) // はい: 伝達の読み上げ(speak 自身の cancel が1回)
      expect(synth.cancel).toHaveBeenCalledTimes(1)
      const transmission = synth.speak.mock.calls[synth.speak.mock.calls.length - 1][0] as {
        text: string
        onend?: () => void
      }
      expect(transmission.text).toBe('はい。')
      // カーソルが進んでも、伝達の発話中は cancel も speak もしない(読み上げは保留される)
      vi.advanceTimersByTime(HEAD_HOLD_MS + INTERVAL_MS)
      expect(synth.cancel).toHaveBeenCalledTimes(1)
      expect(synth.speak.mock.calls.length).toBe(1)
      // 伝達が終わると、保留されていた最新の項目が読まれる
      transmission.onend?.()
      expect(synth.speak.mock.calls.length).toBe(2)
      expect((synth.speak.mock.calls[1][0] as { text: string }).text).toBe(scanningLabel(container))
    })

    it('振動できない端末(navigator.vibrate なし)では、振動の案内を出さず「振動できません」を出す', () => {
      delete (navigator as unknown as { vibrate?: unknown }).vibrate
      const { container } = render(() => <App />)
      fireEvent.keyDown(window, { key: ' ' }) // 緊急
      expect(notesText(container)).toContain('この端末は振動できません。')
      expect(notesText(container)).not.toContain('秒ごとに振動')
    })

    it('振動できる端末では「振動できません」は出ない', () => {
      const { container } = render(() => <App />)
      fireEvent.keyDown(window, { key: ' ' })
      expect(notesText(container)).not.toContain('振動できません')
    })
  })

  describe('低い画面の短縮文言(matchMedia)', () => {
    type Listener = (event: { matches: boolean }) => void
    // 本人画面の帯は「高さ500px以下か幅480px以下」で短縮形にする
    function mockMatchMedia(
      initial: boolean,
      queries: string[] = ['(max-height: 500px), (max-width: 480px)', '(max-height: 500px)'],
    ) {
      const listeners: Listener[] = []
      let matches = initial
      ;(window as unknown as { matchMedia?: unknown }).matchMedia = vi.fn((query: string) => ({
        get matches() {
          return queries.includes(query) ? matches : false
        },
        media: query,
        addEventListener: (_: string, l: Listener) => listeners.push(l),
        removeEventListener: (_: string, l: Listener) => {
          const at = listeners.indexOf(l)
          if (at >= 0) listeners.splice(at, 1)
        },
      }))
      return (next: boolean) => {
        matches = next
        for (const l of [...listeners]) l({ matches: next })
      }
    }
    afterEach(() => {
      delete (window as unknown as { matchMedia?: unknown }).matchMedia
    })

    it('高さ500px以下でも、介助者メニューの設定の下の説明は通常文言のまま(本人画面の帯だけ短縮形)', () => {
      mockMatchMedia(true)
      const { container } = render(() => <App />)
      expect(container.querySelector('.screen-notes')).toBeNull() // 通常時は帯なし
      openCaregiverMenu(container)
      selectCaregiverTab(container, '選び方')
      expect(behaviorNotes(container)).toEqual([
        '0.5秒以内に続けて押しても数えません。うっかり二度押しするのを防ぐためです。画面が切り替わった直後も同じです。モールス入力には当てはまりません。',
      ])
      closeCaregiverMenu(container)
      fireEvent.keyDown(window, { key: ' ' }) // 緊急
      expect(screenNotes(container)).toEqual(['緊急中は3秒ごとに振動。'])
    })

    it('高さの条件が変わると(回転など)、その場で通常形と短縮形が切り替わる', () => {
      const setShort = mockMatchMedia(false)
      const { container } = render(() => <App />)
      fireEvent.keyDown(window, { key: ' ' }) // 緊急
      expect(screenNotes(container)).toHaveLength(1)
      expect(notesText(container)).toContain('緊急中は3秒ごとに振動します。')
      setShort(true)
      expect(screenNotes(container)).toHaveLength(1)
      expect(notesText(container)).not.toContain('振動します')
      expect(notesText(container)).toContain('緊急中は3秒ごとに振動。')
      setShort(false)
      expect(notesText(container)).toContain('緊急中は3秒ごとに振動します。')
    })

    it('幅480px以下だけ(高さは十分)でも、本人画面の帯は短縮形', () => {
      mockMatchMedia(true, ['(max-height: 500px), (max-width: 480px)'])
      const { container } = render(() => <App />)
      fireEvent.keyDown(window, { key: ' ' }) // 緊急
      expect(screenNotes(container)).toEqual(['緊急中は3秒ごとに振動。'])
    })
  })

  describe('場所の固定(スタイル)', () => {
    // CSS の実体を読む(vitest は CSS を空にするため fs で読む。node の型は入れていない)
    let css = ''
    beforeAll(async () => {
      // @ts-expect-error node:fs の型定義は無い(実行時には存在する)
      const fs = (await import('node:fs')) as {
        readFileSync: (path: string, enc: string) => string
      }
      const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
      css = fs.readFileSync(`${cwd}/src/styles/globals.css`, 'utf8')
    })
    const ruleBody = (selector: string): string => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const matches = [...css.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, 'g'))]
      return matches.map((m) => m[1]).join('\n')
    }

    it('.screen-notes は .app-shell の最終行(grid-row: 6)に固定され、行定義は6トラック', () => {
      expect(ruleBody('.screen-notes')).toMatch(/grid-row:\s*6\b/)
      const templates = [
        ...css.matchAll(/\.app-shell\s*\{[^}]*grid-template-rows:\s*([^;]+);/g),
      ].map((m) => m[1].trim())
      expect(templates.at(-1)?.split(/\s+/)).toHaveLength(6)
      expect(templates.at(-1)?.split(/\s+/).at(-1)).toBe('auto')
    })

    it('.screen-notes に非表示・位置変更の宣言が無く、画面ごとの上書きも無い', () => {
      const body = ruleBody('.screen-notes')
      expect(body).not.toMatch(/display:\s*none|visibility:\s*hidden|position:\s*(fixed|absolute)/)
      expect(css).not.toMatch(/\.(is-morse|screen-[a-z]+)\s+\.screen-notes/)
      expect(css).not.toMatch(/\.screen-notes[^{]*\{[^}]*grid-row:\s*(?!6\b)\d/)
    })

    /** CSS 全体から、指定セレクタの規則(メディアクエリの内側も含む)の font-size の下限(rem)を全部集める */
    const fontSizesRem = (selector: string): number[] => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const rules = [...css.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'g'))]
      const sizes: number[] = []
      for (const rule of rules) {
        const decl = rule[1].match(/font-size:\s*([^;]+);/)
        if (!decl) continue
        // clamp(下限, 推奨, 上限) は下限(1つ目)が実効の最小。単独の rem 指定はその値
        const first = decl[1].match(/(?:clamp\(\s*)?([\d.]+)rem/)
        expect(first, `${selector} の font-size「${decl[1]}」は rem で読めること`).not.toBeNull()
        sizes.push(Number(first?.[1]))
      }
      return sizes
    }

    it('帯の本文の文字は 0.7rem 以上(下限を静的に縛る)', () => {
      for (const selector of ['.screen-notes']) {
        const sizes = fontSizesRem(selector)
        expect(sizes.length, `${selector} の font-size 宣言`).toBeGreaterThan(0)
        for (const size of sizes) expect(size).toBeGreaterThanOrEqual(0.7)
      }
    })

    /** `@media <条件> { ... }` ブロックの本文(波括弧の対応を数えて取り出す) */
    const mediaBlocks = (): Array<{ query: string; body: string }> => {
      const blocks: Array<{ query: string; body: string }> = []
      for (const m of css.matchAll(/@media\s*([^{]+)\{/g)) {
        let depth = 1
        let k = (m.index ?? 0) + m[0].length
        const start = k
        while (k < css.length && depth > 0) {
          if (css[k] === '{') depth += 1
          else if (css[k] === '}') depth -= 1
          k += 1
        }
        blocks.push({ query: m[1].trim(), body: css.slice(start, k - 1) })
      }
      return blocks
    }

    it('帯の文字を縮める条件は「高さ」だけ(幅が狭いだけの縦長スマホは基本の clamp のまま)', () => {
      // 基本規則は clamp(0.72rem, 1.9vh, 0.95rem)
      expect(ruleBody('.screen-notes')).toMatch(
        /font-size:\s*clamp\(0\.72rem,\s*1\.9vh,\s*0\.95rem\)/,
      )
      for (const { query, body } of mediaBlocks()) {
        const shrinks = /\.screen-notes\s*\{[^}]*font-size/.test(body)
        if (shrinks) {
          expect(query).toMatch(/max-height/)
          expect(query).not.toMatch(/max-width/)
        }
      }
    })
  })
})
