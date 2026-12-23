// Issue #210: 「データ」タブ。ファイルの保存・選択、取り込みの確認、失敗の理由別の文、成功後の読み直し。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@solidjs/testing-library'
import { createSignal } from 'solid-js'
import { DataSection, RELOAD_DELAY_MS } from '../DataSection'
import { serializeMasumel, type MasumelDoc } from 'masumel'
import { standardTree } from '../lib/panelTree'
import { withEditablePhrases } from '../lib/__tests__/panelKit'
import {
  BACKUP_MAX_BYTES,
  DEFAULT_SETTINGS,
  exportSettingsJson,
  loadSettings,
  saveSettings,
  type Settings,
} from '../lib/settings'

const NOW = { ...DEFAULT_SETTINGS, intervalMs: 3000, debounceMs: 1200 }

function setup(options: { applyOk?: boolean } = {}) {
  const reload = vi.fn()
  const applied: Settings[] = []
  const utils = render(() => {
    const [settings] = createSignal<Settings>(NOW)
    return (
      <DataSection
        settings={settings()}
        applySettings={(next) => {
          if (options.applyOk === false) return false
          applied.push(next)
          saveSettings(next)
          return true
        }}
        reload={reload}
      />
    )
  })
  const input = utils.container.querySelector('input[type="file"]') as HTMLInputElement
  const button = (text: string) =>
    [...utils.container.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) as
      | HTMLButtonElement
      | undefined
  const status = () => utils.container.querySelector('#data-status') as HTMLElement
  const choose = async (content: string | Blob, name = 'libra-2026-12-03.json') => {
    const blob = typeof content === 'string' ? new Blob([content]) : content
    const file = new File([blob], name, { type: 'application/json' })
    // jsdom の File は text() を持たないことがあるので補う
    if (typeof file.text !== 'function') {
      Object.defineProperty(file, 'text', {
        value: () =>
          new Promise<string>((resolve) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result))
            reader.readAsText(blob)
          }),
      })
    }
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    fireEvent.change(input)
    await waitFor(() => expect(status().textContent).not.toBe(''))
  }
  return { ...utils, input, button, status, choose, reload, applied }
}

const json = (extra: Record<string, unknown>) =>
  JSON.stringify({ app: 'libra', version: 1, ...extra })

beforeEach(() => {
  window.localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('DataSection: 画面', () => {
  it('貼り付け欄が無く、含まれる・含まれないもの、手順、プライバシーの注意が出る', () => {
    const { container } = setup()
    expect(container.querySelector('textarea')).toBeNull()
    // 言葉(パネル定義)は設定のファイルに入らない。別のファイル(Issue #239 段 2)
    expect(container.querySelector('.data-included')?.textContent).not.toContain('定型文')
    expect(container.querySelector('.data-excluded')?.textContent).toContain('パネル（言葉と画面）')
    expect(container.querySelector('.data-included')?.textContent).toContain('スキャンの速さ')
    expect(container.querySelector('.data-included')?.textContent).toContain('モールス')
    expect(container.querySelector('.data-excluded')?.textContent).toContain('好きな画像')
    expect(container.querySelector('.data-excluded')?.textContent).toContain('緊急の状態')
    expect(container.querySelectorAll('ol.data-steps-export li').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('ol.data-steps-import li').length).toBeGreaterThan(0)
    expect(container.querySelector('.data-privacy')?.textContent).toContain('他の人に見せない')
    expect(container.querySelector('.data-privacy')?.textContent).toContain('安全な場所')
    // 設定のファイルには言葉が入らない(言葉はパネルのファイル)
    expect(container.querySelector('.data-privacy')?.textContent).toContain(
      '設定のファイルには、この端末の設定が入ります。パネルのファイルには、画面に並ぶ言葉が入ります。',
    )
  })
})

describe('DataSection: 書き出し', () => {
  it('libra の設定だけをファイルにして保存する(画像・緊急の状態は入らない)', async () => {
    window.localStorage.setItem('libra:photo', 'data:image/png;base64,PHOTOPHOTO')
    window.localStorage.setItem('libra:emergency', '{"active":true}')
    let blob: Blob | undefined
    URL.createObjectURL = vi.fn((b: Blob) => {
      blob = b
      return 'blob:x'
    })
    URL.revokeObjectURL = vi.fn()
    let downloadName = ''
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadName = this.download
    })
    const { button, status } = setup()
    fireEvent.click(button('ファイルに保存') as HTMLButtonElement)
    expect(downloadName).toMatch(/^libra-\d{4}-\d{2}-\d{2}\.json$/)
    expect(status().textContent).toContain(downloadName)
    expect(status().textContent).toContain('保存を始めました')
    expect(status().textContent).toContain('ダウンロードの一覧で確認')
    expect(status().textContent).not.toContain('保存しました')
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.readAsText(blob as Blob)
    })
    expect(text).toBe(exportSettingsJson(NOW))
    expect(text).not.toContain('PHOTOPHOTO')
    expect(text).not.toContain('active')
  })
})

describe('DataSection: 取り込み', () => {
  it('確認で「はい」を押すと、ファイルにある項目だけ書き換わり、ない項目は今のまま。1.5 秒後に読み直す', async () => {
    const { choose, button, status, applied, reload, container } = setup()
    await choose(json({ headHoldMultiplier: 4 }))
    // 確認の間は、まだ書き換わらない
    expect(applied.length).toBe(0)
    expect(status().textContent).toContain('よろしいですか')
    expect(document.activeElement).toBe(button('いいえ'))
    vi.useFakeTimers()
    fireEvent.click(button('はい、取り込む') as HTMLButtonElement)
    expect(applied.length).toBe(1)
    expect(applied[0].headHoldMultiplier).toBe(4)
    expect(applied[0].intervalMs).toBe(3000) // ファイルにない項目は今のまま
    expect(applied[0].debounceMs).toBe(1200)
    expect(loadSettings().intervalMs).toBe(3000)
    expect(status().textContent).toContain('読み込み直します')
    expect(document.activeElement).toBe(status())
    // 読み直し待ちの間は 2 つのボタンを使えない
    expect((button('ファイルに保存') as HTMLButtonElement).disabled).toBe(true)
    expect((button('ファイルを選んで取り込み') as HTMLButtonElement).disabled).toBe(true)
    expect(container.querySelector('.data-confirm')).toBeNull()
    expect(reload).not.toHaveBeenCalled()
    vi.advanceTimersByTime(RELOAD_DELAY_MS - 1)
    expect(reload).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('「いいえ」なら何も変えず、読み直さない', async () => {
    const { choose, button, status, applied, reload } = setup()
    await choose(json({ headHoldMultiplier: 4 }))
    fireEvent.click(button('いいえ') as HTMLButtonElement)
    expect(applied.length).toBe(0)
    expect(status().textContent).toContain('やめました')
    expect(reload).not.toHaveBeenCalled()
    expect((button('ファイルに保存') as HTMLButtonElement).disabled).toBe(false)
  })

  it('保存できなければ、今の設定は変わらず、読み直さない', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const { choose, button, status, reload } = setup({ applyOk: false })
    await choose(json({ headHoldMultiplier: 4 }))
    fireEvent.click(button('はい、取り込む') as HTMLButtonElement)
    expect(status().textContent).toContain('保存できませんでした')
    vi.advanceTimersByTime(RELOAD_DELAY_MS * 2)
    expect(reload).not.toHaveBeenCalled()
  })

  it('成功直後に画面(タブ)を離れても、読み直しは行われ、予約は 1 回だけ', async () => {
    const { choose, button, reload, unmount } = setup()
    await choose(json({ headHoldMultiplier: 4 }))
    vi.useFakeTimers()
    fireEvent.click(button('はい、取り込む') as HTMLButtonElement)
    unmount() // 別のタブへ移った(画面が消えた)
    vi.advanceTimersByTime(RELOAD_DELAY_MS)
    expect(reload).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(RELOAD_DELAY_MS * 3)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('成功の後にもう一度ファイルを選んで成功しても(2 度目の成功経路)、読み直しの予約は 1 回だけ', async () => {
    // 読み直し待ちの間も 2 つのボタンは使えないが、隠しのファイル入力は残るので、2 度目の成功には届きうる
    const { choose, button, reload, applied, status } = setup()
    await choose(json({ headHoldMultiplier: 4 }))
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    fireEvent.click(button('はい、取り込む') as HTMLButtonElement)
    vi.advanceTimersByTime(RELOAD_DELAY_MS - 100)
    await choose(json({ headHoldMultiplier: 3 }), 'second.json')
    await waitFor(() => expect(status().textContent).toContain('second.json'))
    fireEvent.click(button('はい、取り込む') as HTMLButtonElement)
    expect(applied.length).toBe(2)
    vi.advanceTimersByTime(RELOAD_DELAY_MS * 3)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('保存できないときも、失敗の文へフォーカスを移す', async () => {
    const { choose, button, status } = setup({ applyOk: false })
    await choose(json({ headHoldMultiplier: 4 }))
    fireEvent.click(button('はい、取り込む') as HTMLButtonElement)
    await Promise.resolve()
    expect(document.activeElement).toBe(status())
  })

  it('連続で 2 つのファイルを選ぶと、最後に選んだものだけが有効(読み込みの完了順に左右されない)', async () => {
    const { input, button, status } = setup()
    const slow = (content: string, name: string, delayChain: number) => {
      const file = new File([content], name, { type: 'application/json' })
      Object.defineProperty(file, 'text', {
        value: async () => {
          for (let i = 0; i < delayChain; i++) await Promise.resolve()
          return content
        },
      })
      return file
    }
    const pick = (file: File) => {
      Object.defineProperty(input, 'files', { value: [file], configurable: true })
      fireEvent.change(input)
    }
    // 先に選んだ A は遅く、後に選んだ B は速く終わる(A が後勝ちで入れ替わらないこと)
    pick(slow(json({ headHoldMultiplier: 2 }), 'a.json', 20))
    pick(slow(json({ headHoldMultiplier: 4 }), 'b.json', 1))
    await waitFor(() => expect(status().textContent).toContain('b.json'))
    for (let i = 0; i < 40; i++) await Promise.resolve()
    expect(status().textContent).toContain('b.json')
    expect(status().textContent).not.toContain('a.json')
    expect(button('はい、取り込む')).toBeDefined()
  })

  const failures: [string, string | Blob, string][] = [
    ['空のファイル', '', '空です'],
    ['JSONでない', '{not json', '読めませんでした'],
    [
      '別アプリ形式',
      JSON.stringify({ app: 'esuna', version: 1, data: {} }),
      'このアプリで保存したファイルではありません',
    ],
    ['版違い', json({ version: 2 }).replace('"version":1', '"version":2'), '対応していません'],
    ['範囲外の値', json({ intervalMs: 99999 }), '正しくありません'],
    ['型違いの値', json({ theme: 5 }), '正しくありません'],
  ]
  it.each(failures)(
    '失敗(%s)は理由別の文を出し、確認を出さず何も変えない',
    async (_name, content, message) => {
      const { choose, status, container, applied } = setup()
      await choose(content)
      expect(status().textContent).toContain(message)
      expect(status().classList.contains('warn')).toBe(true)
      // 失敗の文へフォーカスを移す(固定フッターの下に隠れない位置へ寄せる)
      await Promise.resolve()
      expect(document.activeElement).toBe(status())
      expect(container.querySelector('.data-confirm')).toBeNull()
      expect(applied.length).toBe(0)
    },
  )

  it('大きすぎるファイルは読まずに断る', async () => {
    const { choose, status, applied } = setup()
    await choose(new Blob([new Uint8Array(BACKUP_MAX_BYTES + 1)]))
    expect(status().textContent).toContain('大きすぎます')
    expect(applied.length).toBe(0)
  })
})

// ---- パネル(言葉と画面。Issue #239 段 2) ----

function setupPanels(
  options: {
    applyOk?: boolean
    rejected?: ('ja' | 'en')[]
    treeFor?: (loc: 'ja' | 'en') => MasumelDoc
  } = {},
) {
  const reload = vi.fn()
  const applied: { loc: string; doc: MasumelDoc }[] = []
  const utils = render(() => (
    <DataSection
      settings={NOW}
      applySettings={() => true}
      panelTree={standardTree('ja')}
      panelLocale="ja"
      panelTreeFor={options.treeFor}
      applyPanels={(loc, doc) => {
        if (options.applyOk === false) return false
        applied.push({ loc, doc })
        return true
      }}
      rejectedPanels={options.rejected}
      reload={reload}
    />
  ))
  const input = utils.container.querySelector('.panels-file-input') as HTMLInputElement
  const button = (text: string) =>
    [...utils.container.querySelectorAll('.panels-data button')].find((b) =>
      b.textContent?.includes(text),
    ) as HTMLButtonElement | undefined
  const status = () => utils.container.querySelector('#panels-status') as HTMLElement
  const issues = () =>
    [...utils.container.querySelectorAll('.panels-issues li')].map((li) => li.textContent ?? '')
  const summary = () =>
    [...utils.container.querySelectorAll('.panels-summary li')].map((li) => li.textContent ?? '')
  const choose = async (content: string, name = 'libra-panels-ja-2026-12-23.yaml') => {
    const blob = new Blob([content])
    const file = new File([blob], name, { type: 'application/yaml' })
    if (typeof file.text !== 'function') {
      Object.defineProperty(file, 'text', {
        value: () =>
          new Promise<string>((resolve) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result))
            reader.readAsText(blob)
          }),
      })
    }
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    fireEvent.change(input)
    await waitFor(() => expect(status().textContent).not.toBe(''))
  }
  return { ...utils, input, button, status, issues, summary, choose, reload, applied }
}

describe('DataSection: パネル', () => {
  it('設定とは別の欄に、パネルの保存・取り込みのボタンと、2 つのファイルの手順が出る', () => {
    const { container, button } = setupPanels()
    expect(container.querySelector('.panels-data')).not.toBeNull()
    expect(button('パネルのファイルを保存')).toBeDefined()
    expect(button('パネルのファイルを選ぶ')).toBeDefined()
    expect(container.querySelector('.data-steps-move')?.textContent).toContain('2 つとも保存')
  })

  it('今の言語のパネル定義を、YAML のファイルとして保存する', async () => {
    let blob: Blob | undefined
    URL.createObjectURL = vi.fn((b: Blob) => {
      blob = b
      return 'blob:x'
    })
    URL.revokeObjectURL = vi.fn()
    let downloadName = ''
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadName = this.download
    })
    const { button, status } = setupPanels()
    fireEvent.click(button('パネルのファイルを保存') as HTMLButtonElement)
    expect(downloadName).toMatch(/^libra-panels-ja-\d{4}-\d{2}-\d{2}\.yaml$/)
    expect(status().textContent).toContain(downloadName)
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.readAsText(blob as Blob)
    })
    expect(text).toBe(serializeMasumel(standardTree('ja')))
  })

  it('正しいファイルは確認を出し、「はい」でその言語の分として保存して 1.5 秒後に読み直す', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const doc = withEditablePhrases(standardTree('ja'), 'requestsMore2', [
      { type: 'phrase', id: 'water', label: '水', text: '水がほしいです。' },
    ])
    const { choose, button, status, applied, reload, container } = setupPanels()
    await choose(serializeMasumel(doc))
    expect(container.querySelector('.panels-confirm')).not.toBeNull()
    expect(status().textContent).toContain('日本語のパネル')
    expect(applied).toEqual([])
    fireEvent.click(button('はい、取り込む') as HTMLButtonElement)
    expect(applied).toEqual([{ loc: 'ja', doc }])
    expect(status().textContent).toContain('取り込みました')
    vi.advanceTimersByTime(RELOAD_DELAY_MS)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('検査でエラーのあるファイルは、確認を出さず、どこがなぜ駄目かを並べ、今のパネルを変えない', async () => {
    const broken = serializeMasumel(standardTree('ja'))
      .replace('to: requestsMore,', 'to: nowhere,')
      .replace('type: phrase, id: quiet,', 'type: phrse, id: quiet,')
    const { choose, status, issues, applied, container } = setupPanels()
    await choose(broken)
    expect(container.querySelector('.panels-confirm')).toBeNull()
    expect(status().textContent).toContain('このファイルは取り込めません')
    expect(issues()).toEqual(
      expect.arrayContaining([
        '画面『要望』（requests）の 6 番目のパネル: 行き先の画面 nowhere が、このファイルにありません。',
        expect.stringContaining('パネルの種類 phrse は、ありません。'),
      ]),
    )
    expect(applied).toEqual([])
  })

  it('YAML として読めないファイルは、行番号を出して断る。空・別のアプリのファイルも断る', async () => {
    const { choose, status, applied } = setupPanels()
    await choose('format: masumel/1\nscreens:\n  - id: home\n   title: x\n')
    expect(status().textContent).toMatch(/YAML として読めませんでした。\d+ 行目/)
    await choose('   ')
    await waitFor(() => expect(status().textContent).toContain('空です'))
    await choose(
      serializeMasumel({ ...standardTree('ja'), app: 'esuna', base: 'esuna-standard/1' }),
    )
    await waitFor(() => expect(status().textContent).toContain('取り込めません'))
    expect(applied).toEqual([])
  })

  it('警告だけのファイルは、確認の前に警告を並べ、「いいえ」なら何も変えない', async () => {
    const text = serializeMasumel(standardTree('ja')).replace('icon: toilet', 'icon: toilet-big')
    const { choose, issues, button, applied, status } = setupPanels()
    await choose(text)
    expect(issues()).toEqual([
      '画面『要望』（requests）の 3 番目のパネル: 絵の名前 toilet-big を、このアプリは知りません。絵を付けずに出します。',
    ])
    fireEvent.click(button('いいえ、やめる') as HTMLButtonElement)
    expect(applied).toEqual([])
    expect(status().textContent).toContain('今のパネルは変わっていません')
  })

  it('英語のパネルのファイルは、英語の分として取り込む', async () => {
    const { choose, button, applied, status } = setupPanels()
    await choose(serializeMasumel(standardTree('en')))
    // 言語の名前は画面の言語で言う(日本語の画面では「英語」)
    expect(status().textContent).toContain('英語のパネル')
    expect(status().textContent).not.toContain('English')
    fireEvent.click(button('はい、取り込む') as HTMLButtonElement)
    expect(applied.map((a) => a.loc)).toEqual(['en'])
  })

  it('保存したパネルが検査を通らず標準のパネルを出している間は、そのことを出し続ける', () => {
    expect(setupPanels().container.querySelector('.panels-rejected')).toBeNull()
    cleanup()
    const { container } = setupPanels({ rejected: ['en'] })
    expect(container.querySelector('.panels-rejected')?.textContent).toContain(
      '保存した英語のパネルに誤りがあるので、標準のパネルを出しています',
    )
  })

  it('YAML を読む部品を読み込めない(古い塊が無い)ときも、黙らずに理由を出す', async () => {
    const panelFile = await import('../lib/panelFile')
    vi.spyOn(panelFile, 'parsePanelsYaml').mockRejectedValue(new Error('chunk load failed'))
    const { choose, status, container } = setupPanels()
    await choose(serializeMasumel(standardTree('ja')))
    expect(status().textContent).toContain(
      'ファイルを読めませんでした。アプリを読み込み直してから、もう一度選んでください。',
    )
    expect(container.querySelector('.panels-confirm')).toBeNull()
  })

  it('渡されたファイルを取り込む手順と、公開ページの URL を書く', () => {
    const { container } = setupPanels()
    const shared = container.querySelector('.panels-shared')?.textContent ?? ''
    expect(shared).toContain('家族やほかの利用者から渡されたパネルのファイル')
    expect(shared).toContain('設定（スキャンの速さ・声など）は変わりません')
    expect(shared).toContain('https://kako-jun.github.io/masumel/')
    // 介助者が開けるよう、URL はリンクにする(文の中に URL の文字も残す)
    const link = container.querySelector('.panels-shared a') as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('https://kako-jun.github.io/masumel/')
    expect(link.textContent).toBe('https://kako-jun.github.io/masumel/')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(link.parentElement?.textContent).toBe(
      'パネルのファイルの形（masumel/1）の説明は、公開ページ https://kako-jun.github.io/masumel/ にあります。',
    )
  })

  it('確認のボタンの組は、あらましと、出ているときだけ警告を説明として結びつける', async () => {
    const plain = setupPanels()
    await plain.choose(serializeMasumel(standardTree('ja')))
    const group = plain.container.querySelector('.panels-confirm') as HTMLElement
    expect(group.getAttribute('aria-describedby')).toBe('panels-summary')
    expect(plain.container.querySelector('#panels-summary')).not.toBeNull()
    expect(plain.container.querySelector('#panels-issues')).toBeNull()
    cleanup()

    const warned = setupPanels()
    await warned.choose(serializeMasumel({ ...standardTree('ja'), base: 'libra-standard/9' }))
    const warnedGroup = warned.container.querySelector('.panels-confirm') as HTMLElement
    expect(warnedGroup.getAttribute('aria-describedby')).toBe('panels-summary panels-issues')
    for (const id of warnedGroup.getAttribute('aria-describedby')!.split(' '))
      expect(warned.container.querySelector(`#${id}`)).not.toBeNull()
  })

  it('確認に、ファイルの名前・作った人・画面とパネルの数・元の標準のパネル・変わる画面を出す(仕様 11.2)', async () => {
    const doc: MasumelDoc = {
      ...withEditablePhrases(standardTree('ja'), 'requestsMore2', [
        { type: 'phrase', id: 'water', label: '水', text: '水がほしいです。' },
      ]),
      meta: { title: '病室用', author: '家族' },
    }
    const { choose, summary, container } = setupPanels()
    await choose(serializeMasumel(doc))
    expect(container.querySelector('.panels-confirm')).not.toBeNull()
    const lines = summary()
    expect(lines[0]).toBe('ファイルの名前: 病室用')
    expect(lines[1]).toBe('作った人: 家族')
    expect(lines[2]).toMatch(/^画面が \d+ 個、パネルが \d+ 個あります。$/)
    expect(lines).toContain(
      '今のアプリの標準のパネル（libra-standard/4）をもとに作られたファイルです。',
    )
    expect(lines).toContain('中身が変わる画面（1 個）: 「その他」')
  })

  it('今と同じパネルのファイルは、同じだと言う', async () => {
    const { choose, summary } = setupPanels()
    await choose(serializeMasumel(standardTree('ja')))
    expect(summary()).toContain('今の日本語のパネルと、画面もパネルも同じです。')
  })

  it('前の版の標準のパネルから作ったファイルは、取り込んだあと「標準に増えたパネル」で足せると言い、base は変えずに保存する', async () => {
    const doc = { ...standardTree('ja'), base: 'libra-standard/2' }
    const { choose, summary, issues, button, applied } = setupPanels()
    await choose(serializeMasumel(doc))
    expect(summary()).toContain(
      '前の版の標準のパネル（libra-standard/2）をもとに作られたファイルです。取り込んだあと、「パネル」タブの「標準に増えたパネル」で、標準に新しく増えたパネルを選んで足せます。',
    )
    expect(issues()).toEqual([])
    fireEvent.click(button('はい、取り込む') as HTMLButtonElement)
    expect(applied.map((a) => a.doc.base)).toEqual(['libra-standard/2'])
  })

  it('新しい版のアプリで作ったファイルは、そのことを警告して、確認を出す', async () => {
    const doc = { ...standardTree('ja'), base: 'libra-standard/9' }
    const { choose, summary, issues, container } = setupPanels()
    await choose(serializeMasumel(doc))
    expect(issues()).toEqual([
      'このファイルは、新しい版のアプリの標準のパネル libra-standard/9 をもとに作られています。このアプリが知っているのは libra-standard/4 までなので、標準に増えたパネルを示せません。アプリを新しくしてから取り込むと、正しく比べられます。',
    ])
    expect(summary().join('')).not.toContain('libra-standard/9')
    expect(container.querySelector('.panels-confirm')).not.toBeNull()
  })

  it('別のアプリ(esuna)のファイルは、どちらのアプリのファイルかを言って断る', async () => {
    const { choose, issues, applied, container } = setupPanels()
    await choose(
      serializeMasumel({ ...standardTree('ja'), app: 'esuna', base: 'esuna-standard/3' }),
    )
    expect(issues()).toEqual([
      'このファイルは esuna のパネル定義です。libra のパネル定義を選んでください。',
    ])
    expect(container.querySelector('.panels-confirm')).toBeNull()
    expect(container.querySelector('.panels-summary')).toBeNull()
    expect(applied).toEqual([])
  })

  it('ほかの言語のファイルは、その言語の今のパネルと比べる', async () => {
    const asked: string[] = []
    const { choose, summary } = setupPanels({
      treeFor: (loc) => {
        asked.push(loc)
        return standardTree(loc)
      },
    })
    await choose(serializeMasumel(standardTree('en')))
    expect(asked).toEqual(['en'])
    expect(summary()).toContain('今の英語のパネルと、画面もパネルも同じです。')
  })

  it('保存できなければ、今のパネルは変わらず、読み直さない', async () => {
    const { choose, button, status, reload } = setupPanels({ applyOk: false })
    await choose(serializeMasumel(standardTree('ja')))
    fireEvent.click(button('はい、取り込む') as HTMLButtonElement)
    expect(status().textContent).toContain('保存できませんでした')
    expect(reload).not.toHaveBeenCalled()
  })
})
