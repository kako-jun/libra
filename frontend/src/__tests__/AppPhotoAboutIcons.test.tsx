// 画面に組み込んだ部分の結合テスト(lib の単体は photo.test.ts / appInfo.test.ts / settings.test.ts)。
//   Issue #122 好きな画像   | 表示・未設定・壊れた保存値 / 選ぶ(成功・読めない・保存できない) / 消す / 表示タブの初期値に戻す / 触れても何も伝えない / 書き出しに入らない
//   Issue #118 このアプリ   | リンク(別画面・noopener) / 利用回数(失敗=取得できません・成功=桁区切り) / 取得は起動時 1 回だけ・本番以外は get / バージョン(日付だけ #146) / 使い方の本文は無い(#149)
//   Issue #112 開いた直後   | 開いたタップの click が「閉じる」に届いても閉じない。別のポインター・次のタップ・キーボードの click は閉じる
//   Issue #113 / #115 アイコン | パンくず先頭「ホーム」の家アイコン / ホームの項目（「その他」を除く）・戻るのアイコン / フレーズ項目には無い / 読み上げ名・文字は変えない
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, waitFor } from '@solidjs/testing-library'
import App from '../App'
import * as photoModule from '../lib/photo'
import { PHOTO_STORAGE_KEY } from '../lib/photo'
import { AUTHOR_SITE_URL, FEEDBACK_BBS_URL, FONT_LICENSE_URL, USER_GUIDE_URL } from '../lib/appInfo'
import { exportSettingsJson, loadSettings } from '../lib/settings'
import {
  buttonByText,
  closeCaregiverMenu,
  menuOpen,
  openCaregiverMenu,
  pointerClick,
  selectCaregiverTab,
  setupApp,
  shownMessage,
  spoken,
  tap,
  teardownApp,
  tile,
  tileLabels,
  vibrations,
} from './appTestKit'

const PHOTO = 'data:image/webp;base64,UklGRg=='
const guidePhoto = (c: HTMLElement) => c.querySelector<HTMLImageElement>('.guide-photo')
const photoStatus = (c: HTMLElement) =>
  c.querySelector('.caregiver-tabpanel .caregiver-status[role="status"]')?.textContent ?? ''

/** 表示タブのファイル選択に、ファイルを 1 つ選んだことにする */
async function chooseFile(c: HTMLElement) {
  const input = c.querySelector('.caregiver-tabpanel input.photo-input') as HTMLInputElement
  const file = new File(['x'], 'cat.png', { type: 'image/png' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  fireEvent.change(input)
  // fileToPhotoDataUrl は非同期(偽の時計でもマイクロタスクは進む)
  await Promise.resolve()
  await Promise.resolve()
}

describe('Issue #122: 好きな画像(本人画面・介助者メニュー「表示」タブ)', () => {
  beforeEach(setupApp)
  afterEach(teardownApp)

  it('未設定なら本人画面に画像を出さない', () => {
    const { container } = render(() => <App />)
    expect(guidePhoto(container)).toBeNull()
  })

  it('保存済みの画像は、起動時から「介助者用」ボタンと同じ案内欄に出る(代替テキスト付き)', () => {
    window.localStorage.setItem(PHOTO_STORAGE_KEY, PHOTO)
    const { container } = render(() => <App />)
    const img = guidePhoto(container)
    expect(img?.getAttribute('src')).toBe(PHOTO)
    expect(img?.getAttribute('alt')).toBe('')
    expect(img?.closest('.screen-guide')).toBe(container.querySelector('.screen-guide'))
    // ボタンより前(左)に置く
    const button = container.querySelector('.caregiver-button') as HTMLElement
    expect(
      (img as HTMLElement).compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('保存値が画像でない(壊れている)なら出さない', () => {
    window.localStorage.setItem(PHOTO_STORAGE_KEY, 'javascript:alert(1)')
    const { container } = render(() => <App />)
    expect(guidePhoto(container)).toBeNull()
  })

  it('画像はタイルではない: スキャン対象に入らず、触れても何も伝えない', () => {
    window.localStorage.setItem(PHOTO_STORAGE_KEY, PHOTO)
    const { container } = render(() => <App />)
    expect(tileLabels(container)).not.toContain('好きな画像')
    const img = guidePhoto(container) as HTMLElement
    vi.advanceTimersByTime(600)
    fireEvent.pointerDown(img, { pointerId: 3, pointerType: 'touch' })
    fireEvent.pointerUp(img, { pointerId: 3, pointerType: 'touch' })
    pointerClick(img, 3)
    expect(shownMessage(container)).toBeNull()
    expect(menuOpen(container)).toBe(false)
  })

  it('「画像を選ぶ」で選ぶと保存され、本人画面に出る。ボタンは「画像を変える」「画像を消す」になる', async () => {
    vi.spyOn(photoModule, 'fileToPhotoDataUrl').mockResolvedValue(PHOTO)
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    const panel = selectCaregiverTab(container, '表示')
    buttonByText(panel, '画像を選ぶ')
    await chooseFile(container)
    await waitFor(() => expect(window.localStorage.getItem(PHOTO_STORAGE_KEY)).toBe(PHOTO))
    expect(photoStatus(container)).toBe('画像を設定しました。')
    expect(container.querySelector('.photo-preview')?.getAttribute('src')).toBe(PHOTO)
    buttonByText(panel, '画像を変える')
    buttonByText(panel, '画像を消す')
    closeCaregiverMenu(container)
    expect(guidePhoto(container)?.getAttribute('src')).toBe(PHOTO)
  })

  it('読み込めない画像は、案内を出して何も変えない(前の画像は残る)', async () => {
    window.localStorage.setItem(PHOTO_STORAGE_KEY, PHOTO)
    vi.spyOn(photoModule, 'fileToPhotoDataUrl').mockRejectedValue(new Error('broken'))
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    selectCaregiverTab(container, '表示')
    await chooseFile(container)
    await waitFor(() =>
      expect(photoStatus(container)).toBe(
        'この画像は読み込めませんでした。別の画像を選んでください。',
      ),
    )
    expect(window.localStorage.getItem(PHOTO_STORAGE_KEY)).toBe(PHOTO)
    closeCaregiverMenu(container)
    expect(guidePhoto(container)?.getAttribute('src')).toBe(PHOTO)
  })

  it('保存できない(上限超え・容量不足)ときは、案内を出して表示を変えない', async () => {
    const tooLarge = `data:image/png;base64,${'A'.repeat(photoModule.PHOTO_MAX_CHARS)}`
    vi.spyOn(photoModule, 'fileToPhotoDataUrl').mockResolvedValue(tooLarge)
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    selectCaregiverTab(container, '表示')
    await chooseFile(container)
    await waitFor(() =>
      expect(photoStatus(container)).toBe(
        '保存できませんでした。もっと小さい画像を選んでください。',
      ),
    )
    expect(window.localStorage.getItem(PHOTO_STORAGE_KEY)).toBeNull()
    closeCaregiverMenu(container)
    expect(guidePhoto(container)).toBeNull()
  })

  it('「画像を消す」で端末からも消え、本人画面からも消える', () => {
    window.localStorage.setItem(PHOTO_STORAGE_KEY, PHOTO)
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    const panel = selectCaregiverTab(container, '表示')
    fireEvent.click(buttonByText(panel, '画像を消す'))
    expect(window.localStorage.getItem(PHOTO_STORAGE_KEY)).toBeNull()
    expect(photoStatus(container)).toBe('画像を消しました。')
    buttonByText(panel, '画像を選ぶ')
    closeCaregiverMenu(container)
    expect(guidePhoto(container)).toBeNull()
  })

  it('「表示」タブの初期値に戻すで画像も消える。ほかのタブの初期値に戻すでは消えない', () => {
    window.localStorage.setItem(PHOTO_STORAGE_KEY, PHOTO)
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    for (const tab of ['選び方', 'モールス', '音と振動', 'フレーズ']) {
      selectCaregiverTab(container, tab)
      const reset = container.querySelector('.caregiver-reset-button') as HTMLElement
      fireEvent.click(reset)
      fireEvent.click(reset)
      expect(window.localStorage.getItem(PHOTO_STORAGE_KEY), tab).toBe(PHOTO)
    }
    selectCaregiverTab(container, '表示')
    const reset = container.querySelector('.caregiver-reset-button') as HTMLElement
    fireEvent.click(reset)
    expect(window.localStorage.getItem(PHOTO_STORAGE_KEY)).toBe(PHOTO) // 1 回目は確認だけ
    fireEvent.click(reset)
    expect(window.localStorage.getItem(PHOTO_STORAGE_KEY)).toBeNull()
    closeCaregiverMenu(container)
    expect(guidePhoto(container)).toBeNull()
  })

  it('画像は設定の書き出しに含まれない', () => {
    window.localStorage.setItem(PHOTO_STORAGE_KEY, PHOTO)
    window.localStorage.setItem('libra', JSON.stringify({ intervalMs: 3000 }))
    const json = exportSettingsJson(loadSettings())
    expect(json).not.toContain('data:image')
    expect(json).not.toContain('photo')
  })
})

describe('Issue #118: 「このアプリ」タブ', () => {
  beforeEach(setupApp)
  afterEach(teardownApp)

  const openAbout = (c: HTMLElement) => {
    openCaregiverMenu(c)
    return selectCaregiverTab(c, 'このアプリ')
  }

  it('タブ列の最後に「このアプリ」がある', () => {
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    const tabs = Array.from(container.querySelectorAll('[role="tab"]')).map((t) => t.textContent)
    expect(tabs.at(-1)).toBe('このアプリ')
  })

  it('「クレジット」タブは「このアプリ」の直前にあり、フォントのライセンスのリンクだけを見出し+説明文で出す(Issue #191)', () => {
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    const tabs = Array.from(container.querySelectorAll('[role="tab"]')).map((t) => t.textContent)
    expect(tabs.at(-2)).toBe('クレジット')
    const panel = selectCaregiverTab(container, 'クレジット')
    const link = panel.querySelector('dt a') as HTMLAnchorElement
    expect(link.textContent?.trim()).toBe('フォントのライセンス')
    expect(link.getAttribute('href')).toBe(FONT_LICENSE_URL)
    expect(link.getAttribute('target')).toBe('_blank')
    expect(panel.querySelector('dd')?.textContent).toBe(
      '画面に使っているフォントのライセンスを開きます。',
    )
  })

  it('利用回数・バージョンは「見出し、値」だけで説明文を持たない(Issue #201)', () => {
    const { container } = render(() => <App />)
    const panel = openAbout(container)
    const rows = Array.from(panel.querySelectorAll('.app-info > div')).slice(-2)
    expect(rows.map((r) => r.querySelector('dt')?.textContent)).toEqual(['利用回数', 'バージョン'])
    expect(rows.map((r) => r.querySelectorAll('dd').length)).toEqual([1, 1])
    expect(rows[0].classList.contains('app-facts-start')).toBe(true)
    expect(rows[0].querySelector('dd')?.classList.contains('app-usage-count')).toBe(true)
    expect(rows[1].querySelector('dd')?.classList.contains('app-version')).toBe(true)
  })

  it('3 つのリンクは仕様の行き先で、別の画面で開き、開いた先へ参照元を渡さない', () => {
    const { container } = render(() => <App />)
    const panel = openAbout(container)
    const links = Object.fromEntries(
      Array.from(panel.querySelectorAll('a')).map((a) => [a.textContent?.trim(), a]),
    )
    expect(Object.keys(links)).toEqual(['利用ガイド', 'ご意見・ご感想の掲示板', '作者サイト'])
    expect(links['利用ガイド']?.getAttribute('href')).toBe(USER_GUIDE_URL)
    expect(links['ご意見・ご感想の掲示板']?.getAttribute('href')).toBe(FEEDBACK_BBS_URL)
    expect(links['作者サイト']?.getAttribute('href')).toBe(AUTHOR_SITE_URL)
    for (const a of Object.values(links)) {
      expect(a.getAttribute('target')).toBe('_blank')
      expect(a.getAttribute('rel')?.split(' ')).toEqual(
        expect.arrayContaining(['noopener', 'noreferrer']),
      )
    }
  })

  // Issue #149: 使い方の本文はアプリ内に置かず、利用ガイドへのリンクだけにする
  it('使い方の本文・見出し・リンク下の注意書きは無い', () => {
    const { container } = render(() => <App />)
    const panel = openAbout(container)
    expect(panel.querySelector('h3, ul, ol, p')).toBeNull()
    for (const word of ['スイッチ', 'もう一度', '緊急を解除', '見終わったら']) {
      expect(panel.textContent).not.toContain(word)
    }
  })

  // 画面から外した注意(開いている間はスイッチと消灯防止が効かない)は、利用ガイドに書く
  it('リンク先を開いている間の注意は、利用ガイドに書いてある', async () => {
    // @ts-expect-error node:fs の型定義は無い(実行時には存在する)
    const fs = (await import('node:fs')) as { readFileSync: (path: string, enc: string) => string }
    const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
    const guide = fs.readFileSync(`${cwd}/../docs/user-guide.md`, 'utf8')
    for (const words of [
      'リンク先を開いている間の注意',
      '本人のスイッチの操作も、画面が消えないようにする働きも効かない',
      '必ずアプリの画面に戻る',
    ]) {
      expect(guide).toContain(words)
    }
  })

  it('通信できない(既定で fetch が失敗する)ときは「取得できません」を出し、伝達はふつうに動く', async () => {
    const { container } = render(() => <App />)
    await Promise.resolve()
    const panel = openAbout(container)
    expect(panel.querySelector('.app-usage-count')?.textContent).toBe('取得できませんでした')
    closeCaregiverMenu(container)
    tap(container, 'はい')
    expect(shownMessage(container)).toBe('はい。')
  })

  it('取得できたら桁区切りで回数を出す。取得は起動時の 1 回だけで、本番以外のホストでは get(数えない)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: { total: 12345 } }),
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch
    const { container } = render(() => <App />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(String(fetchMock.mock.calls[0][0])).toContain('action=get')
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('increment')
    let panel = openAbout(container)
    await waitFor(() =>
      expect(panel.querySelector('.app-usage-count')?.textContent).toBe('12,345 回'),
    )
    // メニューを開き直しても取りに行かない
    closeCaregiverMenu(container)
    panel = openAbout(container)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('バージョンは日付だけを出す(単体テストでは埋め込みが無いので dev)', () => {
    const { container } = render(() => <App />)
    const panel = openAbout(container)
    expect(panel.querySelector('.app-version')?.textContent).toBe('dev')
  })

  it('「このアプリ」タブには初期値に戻すが無い', () => {
    const { container } = render(() => <App />)
    const panel = openAbout(container)
    expect(panel.querySelector('.caregiver-reset')).toBeNull()
  })
})

describe('Issue #112: 「介助者用」をタップして開いた直後に、同じタップの click で閉じない', () => {
  beforeEach(setupApp)
  afterEach(teardownApp)

  const caregiverButton = (c: HTMLElement) => c.querySelector('.caregiver-button') as HTMLElement
  const closeButton = (c: HTMLElement) => c.querySelector('.caregiver-close') as HTMLElement

  /** タッチで「介助者用」を押して離す(click はまだ届いていない) */
  function touchOpen(c: HTMLElement, pointerId: number) {
    fireEvent.pointerDown(caregiverButton(c), { pointerId, pointerType: 'touch' })
    expect(menuOpen(c)).toBe(true)
    fireEvent.pointerUp(document.body, { pointerId, pointerType: 'touch' })
  }

  it('開いたタップの click が、同じ位置の「閉じる」へ届いても閉じない', () => {
    const { container } = render(() => <App />)
    touchOpen(container, 7)
    pointerClick(closeButton(container), 7)
    expect(menuOpen(container)).toBe(true)
  })

  it('pointerId の無い click(古い環境)も、開いたタップの click として 1 回だけ止める', () => {
    const { container } = render(() => <App />)
    touchOpen(container, 7)
    fireEvent.click(closeButton(container))
    expect(menuOpen(container)).toBe(true)
    fireEvent.click(closeButton(container)) // 2 回目の click は止めない
    expect(menuOpen(container)).toBe(false)
  })

  it('止めるのは 1 回だけ: 次のタップ(押下 → click)の「閉じる」では閉じる', () => {
    const { container } = render(() => <App />)
    touchOpen(container, 7)
    pointerClick(closeButton(container), 7)
    fireEvent.pointerDown(closeButton(container), { pointerId: 8, pointerType: 'touch' })
    fireEvent.pointerUp(closeButton(container), { pointerId: 8, pointerType: 'touch' })
    pointerClick(closeButton(container), 8)
    expect(menuOpen(container)).toBe(false)
  })

  it('別のポインターの click は止めない(開いたタップとは別の操作)', () => {
    const { container } = render(() => <App />)
    touchOpen(container, 7)
    pointerClick(closeButton(container), 9)
    expect(menuOpen(container)).toBe(false)
  })

  it('キーボード・支援技術の click(押下なし)で開いたときは、次の「閉じる」で閉じる', () => {
    const { container } = render(() => <App />)
    openCaregiverMenu(container)
    fireEvent.click(closeButton(container))
    expect(menuOpen(container)).toBe(false)
  })

  it('開いたタップの click が止められても、タブの操作はそのまま効く', () => {
    const { container } = render(() => <App />)
    touchOpen(container, 7)
    pointerClick(closeButton(container), 7)
    selectCaregiverTab(container, '選び方')
    expect(
      Array.from(container.querySelectorAll('[role="tab"]')).find(
        (t) => t.getAttribute('aria-selected') === 'true',
      )?.textContent,
    ).toBe('選び方')
  })
})

describe('Issue #113 / #115: パンくずの家アイコン・タイルのアイコン', () => {
  beforeEach(setupApp)
  afterEach(teardownApp)

  const homeCrumb = (c: HTMLElement) => c.querySelector('.screen-breadcrumb li') as HTMLElement

  it('ホームにいるとき、パンくず先頭「ホーム」に家アイコンが付き、読み上げの対象外。文字は「ホーム」のまま', () => {
    const { container } = render(() => <App />)
    const icon = homeCrumb(container).querySelector('svg.breadcrumb-home')
    expect(icon).not.toBeNull()
    expect(icon?.getAttribute('aria-hidden')).toBe('true')
    expect(homeCrumb(container).textContent).toBe('ホーム')
  })

  it('下位画面では、ホームへ戻るボタン(パンくず)に家アイコンが付く。現在地には付かない', () => {
    const { container } = render(() => <App />)
    tap(container, '返事')
    const items = container.querySelectorAll('.screen-breadcrumb li')
    expect(items[0].querySelector('button.breadcrumb-link svg.breadcrumb-home')).not.toBeNull()
    expect(items[0].textContent).toBe('ホーム')
    expect(items[1].querySelector('svg.breadcrumb-home')).toBeNull()
  })

  it('ホームの項目にアイコンが付く(「その他」とモールスは段階 6、モールスは #239 段 3 でも場所が変わった)。aria-label と文字は変わらない', () => {
    window.localStorage.setItem('libra', JSON.stringify({ morseEnabled: true }))
    const { container } = render(() => <App />)
    const check = () => {
      for (const label of tileLabels(container)) {
        const t = tile(container, label)
        // 段階 7: アイコンは SVG でなく picture.tile-icon > img(採用済みの絵だけが出る)
        const icon = t.querySelector('picture.tile-icon')
        // 返事(reply)・その他(more)は段階 7 でキーが付いたが絵が未採用なので、まだ出ない(§6.1)
        if (label === '返事' || label === 'その他') expect(icon, label).toBeNull()
        else expect(icon, label).not.toBeNull()
        if (icon) {
          expect(icon.getAttribute('aria-hidden'), label).toBe('true')
          const img = icon.querySelector('img')
          expect(img, label).not.toBeNull()
          expect(img?.getAttribute('alt'), label).toBe('')
          expect(img?.getAttribute('src'), label).toMatch(/^data:image\/png;base64,/)
        }
        expect(t.getAttribute('aria-label'), label).toBe(label)
      }
    }
    // モールスは段階 6 でホームから「その他」の中へ移った
    expect(tileLabels(container)).not.toContain('モールス')
    check()
    tap(container, 'はい')
    check()
    // 「その他」の中では、文字盤にアイコンが付く。
    // 気持ち(feelings)・あいさつ(greet)・聞きたい(question)は段階 7 でキーが付いたが
    // 絵が未採用、まわり・私の言葉はキー自体が無いので、どれも出ない
    tap(container, 'その他')
    const hasIcon = (label: string) => {
      const icon = tile(container, label).querySelector('picture.tile-icon')
      expect(icon, label).not.toBeNull()
      expect(icon?.getAttribute('aria-hidden'), label).toBe('true')
    }
    hasIcon('文字盤')
    for (const label of ['気持ち', 'あいさつ', 'まわり', '聞きたい', '私の言葉']) {
      expect(tile(container, label).querySelector('picture.tile-icon'), label).toBeNull()
    }
    // モールスは #239 段 3 で文字盤の中へ移った。そこでもアイコンが付く
    tap(container, '文字盤')
    expect(tileLabels(container)).toContain('モールス')
    hasIcon('モールス')
  })

  it('下位画面では「戻る」にアイコンが付き、介助者が編集できるフレーズ項目には付かない', () => {
    const { container } = render(() => <App />)
    tap(container, '要望')
    expect(tile(container, '戻る').querySelector('picture.tile-icon')).not.toBeNull()
    const phraseLabels = tileLabels(container).filter((l) => l !== '戻る' && l !== '緊急')
    expect(phraseLabels.length).toBeGreaterThan(0)
    for (const label of phraseLabels) {
      // 要望のフレーズは段階 7 でキー(toilet 等)が付いたが、絵が未採用なので出ない。
      // 赤い言葉(来てほしい・助けて)はキー自体が無い
      expect(tile(container, label).querySelector('picture.tile-icon'), label).toBeNull()
    }
  })

  it('痛い場所の細かい部位「背中」(フレーズの id が back)にはアイコンが付かず、「戻る」だけに付く(Issue #194)', () => {
    const { container } = render(() => <App />)
    tap(container, '不快')
    tap(container, '痛い')
    tap(container, '肩・背中・腰')
    // 背中は段階 7 で part-back-part のキーを持つが絵が未採用なので出ない。
    // id が back でも「戻る」の絵は出ない(id では決めない。#194)
    expect(tile(container, '背中').querySelector('picture.tile-icon')).toBeNull()
    expect(tile(container, '戻る').querySelector('picture.tile-icon')).not.toBeNull()
  })

  it('アイコンを付けても、選んだときの読み上げは変わらない(振動の合図は無い。#219)', () => {
    window.localStorage.setItem('libra', JSON.stringify({ voiceMode: 'full' }))
    const { container } = render(() => <App />)
    tap(container, 'はい')
    expect(spoken()).toEqual(['はい。'])
    // 自分で選んだ操作への振動の合図は出ない(#219)。アイコンの有無でも変わらない
    expect(vibrations()).toEqual([])
  })
})
