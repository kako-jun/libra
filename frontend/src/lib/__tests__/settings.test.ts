import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SETTINGS,
  ENUM_OPTIONS,
  NUMBER_RANGES,
  SETTINGS_KEYS,
  SETTINGS_SECTION_KEYS,
  backupFileName,
  exportSettingsJson,
  parseBackup,
  loadSettings,
  normalizeSettings,
  parseSettingsJson,
  resetSettingsSection,
  saveSettings,
  type Settings,
  type SettingsSection,
} from '../settings'
import { PHRASES_VERSION } from '../phrases'

describe('normalizeSettings', () => {
  it('すべて正常値なら変更せず通過する', () => {
    const input = {
      intervalMs: 2000,
      headHoldMultiplier: 3,
      debounceMs: 1000,
      minHoldMs: 500,
      activateOn: 'release',
      pressMode: 'anywhere',
      auditoryScan: true,
      voiceMode: 'short',
      fontSize: 'large',
      highContrast: true,
      theme: 'dark',
      phrases: {},
      phrasesEn: {},
      phrasesVersion: 1,
      hapticsEnabled: false,
      hapticsStrength: 'strong',
      scanSignalMode: 'vibration',
      morseEnabled: true,
      morseDashMs: 600,
      morseLetterGapMs: 1200,
      morseWordGapMs: 3000,
    }
    expect(normalizeSettings(input)).toEqual(input)
  })

  describe('intervalMs の範囲(500〜5000)', () => {
    it('下限-1(499)は既定値にフォールバックする', () => {
      expect(normalizeSettings({ intervalMs: 499 }).intervalMs).toBe(DEFAULT_SETTINGS.intervalMs)
    })
    it('下限(500)はそのまま通過する', () => {
      expect(normalizeSettings({ intervalMs: 500 }).intervalMs).toBe(500)
    })
    it('上限(5000)はそのまま通過する', () => {
      expect(normalizeSettings({ intervalMs: 5000 }).intervalMs).toBe(5000)
    })
    it('上限+1(5001)は既定値にフォールバックする', () => {
      expect(normalizeSettings({ intervalMs: 5001 }).intervalMs).toBe(DEFAULT_SETTINGS.intervalMs)
    })
  })

  describe('headHoldMultiplier の範囲(1〜5)', () => {
    it('既定は 4/3(間隔 1.5 秒で 2.0 秒。Issue #92)。保存済みの 2 はそのまま尊重する', () => {
      expect(DEFAULT_SETTINGS.headHoldMultiplier).toBe(4 / 3)
      expect(Math.round(DEFAULT_SETTINGS.intervalMs * DEFAULT_SETTINGS.headHoldMultiplier)).toBe(
        2000,
      )
      expect(normalizeSettings({ headHoldMultiplier: 2 }).headHoldMultiplier).toBe(2)
    })
    it('書き出し JSON の往復で 4/3 が変わらない', () => {
      const json = exportSettingsJson(DEFAULT_SETTINGS)
      const parsed = parseSettingsJson(json, DEFAULT_SETTINGS)
      expect(parsed?.headHoldMultiplier).toBe(4 / 3)
      expect(exportSettingsJson(parsed as typeof DEFAULT_SETTINGS)).toBe(json)
    })
    it('下限-1(0)は既定値にフォールバックする', () => {
      expect(normalizeSettings({ headHoldMultiplier: 0 }).headHoldMultiplier).toBe(
        DEFAULT_SETTINGS.headHoldMultiplier,
      )
    })
    it('下限(1)はそのまま通過する', () => {
      expect(normalizeSettings({ headHoldMultiplier: 1 }).headHoldMultiplier).toBe(1)
    })
    it('上限(5)はそのまま通過する', () => {
      expect(normalizeSettings({ headHoldMultiplier: 5 }).headHoldMultiplier).toBe(5)
    })
    it('上限+1(6)は既定値にフォールバックする', () => {
      expect(normalizeSettings({ headHoldMultiplier: 6 }).headHoldMultiplier).toBe(
        DEFAULT_SETTINGS.headHoldMultiplier,
      )
    })
  })

  describe('debounceMs の範囲(100〜3000。Issue #164)', () => {
    it.each([-1, 0, 1, 50, 99])('下限未満の数値(%d)は下限の 100 にする', (value) => {
      expect(normalizeSettings({ debounceMs: value }).debounceMs).toBe(100)
    })
    it.each([100, 101])('下限以上(%d)はそのまま通過する', (value) => {
      expect(normalizeSettings({ debounceMs: value }).debounceMs).toBe(value)
    })
    it.each(['0', null, Number.NaN, Number.NEGATIVE_INFINITY])(
      '数値でない値・有限でない値(%s)は既定値にフォールバックする',
      (value) => {
        expect(normalizeSettings({ debounceMs: value }).debounceMs).toBe(
          DEFAULT_SETTINGS.debounceMs,
        )
      },
    )
    it('既定値は 500 のまま', () => {
      expect(DEFAULT_SETTINGS.debounceMs).toBe(500)
    })
    it('保存値の 0 は読み込むと 100 になる', () => {
      window.localStorage.setItem('libra', JSON.stringify({ debounceMs: 0 }))
      expect(loadSettings().debounceMs).toBe(100)
    })
    it('取り込みの 0.1 秒未満は、今の値に関わらず 100 になる', () => {
      const text = JSON.stringify({ app: 'libra', version: 1, debounceMs: 0 })
      expect(parseSettingsJson(text, { ...DEFAULT_SETTINGS, debounceMs: 1200 })?.debounceMs).toBe(
        100,
      )
    })
    it('上限(3000)はそのまま通過する', () => {
      expect(normalizeSettings({ debounceMs: 3000 }).debounceMs).toBe(3000)
    })
    it('上限+1(3001)は既定値にフォールバックする', () => {
      expect(normalizeSettings({ debounceMs: 3001 }).debounceMs).toBe(DEFAULT_SETTINGS.debounceMs)
    })
  })

  it('数値設定が文字列型なら既定値にフォールバックする', () => {
    expect(normalizeSettings({ intervalMs: '2000' }).intervalMs).toBe(DEFAULT_SETTINGS.intervalMs)
  })

  it('数値設定が NaN なら既定値にフォールバックする', () => {
    expect(normalizeSettings({ intervalMs: NaN }).intervalMs).toBe(DEFAULT_SETTINGS.intervalMs)
  })

  it('数値設定が Infinity なら既定値にフォールバックする', () => {
    expect(normalizeSettings({ intervalMs: Infinity }).intervalMs).toBe(DEFAULT_SETTINGS.intervalMs)
  })

  it('auditoryScan が boolean 以外なら既定値にフォールバックする', () => {
    expect(normalizeSettings({ auditoryScan: 'true' }).auditoryScan).toBe(
      DEFAULT_SETTINGS.auditoryScan,
    )
  })

  it('fontSize が既知の値(large)ならそのまま通過する', () => {
    expect(normalizeSettings({ fontSize: 'large' }).fontSize).toBe('large')
  })

  it('fontSize が既知の値(xlarge)ならそのまま通過する', () => {
    expect(normalizeSettings({ fontSize: 'xlarge' }).fontSize).toBe('xlarge')
  })

  it('fontSize が未知の値なら既定値にフォールバックする', () => {
    expect(normalizeSettings({ fontSize: 'huge' }).fontSize).toBe(DEFAULT_SETTINGS.fontSize)
  })

  it('highContrast が boolean 以外なら既定値にフォールバックする', () => {
    expect(normalizeSettings({ highContrast: 'true' }).highContrast).toBe(
      DEFAULT_SETTINGS.highContrast,
    )
  })

  it('highContrast が true ならそのまま通過する', () => {
    expect(normalizeSettings({ highContrast: true }).highContrast).toBe(true)
  })

  it('theme が既知の値(light)ならそのまま通過する', () => {
    expect(normalizeSettings({ theme: 'light' }).theme).toBe('light')
  })

  it('theme が既知の値(dark)ならそのまま通過する', () => {
    expect(normalizeSettings({ theme: 'dark' }).theme).toBe('dark')
  })

  it('theme が既知の値(auto)ならそのまま通過する', () => {
    expect(normalizeSettings({ theme: 'auto' }).theme).toBe('auto')
  })

  it('theme が未知の値なら既定値(auto)にフォールバックする', () => {
    expect(normalizeSettings({ theme: 'sepia' }).theme).toBe(DEFAULT_SETTINGS.theme)
  })

  it('voiceMode が未知の値なら既定値にフォールバックする', () => {
    expect(normalizeSettings({ voiceMode: 'yell' }).voiceMode).toBe(DEFAULT_SETTINGS.voiceMode)
  })

  it('フィールドが欠損していれば既定値で埋める', () => {
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS)
  })

  it('入力が null なら全項目既定値になる', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS)
  })

  it('入力が undefined なら全項目既定値になる', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS)
  })

  it('入力が配列でも例外を出さず既定値になる', () => {
    expect(normalizeSettings([1, 2, 3])).toEqual(DEFAULT_SETTINGS)
  })

  it('入力が文字列でも例外を出さず既定値になる', () => {
    expect(normalizeSettings('not-an-object')).toEqual(DEFAULT_SETTINGS)
  })
})

describe('loadSettings', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('未保存(キーなし)のときは既定値を返す', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('壊れた JSON が保存されているときは既定値を返す', () => {
    window.localStorage.setItem('libra', '{not-json')
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('getItem が例外を投げるときは既定値を返す', () => {
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new Error('boom')
    })
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('旧形式の保存値(旧キーだけ)も例外なく読み込め、知らせ方は既定の sound になる', () => {
    window.localStorage.setItem(
      'libra',
      JSON.stringify({ hapticSoundAlso: true, hapticSoundWhenVoiceOff: true, intervalMs: 2000 }),
    )
    const loaded = loadSettings()
    expect(loaded.scanSignalMode).toBe('sound')
    expect(loaded.intervalMs).toBe(2000)
    expect(loaded).not.toHaveProperty('hapticSoundAlso')
    expect(loaded).not.toHaveProperty('hapticSoundWhenVoiceOff')
  })
})

describe('saveSettings', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('setItem が例外を投げても外へ伝播しない', () => {
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    expect(() => saveSettings(DEFAULT_SETTINGS)).not.toThrow()
  })

  it('Issue #181: 画面を押したときの扱いは、不正値・欠落値なら既定(押した場所のパネルを選ぶ)', () => {
    expect(DEFAULT_SETTINGS.pressMode).toBe('tile')
    expect(normalizeSettings({}).pressMode).toBe('tile')
    expect(normalizeSettings({ pressMode: 'anywhere' }).pressMode).toBe('anywhere')
    expect(normalizeSettings({ pressMode: 'tile' }).pressMode).toBe('tile')
    for (const bad of ['x', '', null, 1, true, {}, []]) {
      expect(normalizeSettings({ pressMode: bad }).pressMode, String(bad)).toBe('tile')
    }
    // 不正値は、今の設定(base)のままにする(取り込みで黙って既定に戻さない)
    const base = { ...DEFAULT_SETTINGS, pressMode: 'anywhere' as const }
    expect(normalizeSettings({ pressMode: 'x' }, base).pressMode).toBe('anywhere')
    expect(normalizeSettings({}, base).pressMode).toBe('anywhere')
  })

  it('Issue #6: 押す時間の下限・決定タイミングを検証して丸める', () => {
    expect(normalizeSettings({}).minHoldMs).toBe(0)
    expect(normalizeSettings({}).activateOn).toBe('press')
    expect(normalizeSettings({ minHoldMs: 500, activateOn: 'release' })).toMatchObject({
      minHoldMs: 500,
      activateOn: 'release',
    })
    expect(normalizeSettings({ minHoldMs: 9999, activateOn: 'x' })).toMatchObject({
      minHoldMs: 0,
      activateOn: 'press',
    })
  })

  describe('Issue #8: フレーズの保存と書き出し・取り込み', () => {
    it('フレーズを保存して再読み込みで保持する', () => {
      const phrases = {
        moodRequest: [{ id: 'custom-1', label: 'テレビ', text: 'テレビを見たいです' }],
      }
      saveSettings({ ...DEFAULT_SETTINGS, phrases })
      expect(loadSettings().phrases).toEqual(phrases)
    })

    it('書き出した JSON を取り込むと同じ設定に戻る', () => {
      const settings = {
        ...DEFAULT_SETTINGS,
        intervalMs: 2500,
        phrases: { painLocation: [{ id: 'custom-1', label: '首', text: '首が痛いです' }] },
      }
      expect(parseSettingsJson(exportSettingsJson(settings))).toEqual(settings)
    })

    it.each(['vibration', 'off'] as const)(
      '知らせ方 %s の書き出し→取り込みの往復で値が保たれ、旧キーは入らない',
      (mode) => {
        const settings = { ...DEFAULT_SETTINGS, scanSignalMode: mode }
        const json = exportSettingsJson(settings)
        const exported = JSON.parse(json) as Record<string, unknown>
        expect(exported.scanSignalMode).toBe(mode)
        expect(exported).not.toHaveProperty('hapticSoundAlso')
        expect(exported).not.toHaveProperty('hapticSoundWhenVoiceOff')
        expect(parseSettingsJson(json)).toEqual(settings)
      },
    )

    it('知らせ方 off の保存→再読み込みの往復で値が保たれる', () => {
      const settings = { ...DEFAULT_SETTINGS, scanSignalMode: 'off' as const }
      saveSettings(settings)
      expect(loadSettings()).toEqual(settings)
    })

    it('旧形式のファイル(旧キーだけ)は受け入れ、知らせ方は既定の sound になる', () => {
      const text = JSON.stringify({
        app: 'libra',
        version: 1,
        hapticSoundAlso: true,
        hapticSoundWhenVoiceOff: true,
        intervalMs: 2000,
      })
      const result = parseBackup(text)
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.settings.scanSignalMode).toBe('sound')
        expect(result.settings.intervalMs).toBe(2000)
      }
    })

    it('壊れた JSON・オブジェクトでない値は null(今の設定を変えない)', () => {
      expect(parseSettingsJson('{not json')).toBeNull()
      expect(parseSettingsJson('[1,2]')).toBeNull()
      expect(parseSettingsJson('"x"')).toBeNull()
      expect(parseSettingsJson('null')).toBeNull()
    })

    it('書き出しに識別子が無い・合わない JSON は取り込まない(他アプリの JSON・{} など)', () => {
      expect(parseSettingsJson('{}')).toBeNull()
      expect(parseSettingsJson(JSON.stringify({ intervalMs: 2000 }))).toBeNull()
      expect(parseSettingsJson(JSON.stringify({ app: 'other', version: 1 }))).toBeNull()
      expect(parseSettingsJson(JSON.stringify({ app: 'libra', version: 99 }))).toBeNull()
    })

    it('取り込みは今の設定を土台にし、ファイルにない項目は今の値のまま残す', () => {
      const current = {
        ...DEFAULT_SETTINGS,
        intervalMs: 3000,
        debounceMs: 1200,
        phrases: { painLocation: [{ id: 'c1', label: '首', text: '首が痛いです' }] },
      }
      const next = parseSettingsJson(
        JSON.stringify({ app: 'libra', version: 1, headHoldMultiplier: 4 }),
        current,
      )
      expect(next?.headHoldMultiplier).toBe(4) // 取り込んだ値
      expect(next?.intervalMs).toBe(3000) // 無い項目は今の値
      expect(next?.debounceMs).toBe(1200)
      expect(next?.phrases).toEqual(current.phrases) // フレーズが無ければ今のフレーズを残す
    })

    it('範囲外・型違いの項目が 1 つでもあれば、全体を取り込まない(invalid)', () => {
      const bad: Record<string, unknown>[] = [
        { intervalMs: 99999 },
        { intervalMs: '2000' },
        { hapticsEnabled: 'yes' },
        { scanSignalMode: 'sometimes' },
        { scanSignalMode: true },
        { theme: 'neon' },
        { morseDashMs: 10 },
        { phrases: [] },
        { phrases: { painLocation: 'x' } },
        { phrases: { painLocation: [{ id: 'a' }] } },
        { phrasesVersion: 'x' },
      ]
      for (const extra of bad) {
        const text = JSON.stringify({ app: 'libra', version: 1, headHoldMultiplier: 4, ...extra })
        expect(parseBackup(text), JSON.stringify(extra)).toEqual({ ok: false, reason: 'invalid' })
      }
    })

    it('失敗は理由別: 空・JSONでない・他アプリ・バージョン違い', () => {
      expect(parseBackup('')).toEqual({ ok: false, reason: 'empty' })
      expect(parseBackup('  \n')).toEqual({ ok: false, reason: 'empty' })
      expect(parseBackup('{not json')).toEqual({ ok: false, reason: 'not-json' })
      expect(parseBackup('[1]')).toEqual({ ok: false, reason: 'not-json' })
      expect(parseBackup(JSON.stringify({ app: 'esuna', version: 1, data: {} }))).toEqual({
        ok: false,
        reason: 'not-libra',
      })
      expect(parseBackup(JSON.stringify({ app: 'libra', version: 99 }))).toEqual({
        ok: false,
        reason: 'version',
      })
    })

    it('書き出しに入るのは libra の設定の項目だけ(画像・緊急の状態は入らない)', () => {
      window.localStorage.setItem('libra:photo', 'data:image/png;base64,AAAA')
      window.localStorage.setItem('libra:emergency', '{"active":true}')
      const exported = JSON.parse(exportSettingsJson(DEFAULT_SETTINGS))
      // 言語(locale)は書き出しに含めない(Issue #208。取り込みで言語が変わらないように)
      expect(Object.keys(exported).sort()).toEqual(
        ['app', 'version', ...SETTINGS_KEYS.filter((k) => k !== 'locale')].sort(),
      )
      expect(JSON.stringify(exported)).not.toContain('AAAA')
      expect(JSON.stringify(exported)).not.toContain('active')
    })

    const roundtrip = (settings: Settings) =>
      parseBackup(exportSettingsJson(settings), DEFAULT_SETTINGS)

    it('文字の間隔 1200・語の間隔 2000 のような有効な組み合わせも、往復で変わらない(M1)', () => {
      const settings = { ...DEFAULT_SETTINGS, morseLetterGapMs: 1200, morseWordGapMs: 2000 }
      expect(roundtrip(settings)).toEqual({ ok: true, settings })
    })

    it('全項目の範囲の端・中間・非既定値の組み合わせが、往復で変わらない(M1)', () => {
      const numberKeys = Object.keys(NUMBER_RANGES) as (keyof typeof NUMBER_RANGES)[]
      const pick = (key: keyof typeof NUMBER_RANGES, which: 'min' | 'mid' | 'max') => {
        const { min, max } = NUMBER_RANGES[key]
        return which === 'min' ? min : which === 'max' ? max : (min + max) / 2
      }
      for (const which of ['min', 'mid', 'max'] as const) {
        const settings: Settings = { ...DEFAULT_SETTINGS }
        for (const key of numberKeys)
          (settings as unknown as Record<string, unknown>)[key] = pick(key, which)
        // 語の区切りは文字の確定 + 余白以上(取り込み後の正規化の結果と同じ形)
        const expected = normalizeSettings(settings)
        const back = roundtrip(expected)
        expect(back, which).toEqual({ ok: true, settings: expected })
        // 文字の間隔が大きく語の間隔が小さい(引き上げが効く)組み合わせも、ファイルとしては受け入れる
        const raw = JSON.stringify({ app: 'libra', version: 1, ...settings })
        expect(parseBackup(raw).ok, `raw ${which}`).toBe(true)
      }
      const enums = Object.entries(ENUM_OPTIONS)
      for (const [key, options] of enums) {
        for (const option of options) {
          const settings = { ...DEFAULT_SETTINGS, [key]: option } as Settings
          expect(roundtrip(settings), `${key}=${option}`).toEqual({ ok: true, settings })
        }
      }
      const flags = {
        hapticsEnabled: false,
        morseEnabled: true,
        auditoryScan: true,
        highContrast: true,
      }
      const all = {
        ...DEFAULT_SETTINGS,
        ...flags,
        intervalMs: 2000,
        headHoldMultiplier: 2,
        debounceMs: 700,
        minHoldMs: 300,
        morseDashMs: 700,
        morseLetterGapMs: 1800,
        morseWordGapMs: 5000,
        activateOn: 'release',
        pressMode: 'anywhere',
        hapticsStrength: 'strong',
        scanSignalMode: 'off',
        voiceMode: 'full',
        fontSize: 'large',
        theme: 'dark',
      } as Settings
      expect(roundtrip(all)).toEqual({ ok: true, settings: all })
    })

    it('範囲外は引き続き invalid(文字の間隔 4000・語の間隔 9000 など)', () => {
      for (const extra of [
        { morseLetterGapMs: 4000 },
        { morseWordGapMs: 9000 },
        { morseWordGapMs: 1000 },
      ]) {
        const text = JSON.stringify({ app: 'libra', version: 1, ...extra })
        expect(parseBackup(text), JSON.stringify(extra)).toEqual({ ok: false, reason: 'invalid' })
      }
    })

    it('取り込み後の正規化が、文字の間隔との組み合わせで語の間隔を引き上げる', () => {
      const text = JSON.stringify({
        app: 'libra',
        version: 1,
        morseLetterGapMs: 3000,
        morseWordGapMs: 1500,
      })
      const back = parseBackup(text)
      expect(back.ok && back.settings.morseWordGapMs).toBe(3500)
    })

    describe('M2: 編集途中のフレーズを書き出しても、同じファイルを取り込める', () => {
      const long = 'あ'.repeat(200)
      const cases: [string, unknown[]][] = [
        ['空ラベル(text あり)', [{ id: 'a', label: '', text: '水がほしい' }]],
        ['ラベルも text も空', [{ id: 'a', label: '', text: '' }]],
        ['ラベル 200 文字', [{ id: 'a', label: long, text: 'x' }]],
        ['空白だけ', [{ id: 'a', label: '   ', text: '  ' }]],
        [
          '60 件超',
          Array.from({ length: 70 }, (_, i) => ({ id: `p${i}`, label: `l${i}`, text: `t${i}` })),
        ],
        [
          '同一内容の重複',
          [
            { id: 'a', label: '水', text: '水がほしい' },
            { id: 'a', label: '水', text: '水がほしい' },
          ],
        ],
        ['空配列', []],
      ]
      it.each(cases)('%s', (_name, list) => {
        const settings = {
          ...DEFAULT_SETTINGS,
          phrases: { painLocation: list },
        } as unknown as Settings
        const result = parseBackup(exportSettingsJson(settings))
        expect(result.ok).toBe(true)
        // ファイルの中身は、リロード後にアプリが実際に使う内容(正規化後)と一致する
        const exported = JSON.parse(exportSettingsJson(settings))
        expect(exported.phrases).toEqual(normalizeSettings(settings).phrases)
        if (result.ok) expect(result.settings.phrases).toEqual(normalizeSettings(settings).phrases)
      })

      it('未知のグループは invalid。アプリが書き出す全グループ名は受け入れる', () => {
        const unknown = JSON.stringify({ app: 'libra', version: 1, phrases: { foo: [1] } })
        expect(parseBackup(unknown)).toEqual({ ok: false, reason: 'invalid' })
        // 全グループ = PHRASE_GROUPS の 8 件(#203 段階 3 で reply / replyMore / replyMore2 が増えた)
        const all = {
          reply: [],
          replyMore: [],
          replyMore2: [],
          feelings: [],
          discomfort: [],
          painLocation: [],
          discomfortOther: [],
          moodRequest: [],
        }
        const text = JSON.stringify({ app: 'libra', version: 1, phrases: all })
        expect(parseBackup(text).ok).toBe(true)
      })

      it('TC-11: parseBackup は全 8 グループのバックアップを受け入れる(#203 段階 3)', () => {
        const one = (id: string) => [{ id, label: 'x', text: 'x。' }]
        const phrases = {
          reply: one('r1'),
          replyMore: one('r2'),
          replyMore2: one('r3'),
          feelings: one('f1'),
          discomfort: one('d1'),
          painLocation: one('p1'),
          discomfortOther: one('d2'),
          moodRequest: one('m1'),
        }
        const text = JSON.stringify({ app: 'libra', version: 1, phrases })
        const result = parseBackup(text)
        expect(result.ok).toBe(true)
        if (result.ok) {
          expect(Object.keys(result.settings.phrases).sort()).toEqual(Object.keys(phrases).sort())
        }
      })

      it('TC-11: 段階 3 以前のバックアップ(旧 5 グループだけ)も受け入れる', () => {
        const all = {
          feelings: [],
          discomfort: [],
          painLocation: [],
          discomfortOther: [],
          moodRequest: [],
        }
        const text = JSON.stringify({ app: 'libra', version: 1, phrases: all })
        expect(parseBackup(text).ok).toBe(true)
      })

      it('TC-11: 旧グループ名 comfort を含むバックアップは invalid', () => {
        const text = JSON.stringify({
          app: 'libra',
          version: 1,
          phrases: { comfort: [] },
        })
        expect(parseBackup(text)).toEqual({ ok: false, reason: 'invalid' })
      })
    })

    it('ファイル名は libra-年-月-日.json', () => {
      expect(backupFileName(new Date(2026, 11, 3))).toBe('libra-2026-12-03.json')
    })

    it('保存できないとき saveSettings は false', () => {
      const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('quota')
      })
      expect(saveSettings(DEFAULT_SETTINGS)).toBe(false)
      spy.mockRestore()
      expect(saveSettings(DEFAULT_SETTINGS)).toBe(true)
    })

    it('書き出しの phrases があればそれで置き換える', () => {
      const current = {
        ...DEFAULT_SETTINGS,
        phrases: { painLocation: [{ id: 'c1', label: '首', text: '首が痛いです' }] },
      }
      const next = parseSettingsJson(
        JSON.stringify({
          app: 'libra',
          version: 1,
          phrases: { moodRequest: [{ id: 'c2', label: 'テレビ', text: 'テレビ' }] },
        }),
        current,
      )
      expect(Object.keys(next?.phrases ?? {})).toEqual(['moodRequest'])
    })
  })

  describe('Issue #13: 触覚フィードバック設定', () => {
    it('既定は ON・標準・知らせ方は sound(音で知らせる)で、型違いは既定値に戻す', () => {
      expect(DEFAULT_SETTINGS.scanSignalMode).toBe('sound')
      expect(ENUM_OPTIONS.scanSignalMode).toEqual(['sound', 'both', 'vibration', 'off'])
      expect(normalizeSettings({})).toMatchObject({
        hapticsEnabled: true,
        hapticsStrength: 'standard',
        scanSignalMode: 'sound',
      })
      expect(
        normalizeSettings({
          hapticsEnabled: 'x',
          hapticsStrength: 'huge',
          scanSignalMode: 1,
        }),
      ).toMatchObject({
        hapticsEnabled: true,
        hapticsStrength: 'standard',
        scanSignalMode: 'sound',
      })
    })

    it.each(['sound', 'both', 'vibration', 'off'] as const)(
      'scanSignalMode=%s はそのまま通過する',
      (mode) => {
        expect(normalizeSettings({ scanSignalMode: mode }).scanSignalMode).toBe(mode)
      },
    )

    it.each(['sometimes', '', null, 1, true, {}, []])(
      'scanSignalMode の不正値(%s)は既定の sound になる',
      (bad) => {
        expect(normalizeSettings({ scanSignalMode: bad }).scanSignalMode).toBe('sound')
      },
    )

    it('scanSignalMode の不正値は、今の設定(base)の値のままになる', () => {
      const base = { ...DEFAULT_SETTINGS, scanSignalMode: 'off' as const }
      expect(normalizeSettings({ scanSignalMode: 'sometimes' }, base).scanSignalMode).toBe('off')
      expect(normalizeSettings({}, base).scanSignalMode).toBe('off')
    })

    it('旧キー(hapticSoundMode / hapticSoundAlso / hapticSoundWhenVoiceOff)は変換しない(無視する。Issue #219)', () => {
      // #219 以前の hapticSoundMode は引き継がない(後方互換なし)。知らせ方は既定から始める
      expect(normalizeSettings({ hapticSoundMode: 'never' }).scanSignalMode).toBe('sound')
      expect(normalizeSettings({ hapticSoundMode: 'never' })).not.toHaveProperty('hapticSoundMode')
      const result = normalizeSettings({ hapticSoundAlso: true, hapticSoundWhenVoiceOff: true })
      expect(result.scanSignalMode).toBe('sound')
      expect(result).not.toHaveProperty('hapticSoundAlso')
      expect(result).not.toHaveProperty('hapticSoundWhenVoiceOff')
      const base = { ...DEFAULT_SETTINGS, scanSignalMode: 'vibration' as const }
      expect(
        normalizeSettings({ hapticSoundAlso: true, hapticSoundWhenVoiceOff: true }, base)
          .scanSignalMode,
      ).toBe('vibration')
    })
  })

  describe('Issue #14: モールス設定', () => {
    it('既定は OFF で、範囲外・型違いは既定値に戻す', () => {
      const d = normalizeSettings({})
      expect(d).toMatchObject({
        morseEnabled: false,
        morseDashMs: 500,
        morseLetterGapMs: 1500,
        morseWordGapMs: 4000,
      })
      const bad = normalizeSettings({
        morseEnabled: 'yes',
        morseDashMs: 10,
        morseLetterGapMs: 99999,
        morseWordGapMs: -1,
      })
      expect(bad).toMatchObject({
        morseEnabled: false,
        morseDashMs: 500,
        morseLetterGapMs: 1500,
        morseWordGapMs: 4000,
      })
    })

    it('語の区切りは文字の確定より常に 0.5 秒以上長くなる(保存値で保証)', () => {
      const n = normalizeSettings({ morseLetterGapMs: 3000, morseWordGapMs: 1500 })
      expect(n.morseLetterGapMs).toBe(3000)
      expect(n.morseWordGapMs).toBe(3500)
      const ok = normalizeSettings({ morseLetterGapMs: 1000, morseWordGapMs: 4000 })
      expect(ok.morseWordGapMs).toBe(4000)
    })
  })
})

describe('#77: 旧い tone(positive / calm)を含む設定', () => {
  const legacy = {
    moodRequest: [
      { id: 'a', label: 'あ', text: 'あ。', tone: 'positive' },
      { id: 'b', label: 'い', text: 'い。', tone: 'calm' },
    ],
  }

  it('書き出し JSON の取り込みは失敗せず、tone は neutral(なし)になる', () => {
    const text = JSON.stringify({ app: 'libra', version: 1, phrases: legacy })
    const result = parseSettingsJson(text)
    expect(result).not.toBeNull()
    expect(result?.phrases.moodRequest?.map((p) => p.tone)).toEqual([undefined, undefined])
  })

  it('localStorage の旧い保存値も読み込めて neutral になる', () => {
    localStorage.setItem('libra', JSON.stringify({ phrases: legacy }))
    const loaded = loadSettings()
    expect(loaded.phrases.moodRequest).toHaveLength(2)
    expect(loaded.phrases.moodRequest?.every((p) => p.tone === undefined)).toBe(true)
  })
})

// Issue #117: タブごとの「初期値に戻す」。戻す対象は SETTINGS_SECTION_KEYS が正本。
//
// 観点
//   分割性     | 全ての設定キーが、ちょうど 1 つのまとまりに属する(漏れると「どのタブでも戻せない設定」、重複すると「別のタブの設定まで戻る」)
//   まとまり   | 介助者メニューのタブと同じ 5 つ(scan / input / feedback / display / phrases)。使用準備・データ・このアプリは持たない
//   戻す範囲   | 指定したまとまりのキーだけが初期値になり、ほかは 1 つも変わらない
//   副作用なし | 渡した設定オブジェクトを書き換えない・保存しない
describe('Issue #117: resetSettingsSection(タブごとに初期値へ戻す)', () => {
  // 全キーを初期値と違う値にした設定(どのキーが戻ったかを判別できる)
  const customized: Settings = {
    intervalMs: 3000,
    headHoldMultiplier: 4,
    debounceMs: 1500,
    minHoldMs: 700,
    activateOn: 'release',
    pressMode: 'anywhere',
    auditoryScan: true,
    morseEnabled: true,
    morseDashMs: 900,
    morseLetterGapMs: 2500,
    morseWordGapMs: 7000,
    voiceMode: 'full',
    hapticsEnabled: false,
    hapticsStrength: 'strong',
    scanSignalMode: 'off',
    fontSize: 'xlarge',
    theme: 'dark',
    highContrast: true,
    phrases: { moodRequest: [{ id: 'x', label: 'えっくす', text: 'えっくす。' }] },
    phrasesEn: { moodRequest: [{ id: 'x', label: 'ecks', text: 'ecks.' }] },
    phrasesVersion: 0,
    locale: 'en',
  }
  const SECTIONS = Object.keys(SETTINGS_SECTION_KEYS) as SettingsSection[]
  const ALL_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]

  it('前提: 検査用の設定は、全キーが初期値と違う', () => {
    for (const key of ALL_KEYS) {
      expect(customized[key], key).not.toEqual(DEFAULT_SETTINGS[key])
    }
  })

  it('まとまりは、初期値に戻せる 5 つのタブと同じ', () => {
    expect(SECTIONS).toEqual(['scan', 'input', 'feedback', 'display', 'phrases'])
  })

  it('全ての設定キーが、ちょうど 1 つのまとまりに属する(漏れ・重複なし)', () => {
    const listed = SECTIONS.flatMap((section) => [...SETTINGS_SECTION_KEYS[section]])
    expect([...listed].sort()).toEqual([...ALL_KEYS].sort())
    expect(new Set(listed).size).toBe(listed.length)
  })

  it('各まとまりのキーは、仕様(requirements.md §6)の対象と一致する', () => {
    expect([...SETTINGS_SECTION_KEYS.scan].sort()).toEqual(
      [
        'intervalMs',
        'headHoldMultiplier',
        'debounceMs',
        'minHoldMs',
        'activateOn',
        'pressMode',
        'auditoryScan',
      ].sort(),
    )
    expect([...SETTINGS_SECTION_KEYS.input].sort()).toEqual(
      ['morseEnabled', 'morseDashMs', 'morseLetterGapMs', 'morseWordGapMs'].sort(),
    )
    expect([...SETTINGS_SECTION_KEYS.feedback].sort()).toEqual(
      ['voiceMode', 'hapticsEnabled', 'hapticsStrength', 'scanSignalMode'].sort(),
    )
    expect([...SETTINGS_SECTION_KEYS.display].sort()).toEqual(
      ['fontSize', 'theme', 'highContrast', 'locale'].sort(),
    )
    expect([...SETTINGS_SECTION_KEYS.phrases].sort()).toEqual(
      ['phrases', 'phrasesEn', 'phrasesVersion'].sort(),
    )
  })

  it.each(['scan', 'input', 'feedback', 'display', 'phrases'] as const)(
    '%s: そのまとまりのキーだけが初期値に戻り、ほかのキーは 1 つも変わらない',
    (section) => {
      const result = resetSettingsSection(customized, section)
      const own = new Set<keyof Settings>(SETTINGS_SECTION_KEYS[section])
      for (const key of ALL_KEYS) {
        if (own.has(key))
          expect(result[key], `${key} は初期値に戻る`).toEqual(DEFAULT_SETTINGS[key])
        else expect(result[key], `${key} は変わらない`).toEqual(customized[key])
      }
    },
  )

  it('渡した設定を書き換えず、新しいオブジェクトを返す', () => {
    const before = JSON.parse(JSON.stringify(customized))
    const result = resetSettingsSection(customized, 'scan')
    expect(result).not.toBe(customized)
    expect(customized).toEqual(before)
  })

  it('保存はしない(保存は呼び出し側の責務)', () => {
    localStorage.removeItem('libra')
    resetSettingsSection(customized, 'display')
    expect(localStorage.getItem('libra')).toBeNull()
  })

  it('全部のまとまりを順に戻すと、初期値と同じになる', () => {
    const result = SECTIONS.reduce(
      (settings, section) => resetSettingsSection(settings, section),
      customized,
    )
    expect(result).toEqual(DEFAULT_SETTINGS)
  })

  it('初期値のままの設定に実行しても変わらない(冪等)', () => {
    for (const section of SECTIONS) {
      expect(resetSettingsSection(DEFAULT_SETTINGS, section)).toEqual(DEFAULT_SETTINGS)
    }
  })

  it('戻したあとの設定は、正規化しても変わらない(範囲・不変条件を満たす)', () => {
    for (const section of SECTIONS) {
      const result = resetSettingsSection(customized, section)
      // phrasesVersion が古い保存値は読み込み時に昇格されるので、フレーズ以外のまとまりでは対象外にする
      const { phrases: _p, phrasesVersion: _v, ...rest } = normalizeSettings(result)
      const { phrases: _p2, phrasesVersion: _v2, ...expected } = result
      expect(rest, section).toEqual(expected)
    }
  })

  it('モールスだけ戻しても、語の区切りは文字の確定より 0.5 秒以上長い', () => {
    const result = resetSettingsSection(customized, 'input')
    expect(result.morseWordGapMs).toBeGreaterThanOrEqual(result.morseLetterGapMs + 500)
  })
})
