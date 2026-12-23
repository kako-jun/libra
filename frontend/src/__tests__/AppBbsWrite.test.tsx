// #239 段 8: 掲示板に書く(設計 §4.2・§4.5)の App レベルのテスト。
// できた文の「BBS に書く」・投稿を読む画面の「定型文から書く」・書く前に確かめる画面(書く文・注意・読み上げる・書き込む)・
// 書けたとき・書けなかったとき・書いている間の二度押し・緊急を見る。
// 本物のサーバーにはつながない(fetch を差し替え、送った URL を確かめる)。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@solidjs/testing-library'
import App from '../App'
import { BBS_CAUTION_STORAGE_KEY } from '../lib/bbs'
import {
  breadcrumb,
  clearDeviceCalls,
  isEmergency,
  setSettings,
  setupApp,
  shownMessage,
  spoken,
  tap,
  teardownApp,
  tileLabels,
} from './appTestKit'

beforeEach(setupApp)
afterEach(teardownApp)

const BBS_API = 'https://api.nostalgic.llll-ll.com/bbs'
const CAUTION = '病院名・病室・本名は書かないでください。'

/** 掲示板への要求の URL を、読む(get)と書く(post)に分けて覚える fetch。掲示板以外(利用回数)は失敗させる */
function mockBbs(respondPost: () => Promise<Response>) {
  const gets: string[] = []
  const posts: URL[] = []
  globalThis.fetch = ((input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (!String(input).startsWith(BBS_API)) return Promise.reject(new TypeError('offline'))
    if (url.searchParams.get('action') === 'post') {
      posts.push(url)
      return respondPost()
    }
    gets.push(String(input))
    return json(200, { success: true, data: { messages: [] } })
  }) as typeof fetch
  return { gets, posts }
}

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))
const posted = () => json(200, { success: true, data: { id: 'github-9731ab06', messages: [] } })

const settle = () => vi.advanceTimersByTimeAsync(0)
const strip = (c: HTMLElement) => c.querySelector('.letter-strip output')?.textContent ?? ''
const note = (c: HTMLElement) => c.querySelector('.sentence-note')?.textContent ?? null

/** その他 › 文字盤 で「みす」と打ち、確定する */
function typeMisu(c: HTMLElement) {
  tap(c, 'その他')
  tap(c, '文字盤')
  tap(c, 'ま行')
  tap(c, 'み')
  tap(c, 'さ行')
  tap(c, 'す')
  tap(c, '確定')
}

describe('できた文から書く', () => {
  it('BBS に書く → 書く前に確かめる。文と注意を出し、注意は端末で 1 回だけ読む', () => {
    mockBbs(posted)
    const { container } = render(() => <App />)
    typeMisu(container)
    clearDeviceCalls()
    tap(container, 'BBS に書く')
    expect(breadcrumb(container)).toEqual([
      'ホーム',
      'その他',
      '文字盤',
      'できた文',
      '書く前に確かめる',
    ])
    expect(tileLabels(container)).toEqual(['戻る', '緊急', '読み上げる', '書き込む'])
    expect(strip(container)).toBe('みす')
    expect(note(container)).toBe(CAUTION)
    expect(spoken()).toContain(CAUTION)
    expect(window.localStorage.getItem(BBS_CAUTION_STORAGE_KEY)).toBe('1')
    // 戻ってもう一度来ても、注意は読まない(画面の文の欄には出し続ける)
    tap(container, '戻る')
    expect(breadcrumb(container).at(-1)).toBe('できた文')
    clearDeviceCalls()
    tap(container, 'BBS に書く')
    expect(spoken()).not.toContain(CAUTION)
    expect(note(container)).toBe(CAUTION)
  })

  it('読み上げる は書く文を読むだけ(伝達欄も変えず、送らない)', () => {
    const { posts } = mockBbs(posted)
    window.localStorage.setItem(BBS_CAUTION_STORAGE_KEY, '1')
    setSettings({ voiceMode: 'off' })
    const { container } = render(() => <App />)
    typeMisu(container)
    tap(container, 'BBS に書く')
    clearDeviceCalls()
    tap(container, '読み上げる')
    expect(spoken()).toEqual(['みす'])
    expect(shownMessage(container)).toBeNull()
    expect(posts).toHaveLength(0)
  })

  it('書き込む で action=post を 1 回だけ送る(名前は付けない)。書けたら投稿を読む画面で読み直し、文は消える', async () => {
    setSettings({ voiceMode: 'full' })
    const { gets, posts } = mockBbs(posted)
    const { container } = render(() => <App />)
    typeMisu(container)
    tap(container, 'BBS に書く')
    tap(container, '書き込む')
    expect(tileLabels(container)[3]).toBe('書き込んでいます')
    // 書いている間に押しても、もう一度は送らない
    tap(container, '書き込んでいます')
    await settle()
    expect(posts).toHaveLength(1)
    expect([...posts[0].searchParams.keys()]).toEqual(['action', 'id', 'message'])
    expect(posts[0].searchParams.get('id')).toBe('github-9731ab06')
    expect(posts[0].searchParams.get('message')).toBe('みす')
    expect(breadcrumb(container)).toEqual(['ホーム', 'その他', '私の言葉', '掲示板'])
    expect(gets).toEqual([`${BBS_API}?action=get&id=github-9731ab06&limit=4`])
    expect(spoken()).toContain('書き込みました。')
    // 書いた文は、伝えたときと同じく消える
    tap(container, '戻る')
    tap(container, '戻る')
    tap(container, '文字盤')
    expect(strip(container)).toBe('文字を選んでください。')
  })

  it('続けて書きすぎた(429)ときは、待つ秒数を伝え、文を残してもう一度選べる', async () => {
    setSettings({ voiceMode: 'full' })
    let answer = () => json(429, { error: 'Please wait 7 seconds before posting again' })
    const { posts } = mockBbs(() => answer())
    const { container } = render(() => <App />)
    typeMisu(container)
    tap(container, 'BBS に書く')
    tap(container, '書き込む')
    await settle()
    const wait = '続けては書き込めません。7 秒待ってから、もう一度「書き込む」を選んでください。'
    expect(note(container)).toBe(wait)
    expect(spoken()).toContain(wait)
    expect(breadcrumb(container).at(-1)).toBe('書く前に確かめる')
    expect(strip(container)).toBe('みす')
    expect(tileLabels(container)[3]).toBe('書き込む')
    answer = posted
    tap(container, '書き込む')
    await settle()
    expect(posts).toHaveLength(2)
    expect(breadcrumb(container).at(-1)).toBe('掲示板')
  })

  it('つながらない・板が無い・時間切れのときも、落ち着いた文を出すだけで、伝達欄と緊急は変えない', async () => {
    for (const [respond, text] of [
      [
        () => Promise.reject(new TypeError('offline')),
        'いまは書き込めません。通信できるときに、もう一度「書き込む」を選んでください。',
      ],
      [
        () => json(404, { error: 'BBS not found' }),
        'この板はまだありません。書き込めませんでした。',
      ],
    ] as const) {
      mockBbs(respond)
      const { container, unmount } = render(() => <App />)
      typeMisu(container)
      tap(container, 'BBS に書く')
      tap(container, '書き込む')
      await settle()
      expect(note(container)).toBe(text)
      expect(shownMessage(container)).toBeNull()
      expect(isEmergency(container)).toBe(false)
      unmount()
    }
    mockBbs(() => new Promise<Response>(() => {}))
    const { container } = render(() => <App />)
    typeMisu(container)
    tap(container, 'BBS に書く')
    tap(container, '書き込む')
    await vi.advanceTimersByTimeAsync(8000)
    expect(note(container)).toBe(
      '書き込めたか分かりません。掲示板を読んで確かめてから、もう一度書いてください。',
    )
    expect(strip(container)).toBe('みす')
  })

  it('書く前に確かめる画面でも、緊急は 2 番目にあり、押すと緊急になる。書いている途中でも', async () => {
    mockBbs(() => new Promise<Response>(() => {}))
    const { container } = render(() => <App />)
    typeMisu(container)
    tap(container, 'BBS に書く')
    tap(container, '書き込む')
    tap(container, '緊急')
    expect(isEmergency(container)).toBe(true)
  })
})

describe('定型文から書く', () => {
  /** その他 › 私の言葉 › 掲示板 › 定型文から書く */
  async function openPicker(c: HTMLElement) {
    tap(c, 'その他')
    tap(c, '私の言葉')
    tap(c, '掲示板')
    await settle()
    tap(c, '定型文から書く')
  }

  it('いつもの画面の並びのまま定型文を選ぶ。選ぶと書く前に確かめる画面へ。戻るで 1 つずつ上へ', async () => {
    const { posts } = mockBbs(posted)
    const { container } = render(() => <App />)
    await openPicker(container)
    expect(breadcrumb(container)).toEqual([
      'ホーム',
      'その他',
      '私の言葉',
      '掲示板',
      '定型文を選ぶ',
    ])
    // いつものホームと同じ位置にするため、もう一度・はい・いいえ の位置(添字 2・3)は空きマス
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      '',
      '',
      '返事',
      '不快',
      '要望',
      'その他',
    ])
    tap(container, 'その他')
    // 文字盤・私の言葉の中の入口は、書く定型文ではないので空きマス(位置は動かさない)
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      '気持ち',
      'あいさつ',
      'まわり',
      '聞きたい',
      '私の言葉',
      '',
    ])
    tap(container, 'あいさつ')
    tap(container, '戻る')
    expect(tileLabels(container)[3]).toBe('あいさつ')
    tap(container, 'あいさつ')
    tap(container, 'ありがとう')
    expect(breadcrumb(container).at(-1)).toBe('書く前に確かめる')
    expect(strip(container)).toBe('ありがとう。')
    // 伝えてはいない
    expect(shownMessage(container)).toBeNull()
    tap(container, '戻る')
    expect(breadcrumb(container).at(-1)).toBe('定型文を選ぶ')
    expect(tileLabels(container)[2]).toBe('ありがとう')
    tap(container, 'ありがとう')
    tap(container, '書き込む')
    await settle()
    expect(posts.map((u) => u.searchParams.get('message'))).toEqual(['ありがとう。'])
    expect(breadcrumb(container).at(-1)).toBe('掲示板')
  })

  it('書いている間に別の定型文に替えたら、前の書き込みが済んでも、新しい文は残し、画面も移らず、何も言わない', async () => {
    setSettings({ voiceMode: 'full' })
    let finish: (r: Response) => void = () => {}
    const { posts } = mockBbs(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve
        }),
    )
    const { container } = render(() => <App />)
    await openPicker(container)
    tap(container, 'その他')
    tap(container, 'あいさつ')
    tap(container, 'ありがとう')
    tap(container, '書き込む')
    // 書いている間に戻って、別の定型文を選ぶ
    tap(container, '戻る')
    tap(container, 'おはよう')
    expect(strip(container)).toBe('おはよう。')
    clearDeviceCalls()
    finish(new Response(JSON.stringify({ success: true, data: { messages: [] } }), { status: 200 }))
    await settle()
    expect(posts.map((u) => u.searchParams.get('message'))).toEqual(['ありがとう。'])
    expect(breadcrumb(container).at(-1)).toBe('書く前に確かめる')
    expect(strip(container)).toBe('おはよう。')
    expect(spoken()).not.toContain('書き込みました。')
    expect(note(container)).toBe(CAUTION)
    // 新しい文は、もう一度「書き込む」を選べば書ける
    expect(tileLabels(container)[3]).toBe('書き込む')
  })

  it('いちばん上で戻ると、投稿を読む画面へ戻る', async () => {
    mockBbs(posted)
    const { container } = render(() => <App />)
    await openPicker(container)
    tap(container, '戻る')
    expect(breadcrumb(container).at(-1)).toBe('掲示板')
  })

  it('赤い定型文は、書く文にせず、いつもどおり緊急になる', async () => {
    mockBbs(posted)
    const { container } = render(() => <App />)
    await openPicker(container)
    tap(container, '要望')
    tap(container, '来てほしい')
    expect(isEmergency(container)).toBe(true)
  })

  it('英語でも同じ流れで書く', async () => {
    setSettings({ locale: 'en' })
    const { posts } = mockBbs(posted)
    const { container } = render(() => <App />)
    tap(container, 'More')
    tap(container, 'My words')
    tap(container, 'Message board')
    await settle()
    tap(container, 'Write a phrase')
    tap(container, 'More')
    tap(container, 'Social')
    tap(container, 'Thank you')
    expect(tileLabels(container)).toEqual(['Back', 'Emergency', 'Read aloud', 'Write'])
    expect(note(container)).toBe(
      'Do not write the name of the hospital, the room or your real name.',
    )
    tap(container, 'Write')
    await settle()
    expect(posts).toHaveLength(1)
    expect(breadcrumb(container).at(-1)).toBe('Message board')
  })
})
