// #203 段階 4(不快と要望)のテスト設計に基づく App レベルの追加テスト。
// 既存の App.test.tsx / EmergencyMerge.test.tsx / AppReplyStage3.test.tsx で満たされている観点は重複させない。
// S4-15(赤を全部集めて帯の詳細を確かめる)は、EmergencyMerge.test.tsx の既存構造を壊さないため
// このファイルに置いた(設計の「EmergencyMerge を拡張するか AppStage4 に足すか」の後者)。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import { HAPTIC_PATTERNS } from '../lib/feedback'
import { buildMenu, type ScreenId } from '../lib/menus'
import { DEFAULT_PHRASES, savePanels } from '../lib/__tests__/panelKit'
import {
  EMERGENCY_MESSAGE,
  breadcrumb,
  buttonByText,
  clearByBandButton,
  clearDeviceCalls,
  editorOpenPanel,
  editorOpenScreen,
  editorPanelLabels,
  editorSave,
  editorSetLabel,
  editorSetText,
  isEmergency,
  isHome,
  openCaregiverMenu,
  openPanelEditor,
  pressSwitch,
  scanningLabel,
  setSettings,
  setupApp,
  shownMessage,
  spoken,
  tap,
  teardownApp,
  tileLabels,
  vibrations,
} from './appTestKit'

beforeEach(setupApp)
afterEach(teardownApp)

const bandDetails = (c: HTMLElement): string[] =>
  Array.from(c.querySelectorAll('.emergency-details li')).map((li) => li.textContent ?? '')

describe('S4-09: 押す回数(不快・要望の両チェーンとも、言葉まで 4 回で上限以内)', () => {
  it('ホーム → 不快 → その他 → その他 → しびれる = 4 回', () => {
    const { container } = render(() => <App />)
    let presses = 0
    for (const label of ['不快', 'その他', 'その他', 'しびれる']) {
      tap(container, label)
      presses += 1
    }
    expect(presses).toBe(4)
    expect(shownMessage(container)).toBe('しびれます。')
    expect(isHome(container)).toBe(true)
  })

  it('ホーム → 要望 → その他 → その他 → ベッドを起こしてほしい = 4 回', () => {
    const { container } = render(() => <App />)
    let presses = 0
    for (const label of ['要望', 'その他', 'その他', 'ベッドを起こしてほしい']) {
      tap(container, label)
      presses += 1
    }
    expect(presses).toBe(4)
    expect(shownMessage(container)).toBe('ベッドを起こしてほしいです。')
    expect(isHome(container)).toBe(true)
  })
})

describe('S4-10: 段階 4 の赤でない言葉は、§2 の文が伝わり、緊急帯は出ず、ホームへ戻る', () => {
  // その他チェーンの 18 語(熱っぽい 1 + discomfortMore 6 + requestsMore 5 + requestsMore2 6)に、
  // 1 段目の赤でない 5 語(痰・体の向き・トイレ・おむつ・眠りたい)を加えた 23 語すべて
  const cases: { path: string[]; label: string; text: string }[] = [
    // 不快(1 段目)
    { path: ['不快'], label: '痰を取ってほしい', text: '痰を取ってほしいです。' },
    { path: ['不快'], label: '体の向きを変えたい', text: '体の向きを変えたいです。' },
    // 不快 › その他
    { path: ['不快', 'その他'], label: '熱っぽい', text: '熱っぽいです。' },
    // 不快 › その他 › その他
    { path: ['不快', 'その他', 'その他'], label: '暑い', text: '暑いです。' },
    { path: ['不快', 'その他', 'その他'], label: '寒い', text: '寒いです。' },
    { path: ['不快', 'その他', 'その他'], label: '喉が渇いた', text: '喉が渇きました。' },
    { path: ['不快', 'その他', 'その他'], label: 'かゆい', text: 'かゆいです。' },
    { path: ['不快', 'その他', 'その他'], label: '眠れない', text: '眠れません。' },
    { path: ['不快', 'その他', 'その他'], label: 'しびれる', text: 'しびれます。' },
    // 要望(1 段目)
    { path: ['要望'], label: 'トイレ', text: 'トイレに行きたいです。' },
    { path: ['要望'], label: 'おむつを替えてほしい', text: 'おむつを替えてほしいです。' },
    { path: ['要望'], label: '眠りたい', text: '眠りたいです。' },
    // 要望 › その他
    { path: ['要望', 'その他'], label: '静かにしてほしい', text: '静かにしてほしいです。' },
    { path: ['要望', 'その他'], label: '話したい', text: '話したいです。' },
    { path: ['要望', 'その他'], label: '家族に会いたい', text: '家族に会いたいです。' },
    { path: ['要望', 'その他'], label: '先生と話したい', text: '先生と話したいです。' },
    { path: ['要望', 'その他'], label: '薬がほしい', text: '薬がほしいです。' },
    // 要望 › その他 › その他
    {
      path: ['要望', 'その他', 'その他'],
      label: '口を湿らせてほしい',
      text: '口を湿らせてほしいです。',
    },
    {
      path: ['要望', 'その他', 'その他'],
      label: '体を拭いてほしい',
      text: '体を拭いてほしいです。',
    },
    {
      path: ['要望', 'その他', 'その他'],
      label: 'そばにいてほしい',
      text: 'そばにいてほしいです。',
    },
    {
      path: ['要望', 'その他', 'その他'],
      label: '一人にしてほしい',
      text: '一人にしてほしいです。',
    },
    {
      path: ['要望', 'その他', 'その他'],
      label: '手を握ってほしい',
      text: '手を握ってほしいです。',
    },
    {
      path: ['要望', 'その他', 'その他'],
      label: 'ベッドを起こしてほしい',
      text: 'ベッドを起こしてほしいです。',
    },
  ]

  it.each(cases)('$path › $label → $text', ({ path, label, text }) => {
    const { container } = render(() => <App />)
    for (const step of path) tap(container, step)
    tap(container, label)
    expect(shownMessage(container)).toBe(text)
    expect(isHome(container)).toBe(true)
    expect(isEmergency(container)).toBe(false)
  })
})

describe('S4-11: menu-tree §2 の時間窓(不快・要望の両チェーン)', () => {
  const makeReach = (container: HTMLElement) => {
    let t = 0
    return (label: string): number => {
      for (let i = 0; i < 1000 && scanningLabel(container) !== label; i += 1) {
        vi.advanceTimersByTime(100)
        t += 100
      }
      expect(scanningLabel(container), label).toBe(label)
      return t
    }
  }

  it('不快は 8.0 秒・言葉は 13.0〜17.5 秒、その他は 19.0 秒・言葉は 22.5〜28.5 秒、その下は 30.0 秒・言葉は 33.5〜41.0 秒', () => {
    const { container } = render(() => <App />)
    const reach = makeReach(container)
    expect(reach('不快')).toBe(8000)
    pressSwitch()
    expect(reach('苦しい')).toBe(13000)
    expect(reach('体の向きを変えたい')).toBe(17500)
    expect(reach('その他')).toBe(19000)
    pressSwitch()
    expect(reach('気分が悪い')).toBe(22500)
    expect(reach('熱っぽい')).toBe(28500)
    expect(reach('その他')).toBe(30000)
    pressSwitch()
    expect(reach('暑い')).toBe(33500)
    expect(reach('しびれる')).toBe(41000)
    pressSwitch()
    expect(shownMessage(container)).toBe('しびれます。')
    expect(isHome(container)).toBe(true)
  })

  it('要望は 9.5 秒・言葉は 13.0〜19.0 秒、その他は 20.5 秒・言葉は 24.0〜30.0 秒、その下は 31.5 秒・言葉は 35.0〜42.5 秒', () => {
    const { container } = render(() => <App />)
    const reach = makeReach(container)
    expect(reach('要望')).toBe(9500)
    pressSwitch()
    expect(reach('来てほしい')).toBe(13000)
    expect(reach('眠りたい')).toBe(19000)
    expect(reach('その他')).toBe(20500)
    pressSwitch()
    expect(reach('静かにしてほしい')).toBe(24000)
    expect(reach('薬がほしい')).toBe(30000)
    expect(reach('その他')).toBe(31500)
    pressSwitch()
    expect(reach('口を湿らせてほしい')).toBe(35000)
    expect(reach('ベッドを起こしてほしい')).toBe(42500)
    pressSwitch()
    expect(shownMessage(container)).toBe('ベッドを起こしてほしいです。')
    expect(isHome(container)).toBe(true)
  })
})

describe('S4-15: 赤い経路を全部集めて押すと、帯の詳細は押した言葉とちょうど一致する', () => {
  /** ホームから赤い message(tone: urgent)に着く経路と、その項目が帯に入れる文(detail)を機械的に集める */
  function collectRedRoutes(): { path: string[]; detail: string }[] {
    const routes: { path: string[]; detail: string }[] = []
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
        } else if (action.type === 'message' && action.tone === 'urgent') {
          // 定型文はラベルそのもの、痛みの強さは「です」を除いた形が detail に入る(§4)
          routes.push({ path: next, detail: action.detail ?? item.label })
        }
      }
    }
    visit('home', [])
    return routes
  }

  it(
    'どの経路でも帯の詳細は 1 件だけで、押した言葉(痛みは「です」を除いた形)と一致する',
    { timeout: 60_000 },
    () => {
      const routes = collectRedRoutes()
      // 赤 9 語(段階 4 の 8 語 + 気持ちの助けて。#203 段階 6) + 胸の強さ 4 つ +
      // 細かい部位 30 か所の「とても」(#203 段階 5)
      const painSiteCount = (
        ['painHead', 'painBack', 'painBelly', 'painArm', 'painLeg'] as const
      ).reduce((n, g) => n + DEFAULT_PHRASES[g].length, 0)
      expect(routes.length).toBe(9 + 4 + painSiteCount)
      for (const { path, detail } of routes) {
        window.localStorage.clear()
        const view = render(() => <App />)
        for (const label of path) tap(view.container, label)
        expect(isEmergency(view.container), path.join(' → ')).toBe(true)
        expect(bandDetails(view.container), path.join(' → ')).toEqual([detail])
        expect(isHome(view.container), path.join(' → ')).toBe(true)
        view.unmount()
        cleanup()
      }
    },
  )
})

describe('S4-16/S4-17: 緊急の詳細と赤い定型文は、どちらから先に選んでも二重に積まない', () => {
  const shared: { label: string; phrasePath: string[] }[] = [
    { label: '吐きそう', phrasePath: ['不快', 'その他'] },
    { label: '管が抜けた', phrasePath: ['不快', 'その他'] },
    { label: '息ができない', phrasePath: ['不快'] },
  ]

  it.each(shared)(
    'S4-16: $label を定型文で先に押すと、緊急の詳細の候補から消えている',
    ({ label, phrasePath }) => {
      const { container } = render(() => <App />)
      for (const step of phrasePath) tap(container, step)
      tap(container, label)
      expect(bandDetails(container)).toEqual([label])
      tap(container, '緊急')
      expect(breadcrumb(container)).toEqual(['ホーム', '緊急'])
      expect(tileLabels(container)).not.toContain(label)
    },
  )

  it.each(shared)(
    'S4-17: $label を緊急の詳細で先に選ぶと、定型文を押しても帯の詳細は 1 件のまま',
    ({ label, phrasePath }) => {
      const { container } = render(() => <App />)
      tap(container, '緊急')
      tap(container, label)
      expect(bandDetails(container)).toEqual([label])
      expect(isHome(container)).toBe(true)
      for (const step of phrasePath) tap(container, step)
      tap(container, label)
      expect(bandDetails(container)).toEqual([label])
    },
  )
})

describe('S4-18: 赤い言葉の詳細は、再読み込みの後も帯に残る', () => {
  const cases: { path: string[]; label: string }[] = [
    { path: ['不快', 'その他'], label: '気分が悪い' },
    { path: ['要望'], label: '来てほしい' },
    { path: ['不快', 'その他'], label: '落ちそう' },
  ]

  it.each(cases)('$label: 押して再読み込みしても帯に 1 件残る', ({ path, label }) => {
    const first = render(() => <App />)
    for (const step of path) tap(first.container, step)
    tap(first.container, label)
    expect(bandDetails(first.container)).toEqual([label])
    first.unmount()
    cleanup()
    const second = render(() => <App />)
    expect(isEmergency(second.container)).toBe(true)
    expect(bandDetails(second.container)).toEqual([label])
  })
})

describe('S4-19: 新しい赤い言葉の読み上げ(助けて)', () => {
  it('要望 › 助けて は「緊急です。来てください。助けて」を 1 つの文で読み、緊急の振動を出す', () => {
    setSettings({ voiceMode: 'full' })
    const { container } = render(() => <App />)
    clearDeviceCalls()
    tap(container, '要望')
    tap(container, '助けて')
    expect(isEmergency(container)).toBe(true)
    expect(bandDetails(container)).toEqual(['助けて'])
    expect(spoken()).toEqual([`${EMERGENCY_MESSAGE}助けて`])
    expect(vibrations()).toContainEqual(HAPTIC_PATTERNS.emergency)
  })
})

// ---- パネルの編集画面(介助者メニューの「パネル」タブ。#239 段 5) ----

const openEditor = (container: HTMLElement): HTMLElement => {
  openCaregiverMenu(container)
  return openPanelEditor(container)
}

/** 開いている画面のパネルを、表示名 → 「押すと緊急」の印の有無 で返す */
const urgentByLabel = (editor: HTMLElement): Map<string, boolean> => {
  const result = new Map<string, boolean>()
  for (const button of Array.from(editor.querySelectorAll('.mm-panel-button'))) {
    const label = button.querySelector('.mm-row-label')?.textContent ?? ''
    result.set(label, button.querySelector('.mm-tag-urgent') !== null)
  }
  return result
}

describe('S4-39/S4-40: 編集画面の「押すと緊急」の印', () => {
  it('段階 4 の赤い既定 8 語(不快 2・不快 › その他 4・要望 2)にだけ付き、それ以外には付かない', () => {
    const { container } = render(() => <App />)
    const editor = openEditor(container)

    editorOpenScreen(editor, '不快')
    let marks = urgentByLabel(editor)
    expect([...marks].filter(([, v]) => v).map(([k]) => k)).toEqual(['苦しい', '息ができない'])
    expect(marks.get('痰を取ってほしい')).toBe(false)
    expect(marks.get('体の向きを変えたい')).toBe(false)

    editorOpenScreen(editor, '不快 › その他')
    marks = urgentByLabel(editor)
    expect([...marks].filter(([, v]) => v).map(([k]) => k)).toEqual([
      '気分が悪い',
      '吐きそう',
      '管が抜けた',
      '落ちそう',
    ])
    expect(marks.get('熱っぽい')).toBe(false)

    editorOpenScreen(editor, '要望')
    marks = urgentByLabel(editor)
    expect([...marks].filter(([, v]) => v).map(([k]) => k)).toEqual(['来てほしい', '助けて'])
    expect(marks.get('トイレ')).toBe(false)
    expect(marks.get('おむつを替えてほしい')).toBe(false)
    expect(marks.get('眠りたい')).toBe(false)

    for (const group of [
      '不快 › その他 › その他',
      '要望 › その他',
      '要望 › その他 › その他',
      'その他 › あいさつ',
    ]) {
      editorOpenScreen(editor, group)
      marks = urgentByLabel(editor)
      expect([...marks.values()], group).not.toContain(true)
    }
    // あいさつの ありがとう にも印は無い
    expect(urgentByLabel(editor).get('ありがとう')).toBe(false)
  })

  it('赤いパネルを開くと、赤フラグの切り替えに印が付き、「押すと緊急になります。」が出る', () => {
    const { container } = render(() => <App />)
    const editor = openEditor(container)
    editorOpenScreen(editor, '不快')
    editorOpenPanel(editor, '苦しい')
    expect((editor.querySelector('.mm-urgent-toggle') as HTMLInputElement).checked).toBe(true)
    expect(editor.querySelector('.mm-urgent-note')?.textContent).toBe('押すと緊急になります。')
  })
})

describe('S4-41: 赤い項目のラベルを編集しても、赤のまま(urgent・印・合流が残る)', () => {
  it('苦しい のラベルを書き換えて保存すると、印は残り、新しいラベルで押すと緊急に合流する', () => {
    const { container } = render(() => <App />)
    const editor = openEditor(container)
    editorOpenScreen(editor, '不快')
    editorOpenPanel(editor, '苦しい')
    editorSetLabel(editor, '息がしづらい')
    expect(editor.querySelector('.mm-urgent-note')?.textContent).toBe('押すと緊急になります。')
    editorSave(editor)
    editorOpenScreen(editor, '不快')
    expect(urgentByLabel(editor).get('息がしづらい')).toBe(true)
    fireEvent.click(
      buttonByText(container.querySelector('.caregiver-panel') as HTMLElement, '閉じる'),
    )
    tap(container, '不快')
    tap(container, '息がしづらい')
    expect(isEmergency(container)).toBe(true)
    expect(bandDetails(container)).toEqual(['息がしづらい'])
  })
})

describe('S4-42 (#239 段 5): 介助者は赤フラグを付け外しできる', () => {
  it('トイレ に赤フラグを付けて保存すると、押すと緊急に合流し、外して保存すると普通の伝達に戻る', () => {
    const { container } = render(() => <App />)
    let editor = openEditor(container)
    editorOpenScreen(editor, '要望')
    editorOpenPanel(editor, 'トイレ')
    fireEvent.click(editor.querySelector('.mm-urgent-toggle') as HTMLElement)
    expect(editor.querySelector('.mm-urgent-note')?.textContent).toBe('押すと緊急になります。')
    editorSave(editor)
    const saved = JSON.parse(window.localStorage.getItem('libra:panels') ?? '{}')
    const requests = saved.ja.screens.find((s: { id: string }) => s.id === 'requests')
    expect(requests.panels.find((p: { id?: string }) => p.id === 'toilet').urgent).toBe(true)
    fireEvent.click(
      buttonByText(container.querySelector('.caregiver-panel') as HTMLElement, '閉じる'),
    )
    tap(container, '要望')
    tap(container, 'トイレ')
    expect(isEmergency(container)).toBe(true)

    clearByBandButton(container)
    openCaregiverMenu(container)
    editor = openPanelEditor(container)
    editorOpenScreen(editor, '要望')
    editorOpenPanel(editor, 'トイレ')
    fireEvent.click(editor.querySelector('.mm-urgent-toggle') as HTMLElement)
    expect(editor.querySelector('.mm-urgent-note')).toBeNull()
    editorSave(editor)
    fireEvent.click(
      buttonByText(container.querySelector('.caregiver-panel') as HTMLElement, '閉じる'),
    )
    tap(container, '要望')
    tap(container, 'トイレ')
    expect(isEmergency(container)).toBe(false)
  })
})

describe('S4-29: あいさつ(greetings)の編集は保存され、再読み込み後も残る', () => {
  it('ありがとう の文を編集して保存し、再読み込みしても編集画面に残る', () => {
    const first = render(() => <App />)
    const editor = openEditor(first.container)
    editorOpenScreen(editor, 'その他 › あいさつ')
    expect(editorPanelLabels(editor)[0]).toBe('ありがとう')
    editorOpenPanel(editor, 'ありがとう')
    editorSetText(editor, 'ありがとうございます。')
    editorSave(editor)
    fireEvent.click(
      buttonByText(first.container.querySelector('.caregiver-panel') as HTMLElement, '閉じる'),
    )
    first.unmount()
    cleanup()

    const second = render(() => <App />)
    const editor2 = openEditor(second.container)
    editorOpenScreen(editor2, 'その他 › あいさつ')
    editorOpenPanel(editor2, 'ありがとう')
    expect((editor2.querySelector('.mm-label') as HTMLInputElement).value).toBe('ありがとう')
    expect((editor2.querySelector('.mm-text') as HTMLInputElement).value).toBe(
      'ありがとうございます。',
    )
  })
})

describe('S4-37: 画面がいっぱい(8 マス)になると、パネルを足せない(Issue #239 段 2・段 5)', () => {
  const make = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: `c${i}`,
      label: `言葉${i}`,
      text: `言葉${i}です。`,
    }))

  it('不快 › その他(既定 5 語 + その他 = 6 パネル)はいっぱいで足せず、4 語なら足せる', () => {
    const full = render(() => <App />)
    const editorFull = openEditor(full.container)
    editorOpenScreen(editorFull, '不快 › その他')
    expect(editorFull.querySelector('.mm-add')).toBeNull()
    expect(editorFull.textContent).toContain('この画面はいっぱいです。')
    full.unmount()
    cleanup()

    window.localStorage.clear()
    savePanels({ discomfortOther: make(4) })
    const room = render(() => <App />)
    const editorRoom = openEditor(room.container)
    editorOpenScreen(editorRoom, '不快 › その他')
    expect(editorRoom.querySelector('.mm-add')).not.toBeNull()
    expect(editorRoom.textContent).not.toContain('この画面はいっぱいです。')
    expect(editorRoom.textContent).toContain('空きは 1 マスです。')
  })
})
