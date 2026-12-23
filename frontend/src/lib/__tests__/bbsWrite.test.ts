// #239 段 8: 掲示板に書く(設計 §4.2・§4.5)の単体テスト。
// できた文の「BBS に書く」の位置・書く定型文を選ぶ画面と書く前に確かめる画面の並び・状態の遷移(書く・選ぶ・戻る・
// 書いた結果)・結果を伝える文・書く部品の呼び方を固定する。本物のサーバーにはつながない(fetch を差し替える)。
import { describe, expect, it } from 'vitest'
import type { BbsBoard, MasumelDoc } from 'masumel'
import {
  BBS_BOARDS_SCREEN,
  BBS_PHRASES_SCREEN,
  BBS_SCREEN,
  BBS_WRITE_SCREEN,
  SENTENCE_SCREEN,
  buildBbsPhrasesMenu,
  buildBbsWriteMenu,
  buildSentenceMenu,
  buildMenu,
  buildScreenBreadcrumb,
  isScanStop,
  parentScreen,
  type MenuItem,
} from '../menus'
import { bbsCautionText, bbsPostNote, sendBbsPost } from '../bbs'
import { MY_PHRASES_SCREEN, standardTree } from '../panelTree'
import {
  bbsPostDone,
  goToScreen,
  initialTransmissionState,
  runMenuAction,
  type TransmissionState,
} from '../transmission'

const labels = (items: MenuItem[]) => items.map((item) => item.label)
const zatsudan: BbsBoard = { id: 'github-9731ab06', name: '雑談' }
const hobby: BbsBoard = { id: 'github-0123abcd', name: '趣味' }
const back = { id: 'back', label: '戻る', action: { type: 'back' } } as const
const parentOf = (s: string) => parentScreen(s)
const run = (state: TransmissionState, action: MenuItem['action'], label = '') =>
  runMenuAction(state, { id: 'x', label, action }, parentOf)

/** 打った文 text のある、できた文の画面 */
const onSentence = (text: string): TransmissionState =>
  goToScreen({ ...initialTransmissionState(null), letterText: text }, SENTENCE_SCREEN).state

/** 掲示板の入口を myPhrases から外した標準ツリー */
function withoutBbs(): MasumelDoc {
  const tree = standardTree('ja')
  return {
    ...tree,
    screens: tree.screens.map((s) =>
      s.id === MY_PHRASES_SCREEN ? { ...s, panels: s.panels.filter((p) => p.type !== 'bbs') } : s,
    ),
  }
}

describe('できた文の「BBS に書く」', () => {
  it('定型文に登録 と 読み上げる の間(添字 4・6.5 秒)。伝える の位置と時間は変わらない', () => {
    const items = buildSentenceMenu({ locale: 'ja' })
    expect(labels(items)).toEqual([
      '戻る',
      '緊急',
      '伝える',
      '定型文に登録',
      'BBS に書く',
      '読み上げる',
    ])
    expect(items.findIndex((i) => i.id === 'sentence-tell')).toBe(2)
    expect(items[4].action).toEqual({
      type: 'bbsWriteSentence',
      boards: [zatsudan],
      entry: MY_PHRASES_SCREEN,
    })
    // 添字 k を選ぶまで H + (k - 1)I(H 2.0 秒・I 1.5 秒)
    expect(2.0 + (4 - 1) * 1.5).toBe(6.5)
  })

  it('掲示板の入口の無いパネル定義では空きマスにし、読み上げる の位置を動かさない', () => {
    const items = buildSentenceMenu({ tree: withoutBbs(), locale: 'ja' })
    expect(labels(items)).toEqual(['戻る', '緊急', '伝える', '定型文に登録', '', '読み上げる'])
    expect(items[4].action).toEqual({ type: 'empty' })
  })

  it('板が 1 つなら書く前に確かめる画面へ。文を書く文にし、戻るとできた文へ', () => {
    const moved = run(onSentence('みす'), {
      type: 'bbsWriteSentence',
      boards: [zatsudan],
      entry: MY_PHRASES_SCREEN,
    })
    expect(moved.state.screen).toBe(BBS_WRITE_SCREEN)
    expect(moved.state.bbs).toEqual({
      boards: [zatsudan],
      board: zatsudan,
      entry: MY_PHRASES_SCREEN,
      draft: 'みす',
      writeFrom: 'sentence',
    })
    // 送るのは「書き込む」を選んだときだけ
    expect(moved.effects.some((e) => e.type === 'bbsPost')).toBe(false)
    expect(run(moved.state, back.action).state.screen).toBe(SENTENCE_SCREEN)
  })

  it('板が 2 つ以上なら板を選ぶ画面を通る。戻るは 書く前に確かめる → 板を選ぶ → できた文', () => {
    const boards = run(onSentence('みす'), {
      type: 'bbsWriteSentence',
      boards: [zatsudan, hobby],
      entry: MY_PHRASES_SCREEN,
    })
    expect(boards.state.screen).toBe(BBS_BOARDS_SCREEN)
    const chosen = run(boards.state, { type: 'bbsBoard', board: hobby })
    expect(chosen.state.screen).toBe(BBS_WRITE_SCREEN)
    expect(chosen.state.bbs?.board).toEqual(hobby)
    expect(chosen.effects.some((e) => e.type === 'bbsLoad')).toBe(false)
    const up = run(chosen.state, back.action)
    expect(up.state.screen).toBe(BBS_BOARDS_SCREEN)
    expect(run(up.state, back.action).state.screen).toBe(SENTENCE_SCREEN)
  })

  it('文が空なら書かずに文字盤へ戻る', () => {
    const moved = run(onSentence('  '), {
      type: 'bbsWriteSentence',
      boards: [zatsudan],
      entry: MY_PHRASES_SCREEN,
    })
    expect(moved.state.screen).toBe('letters')
  })
})

/** 雑談を読んでいる、投稿を読む画面 */
const onBoard = (): TransmissionState =>
  run(goToScreen(initialTransmissionState(null), MY_PHRASES_SCREEN).state, {
    type: 'bbsOpen',
    boards: [zatsudan],
  }).state

describe('定型文から書く', () => {
  it('ホームの画面から選び始める。固定マスの もう一度・はい・いいえ は出さず、そこは空きマス', () => {
    const start = run(onBoard(), { type: 'bbsPickStart' })
    expect(start.state.screen).toBe(BBS_PHRASES_SCREEN)
    expect(start.state.bbs?.pickAt).toBe('home')
    const items = buildBbsPhrasesMenu({ bbs: { pickAt: 'home' }, locale: 'ja' })
    expect(labels(items)).toEqual(['戻る', '緊急', '', '', '返事', '不快', '要望', 'その他'])
    expect(items[2].action).toEqual({ type: 'empty' })
    expect(items[3].action).toEqual({ type: 'empty' })
    expect(items[4].action).toEqual({ type: 'bbsPickScreen', screen: 'reply' })
  })

  it('標準ツリーのどの画面でも、パネルはいつもの画面と同じ添字。空きマスは枠が止まらないので時間は延びない', () => {
    for (const locale of ['ja', 'en'] as const) {
      const tree = standardTree(locale)
      for (const screen of tree.screens) {
        const normal = buildMenu(screen.id, { tree, locale })
        const picker = buildBbsPhrasesMenu({ tree, bbs: { pickAt: screen.id }, locale })
        expect(picker.length, `${locale} ${screen.id}`).toBe(normal.length)
        picker.forEach((item, index) => {
          if (index < 2 && screen.id === 'home') return
          if (item.action.type === 'empty') return
          // 選べるパネルは、いつもの画面の同じ添字の同じパネル(ラベルが同じ)
          expect(item.label, `${locale} ${screen.id} ${index}`).toBe(normal[index].label)
        })
      }
    }
    // ホーム: その他 は添字 7 だが、枠が止まるのは 戻る・緊急・返事・不快・要望 の次(止まる 6 つ目)で、
    // 選ぶまで 2.0 + 4 × 1.5 = 8.0 秒(空きマスを置く前と同じ)
    const home = buildBbsPhrasesMenu({ bbs: { pickAt: 'home' }, locale: 'ja' })
    const other = home.findIndex((i) => i.label === 'その他')
    expect(other).toBe(7)
    const stops = home.slice(0, other).filter(isScanStop).length
    expect(stops).toBe(5)
    expect(2.0 + (stops - 1) * 1.5).toBe(8.0)
  })

  it('定型文は書く文になり、赤い定型文はいつもどおり緊急、文字盤・パターン作文・掲示板の入口は空きマス', () => {
    const requests = buildBbsPhrasesMenu({ bbs: { pickAt: 'requests' }, locale: 'ja' })
    expect(requests[2].action).toMatchObject({ type: 'message', tone: 'urgent' })
    expect(requests[4].action).toEqual({ type: 'bbsPickPhrase', text: 'トイレに行きたいです。' })
    expect(requests[4].icon).toBe('toilet')
    const other = buildBbsPhrasesMenu({ bbs: { pickAt: 'homeOther' }, locale: 'ja' })
    expect(other.at(-1)?.action).toEqual({ type: 'empty' })
    const mine = buildBbsPhrasesMenu({ bbs: { pickAt: MY_PHRASES_SCREEN }, locale: 'ja' })
    expect(labels(mine)).toEqual(['戻る', '緊急', '', ''])
    // 痛い場所(強さを聞く定型文)も、書くときは文だけ
    const head = buildBbsPhrasesMenu({ bbs: { pickAt: 'painHead' }, locale: 'ja' })
    expect(head[2].action).toEqual({ type: 'bbsPickPhrase', text: '頭が痛いです。' })
  })

  it('下の画面へたどり、戻るで 1 つずつ上へ。いちばん上で戻ると投稿を読む画面へ戻って読み直す', () => {
    let state = run(onBoard(), { type: 'bbsPickStart' }).state
    state = run(state, { type: 'bbsPickScreen', screen: 'homeOther' }).state
    state = run(state, { type: 'bbsPickScreen', screen: 'greetingsMain' }).state
    expect(state.screen).toBe(BBS_PHRASES_SCREEN)
    expect(state.bbs?.pickAt).toBe('greetingsMain')
    state = run(state, back.action).state
    expect(state.bbs?.pickAt).toBe('homeOther')
    state = run(state, back.action).state
    expect(state.bbs?.pickAt).toBe('home')
    const out = run(state, back.action)
    expect(out.state.screen).toBe(BBS_SCREEN)
    expect(out.state.bbs).toEqual({ boards: [zatsudan], board: zatsudan, entry: MY_PHRASES_SCREEN })
    expect(out.effects.at(-1)).toEqual({ type: 'bbsLoad', board: zatsudan })
  })

  it('赤い痛い場所(胸)は強さの画面へ進み、強さを選ぶと緊急。戻ると定型文を選ぶ画面の同じ画面へ', () => {
    let state = run(onBoard(), { type: 'bbsPickStart' }).state
    state = run(state, { type: 'bbsPickScreen', screen: 'painLocation' }).state
    const items = buildBbsPhrasesMenu({ bbs: { pickAt: 'painLocation' }, locale: 'ja' })
    const chest = items.find((i) => i.label === '胸')!
    expect(chest.action).toMatchObject({ type: 'painLocation', tone: 'urgent' })
    const asked = runMenuAction(state, chest, parentOf)
    expect(asked.state.screen).toBe('painIntensity')
    expect(asked.state.message).toBeNull()
    // 戻ると、たどっていた画面(痛い場所)の定型文を選ぶ画面へ
    const up = run(asked.state, back.action)
    expect(up.state.screen).toBe(BBS_PHRASES_SCREEN)
    expect(up.state.bbs?.pickAt).toBe('painLocation')
    // 強さを選ぶと、書く文にはせず、いつもどおり緊急になる
    const intensity = buildMenu('painIntensity', { pain: asked.state.painChoice ?? undefined })
    const little = intensity.find((i) => i.id === 'pain-little')!
    const raised = runMenuAction(asked.state, little, parentOf)
    expect(raised.state.emergencyActive).toBe(true)
    expect(raised.state.bbs?.draft).toBeUndefined()
  })

  it('定型文を選ぶと書く前に確かめる画面へ。戻ると、選んでいた画面の定型文を選ぶ画面へ', () => {
    let state = run(onBoard(), { type: 'bbsPickStart' }).state
    state = run(state, { type: 'bbsPickScreen', screen: 'greetingsMain' }).state
    const picked = run(state, { type: 'bbsPickPhrase', text: 'ありがとう。' })
    expect(picked.state.screen).toBe(BBS_WRITE_SCREEN)
    expect(picked.state.bbs?.draft).toBe('ありがとう。')
    // 伝えていない
    expect(picked.state.message).toBeNull()
    const up = run(picked.state, back.action)
    expect(up.state.screen).toBe(BBS_PHRASES_SCREEN)
    expect(up.state.bbs?.pickAt).toBe('greetingsMain')
  })

  it('パンくず: 定型文を選ぶ・書く前に確かめる', () => {
    // 今の画面(最後)は screen を持たないので、題で見る
    const path = (crumbs: { screen?: string; title: string }[]) =>
      crumbs.map((c) => c.screen ?? c.title)
    expect(
      path(
        buildScreenBreadcrumb(BBS_WRITE_SCREEN, {
          bbsEntry: MY_PHRASES_SCREEN,
          bbsWriteFrom: 'phrases',
        }),
      ),
    ).toEqual([
      'home',
      'homeOther',
      MY_PHRASES_SCREEN,
      BBS_SCREEN,
      BBS_PHRASES_SCREEN,
      '書く前に確かめる',
    ])
    expect(path(buildScreenBreadcrumb(BBS_WRITE_SCREEN, { bbsWriteFrom: 'sentence' }))).toEqual([
      'home',
      'homeOther',
      'letters',
      SENTENCE_SCREEN,
      '書く前に確かめる',
    ])
  })
})

describe('書く前に確かめる画面', () => {
  /** できた文「みす」を雑談に書く、書く前に確かめる画面 */
  const onWrite = () =>
    run(onSentence('みす'), {
      type: 'bbsWriteSentence',
      boards: [zatsudan],
      entry: MY_PHRASES_SCREEN,
    }).state

  it('戻る・緊急・読み上げる・書き込む。書いている間は「書き込んでいます」', () => {
    expect(labels(buildBbsWriteMenu({ locale: 'ja' }))).toEqual([
      '戻る',
      '緊急',
      '読み上げる',
      '書き込む',
    ])
    expect(labels(buildBbsWriteMenu({ bbs: { sending: true } }))[3]).toBe('書き込んでいます')
  })

  it('読み上げる は書く文を読むだけ。書き込む は書く文を送る効果を返すだけで、画面は移らない', () => {
    const state = onWrite()
    const read = run(state, { type: 'bbsWriteRead' })
    expect(read.effects).toEqual([{ type: 'readAloud', text: 'みす' }])
    expect(read.state).toBe(state)
    const post = run(state, { type: 'bbsPost' })
    expect(post.effects).toEqual([{ type: 'bbsPost', board: zatsudan, text: 'みす' }])
    expect(post.state).toBe(state)
    expect(post.screenChanged).toBe(false)
  })

  it('書けたら書く文と、できた文の文を消し、投稿を読む画面へ移って読み直す。戻るは掲示板の入口の画面', () => {
    const done = bbsPostDone(onWrite(), true, 'みす')
    expect(done.state.screen).toBe(BBS_SCREEN)
    expect(done.state.letterText).toBe('')
    expect(done.state.bbs).toEqual({
      boards: [zatsudan],
      board: zatsudan,
      entry: MY_PHRASES_SCREEN,
    })
    expect(done.effects.at(-1)).toEqual({ type: 'bbsLoad', board: zatsudan })
    expect(run(done.state, back.action).state.screen).toBe(MY_PHRASES_SCREEN)
  })

  it('書けなかったら何も変えない(書く文は残る)', () => {
    const state = onWrite()
    const done = bbsPostDone(state, false, 'みす')
    expect(done.state).toBe(state)
    expect(done.effects).toEqual([])
  })

  it('書けたとき、ほかの画面へ移っていたら(緊急など)画面は動かさない。直した文は消さない', () => {
    const raised = run(onWrite(), { type: 'emergency' }).state
    const done = bbsPostDone(raised, true, 'みす')
    expect(done.state.screen).toBe(raised.screen)
    expect(done.state.bbs?.draft).toBeUndefined()
    const edited = { ...goToScreen(onWrite(), 'letters').state, letterText: 'みすを' }
    expect(bbsPostDone(edited, true, 'みす').state.letterText).toBe('みすを')
  })

  it('書いている間に書く文を変えていたら、書けても何も変えない(新しい文は残り、画面も移らない)', () => {
    const state = onWrite()
    // 「みす」を送っている間に、本人が戻って別の文「みずを」を書く文にした
    const changed = {
      ...state,
      bbs: { ...state.bbs!, draft: 'みずを' },
      letterText: 'みずを',
    }
    const done = bbsPostDone(changed, true, 'みす')
    expect(done.state).toBe(changed)
    expect(done.effects).toEqual([])
    expect(done.screenChanged).toBe(false)
    expect(bbsPostDone(changed, false, 'みす').state).toBe(changed)
    // 同じ文なら、これまでどおり書けた扱い
    expect(bbsPostDone(changed, true, 'みずを').state.screen).toBe(BBS_SCREEN)
  })

  it('書く前に確かめる画面でも、緊急は 2 番目で、押すと緊急になる', () => {
    const items = buildBbsWriteMenu()
    expect(items[1].action).toEqual({ type: 'emergency' })
    expect(runMenuAction(onWrite(), items[1]).state.emergencyActive).toBe(true)
  })
})

describe('書いた結果を伝える文と、書く部品', () => {
  it('理由ごとに落ち着いた文。待つ秒数があれば言う。止めたときは何も言わない', () => {
    expect(bbsPostNote({ status: 'ok' })).toBe('書き込みました。')
    expect(bbsPostNote({ status: 'failed', reason: 'rateLimited', waitSeconds: 7 })).toBe(
      '続けては書き込めません。7 秒待ってから、もう一度「書き込む」を選んでください。',
    )
    expect(bbsPostNote({ status: 'failed', reason: 'rateLimited', waitSeconds: null })).toBe(
      '続けては書き込めません。少し待ってから、もう一度「書き込む」を選んでください。',
    )
    expect(bbsPostNote({ status: 'failed', reason: 'timeout' })).toBe(
      '書き込めたか分かりません。掲示板を読んで確かめてから、もう一度書いてください。',
    )
    expect(bbsPostNote({ status: 'failed', reason: 'missing' })).toBe(
      'この板はまだありません。書き込めませんでした。',
    )
    expect(bbsPostNote({ status: 'failed', reason: 'http' })).toBe(
      'いまは書き込めません。少し待ってから、もう一度「書き込む」を選んでください。',
    )
    expect(bbsPostNote({ status: 'failed', reason: 'aborted' })).toBeNull()
    expect(bbsCautionText()).toBe('病院名・病室・本名は書かないでください。')
  })

  it('sendBbsPost は action=post を 1 回だけ、名前を付けずに送る。例外は出さない', async () => {
    const calls: string[] = []
    const ok: typeof fetch = (input) => {
      calls.push(String(input))
      return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200 }))
    }
    expect(await sendBbsPost(zatsudan, 'こんにちは', ok)).toEqual({ status: 'ok' })
    expect(calls).toHaveLength(1)
    const url = new URL(calls[0])
    expect(url.searchParams.get('action')).toBe('post')
    expect(url.searchParams.get('id')).toBe('github-9731ab06')
    expect(url.searchParams.get('message')).toBe('こんにちは')
    expect(url.searchParams.has('author')).toBe(false)
    const broken = (() => {
      throw new Error('boom')
    }) as unknown as typeof fetch
    expect(await sendBbsPost(zatsudan, 'a', broken)).toEqual({
      status: 'failed',
      reason: 'offline',
    })
  })
})
