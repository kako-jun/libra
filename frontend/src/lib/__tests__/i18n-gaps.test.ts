// Issue #208: 多言語化の隙間の観点(i18n.test.ts が覆っていないもの)を固定する検査。
// 観点 A〜I は #208 のテスト設計の分類に対応する。描画が要る観点(C9・C10・D13)は
// src/__tests__/AppI18n.test.tsx に置く。
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  currentLocale,
  detectLocale,
  formatNumber,
  setLocale,
  speechLang,
  t,
  tx,
  type MessageKey,
} from '../i18n'
import { JA } from '../i18n/ja'
import { EN } from '../i18n/en'
import {
  LETTER_ROWS,
  PATIENT_SCREEN_IDS,
  buildLettersMenu,
  buildLettersRowMenu,
  buildMenu,
  letterRows,
  screenGuidance,
  screenTitle,
} from '../menus'
import { MORSE_TABLE_INTL, decodeMorse, pushSymbol, startMorse, type MorseState } from '../morse'
import {
  DEFAULT_PHRASES,
  EMERGENCY_MESSAGE,
  PHRASE_GROUPS,
  composePainText,
  emergencyMessage,
  isOverItemLimit,
  normalizePhraseSets,
  phraseProblem,
  phrasesFor,
  screenItemCount,
  type Phrase,
  type PhraseSets,
} from '../phrases'
import {
  DEFAULT_SETTINGS,
  exportSettingsJson,
  loadSettings,
  normalizeSettings,
  parseBackup,
  phraseSetsForLocale,
  saveSettings,
  withPhraseSetsForLocale,
  type Settings,
} from '../settings'
import indexHtml from '../../../index.html?raw'

afterEach(() => {
  setLocale('ja')
  window.localStorage.clear()
})

const JP_CHAR = /[぀-ヿ一-鿿]/

// ---- A. 文の解決とフォールバック ----

describe('A1: プレースホルダの欠け・余り', () => {
  it('パラメータが欠けたらプレースホルダをそのまま残し、例外にならない', () => {
    setLocale('en')
    expect(t('{count} 回', {})).toBe('{count} times')
    expect(tx('{count} 回', {})).toBe('{count} times')
    setLocale('ja')
    expect(t('{count} 回', {})).toBe('{count} 回')
  })

  it('余分なパラメータは無視される', () => {
    setLocale('en')
    expect(t('返事', { count: 3, other: 'x' })).toBe('Reply')
    expect(t('{count} 回', { count: 3, extra: 'y' })).toBe('3 times')
  })
})

describe('A2: tx と画面の題・案内の辞書引き', () => {
  it('tx は辞書にあるキーを現在の言語で引く', () => {
    setLocale('en')
    expect(tx('返事')).toBe('Reply')
    setLocale('ja')
    expect(tx('返事')).toBe('返事')
  })

  it('screenTitle / screenGuidance は言語に従う', () => {
    setLocale('en')
    expect(screenTitle('home')).toBe(EN['ホーム'])
    expect(screenGuidance('home')).toBe(EN['伝えたいことを選んでください。'])
    setLocale('ja')
    expect(screenTitle('home')).toBe('ホーム')
    expect(screenGuidance('home')).toBe('伝えたいことを選んでください。')
  })
})

describe('A3: 辞書に無いキー', () => {
  it('英語でもキーそのものが返る', () => {
    setLocale('en')
    const unknown = '辞書に無い文' as MessageKey
    expect(t(unknown)).toBe('辞書に無い文')
  })
})

describe('A4: 保存された locale の壊れた値', () => {
  it.each([42, null, 'EN', 'en-US', ['en'], 'fr', ''])(
    'locale=%j は未設定(undefined)に丸められる',
    (value) => {
      expect(normalizeSettings({ locale: value }).locale).toBeUndefined()
    },
  )

  it("正確な 'ja' / 'en' だけが通る", () => {
    expect(normalizeSettings({ locale: 'ja' }).locale).toBe('ja')
    expect(normalizeSettings({ locale: 'en' }).locale).toBe('en')
  })
})

describe('A5: 既定の言語', () => {
  it('setLocale する前の currentLocale は日本語(モジュールの初期状態)', async () => {
    vi.resetModules()
    const fresh = await import('../i18n')
    expect(fresh.currentLocale()).toBe('ja')
    vi.resetModules()
  })
})

// ---- B. 言語の検出 ----

describe('B6: detectLocale の端のケース', () => {
  it.each([
    ['EN-US', 'en'],
    ['en-GB', 'en'],
    ['en_GB', 'ja'], // 区切りが '_' のものは英語とみなさない(実装の規則)
    ['english', 'ja'],
    ['EN', 'en'],
    ['ja', 'ja'],
  ])('detectLocale(%s) = %s', (language, expected) => {
    expect(detectLocale({ language })).toBe(expected)
  })

  it('引数なしでも例外にならない', () => {
    expect(() => detectLocale()).not.toThrow()
    expect(detectLocale(undefined)).toBe('ja')
  })
})

describe('B7: index.html の事前スクリプトとの一致', () => {
  const scriptMatch = indexHtml.match(/<script>([\s\S]*?)<\/script>/)
  const scriptBody = scriptMatch?.[1] ?? ''

  interface PreRenderResult {
    lang: string
    title: string
    theme: string | undefined
    description: string | undefined
  }

  const JA_DESCRIPTION =
    '病棟ベッドサイド向けの超軽量コミュニケーション補助アプリ。緊急の用件やゆっくりした意思表示を、押しやすい格子状UIで伝えます。'
  const EN_DESCRIPTION =
    'A lightweight communication aid for hospital bedsides. Convey urgent needs and deliberate messages with an easy-to-press grid UI.'

  /** 事前スクリプトを、端末 API を差し替えて評価する。初期値は index.html の静的な値(lang=ja・日本語の題) */
  function runPreRender(options: {
    saved?: string | null
    navigatorLanguage: string
  }): PreRenderResult {
    expect(scriptBody).toContain('locale')
    const documentElement: { lang: string; dataset: { theme?: string } } = {
      lang: 'ja',
      dataset: {},
    }
    const metaStub = {
      content: JA_DESCRIPTION,
      setAttribute(name: string, value: string) {
        if (name === 'content') this.content = value
      },
    }
    // 実際の文書順を再現する: スクリプトより後ろに meta があれば、その時点ではまだ
    // 解析されていないので querySelector は見つけられない(round 2 N1 の回帰防止)
    const metaBeforeScript =
      indexHtml.indexOf('name="description"') < indexHtml.indexOf('<script>')
    const doc = {
      documentElement,
      title: 'Libra - ベッドサイドコミュニケーション',
      querySelector: (selector: string) =>
        selector === 'meta[name="description"]' && metaBeforeScript ? metaStub : null,
    }
    const localStorageStub = {
      getItem: (key: string) => (key === 'libra' ? (options.saved ?? null) : null),
    }
    const navigatorStub = { language: options.navigatorLanguage }
    const windowStub = { matchMedia: () => ({ matches: false }) }
    const run = new Function('localStorage', 'navigator', 'document', 'window', scriptBody)
    run(localStorageStub, navigatorStub, doc, windowStub)
    return {
      lang: documentElement.lang,
      title: doc.title,
      theme: documentElement.dataset.theme,
      description: metaStub.content,
    }
  }

  it.each([
    // 保存済み locale があれば端末の言語より優先される
    {
      saved: JSON.stringify({ locale: 'en' }),
      nav: 'ja-JP',
      lang: 'en',
      title: 'Libra - Bedside Communication',
    },
    {
      saved: JSON.stringify({ locale: 'ja' }),
      nav: 'en-US',
      lang: 'ja',
      title: 'Libra - ベッドサイドコミュニケーション',
    },
    // 保存値が壊れていれば端末の言語で決める
    {
      saved: JSON.stringify({ locale: 'fr' }),
      nav: 'en-US',
      lang: 'en',
      title: 'Libra - Bedside Communication',
    },
    {
      saved: JSON.stringify({ locale: 'fr' }),
      nav: 'fr-FR',
      lang: 'ja',
      title: 'Libra - ベッドサイドコミュニケーション',
    },
    // 保存が無ければ端末の言語で決める(detectLocale と同じ規則)
    { saved: null, nav: 'en-US', lang: 'en', title: 'Libra - Bedside Communication' },
    { saved: null, nav: 'ja-JP', lang: 'ja', title: 'Libra - ベッドサイドコミュニケーション' },
    { saved: null, nav: 'fr-FR', lang: 'ja', title: 'Libra - ベッドサイドコミュニケーション' },
  ])('保存=$saved 端末=$nav → lang=$lang', ({ saved, nav, lang, title }) => {
    const result = runPreRender({ saved, navigatorLanguage: nav })
    expect(result.lang).toBe(lang)
    expect(result.title).toBe(title)
    // 説明文(meta description)も言語に合わせて差し替わる
    expect(result.description).toBe(lang === 'en' ? EN_DESCRIPTION : JA_DESCRIPTION)
  })

  it('meta description は事前スクリプトより前に置かれている(文書順。round 2 N1)', () => {
    // スクリプト実行時点では、後ろにある要素はまだ存在しない。前に無ければ上の
    // runPreRender の差し替えも(スタブが文書順を再現するため)効かなくなる
    expect(indexHtml.indexOf('name="description"')).toBeGreaterThanOrEqual(0)
    expect(indexHtml.indexOf('name="description"')).toBeLessThan(indexHtml.indexOf('<script>'))
  })

  it('localStorage の JSON が壊れていても、言語は端末の言語から決まる', () => {
    // 設定の読み取りが失敗しても、言語の決定は独立に端末の言語へ倒れる(app 側の
    // loadSettings のフォールバックと同じ)
    const en = runPreRender({ saved: '{壊れたJSON', navigatorLanguage: 'en-US' })
    expect(en.lang).toBe('en')
    expect(en.title).toBe('Libra - Bedside Communication')
    expect(en.description).toBe(EN_DESCRIPTION)
    const ja = runPreRender({ saved: '{壊れたJSON', navigatorLanguage: 'ja-JP' })
    expect(ja.lang).toBe('ja')
    expect(ja.title).toBe('Libra - ベッドサイドコミュニケーション')
    expect(ja.description).toBe(JA_DESCRIPTION)
  })
})

// ---- C. 保存と切り替え ----

describe('C8: locale の保存と読み戻し', () => {
  it.each(['en', 'ja'] as const)('locale=%s が往復で保たれる', (loc) => {
    const settings: Settings = { ...DEFAULT_SETTINGS, locale: loc }
    expect(saveSettings(settings)).toBe(true)
    expect(loadSettings().locale).toBe(loc)
  })
})

// ---- D. 切り替えの効果 ----

describe('D11: speechLang', () => {
  it("日本語は 'ja-JP'、英語は 'en-US'", () => {
    expect(speechLang('ja')).toBe('ja-JP')
    expect(speechLang('en')).toBe('en-US')
  })

  it('明示した引数は現在の言語より優先される', () => {
    setLocale('en')
    expect(speechLang('ja')).toBe('ja-JP')
    setLocale('ja')
    expect(speechLang('en')).toBe('en-US')
  })
})

describe('D12: setLocale の副作用', () => {
  it('document の lang と title が英語→日本語で切り替わる', () => {
    setLocale('en')
    expect(document.documentElement.lang).toBe('en')
    expect(document.title).toBe('Libra - Bedside Communication')
    setLocale('ja')
    expect(document.documentElement.lang).toBe('ja')
    expect(document.title).toBe('Libra - ベッドサイドコミュニケーション')
  })

  it('meta description も言語に合わせて切り替わる', () => {
    const meta = document.createElement('meta')
    meta.setAttribute('name', 'description')
    document.head.appendChild(meta)
    try {
      setLocale('en')
      expect(meta.getAttribute('content')).toBe(
        'A lightweight communication aid for hospital bedsides. Convey urgent needs and deliberate messages with an easy-to-press grid UI.',
      )
      setLocale('ja')
      expect(meta.getAttribute('content')).toBe(
        '病棟ベッドサイド向けの超軽量コミュニケーション補助アプリ。緊急の用件やゆっくりした意思表示を、押しやすい格子状UIで伝えます。',
      )
    } finally {
      meta.remove()
    }
  })
})

describe('D14: emergencyMessage', () => {
  it('英語では英訳、日本語では原文', () => {
    setLocale('en')
    expect(emergencyMessage()).toBe(EN[EMERGENCY_MESSAGE as keyof typeof EN])
    expect(emergencyMessage()).not.toBe(EMERGENCY_MESSAGE)
    setLocale('ja')
    expect(emergencyMessage()).toBe(EMERGENCY_MESSAGE)
  })
})

// ---- E. 辞書の健全性と、日本語の埋め込みの禁止 ----

describe('E15-E19: 辞書の健全性', () => {
  it('E15: JA と EN のキー集合が完全に一致する', () => {
    expect(Object.keys(EN).sort()).toEqual(Object.keys(JA).sort())
  })

  it('E16: 空・空白だけの値は無い', () => {
    for (const [name, dict] of [
      ['JA', JA],
      ['EN', EN],
    ] as const) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value.trim(), `${name}[${key}]`).not.toBe('')
      }
    }
  })

  it('E17: プレースホルダ {name} の集合が JA と EN で一致する', () => {
    const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
    for (const key of Object.keys(JA) as (keyof typeof JA)[]) {
      expect(placeholders(EN[key]), key).toEqual(placeholders(JA[key]))
    }
  })

  it('E18: JA は恒等辞書(キー=値)', () => {
    for (const [key, value] of Object.entries(JA)) {
      expect(value, key).toBe(key)
    }
  })

  it('E19: EN の値にかな・漢字は無い(許容リストを除く)', () => {
    // 許容リスト: EN 全件を走査した結果、現状はかな・漢字を含む値は 1 件も無い
    // (モールスの符号は App.tsx の凡例側にあり、辞書の値には入っていない)。
    // 将来どうしても必要な値が出たら、キーごとに理由を書いてここへ足す。
    const ALLOW_JAPANESE_IN_EN: Partial<Record<keyof typeof EN, string>> = {}
    const offenders = Object.entries(EN)
      .filter(([key, value]) => JP_CHAR.test(value) && !(key in ALLOW_JAPANESE_IN_EN))
      .map(([key, value]) => `${key} => ${value}`)
    expect(offenders).toEqual([])
  })
})

describe('E20: 英語で組み立てた画面に日本語が漏れない', () => {
  const populatedSets: PhraseSets = Object.fromEntries(
    PHRASE_GROUPS.map((group) => [
      group,
      [{ id: 'custom-1', label: 'Custom label', text: 'Custom text.' } satisfies Phrase],
    ]),
  )

  function collectVisibleText(phrases?: PhraseSets): string[] {
    const texts: string[] = []
    for (const id of PATIENT_SCREEN_IDS) {
      texts.push(screenTitle(id), screenGuidance(id))
      const items = buildMenu(id, {
        phrases,
        morseEnabled: true,
        pain: { label: 'Chest', text: 'My chest hurts.' },
        letterRow: 0,
        emergencyDetails: [],
      })
      for (const item of items) {
        texts.push(item.label)
        if (item.preview) texts.push(item.preview)
        // emergencyDetail の action.label は保存・照合用の日本語の正本なので対象外(表示は item.label)
        if (item.action.type === 'message') {
          texts.push(item.action.text)
          if (item.action.detail) texts.push(item.action.detail)
        }
        if (item.action.type === 'painLocation') texts.push(item.action.text)
      }
    }
    return texts
  }

  it('既定フレーズでも、介助者が英語で編集したフレーズでも漏れない', () => {
    setLocale('en')
    for (const sets of [undefined, populatedSets]) {
      const offenders = collectVisibleText(sets).filter((text) => JP_CHAR.test(text))
      expect(offenders).toEqual([])
    }
  })

  it('英語の文字盤は五十音ではなくアルファベット(H と合わせて検査)', () => {
    setLocale('en')
    const labels = buildLettersMenu().map((item) => item.label)
    expect(labels.some((label) => JP_CHAR.test(label))).toBe(false)
  })
})

// ---- F. 言語別のフレーズ ----

describe('F22: withPhraseSetsForLocale の鏡像', () => {
  it('日本語を差し替えても phrasesEn は変わらない', () => {
    const enSets: PhraseSets = { reply: [{ id: 'e', label: 'Wait', text: 'Wait.' }] }
    const base: Settings = { ...DEFAULT_SETTINGS, phrases: {}, phrasesEn: enSets }
    const next = withPhraseSetsForLocale(base, 'ja', {
      reply: [{ id: 'j', label: 'まって', text: 'まって。' }],
    })
    expect(next.phrasesEn).toEqual(enSets)
    expect(phraseSetsForLocale(next, 'ja').reply?.[0].label).toBe('まって')
  })
})

describe('F23: phrasesFor の既定フレーズ(全グループ)', () => {
  it('英語: id・順・tone・icon は既定のまま、label/text だけ辞書訳になる', () => {
    setLocale('en')
    for (const group of PHRASE_GROUPS) {
      const actual = phrasesFor(group)
      const expected = DEFAULT_PHRASES[group]
      expect(
        actual.map((p) => p.id),
        group,
      ).toEqual(expected.map((p) => p.id))
      actual.forEach((phrase, i) => {
        expect(phrase.tone, `${group}/${phrase.id}`).toBe(expected[i].tone)
        expect(phrase.icon, `${group}/${phrase.id}`).toBe(expected[i].icon)
        // 期待値は tx()(検証対象)ではなく EN 辞書そのものから取る。英語の項目が欠けて
        // tx が日本語へフォールバックしたら、この比較で落ちる
        expect(phrase.label, `${group}/${phrase.id}`).toBe(EN[expected[i].label as keyof typeof EN])
        expect(phrase.text, `${group}/${phrase.id}`).toBe(EN[expected[i].text as keyof typeof EN])
      })
    }
  })

  it('日本語: DEFAULT_PHRASES がそのまま返る', () => {
    setLocale('ja')
    for (const group of PHRASE_GROUPS) {
      expect(phrasesFor(group), group).toBe(DEFAULT_PHRASES[group])
    }
  })
})

describe('F24: 編集済みフレーズの言語ごとの分離', () => {
  it('英語の編集は英語でだけ、日本語の編集は日本語でだけ見える', () => {
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      phrases: { reply: [{ id: 'j', label: 'まって', text: 'まって。' }] },
      phrasesEn: { reply: [{ id: 'e', label: 'Hold on', text: 'Hold on.' }] },
    }
    expect(phrasesFor('reply', phraseSetsForLocale(settings, 'en'))).toEqual([
      { id: 'e', label: 'Hold on', text: 'Hold on.' },
    ])
    expect(phrasesFor('reply', phraseSetsForLocale(settings, 'ja'))).toEqual([
      { id: 'j', label: 'まって', text: 'まって。' },
    ])
  })
})

describe('F24b: screenItemCount / isOverItemLimit / メニュー構築への言語の引き回し(round 2 S1)', () => {
  // 「はい」は日本語では予約語(使えない)だが、英語のまとまりでは通常の言葉として使える。
  // 画面の言語(ambient)が日本語でも、英語の sets は英語の規則で数え・組まなければならない
  const enSets: PhraseSets = {
    reply: [
      { id: 'a', label: 'はい', text: 'Yes, that is fine.' },
      { id: 'b', label: 'Hold on', text: 'Hold on.' },
      { id: 'c', label: 'Not sure', text: 'I am not sure.' },
    ],
  }

  it('screenItemCount / isOverItemLimit は、渡された loc の規則で数える(ambient に引きずられない)', () => {
    setLocale('ja')
    // reply の固定項目は 6。英語では 3 件とも使えるので 9 件で目安(8)超過、日本語では
    // 「はい」が落ちて 8 件で超過しない
    expect(screenItemCount('reply', enSets, 'en')).toBe(9)
    expect(isOverItemLimit('reply', enSets, 'en')).toBe(true)
    expect(screenItemCount('reply', enSets, 'ja')).toBe(8)
    expect(isOverItemLimit('reply', enSets, 'ja')).toBe(false)
  })

  it('buildMenu は HomeMenuOptions.locale と対になった sets で組む', () => {
    setLocale('ja')
    const enLabels = buildMenu('reply', { phrases: enSets, locale: 'en' }).map((i) => i.label)
    expect(enLabels).toContain('はい')
    const jaLabels = buildMenu('reply', { phrases: enSets, locale: 'ja' }).map((i) => i.label)
    expect(jaLabels).not.toContain('はい')
  })
})

describe('F25: phrasesEn の壊れた値の丸め(phrases と同じ規則)', () => {
  it('id の重複は後ろが落ち、label/text の無い項目は落ちる', () => {
    const normalized = normalizeSettings({
      phrasesEn: {
        reply: [
          { id: 'a', label: 'One', text: 'One.' },
          { id: 'a', label: 'Dupe', text: 'Dupe.' },
          { id: 'b', text: 'label が無い' },
          { id: 'c', label: 'text が無い' },
          'not-an-object',
        ],
      },
    })
    expect(normalized.phrasesEn.reply).toEqual([{ id: 'a', label: 'One', text: 'One.' }])
  })

  it('オブジェクトでない値は {} になり、未知のグループは落ちる', () => {
    expect(normalizeSettings({ phrasesEn: 42 }).phrasesEn).toEqual({})
    expect(normalizeSettings({ phrasesEn: 'x' }).phrasesEn).toEqual({})
    const normalized = normalizePhraseSets({
      unknownGroup: [{ id: 'a', label: 'One', text: 'One.' }],
      reply: [{ id: 'a', label: 'One', text: 'One.' }],
    })
    expect(Object.keys(normalized)).toEqual(['reply'])
  })
})

describe('F26: phraseProblem の言語ごとの予約語', () => {
  const phrase = (label: string): Phrase => ({ id: 'x', label, text: 'Some text.' })

  it('英語のまとまり: Back / Yes / No と emergency を含むラベルは作れない', () => {
    setLocale('en')
    expect(phraseProblem(phrase('Back'), 'en')).not.toBeNull()
    expect(phraseProblem(phrase('Yes'), 'en')).not.toBeNull()
    expect(phraseProblem(phrase('No'), 'en')).not.toBeNull()
    expect(phraseProblem(phrase('Emergency call'), 'en')).not.toBeNull()
    expect(phraseProblem(phrase('EMERGENCY'), 'en')).not.toBeNull()
    expect(phraseProblem(phrase('Water'), 'en')).toBeNull()
  })

  it('日本語のまとまり: 英語の予約語は通るが、日本語の予約語は従来どおり作れない', () => {
    setLocale('ja')
    expect(phraseProblem(phrase('Back'), 'ja')).toBeNull()
    expect(phraseProblem({ id: 'x', label: '戻る', text: 'もどります。' }, 'ja')).not.toBeNull()
    expect(phraseProblem({ id: 'x', label: 'はい', text: 'はい。' }, 'ja')).not.toBeNull()
    expect(phraseProblem({ id: 'x', label: 'いいえ', text: 'いいえ。' }, 'ja')).not.toBeNull()
  })

  it('判定は画面の言語ではなく、まとまりの言語で決まる', () => {
    // 画面が英語でも、日本語のまとまりの 'Back' は有効なまま
    setLocale('en')
    expect(phraseProblem(phrase('Back'), 'ja')).toBeNull()
    expect(phraseProblem({ id: 'x', label: 'はい', text: 'はい。' }, 'ja')).not.toBeNull()
    // 画面が日本語でも、英語のまとまりの「はい」は日本の予約語で弾かれない
    setLocale('ja')
    expect(phraseProblem({ id: 'x', label: 'はい', text: 'はい。' }, 'en')).toBeNull()
    expect(phraseProblem(phrase('Back'), 'en')).not.toBeNull()
    // 英語のまとまりでは、英語の緊急文と同じ文も弾く
    expect(
      phraseProblem({ id: 'x', label: 'Call', text: 'Emergency. Please come.' }, 'en'),
    ).not.toBeNull()
  })
})

describe('F27: composePainText の英語の組み立て', () => {
  it('強さは文末のピリオドの前に入る', () => {
    setLocale('en')
    expect(composePainText('My chest hurts.', 'little')).toBe('My chest hurts a little.')
    expect(composePainText('My chest hurts.', 'quite')).toBe('My chest hurts a lot.')
    expect(composePainText('My chest hurts.', 'very')).toBe('My chest hurts very much.')
  })

  it('ピリオドで終わらない文は末尾に足す', () => {
    setLocale('en')
    expect(composePainText('My chest hurts', 'little')).toBe('My chest hurts a little')
  })

  it('日本語の組み立ては変わらない', () => {
    setLocale('ja')
    expect(composePainText('胸が痛いです。', 'very')).toBe('胸がとても痛いです。')
  })
})

// ---- G. バックアップと言語 ----

describe('G28: バックアップに紛れた locale', () => {
  function backupWithSmuggledLocale(locale: unknown): string {
    const exported = JSON.parse(exportSettingsJson({ ...DEFAULT_SETTINGS, locale: 'ja' }))
    return JSON.stringify({ ...exported, locale })
  }

  it('正しい値の locale が紛れていても、今の言語が保たれる(両方向)', () => {
    const jaBase: Settings = { ...DEFAULT_SETTINGS, locale: 'ja' }
    const enBase: Settings = { ...DEFAULT_SETTINGS, locale: 'en' }
    const fromEn = parseBackup(backupWithSmuggledLocale('en'), jaBase)
    expect(fromEn.ok).toBe(true)
    if (fromEn.ok) expect(fromEn.settings.locale).toBe('ja')
    const fromJa = parseBackup(backupWithSmuggledLocale('ja'), enBase)
    expect(fromJa.ok).toBe(true)
    if (fromJa.ok) expect(fromJa.settings.locale).toBe('en')
  })

  it("不正な locale 'fr' が紛れたバックアップは invalid で弾く", () => {
    expect(parseBackup(backupWithSmuggledLocale('fr'), DEFAULT_SETTINGS)).toEqual({
      ok: false,
      reason: 'invalid',
    })
  })

  it('既定値を base にすると、取り込み後も locale は未設定のまま', () => {
    const result = parseBackup(exportSettingsJson(DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.settings.locale).toBeUndefined()
  })
})

describe('G29: phrasesEn の書き出しと往復', () => {
  it('書き出しに phrasesEn がそのまま入り、取り込みで英語の編集が戻り、言語は取り込み側のまま', () => {
    const phrasesEn: PhraseSets = {
      reply: [{ id: 'e', label: 'Hold on', text: 'Hold on.' }],
      greetings: [{ id: 'g', label: 'Thanks', text: 'Thank you.' }],
    }
    const exporter: Settings = { ...DEFAULT_SETTINGS, locale: 'ja', phrasesEn }
    const json = exportSettingsJson(exporter)
    expect(JSON.parse(json).phrasesEn).toEqual(phrasesEn)

    const importer: Settings = { ...DEFAULT_SETTINGS, locale: 'en' }
    const result = parseBackup(json, importer)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.settings.phrasesEn).toEqual(phrasesEn)
      expect(result.settings.locale).toBe('en')
    }
  })
})

// ---- H. 文字盤とモールス ----

describe('H30-H32: 文字盤', () => {
  it('H30: 英語の文字盤は A〜Z の 26 字ちょうど', () => {
    setLocale('en')
    expect(
      letterRows()
        .flatMap((row) => row.chars)
        .join(''),
    ).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ')
  })

  it('H31: 英語の文字段階は先頭行が A〜E、末尾行が U〜Z。固定項目は辞書訳', () => {
    setLocale('en')
    const charsOf = (row: number) =>
      buildLettersRowMenu(row)
        .filter((item) => item.action.type === 'letterAppend')
        .map((item) => (item.action.type === 'letterAppend' ? item.action.char : ''))
    expect(charsOf(0)).toEqual(['A', 'B', 'C', 'D', 'E'])
    expect(charsOf(letterRows().length - 1)).toEqual(['U', 'V', 'W', 'X', 'Y', 'Z'])

    const menu = buildLettersMenu()
    const byId = Object.fromEntries(menu.map((item) => [item.id, item.label]))
    expect(byId['back']).toBe(EN['戻る'])
    expect(byId['emergency']).toBe(EN['緊急'])
    expect(byId['backspace']).toBe(EN['1字消す'])
    expect(byId['commit']).toBe(EN['確定'])
  })

  it('H32: 日本語の文字盤は #208 以前と完全一致(10 行・や行 3 字・わ行 4 字)', () => {
    setLocale('ja')
    const expected = [
      { name: 'あ行', chars: ['あ', 'い', 'う', 'え', 'お'] },
      { name: 'か行', chars: ['か', 'き', 'く', 'け', 'こ'] },
      { name: 'さ行', chars: ['さ', 'し', 'す', 'せ', 'そ'] },
      { name: 'た行', chars: ['た', 'ち', 'つ', 'て', 'と'] },
      { name: 'な行', chars: ['な', 'に', 'ぬ', 'ね', 'の'] },
      { name: 'は行', chars: ['は', 'ひ', 'ふ', 'へ', 'ほ'] },
      { name: 'ま行', chars: ['ま', 'み', 'む', 'め', 'も'] },
      { name: 'や行', chars: ['や', 'ゆ', 'よ'] },
      { name: 'ら行', chars: ['ら', 'り', 'る', 'れ', 'ろ'] },
      { name: 'わ行', chars: ['わ', 'を', 'ん', 'ー'] },
    ]
    expect(LETTER_ROWS).toEqual(expected)
    expect(letterRows()).toEqual(expected)
  })
})

describe('H33-H34: モールス', () => {
  it('H33: 英語では国際モールスの全符号が往復し、和文だけの符号・未知の符号は null', () => {
    setLocale('en')
    for (const [char, code] of Object.entries(MORSE_TABLE_INTL)) {
      expect(decodeMorse(code), `${char} (${code})`).toBe(char)
    }
    expect(decodeMorse('.-..-')).toBeNull() // ゐ(和文だけ)
    expect(decodeMorse('--.--')).toBeNull() // あ(和文だけ)
    expect(decodeMorse('........')).toBeNull()
    setLocale('ja')
    expect(decodeMorse('.-..-')).toBe('ゐ')
    expect(decodeMorse('........')).toBeNull()
  })

  it('H34: 英語でも SOS(・・・－－－・・・)で緊急イベントになる', () => {
    setLocale('en')
    let state: MorseState = startMorse(0)
    let event: unknown = null
    '...---...'.split('').forEach((symbol, i) => {
      const out = pushSymbol(state, symbol as '.' | '-', 100 * (i + 1))
      state = out.state
      if (out.event) event = out.event
    })
    expect(event).toEqual({ type: 'emergency' })
  })
})

// ---- I. 数値の書式 ----

describe('I35: formatNumber', () => {
  it('どちらの言語でも桁区切りは同じ形', () => {
    for (const loc of ['ja', 'en'] as const) {
      expect(formatNumber(1234567, loc)).toBe('1,234,567')
      expect(formatNumber(0, loc)).toBe('0')
      expect(formatNumber(999, loc)).toBe('999')
    }
  })

  it('引数が無ければ現在の言語に従う', () => {
    setLocale('en')
    expect(formatNumber(1234567)).toBe('1,234,567')
    setLocale('ja')
    expect(formatNumber(1234567)).toBe('1,234,567')
  })
})
