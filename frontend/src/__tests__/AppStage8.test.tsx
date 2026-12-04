// #203 段階 8(編集済みのまとまりで出ていない既定の言葉への注意)の App レベルの追加テスト。
// 注意は介助者メニューのフレーズ編集にだけ出す。本人の画面には出さず、保存した言葉も
// 自動では足さない(S4-24 の固定)。missingDefaultPhrases の単体は phrases.test.ts が見る。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render } from '@solidjs/testing-library'
import App from '../App'
import { DEFAULT_PHRASES } from '../lib/phrases'
import {
  chooseRadio,
  openCaregiverMenu,
  selectCaregiverTab,
  setSettings,
  setupApp,
  tap,
  teardownApp,
  tileLabels,
} from './appTestKit'

beforeEach(setupApp)
afterEach(teardownApp)

// 段階 4 より前に discomfortOther を編集した端末の保存値(旧既定 5 語)。
// 新しい赤 4 語(気分が悪い・吐きそう・管が抜けた・落ちそう)と熱っぽいが出ていない
const legacyOther = [
  { id: 'hot', label: '暑い', text: '暑いです。とても暑いです。' },
  { id: 'cold', label: '寒い', text: '寒いです。' },
  { id: 'thirsty', label: '喉が渇いた', text: '喉が渇きました。' },
  { id: 'itchy', label: 'かゆい', text: 'かゆいです。' },
  { id: 'cant-sleep', label: '眠れない', text: '眠れません。' },
]
const MISSING_LABELS = ['気分が悪い', '吐きそう', '管が抜けた', '落ちそう', '熱っぽい']

const editor = (c: HTMLElement) => c.querySelector('.phrase-editor') as HTMLElement

/** 段階 8 の注意(項目数警告の role="alert" とは別の、.caregiver-status の段落) */
const notice = (c: HTMLElement): HTMLElement | null =>
  Array.from(editor(c).querySelectorAll<HTMLElement>('.caregiver-status')).find((el) =>
    el.textContent?.includes('あとから加わった次の言葉は出ていません'),
  ) ?? null

function openPhrasesTab(c: HTMLElement): void {
  openCaregiverMenu(c)
  selectCaregiverTab(c, 'フレーズ')
}

const selectGroup = (c: HTMLElement, label: string) => chooseRadio(editor(c), label)

describe('S8-01: フレーズ編集の注意は、欠けている既定のある編集済みのまとまりを選んだときだけ出る', () => {
  it('編集済みで欠けのある「不快 › その他」: 注意が出て、欠けた言葉と初期値に戻す案内を名指しする', () => {
    setSettings({ phrases: { discomfortOther: legacyOther } })
    const { container } = render(() => <App />)
    openPhrasesTab(container)
    selectGroup(container, '不快 › その他')
    const el = notice(container)
    expect(el).toBeTruthy()
    for (const label of MISSING_LABELS) expect(el?.textContent).toContain(label)
    expect(el?.textContent).toContain('このタブの下にある「初期値に戻す」')
    // 「初期値に戻す」はフレーズタブ全体を戻すので、ほかの画面の編集も戻る旨まで書く
    expect(el?.textContent).toContain('ほかの画面で編集した言葉も、すべて最初の並びに戻ります。')
  })

  it('未編集のまとまり(不快)を選ぶと注意は出ない', () => {
    setSettings({ phrases: { discomfortOther: legacyOther } })
    const { container } = render(() => <App />)
    openPhrasesTab(container)
    // 開いた直後の選択は未編集の「不快」
    expect(notice(container)).toBeNull()
    selectGroup(container, '不快 › その他')
    expect(notice(container)).toBeTruthy()
    selectGroup(container, '不快')
    expect(notice(container)).toBeNull()
  })

  it('編集済みでも既定を全部含むまとまり(文を書き換えただけ)では注意は出ない', () => {
    const editedAll = DEFAULT_PHRASES.feelings.map((p) => ({ ...p, text: '書き換えた文です。' }))
    setSettings({ phrases: { feelings: editedAll } })
    const { container } = render(() => <App />)
    openPhrasesTab(container)
    selectGroup(container, 'その他 › 気持ち')
    expect(notice(container)).toBeNull()
  })
})

describe('S8-02: 欠けた言葉に赤い言葉(urgent)があるときだけ、緊急の一文が付く', () => {
  it('赤い言葉が欠けている: 一文が出て、赤い言葉だけを名指しする(熱っぽいは含めない)', () => {
    setSettings({ phrases: { discomfortOther: legacyOther } })
    const { container } = render(() => <App />)
    openPhrasesTab(container)
    selectGroup(container, '不快 › その他')
    const text = notice(container)?.textContent ?? ''
    expect(text).toContain('は、押すと緊急になる言葉です。')
    // 緊急の一文(「このうち」〜「は、押すと緊急になる言葉です。」)が名指しするのは赤い 4 語だけ
    const urgentSentence = text.slice(text.indexOf('このうち'), text.indexOf('は、押すと緊急になる'))
    for (const label of ['気分が悪い', '吐きそう', '管が抜けた', '落ちそう']) {
      expect(urgentSentence).toContain(`「${label}」`)
    }
    expect(urgentSentence).not.toContain('熱っぽい')
  })

  it('欠けが赤くない言葉だけのとき: 緊急の一文は付かない', () => {
    const withoutNumb = DEFAULT_PHRASES.discomfortMore.filter((p) => p.id !== 'numb')
    setSettings({ phrases: { discomfortMore: withoutNumb } })
    const { container } = render(() => <App />)
    openPhrasesTab(container)
    selectGroup(container, '不快 › その他 › その他')
    const text = notice(container)?.textContent ?? ''
    expect(text).toContain('しびれる')
    expect(text).not.toContain('押すと緊急になる言葉です')
  })
})

describe('S8-03: 注意は消せない(閉じる操作が無く、選び直しても出続ける)', () => {
  it('注意の中にボタン等の操作は無く、ほかのまとまりへ行って戻るとまた出ている', () => {
    setSettings({ phrases: { discomfortOther: legacyOther } })
    const { container } = render(() => <App />)
    openPhrasesTab(container)
    selectGroup(container, '不快 › その他')
    const el = notice(container)
    expect(el).toBeTruthy()
    expect(el?.querySelector('button, input, a, [role="button"]')).toBeNull()
    selectGroup(container, '要望')
    expect(notice(container)).toBeNull()
    selectGroup(container, '不快 › その他')
    expect(notice(container)).toBeTruthy()
    for (const label of MISSING_LABELS) expect(notice(container)?.textContent).toContain(label)
  })
})

describe('S8-04 (pin): 本人の画面は保存した言葉のまま、注意は出ない', () => {
  it('不快 › その他 は保存した 5 語 + その他 だけ(欠けた既定は出ない)で、注意の文は画面のどこにも無い', () => {
    setSettings({ phrases: { discomfortOther: legacyOther } })
    const { container } = render(() => <App />)
    tap(container, '不快')
    tap(container, 'その他')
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
    for (const absent of MISSING_LABELS) expect(tileLabels(container)).not.toContain(absent)
    expect(container.textContent).not.toContain('あとから加わった')
    expect(container.textContent).not.toContain('出ていません')
    expect(container.textContent).not.toContain('初期値に戻す')
  })
})

describe('S8-05: フレーズタブの「初期値に戻す」で注意が消える', () => {
  it('戻すと既定が復活し、注意は出なくなる', () => {
    setSettings({ phrases: { discomfortOther: legacyOther } })
    const { container } = render(() => <App />)
    openPhrasesTab(container)
    selectGroup(container, '不快 › その他')
    expect(notice(container)).toBeTruthy()
    const reset = container.querySelector('.caregiver-reset-button') as HTMLElement
    expect(reset).toBeTruthy()
    fireEvent.click(reset)
    fireEvent.click(reset)
    expect(notice(container)).toBeNull()
    // 編集先の一覧も既定に戻っている
    const labels = Array.from(
      editor(container).querySelectorAll<HTMLInputElement>('.phrase-row label:first-child input'),
    ).map((i) => i.value)
    expect(labels).toEqual(DEFAULT_PHRASES.discomfortOther.map((p) => p.label))
  })
})
