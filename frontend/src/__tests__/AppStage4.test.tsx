// #203 段階 4(不快と要望)のテスト設計に基づく App レベルの追加テスト。
// 既存の App.test.tsx / EmergencyMerge.test.tsx / AppReplyStage3.test.tsx で満たされている観点は重複させない。
// S4-15(赤を全部集めて帯の詳細を確かめる)は、EmergencyMerge.test.tsx の既存構造を壊さないため
// このファイルに置いた(設計の「EmergencyMerge を拡張するか AppStage4 に足すか」の後者)。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import { HAPTIC_PATTERNS } from '../lib/feedback'
import { buildMenu, type ScreenId } from '../lib/menus'
import { DEFAULT_PHRASES } from '../lib/phrases'
import {
  EMERGENCY_MESSAGE,
  breadcrumb,
  buttonByText,
  chooseRadio,
  clearDeviceCalls,
  isEmergency,
  isHome,
  openCaregiverMenu,
  pressSwitch,
  scanningLabel,
  selectCaregiverTab,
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
    { path: ['要望', 'その他', 'その他'], label: '口を湿らせてほしい', text: '口を湿らせてほしいです。' },
    { path: ['要望', 'その他', 'その他'], label: '体を拭いてほしい', text: '体を拭いてほしいです。' },
    { path: ['要望', 'その他', 'その他'], label: 'そばにいてほしい', text: 'そばにいてほしいです。' },
    { path: ['要望', 'その他', 'その他'], label: '一人にしてほしい', text: '一人にしてほしいです。' },
    { path: ['要望', 'その他', 'その他'], label: '手を握ってほしい', text: '手を握ってほしいです。' },
    { path: ['要望', 'その他', 'その他'], label: 'ベッドを起こしてほしい', text: 'ベッドを起こしてほしいです。' },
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

  it('どの経路でも帯の詳細は 1 件だけで、押した言葉(痛みは「です」を除いた形)と一致する', { timeout: 60_000 }, () => {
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
  })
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

describe('S4-23 (pin): 段階 4 以前に編集した不快にトイレが残っていると、そのまま読み込まれる', () => {
  // menu-tree §4.4「編集済みのまとまりは自動で書き換えない」の帰結として固定する。
  // 段階 4 以前に不快(discomfort)を編集し、トイレを含む端末では、保存した一覧がそのまま不快に出る。
  // 要望(moodRequest)は未編集なので既定のトイレも出る。つまりトイレは両方の画面に出る。
  // これは移行しない仕様の帰結であり、製品コードで「直す」ことはしない。
  const legacyEdited = {
    phrases: {
      discomfort: [
        { id: 'toilet', label: 'トイレ', text: 'トイレに行きたいです。' },
        { id: 'suffering', label: '苦しい', text: '苦しいです。', tone: 'urgent' },
      ],
    },
  }

  it('不快は保存した一覧をそのまま(トイレ・苦しい)示す', () => {
    setSettings(legacyEdited)
    const { container } = render(() => <App />)
    tap(container, '不快')
    expect(tileLabels(container)).toEqual(['戻る', '緊急', '痛い', 'トイレ', '苦しい', 'その他'])
  })

  it('同じ端末で要望にも既定のトイレが出る(トイレが両画面に出ることを固定する)', () => {
    setSettings(legacyEdited)
    const { container } = render(() => <App />)
    tap(container, '不快')
    expect(tileLabels(container)).toContain('トイレ')
    tap(container, '戻る')
    tap(container, '要望')
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      ...DEFAULT_PHRASES.moodRequest.map((p) => p.label),
      'その他',
    ])
    expect(tileLabels(container)).toContain('トイレ')
  })
})

describe('S4-24 (pin): 編集済みの discomfortOther には、新しい赤い言葉は出ない', () => {
  // menu-tree §4.4「編集済みのまとまりは自動で書き換えない」の帰結として固定する(段階 8 で注意が出る)。
  // 段階 4 以前に discomfortOther を編集した端末(旧既定 5 語。暑いは文を書き換えてある)では、
  // 不快 › その他 は保存した一覧 + 末尾の「その他」だけになり、新しい赤い 4 語と熱っぽいは出ない。
  // 一方 discomfortMore は未編集なので既定の 暑い を含み、暑い は両方の画面に出る(道順の重なりを固定する)。
  const legacyEdited = {
    phrases: {
      discomfortOther: [
        { id: 'hot', label: '暑い', text: '暑いです。とても暑いです。' },
        { id: 'cold', label: '寒い', text: '寒いです。' },
        { id: 'thirsty', label: '喉が渇いた', text: '喉が渇きました。' },
        { id: 'itchy', label: 'かゆい', text: 'かゆいです。' },
        { id: 'cant-sleep', label: '眠れない', text: '眠れません。' },
      ],
    },
  }

  it('不快 › その他 は保存した 5 語 + その他 だけで、新しい赤(気分が悪い・吐きそう・管が抜けた・落ちそう)と熱っぽいは出ない', () => {
    setSettings(legacyEdited)
    const { container } = render(() => <App />)
    tap(container, '不快')
    tap(container, 'その他')
    expect(breadcrumb(container)).toEqual(['ホーム', '不快', '不快・その他'])
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      '暑い',
      '寒い',
      '喉が渇いた',
      'かゆい',
      '眠れない',
      'その他',
    ])
    for (const absent of ['気分が悪い', '吐きそう', '管が抜けた', '落ちそう', '熱っぽい']) {
      expect(tileLabels(container)).not.toContain(absent)
    }
  })

  it('その下(discomfortMore)は未編集の既定のまま 暑い を含む(暑いが両画面に出ることを固定する)', () => {
    setSettings(legacyEdited)
    const { container } = render(() => <App />)
    tap(container, '不快')
    tap(container, 'その他')
    expect(tileLabels(container)).toContain('暑い')
    tap(container, 'その他')
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      ...DEFAULT_PHRASES.discomfortMore.map((p) => p.label),
    ])
    expect(tileLabels(container)).toContain('暑い')
  })
})

// ---- フレーズ編集(介助者メニュー) ----

const openEditor = (container: HTMLElement): HTMLElement => {
  openCaregiverMenu(container)
  selectCaregiverTab(container, 'フレーズ')
  return container.querySelector('.phrase-editor') as HTMLElement
}

/** 編集画面の行を、表示ラベルの入力値 → 「押すと緊急になります。」の有無 で返す */
const noteByLabel = (editor: HTMLElement): Map<string, boolean> => {
  const result = new Map<string, boolean>()
  for (const row of Array.from(editor.querySelectorAll('.phrase-row'))) {
    const input = row.querySelector('input') as HTMLInputElement
    result.set(input.value, (row.textContent ?? '').includes('押すと緊急になります。'))
  }
  return result
}

describe('S4-39/S4-40: 編集画面の「押すと緊急になります。」の注記', () => {
  it('段階 4 の赤い既定 8 語(不快 2・不快 › その他 4・要望 2)にだけ付き、それ以外には付かない', () => {
    const { container } = render(() => <App />)
    const editor = openEditor(container)

    chooseRadio(editor, '不快')
    let notes = noteByLabel(editor)
    expect([...notes].filter(([, v]) => v).map(([k]) => k)).toEqual(['苦しい', '息ができない'])
    expect(notes.get('痰を取ってほしい')).toBe(false)
    expect(notes.get('体の向きを変えたい')).toBe(false)

    chooseRadio(editor, '不快 › その他')
    notes = noteByLabel(editor)
    expect([...notes].filter(([, v]) => v).map(([k]) => k)).toEqual([
      '気分が悪い',
      '吐きそう',
      '管が抜けた',
      '落ちそう',
    ])
    expect(notes.get('熱っぽい')).toBe(false)

    chooseRadio(editor, '要望')
    notes = noteByLabel(editor)
    expect([...notes].filter(([, v]) => v).map(([k]) => k)).toEqual(['来てほしい', '助けて'])
    expect(notes.get('トイレ')).toBe(false)
    expect(notes.get('おむつを替えてほしい')).toBe(false)
    expect(notes.get('眠りたい')).toBe(false)

    for (const group of [
      '不快 › その他 › その他',
      '要望 › その他',
      '要望 › その他 › その他',
      'その他 › あいさつ',
    ]) {
      chooseRadio(editor, group)
      notes = noteByLabel(editor)
      expect([...notes.values()], group).not.toContain(true)
    }
    // あいさつの ありがとう にも注記は無い
    expect(noteByLabel(editor).get('ありがとう')).toBe(false)
  })
})

describe('S4-41: 赤い項目のラベルを編集しても、赤のまま(tone・注記・合流が残る)', () => {
  it('苦しい のラベルを書き換えると、注記は残り、新しいラベルで押すと緊急に合流する', () => {
    const { container } = render(() => <App />)
    const editor = openEditor(container)
    chooseRadio(editor, '不快')
    const row = Array.from(editor.querySelectorAll('.phrase-row')).find(
      (r) => (r.querySelector('input') as HTMLInputElement).value === '苦しい',
    ) as HTMLElement
    const labelInput = row.querySelector('input') as HTMLInputElement
    fireEvent.input(labelInput, { target: { value: '息がしづらい' } })
    const edited = Array.from(editor.querySelectorAll('.phrase-row')).find(
      (r) => (r.querySelector('input') as HTMLInputElement).value === '息がしづらい',
    ) as HTMLElement
    expect(edited.textContent).toContain('押すと緊急になります。')
    fireEvent.click(
      buttonByText(container.querySelector('.caregiver-panel') as HTMLElement, '閉じる'),
    )
    tap(container, '不快')
    tap(container, '息がしづらい')
    expect(isEmergency(container)).toBe(true)
    expect(bandDetails(container)).toEqual(['息がしづらい'])
  })
})

describe('S4-29: あいさつ(greetings)の編集は保存され、再読み込み後も残る', () => {
  it('ありがとう の文を編集して閉じ、再読み込みしても編集画面に残る', () => {
    const first = render(() => <App />)
    const editor = openEditor(first.container)
    chooseRadio(editor, 'その他 › あいさつ')
    const row = editor.querySelector('.phrase-row') as HTMLElement
    const inputs = row.querySelectorAll('input')
    expect((inputs[0] as HTMLInputElement).value).toBe('ありがとう')
    fireEvent.input(inputs[1], { target: { value: 'ありがとうございます。' } })
    fireEvent.click(
      buttonByText(first.container.querySelector('.caregiver-panel') as HTMLElement, '閉じる'),
    )
    first.unmount()
    cleanup()

    const second = render(() => <App />)
    const editor2 = openEditor(second.container)
    chooseRadio(editor2, 'その他 › あいさつ')
    const row2 = editor2.querySelector('.phrase-row') as HTMLElement
    const inputs2 = row2.querySelectorAll('input')
    expect((inputs2[0] as HTMLInputElement).value).toBe('ありがとう')
    expect((inputs2[1] as HTMLInputElement).value).toBe('ありがとうございます。')
  })
})

describe('S4-37: 編集画面の項目数の警告(段階 4 グループの境界と道順の名前)', () => {
  const make = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: `c${i}`,
      label: `言葉${i}`,
      text: `言葉${i}です。`,
    }))

  it('discomfortOther が 6 件(合計 9 件)だと「不快 › その他（9件）」と警告し、5 件(合計 8 件)では警告しない', () => {
    setSettings({ phrases: { discomfortOther: make(6) } })
    const over = render(() => <App />)
    const editorOver = openEditor(over.container)
    expect(editorOver.querySelector('[role="alert"]')?.textContent).toContain('不快 › その他（9件）')
    over.unmount()
    cleanup()

    window.localStorage.clear()
    setSettings({ phrases: { discomfortOther: make(5) } })
    const atLimit = render(() => <App />)
    const editorAt = openEditor(atLimit.container)
    expect(editorAt.querySelector('[role="alert"]')).toBeNull()
  })

  it('requestsMore2 が 7 件(合計 9 件)だと「要望 › その他 › その他（9件）」と警告する', () => {
    setSettings({ phrases: { requestsMore2: make(7) } })
    const { container } = render(() => <App />)
    const editor = openEditor(container)
    expect(editor.querySelector('[role="alert"]')?.textContent).toContain(
      '要望 › その他 › その他（9件）',
    )
  })
})
