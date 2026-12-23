// #239 段 7: 掲示板を読む(設計 §4.5)の App レベルのテスト。
// 画面の並び・読み込み中から投稿への切り替え・投稿の読み上げ・失敗と板が無いときの文・画面を離れたら読み込みを止めること・
// 掲示板の画面でも緊急が効くことを見る。本物のサーバーにはつながない(fetch を差し替える)。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@solidjs/testing-library'
import App from '../App'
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

/** 掲示板への要求の URL(呼ばれた順)と、返事を決める関数を持つ fetch。掲示板以外(利用回数)は失敗させる */
function mockBbs(respond: (url: string, signal?: AbortSignal | null) => Promise<Response>) {
  const calls: string[] = []
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (!url.startsWith(BBS_API)) return Promise.reject(new TypeError('offline'))
    calls.push(url)
    return respond(url, init?.signal)
  }) as typeof fetch
  return calls
}

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

const posts = {
  success: true,
  data: {
    id: 'github-9731ab06',
    totalMessages: 2,
    messages: [
      { id: 'm2', author: 'A', message: '>>1 そうですね', timestamp: '2026-12-23 10:00:00Z' },
      { id: 'm1', author: 'B', message: 'こんにちは', timestamp: '2026-12-23 09:00:00Z' },
    ],
  },
}

/** 結果を画面に出すまで、待っている約束を進める */
const settle = () => vi.advanceTimersByTimeAsync(0)

function openBoard(c: HTMLElement) {
  tap(c, 'その他')
  tap(c, '私の言葉')
  tap(c, '掲示板')
}

describe('掲示板を読む', () => {
  it('その他 › 私の言葉 › 掲示板 で、標準の板(雑談)を読み、新しい投稿を出す', async () => {
    const calls = mockBbs(() => json(200, posts))
    const { container } = render(() => <App />)
    openBoard(container)
    expect(breadcrumb(container)).toEqual(['ホーム', 'その他', '私の言葉', '掲示板'])
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      '読み込んでいます',
      '',
      '',
      '',
      '定型文から書く',
      '読み直す',
    ])
    await settle()
    expect(calls).toEqual([`${BBS_API}?action=get&id=github-9731ab06&limit=4`])
    expect(tileLabels(container)).toEqual([
      '戻る',
      '緊急',
      '>>1 そうですね',
      'こんにちは',
      '',
      '',
      '定型文から書く',
      '読み直す',
    ])
    expect(container.querySelectorAll('.tile-post')).toHaveLength(2)
  })

  it('投稿を押すと、読み上げの設定が「なし」でも本文を読む。伝達欄と画面は変えない', async () => {
    mockBbs(() => json(200, posts))
    const { container } = render(() => <App />)
    openBoard(container)
    await settle()
    clearDeviceCalls()
    tap(container, '>>1 そうですね')
    expect(spoken()).toEqual(['1 へ。そうですね'])
    expect(shownMessage(container)).toBeNull()
    expect(breadcrumb(container).at(-1)).toBe('掲示板')
  })

  it('板がまだ無いときは「まだ投稿がありません」、読めないときは「いまは読めません」。読み直す でもう一度読む', async () => {
    let answer = () => json(404, { error: 'BBS not found' })
    const calls = mockBbs(() => answer())
    const { container } = render(() => <App />)
    openBoard(container)
    await settle()
    expect(tileLabels(container)[2]).toBe('まだ投稿がありません')
    answer = () => Promise.reject(new TypeError('offline'))
    tap(container, '読み直す')
    expect(tileLabels(container)[2]).toBe('読み込んでいます')
    await settle()
    expect(tileLabels(container)[2]).toBe('いまは読めません')
    expect(calls).toHaveLength(2)
    clearDeviceCalls()
    tap(container, 'いまは読めません')
    expect(spoken()).toEqual(['いまは読めません。通信できるときに「読み直す」を選んでください。'])
  })

  it('読み込みの途中で画面を離れたら、読み込みを止める(結果が来ても出さない)', async () => {
    const signals: (AbortSignal | null | undefined)[] = []
    mockBbs((_url, signal) => {
      signals.push(signal)
      return new Promise<Response>(() => {})
    })
    const { container } = render(() => <App />)
    openBoard(container)
    tap(container, '戻る')
    expect(breadcrumb(container).at(-1)).toBe('私の言葉')
    expect(signals[0]?.aborted).toBe(true)
  })

  it('掲示板の画面でも、緊急は 2 番目にあり、押すと緊急になる(読み込みに関係なく)', async () => {
    mockBbs(() => new Promise<Response>(() => {}))
    const { container } = render(() => <App />)
    openBoard(container)
    tap(container, '緊急')
    expect(isEmergency(container)).toBe(true)
  })

  it('英語でも同じ板を読み、英語の言葉で出す', async () => {
    setSettings({ locale: 'en' })
    mockBbs(() => json(404, { error: 'BBS not found' }))
    const { container } = render(() => <App />)
    tap(container, 'More')
    tap(container, 'My words')
    tap(container, 'Message board')
    await settle()
    expect(tileLabels(container)).toEqual([
      'Back',
      'Emergency',
      'No posts yet',
      '',
      '',
      '',
      'Write a phrase',
      'Read again',
    ])
  })
})
