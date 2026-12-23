// #239 段 7: 掲示板を読む(設計 §4.5)の単体テスト。
// 標準ツリーの入口と板・投稿を読む画面の並び(いつも 8 マス)・読み込みの結果の扱い(失敗は例外にしない)・
// 状態の遷移(開く・板を選ぶ・読む・読み直す・戻る)・検査の文を固定する。本物のサーバーにはつながない(fetch を差し替える)。
import { describe, expect, it } from 'vitest'
import { STANDARD_BBS_BOARDS, type BbsBoard, type BbsPost } from 'masumel'
import {
  BBS_BOARDS_SCREEN,
  BBS_SCREEN,
  buildBbsBoardsMenu,
  buildBbsMenu,
  buildMenu,
  parentScreen,
  type MenuItem,
} from '../menus'
import { BBS_LABEL_MAX, bbsPostLabel, loadBbs, type BbsView } from '../bbs'
import {
  MY_PHRASES_SCREEN,
  checkPanels,
  describeIssue,
  editorBbsBoards,
  findScreen,
  standardTree,
} from '../panelTree'
import { goToScreen, initialTransmissionState, runMenuAction } from '../transmission'
import { LOCALES } from '../i18n'

const labels = (items: MenuItem[]) => items.map((item) => item.label)
const zatsudan: BbsBoard = { id: 'github-9731ab06', name: '雑談' }
const hobby: BbsBoard = { id: 'github-0123abcd', name: '趣味' }
const post = (id: string, message: string): BbsPost => ({ id, author: 'A', message, time: null })

describe('標準ツリーの入口と板', () => {
  it.each(LOCALES)('%s: 私の言葉 の最後に掲示板の入口があり、板は masumel の標準の板', (loc) => {
    const panels = findScreen(standardTree(loc), MY_PHRASES_SCREEN)?.panels ?? []
    const bbs = panels.at(-1)
    expect(bbs?.type).toBe('bbs')
    if (bbs?.type !== 'bbs') return
    expect(bbs.boards).toEqual(
      STANDARD_BBS_BOARDS.map((board) => ({ id: board.id, name: board.names[loc] })),
    )
    // 編集画面に渡す板も同じ
    expect(editorBbsBoards(loc)).toEqual(bbs.boards)
  })

  it('入口は ホーム › その他 › 私の言葉 の 4 番目(添字 3)。開くまで 3 回押しで 25.5 秒(毎日の定型文の時間は変えない)', () => {
    const items = buildMenu(MY_PHRASES_SCREEN)
    const index = items.findIndex((i) => i.action.type === 'bbsOpen')
    expect(index).toBe(3)
    // 私の言葉 が開くのは 20.5 秒(docs/menu-tree.md)。添字 3 は H + 2I = 2.0 + 3.0 = 5.0 秒
    expect(20.5 + (2.0 + (index - 1) * 1.5)).toBe(25.5)
    expect(items[index].action).toEqual({ type: 'bbsOpen', boards: [zatsudan] })
    expect(items[index].preview).toBe('雑談')
  })
})

describe('投稿を読む画面(buildBbsMenu)', () => {
  const build = (view: BbsView) => buildBbsMenu({ bbs: { view }, locale: 'ja' })

  it('読み込み中: 戻る・緊急・読み込んでいます・空き 3・定型文から書く・読み直す の 8 マス', () => {
    const items = build({ status: 'loading' })
    expect(labels(items)).toEqual([
      '戻る',
      '緊急',
      '読み込んでいます',
      '',
      '',
      '',
      '定型文から書く',
      '読み直す',
    ])
    expect(items.slice(3, 6).map((i) => i.action.type)).toEqual(['empty', 'empty', 'empty'])
    expect(items[2].action).toEqual({ type: 'bbsRead', text: '読み込んでいます。' })
    expect(items[6].action).toEqual({ type: 'bbsPickStart' })
    expect(items[7].action).toEqual({ type: 'bbsReload' })
  })

  it('板がまだ無い・投稿が無い・読めない は、落ち着いた文を 1 つだけ出す', () => {
    expect(labels(build({ status: 'missing' }))[2]).toBe('まだ投稿がありません')
    expect(labels(build({ status: 'ok', posts: [] }))[2]).toBe('まだ投稿がありません')
    const failed = build({ status: 'failed' })
    expect(labels(failed)[2]).toBe('いまは読めません')
    expect(failed[2].action).toEqual({
      type: 'bbsRead',
      text: 'いまは読めません。通信できるときに「読み直す」を選んでください。',
    })
  })

  it('投稿は新しい順に 4 つまで。押すと本文を読み上げやすい文で読む。足りないマスは空きで、定型文から書く・読み直す は動かない', () => {
    const items = build({
      status: 'ok',
      posts: [post('b', '>>1 そうですね\nまた明日'), post('a', 'こんにちは')],
    })
    expect(labels(items)).toEqual([
      '戻る',
      '緊急',
      '>>1 そうですね また明日',
      'こんにちは',
      '',
      '',
      '定型文から書く',
      '読み直す',
    ])
    expect(items[2].action).toEqual({ type: 'bbsRead', text: '1 へ。そうですね。また明日' })
    expect(items[2].id).toBe('bbs-post-0')
    const seven = build({
      status: 'ok',
      posts: Array.from({ length: 7 }, (_, i) => post(String(i), `投稿${i}`)),
    })
    expect(labels(seven).slice(2, 7)).toEqual([
      '投稿0',
      '投稿1',
      '投稿2',
      '投稿3',
      '定型文から書く',
    ])
    expect(seven).toHaveLength(8)
  })

  it('長い本文はパネルでは切って … を付ける(読み上げは全文)', () => {
    const long = 'あ'.repeat(100)
    expect(Array.from(bbsPostLabel(long))).toHaveLength(BBS_LABEL_MAX + 1)
    expect(bbsPostLabel(long).endsWith('…')).toBe(true)
    expect(bbsPostLabel('短い')).toBe('短い')
  })

  it('板を選ぶ画面: 戻る・緊急・板(パネルの順)', () => {
    const items = buildBbsBoardsMenu({ bbs: { boards: [zatsudan, hobby] } })
    expect(labels(items)).toEqual(['戻る', '緊急', '雑談', '趣味'])
    expect(items[3].action).toEqual({ type: 'bbsBoard', board: hobby })
  })
})

/** 決まった返事を返す fetch */
const fetchReturning =
  (status: number, body: unknown): typeof fetch =>
  () =>
    Promise.resolve(new Response(JSON.stringify(body), { status }))

describe('読み込み(loadBbs)', () => {
  it('読めたら新しい投稿を 4 つまで。板が無ければ missing', async () => {
    const messages = Array.from({ length: 6 }, (_, i) => ({ id: String(i), message: `m${i}` }))
    const view = await loadBbs(
      zatsudan,
      undefined,
      fetchReturning(200, { success: true, data: { messages } }),
    )
    expect(view?.status).toBe('ok')
    if (view?.status === 'ok') expect(view.posts.map((p) => p.message)).toHaveLength(4)
    expect(
      await loadBbs(zatsudan, undefined, fetchReturning(404, { error: 'BBS not found' })),
    ).toEqual({ status: 'missing' })
  })

  it('つながらない・サーバーのエラー・形の違い は failed。例外は出さない', async () => {
    const offline: typeof fetch = () => Promise.reject(new TypeError('offline'))
    expect(await loadBbs(zatsudan, undefined, offline)).toEqual({ status: 'failed' })
    expect(await loadBbs(zatsudan, undefined, fetchReturning(500, {}))).toEqual({
      status: 'failed',
    })
    expect(await loadBbs(zatsudan, undefined, fetchReturning(200, { nope: 1 }))).toEqual({
      status: 'failed',
    })
  })

  it('止めた(画面を離れた)ときは null(結果を出さない)', async () => {
    const controller = new AbortController()
    controller.abort()
    expect(await loadBbs(zatsudan, controller.signal, fetchReturning(200, {}))).toBeNull()
  })
})

describe('状態の遷移(runMenuAction)', () => {
  const onMyPhrases = () => goToScreen(initialTransmissionState(null), MY_PHRASES_SCREEN).state
  const open = (boards: BbsBoard[]) =>
    runMenuAction(
      onMyPhrases(),
      { id: 'bbs-open', label: '掲示板', action: { type: 'bbsOpen', boards } },
      (s) => parentScreen(s),
    )
  const back = { id: 'back', label: '戻る', action: { type: 'back' } } as const

  it('板が 1 つなら、板を選ばずに投稿を読む画面へ進み、その板を読む。押した画面を覚える', () => {
    const moved = open([zatsudan])
    expect(moved.state.screen).toBe(BBS_SCREEN)
    expect(moved.state.bbs).toEqual({
      boards: [zatsudan],
      board: zatsudan,
      entry: MY_PHRASES_SCREEN,
    })
    expect(moved.effects.at(-1)).toEqual({ type: 'bbsLoad', board: zatsudan })
    expect(moved.screenChanged).toBe(true)
    // 戻ると、押した画面へ
    expect(runMenuAction(moved.state, back).state.screen).toBe(MY_PHRASES_SCREEN)
  })

  it('板が 2 つ以上なら、板を選ぶ画面へ。選ぶとその板を読む。戻るは 板を選ぶ → 押した画面', () => {
    const moved = open([zatsudan, hobby])
    expect(moved.state.screen).toBe(BBS_BOARDS_SCREEN)
    expect(moved.effects.some((e) => e.type === 'bbsLoad')).toBe(false)
    const chosen = runMenuAction(moved.state, {
      id: 'bbs-board-1',
      label: '趣味',
      action: { type: 'bbsBoard', board: hobby },
    })
    expect(chosen.state.screen).toBe(BBS_SCREEN)
    expect(chosen.effects.at(-1)).toEqual({ type: 'bbsLoad', board: hobby })
    const up = runMenuAction(chosen.state, back)
    expect(up.state.screen).toBe(BBS_BOARDS_SCREEN)
    expect(runMenuAction(up.state, back).state.screen).toBe(MY_PHRASES_SCREEN)
  })

  it('投稿を押すと声で読むだけ(伝達欄・履歴・画面は変えない)。読み直す は今の板をもう一度読む', () => {
    const state = open([zatsudan]).state
    const read = runMenuAction(state, {
      id: 'bbs-post-0',
      label: 'こんにちは',
      action: { type: 'bbsRead', text: 'こんにちは' },
    })
    expect(read.effects).toEqual([{ type: 'readAloud', text: 'こんにちは' }])
    expect(read.state).toBe(state)
    expect(read.screenChanged).toBe(false)
    const reload = runMenuAction(state, {
      id: 'bbs-reload',
      label: '読み直す',
      action: { type: 'bbsReload' },
    })
    expect(reload.effects).toEqual([{ type: 'bbsLoad', board: zatsudan }])
    expect(reload.state.screen).toBe(BBS_SCREEN)
  })

  it('投稿を読む画面でも、緊急はいつもどおり 2 番目で、押すと緊急になる', () => {
    const state = open([zatsudan]).state
    const items = buildBbsMenu({ bbs: { view: { status: 'failed' } } })
    expect(items[1].action).toEqual({ type: 'emergency' })
    const raised = runMenuAction(state, items[1])
    expect(raised.state.emergencyActive).toBe(true)
  })
})

describe('検査(bbs のパネル)と、その文', () => {
  const withMyPhrases = (panels: Record<string, unknown>[]) => {
    const tree = standardTree('ja')
    return {
      ...tree,
      screens: tree.screens.map((s) => (s.id === MY_PHRASES_SCREEN ? { ...s, panels } : s)),
    }
  }
  const pattern = { type: 'pattern', label: '文を作る' }

  it('板の数・id の形・重なりはエラーで、何番目の板かを言う', () => {
    const result = checkPanels(
      withMyPhrases([
        pattern,
        { type: 'bbs', label: '掲示板', boards: [zatsudan, { id: 'BAD', name: 'x' }, zatsudan] },
      ]),
    )
    expect(result.doc).toBeNull()
    expect(result.errors.map(describeIssue)).toEqual([
      '画面『私の言葉』（myPhrases）の 2 番目のパネル: 2 番目の板の id BAD は、掲示板の板の公開 ID の形ではありません。github-9731ab06 のように、小文字の英数字と、- と 16 進の 8 字で書きます。',
      '画面『私の言葉』（myPhrases）の 2 番目のパネル: 3 番目の板の id github-9731ab06 が、同じパネルのほかの板と重なっています。',
    ])
    const none = checkPanels(withMyPhrases([pattern, { type: 'bbs', label: '掲示板', boards: [] }]))
    expect(none.errors.map(describeIssue)).toEqual([
      '画面『私の言葉』（myPhrases）の 2 番目のパネル: 掲示板の板が 0 個あります。板は 1 個から 6 個までにしてください。',
    ])
  })

  it('掲示板の入口は、外しても・動かしても警告しない(知らない人の投稿から本人を守るために外すのは正当)', () => {
    const board = { type: 'bbs', label: '掲示板', boards: [zatsudan] }
    const phrase = { type: 'phrase', id: 'mine', label: 'お茶', text: 'お茶をください。' }
    for (const panels of [[pattern], [board, pattern], [phrase, board, pattern]]) {
      const result = checkPanels(withMyPhrases(panels))
      expect(result.doc).not.toBeNull()
      expect(result.warnings).toEqual([])
    }
  })

  it('文を作る の入口が無いときは、今までどおり警告する(掲示板の入口だけ残しても)', () => {
    const board = { type: 'bbs', label: '掲示板', boards: [zatsudan] }
    const result = checkPanels(withMyPhrases([board]))
    expect(result.doc).not.toBeNull()
    expect(result.warnings.map((w) => w.code)).toEqual(['fixedPanelsChanged'])
    expect(result.warnings[0].detail).toMatchObject({ labels: '文を作る' })
  })
})
