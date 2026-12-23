import { describe, expect, it } from 'vitest'
import { KANA_LETTER_ROWS } from 'masumel'
import { PAIN_INTENSITY_WORDS } from '../phrases'
import { treeWith } from './panelKit'
import { PATTERN_SCREENS } from '../pattern'
import {
  SENTENCE_REGISTER_SCREEN,
  SENTENCE_SCREEN,
  PATIENT_SCREEN_IDS,
  PARENT_SCREEN,
  SCREEN_GUIDANCE,
  URGENT_DETAIL_LABELS,
  buildScreenBreadcrumb,
  buildHomeMenu,
  buildLettersRowMenu,
  buildMenu,
  buildUrgentDetailMenu,
  buildEmergencyReleaseMenu,
  type ScreenId,
  transmissionTone,
  BBS_BOARDS_SCREEN,
  BBS_PHRASES_SCREEN,
  BBS_SCREEN,
  BBS_WRITE_SCREEN,
} from '../menus'

const ALL_SCREENS: ScreenId[] = [...PATIENT_SCREEN_IDS]

const homeOptions = {}

describe('buildMenu の共通規則', () => {
  it('すべてのScreenIdでパンくずが完全な親経路と一致する', () => {
    const expectedBreadcrumbs: Record<ScreenId, string[]> = {
      home: ['ホーム'],
      urgentDetail: ['ホーム', '緊急'],
      emergencyRelease: ['ホーム', '緊急', '緊急を解除'],
      discomfort: ['ホーム', '不快'],
      discomfortOther: ['ホーム', '不快', '不快・その他'],
      discomfortMore: ['ホーム', '不快', '不快・その他', 'その他'],
      painLocation: ['ホーム', '不快', '痛い場所'],
      painHead: ['ホーム', '不快', '痛い場所', '頭・首'],
      painBack: ['ホーム', '不快', '痛い場所', '肩・背中・腰'],
      painBelly: ['ホーム', '不快', '痛い場所', 'おなか・お尻'],
      painArm: ['ホーム', '不快', '痛い場所', '腕・手'],
      painLeg: ['ホーム', '不快', '痛い場所', '脚・足'],
      painIntensity: ['ホーム', '不快', '痛い場所', '痛みの強さ'],
      reply: ['ホーム', '返事'],
      replyMore: ['ホーム', '返事', 'その他'],
      replyMore2: ['ホーム', '返事', 'その他', 'その他'],
      requests: ['ホーム', '要望'],
      requestsMore: ['ホーム', '要望', 'その他'],
      requestsMore2: ['ホーム', '要望', 'その他', 'その他'],
      // ホームの「その他」と、その下の気持ち・あいさつ・まわり・聞きたい(#203 段階 6)
      homeOther: ['ホーム', 'その他'],
      feelingsMain: ['ホーム', 'その他', '気持ち'],
      feelingsMore: ['ホーム', 'その他', '気持ち', 'その他'],
      greetingsMain: ['ホーム', 'その他', 'あいさつ'],
      greetingsMore: ['ホーム', 'その他', 'あいさつ', 'その他'],
      surroundingsMain: ['ホーム', 'その他', 'まわり'],
      surroundingsMore: ['ホーム', 'その他', 'まわり', 'その他'],
      questionsMain: ['ホーム', 'その他', '聞きたい'],
      questionsMore: ['ホーム', 'その他', '聞きたい', 'その他'],
      // 私の言葉(#239 段 3。文字盤で作った文の、定型文の既定の置き場)
      myPhrases: ['ホーム', 'その他', '私の言葉'],
      // パターン作文の段(#239 段 4)。入口は 私の言葉 の最後。いつ・どこ は できた文 から足す
      // (パターン作文から来た できた文 の親は どれだけ。標準の表は文字盤から来たときの親)
      [PATTERN_SCREENS.what]: ['ホーム', 'その他', '私の言葉', '何を'],
      [PATTERN_SCREENS.action]: ['ホーム', 'その他', '私の言葉', '何を', 'どうしたい'],
      [PATTERN_SCREENS.amount]: ['ホーム', 'その他', '私の言葉', '何を', 'どうしたい', 'どれだけ'],
      [PATTERN_SCREENS.when]: ['ホーム', 'その他', '文字盤', 'できた文', 'いつ'],
      [PATTERN_SCREENS.where]: ['ホーム', 'その他', '文字盤', 'できた文', 'どこ'],
      // 掲示板(#239 段 7)。入口は 私の言葉 の最後。標準の板は 1 つなので、板を選ぶ画面は通らない
      [BBS_BOARDS_SCREEN]: ['ホーム', 'その他', '私の言葉', '板を選ぶ'],
      [BBS_SCREEN]: ['ホーム', 'その他', '私の言葉', '掲示板'],
      [BBS_PHRASES_SCREEN]: ['ホーム', 'その他', '私の言葉', '掲示板', '定型文を選ぶ'],
      [BBS_WRITE_SCREEN]: ['ホーム', 'その他', '私の言葉', '掲示板', '書く前に確かめる'],
      // 文字盤は段階 6 でホームから「その他」の中へ移り、モールスは #239 段 3 で文字盤の中へ移った
      letters: ['ホーム', 'その他', '文字盤'],
      lettersRow: ['ホーム', 'その他', '文字盤', '文字盤・文字'],
      // できた文と登録する場所(#239 段 3)は、文字盤の「確定」の次
      [SENTENCE_SCREEN]: ['ホーム', 'その他', '文字盤', 'できた文'],
      [SENTENCE_REGISTER_SCREEN]: ['ホーム', 'その他', '文字盤', 'できた文', '登録する場所'],
      morse: ['ホーム', 'その他', '文字盤', 'モールス入力'],
    }

    for (const screen of PATIENT_SCREEN_IDS) {
      expect(
        buildScreenBreadcrumb(screen).map((item) => item.title),
        screen,
      ).toEqual(expectedBreadcrumbs[screen])
    }
  })

  it('すべてのScreenIdのパンくずはhomeから始まり、最終画面まで親定義をたどる', () => {
    for (const screen of PATIENT_SCREEN_IDS) {
      const breadcrumb = buildScreenBreadcrumb(screen)
      expect(breadcrumb[0].title).toBe('ホーム')
      expect(breadcrumb.at(-1)).toBeDefined()
      expect(breadcrumb.length).toBeGreaterThanOrEqual(1)
      if (screen === 'home') expect(breadcrumb).toEqual([{ title: 'ホーム' }])
    }
  })

  it('動的画面のパンくずは採用した痛みの場所・文字盤の行を含む', () => {
    expect(buildScreenBreadcrumb('painIntensity', { painLabel: '胸' })).toEqual([
      { title: 'ホーム', screen: 'home' },
      { title: '不快', screen: 'discomfort' },
      { title: '胸', screen: 'painLocation' },
      { title: '痛みの強さ' },
    ])
    // 細かい部位から強さへ来たときは、場所ラベルの移動先がまとまりの画面になる(#203 段階 5)
    expect(
      buildScreenBreadcrumb('painIntensity', { painLabel: '頭', painFrom: 'painHead' }),
    ).toEqual([
      { title: 'ホーム', screen: 'home' },
      { title: '不快', screen: 'discomfort' },
      { title: '頭', screen: 'painHead' },
      { title: '痛みの強さ' },
    ])
    expect(buildScreenBreadcrumb('lettersRow', { letterRowLabel: 'あ行' })).toEqual([
      { title: 'ホーム', screen: 'home' },
      { title: 'その他', screen: 'homeOther' },
      { title: '文字盤', screen: 'letters' },
      { title: 'あ行' },
      { title: '文字盤・文字' },
    ])
  })

  it('home: 先頭項目は緊急である', () => {
    expect(buildMenu('home', homeOptions)[0].action).toEqual({ type: 'emergency' })
  })

  it.each(
    ALL_SCREENS.filter(
      (screen) => screen !== 'home' && screen !== 'urgentDetail' && screen !== 'emergencyRelease',
    ),
  )('%s: 通常下位画面の先頭は戻る、2番目は緊急である', (screen) => {
    const items = buildMenu(screen, homeOptions)
    expect(items[0].action).toEqual({ type: 'back' })
    expect(items[1].action).toEqual({ type: 'emergency' })
  })

  it('urgentDetail: 成立済みの緊急タイルを重複させず、先頭は戻る', () => {
    const items = buildMenu('urgentDetail', homeOptions)
    expect(items[0].action).toEqual({ type: 'back' })
    expect(items.some((item) => item.action.type === 'emergency')).toBe(false)
  })

  it('emergencyRelease: 成立済みの緊急タイルを置かず、戻る→解除するの2項目で、解除するだけが解除アクション(Issue #108)', () => {
    const items = buildMenu('emergencyRelease', homeOptions)
    expect(items.map((item) => item.label)).toEqual(['戻る', '解除する'])
    expect(items[0].action).toEqual({ type: 'back' })
    expect(items[1]).toMatchObject({
      id: 'emergency-release',
      action: { type: 'emergencyRelease' },
    })
    expect(items.some((item) => item.action.type === 'emergency')).toBe(false)
    expect(buildEmergencyReleaseMenu()).toEqual(items)
    expect(SCREEN_GUIDANCE.emergencyRelease).toBe(
      '緊急を解除するときは「解除する」を選んでください。',
    )
  })

  it('全 ScreenId が案内文を持ち、画面列挙と親定義から漏れない', () => {
    for (const screen of PATIENT_SCREEN_IDS) {
      expect(SCREEN_GUIDANCE[screen]).toMatch(/。$/)
      if (screen !== 'home') expect(PARENT_SCREEN[screen]).toBeDefined()
    }
  })

  // 文字盤の行段階(letters)は14項目の専用格子(15セル)。ホームはモールスの有無にかかわらず常に 8 項目。
  // それ以外の画面は標準の8セルに収まる(§4.6 / Issue #121 / Issue #127 / #203 段階 6)。
  it.each(ALL_SCREENS.filter((s) => s !== 'letters' && s !== 'home'))(
    '%s: 項目数は8以内である',
    (screen) => {
      const items = buildMenu(screen, { morseEnabled: true })
      expect(items.length).toBeLessThanOrEqual(8)
    },
  )

  it('home: モールスの有無にかかわらず常に 8 項目(#203 段階 6。旧: モールス使用時は 9 項目)', () => {
    expect(buildMenu('home')).toHaveLength(8)
    expect(buildMenu('home', { morseEnabled: false })).toHaveLength(8)
    expect(buildMenu('home', { morseEnabled: true })).toHaveLength(8)
  })

  it('letters: 項目数は15以内である(Issue #121)', () => {
    expect(buildMenu('letters', homeOptions).length).toBeLessThanOrEqual(15)
  })
})

describe('本人画面の階層構造', () => {
  const expectedScreens: ScreenId[] = [
    'home',
    'urgentDetail',
    'emergencyRelease',
    'discomfort',
    'discomfortOther',
    'discomfortMore',
    'painLocation',
    'painHead',
    'painBack',
    'painBelly',
    'painArm',
    'painLeg',
    'painIntensity',
    'reply',
    'replyMore',
    'replyMore2',
    'requests',
    'requestsMore',
    'requestsMore2',
    'homeOther',
    'feelingsMain',
    'feelingsMore',
    'greetingsMain',
    'greetingsMore',
    'surroundingsMain',
    'surroundingsMore',
    'questionsMain',
    'questionsMore',
    'myPhrases',
    PATTERN_SCREENS.what,
    PATTERN_SCREENS.action,
    PATTERN_SCREENS.amount,
    PATTERN_SCREENS.when,
    PATTERN_SCREENS.where,
    BBS_BOARDS_SCREEN,
    BBS_SCREEN,
    BBS_PHRASES_SCREEN,
    BBS_WRITE_SCREEN,
    'letters',
    'lettersRow',
    SENTENCE_SCREEN,
    SENTENCE_REGISTER_SCREEN,
    'morse',
  ]

  const expectedParents: Record<Exclude<ScreenId, 'home'>, ScreenId> = {
    urgentDetail: 'home',
    emergencyRelease: 'urgentDetail',
    discomfort: 'home',
    discomfortOther: 'discomfort',
    discomfortMore: 'discomfortOther',
    painLocation: 'discomfort',
    painHead: 'painLocation',
    painBack: 'painLocation',
    painBelly: 'painLocation',
    painArm: 'painLocation',
    painLeg: 'painLocation',
    painIntensity: 'painLocation',
    reply: 'home',
    replyMore: 'reply',
    replyMore2: 'replyMore',
    requests: 'home',
    requestsMore: 'requests',
    requestsMore2: 'requestsMore',
    homeOther: 'home',
    feelingsMain: 'homeOther',
    feelingsMore: 'feelingsMain',
    greetingsMain: 'homeOther',
    greetingsMore: 'greetingsMain',
    surroundingsMain: 'homeOther',
    surroundingsMore: 'surroundingsMain',
    questionsMain: 'homeOther',
    questionsMore: 'questionsMain',
    myPhrases: 'homeOther',
    [PATTERN_SCREENS.what]: 'myPhrases',
    [PATTERN_SCREENS.action]: PATTERN_SCREENS.what,
    [PATTERN_SCREENS.amount]: PATTERN_SCREENS.action,
    [PATTERN_SCREENS.when]: SENTENCE_SCREEN,
    [PATTERN_SCREENS.where]: SENTENCE_SCREEN,
    [BBS_BOARDS_SCREEN]: 'myPhrases',
    [BBS_SCREEN]: 'myPhrases',
    [BBS_PHRASES_SCREEN]: BBS_SCREEN,
    [BBS_WRITE_SCREEN]: BBS_SCREEN,
    letters: 'homeOther',
    lettersRow: 'letters',
    [SENTENCE_SCREEN]: 'letters',
    [SENTENCE_REGISTER_SCREEN]: SENTENCE_SCREEN,
    morse: 'letters',
  }

  it('仕様書の全 ScreenId と親マップを過不足なく列挙する', () => {
    expect(PATIENT_SCREEN_IDS).toEqual(expectedScreens)
    expect(PARENT_SCREEN).toEqual(expectedParents)
    expect(Object.keys(PARENT_SCREEN)).toEqual(
      expectedScreens.filter((screen) => screen !== 'home'),
    )
  })

  it.each(expectedScreens.filter((screen) => screen !== 'home'))(
    '%s: 親をたどると循環せず home へ到達する',
    (start) => {
      const visited = new Set<ScreenId>()
      let current: ScreenId = start

      while (current !== 'home') {
        expect(visited.has(current), `${start} からの親経路が ${current} で循環`).toBe(false)
        visited.add(current)
        const parent: ScreenId | undefined = PARENT_SCREEN[current]
        expect(parent, `${current} の親が未定義`).toBeDefined()
        expect(expectedScreens, `${current} の親 ${parent} が未知の ScreenId`).toContain(parent)
        current = parent as ScreenId
      }
    },
  )
})

describe('urgentDetail の選択済み候補除外', () => {
  // 末尾の「緊急を解除」(Issue #108)は候補ではなく遷移項目なので、候補の除外検査からは外す
  const labels = (selectedDetails?: readonly string[]) =>
    buildUrgentDetailMenu(selectedDetails)
      .filter((item) => item.id !== 'emergency-release-nav')
      .map((item) => item.label)

  it.each([
    ['未設定', undefined, ['戻る', ...URGENT_DETAIL_LABELS]],
    ['0件', [], ['戻る', ...URGENT_DETAIL_LABELS]],
    ['1件', ['苦しい'], ['戻る', '息ができない', '胸が痛い', '吐きそう', '痛い', '管が抜けた']],
    ['4件', URGENT_DETAIL_LABELS.slice(0, 4), ['戻る', '痛い', '管が抜けた']],
    ['5件', URGENT_DETAIL_LABELS.slice(0, 5), ['戻る', '管が抜けた']],
    ['全件', URGENT_DETAIL_LABELS, ['戻る']],
  ] as const)('%s選択済みなら未選択候補だけを元の順序で返す', (_case, selected, expected) => {
    expect(labels(selected)).toEqual(expected)
  })

  it('未知値と重複値は候補を余分に除外せず、既知の選択済みだけを1件除く', () => {
    expect(labels(['苦しい', '苦しい', '未知の状態', ''])).toEqual([
      '戻る',
      '息ができない',
      '胸が痛い',
      '吐きそう',
      '痛い',
      '管が抜けた',
    ])
  })

  it('残る候補はすべて emergencyDetail で、戻るだけの境界では詳細アクションがない', () => {
    const remaining = buildUrgentDetailMenu(['苦しい', '痛い', '息ができない', '吐きそう'])
    expect(remaining[0].action).toEqual({ type: 'back' })
    expect(remaining.slice(1, -1).map((item) => item.action)).toEqual([
      { type: 'emergencyDetail', label: '胸が痛い' },
      { type: 'emergencyDetail', label: '管が抜けた' },
    ])
    // 候補を全部選んだ後は、戻ると緊急を解除への入口だけが残る
    expect(buildUrgentDetailMenu(URGENT_DETAIL_LABELS).map((item) => item.action)).toEqual([
      { type: 'back' },
      { type: 'navigate', screen: 'emergencyRelease' },
    ])
  })

  it('末尾に「緊急を解除」への遷移項目があり、候補の選択状況によらず残る。これ自体は解除しない(Issue #108)', () => {
    for (const selected of [undefined, [], URGENT_DETAIL_LABELS]) {
      const items = buildUrgentDetailMenu(selected)
      const last = items.at(-1)
      expect(last).toMatchObject({
        id: 'emergency-release-nav',
        label: '緊急を解除',
        action: { type: 'navigate', screen: 'emergencyRelease' },
      })
      expect(items.some((item) => item.action.type === 'emergencyRelease')).toBe(false)
    }
  })
})

describe('戻る先(PARENT_SCREEN)', () => {
  it('painLocation の戻る先は discomfort', () => {
    expect(PARENT_SCREEN.painLocation).toBe('discomfort')
  })

  it('discomfortOther の戻る先は discomfort', () => {
    expect(PARENT_SCREEN.discomfortOther).toBe('discomfort')
  })

  it.each(['urgentDetail', 'reply', 'requests', 'homeOther'] as const)(
    '%s の戻る先は home',
    (screen) => {
      expect(PARENT_SCREEN[screen]).toBe('home')
    },
  )

  it.each([
    'feelingsMain',
    'greetingsMain',
    'surroundingsMain',
    'questionsMain',
    'myPhrases',
    'letters',
  ] as const)('%s の戻る先は homeOther(ホームの「その他」。#203 段階 6・#239 段 3)', (screen) => {
    expect(PARENT_SCREEN[screen]).toBe('homeOther')
  })

  it.each([SENTENCE_SCREEN, 'morse'] as const)(
    '%s の戻る先は文字盤の行(letters。#239 段 3)',
    (screen) => {
      expect(PARENT_SCREEN[screen]).toBe('letters')
    },
  )

  it.each(['lettersRow'] as const)('%s の戻る先は letters(行段階)', (screen) => {
    expect(PARENT_SCREEN[screen]).toBe('letters')
  })
})

describe('ホームの並び順(安全の優先順位 §2 の回帰テスト)', () => {
  it('緊急→もう一度→はい→いいえ→返事→不快→要望→その他の順になる(Issue #93/#123・#203 段階 6)', () => {
    // 文字盤・モールスは段階 6 で「その他」の中へ移り、ホームは常にこの 8 項目
    for (const morseEnabled of [true, false]) {
      const items = buildHomeMenu({ morseEnabled })
      expect(items.map((item) => item.label)).toEqual([
        '緊急',
        'もう一度',
        'はい',
        'いいえ',
        '返事',
        '不快',
        '要望',
        'その他',
      ])
    }
  })

  it('もう一度は緊急の次に常設され、repeat アクションを持つ(Issue #123)', () => {
    for (const morseEnabled of [true, false]) {
      const items = buildHomeMenu({ morseEnabled })
      expect(items[1]).toMatchObject({
        id: 'repeat',
        label: 'もう一度',
        action: { type: 'repeat' },
      })
    }
  })

  it('取り消しの項目・アクションはどの条件でも無い(Issue #125)', () => {
    for (const morseEnabled of [true, false]) {
      const items = buildHomeMenu({ morseEnabled })
      expect(items.map((i) => i.id)).not.toContain('undo')
      expect(items.map((i) => String(i.action.type))).not.toContain('undo')
      expect(items.map((i) => i.label)).not.toContain('取り消し')
    }
  })

  it('要望はホームから直接開く(階層を増やさない)。返事の中に要望の入口はない(Issue #93)', () => {
    const home = buildHomeMenu()
    expect(home.find((i) => i.id === 'requests-nav')?.action).toEqual({
      type: 'navigate',
      screen: 'requests',
    })
    const reply = buildMenu('reply')
    expect(reply.some((i) => i.label === '要望')).toBe(false)
  })
})

describe('Issue #3 追加指示: navigate タイルの予告(preview)', () => {
  it('不快タイルの予告は遷移先(discomfort)の戻る・緊急を除いた先頭項目から自動生成される', () => {
    const items = buildHomeMenu()
    const discomfortTile = items.find((item) => item.id === 'discomfort-nav')
    // 戻る・緊急を除いてちょうど6項目(痛い・苦しい・息ができない・痰・体の向き・その他)なので「…」なし(Issue #74)
    expect(discomfortTile?.preview).toBe(
      '痛い・苦しい・息ができない・痰を取ってほしい・体の向きを変えたい・その他',
    )
  })

  it('返事タイルの予告は遷移先(reply)から自動生成される', () => {
    const items = buildHomeMenu()
    const replyTile = items.find((item) => item.id === 'reply-nav')
    // 項目は6件(上限6以下)なので全項目を名前で並べ、「…」は付けない(Issue #74)
    expect(replyTile?.preview).toBe('続けて・やめて・変えて・待って・わからない・その他')
  })

  it('要望タイルの予告は遷移先(requests)の既定フレーズから自動生成される(Issue #93)', () => {
    const items = buildHomeMenu()
    const tile = items.find((item) => item.id === 'requests-nav')
    expect(tile?.preview).toBe('来てほしい・助けて・トイレ・おむつを替えてほしい・眠りたい・その他')
  })

  it('ホームの「その他」タイルの予告は遷移先(homeOther)から自動生成される(#203 段階 6・#239 段 3)', () => {
    // 中身 6 項目がちょうど上限なので「…」なし。モールスの入口は文字盤の中なので、設定で変わらない
    for (const morseEnabled of [true, false]) {
      const tile = buildHomeMenu({ morseEnabled }).find((item) => item.id === 'home-other-nav')
      expect(tile?.preview).toBe('気持ち・あいさつ・まわり・聞きたい・私の言葉・文字盤')
    }
  })

  it('文字盤タイルの予告は遷移先(letters)から自動生成される', () => {
    // 段階 6 で文字盤タイルは「その他」の画面(homeOther)の中へ移った
    const items = buildMenu('homeOther', { morseEnabled: true })
    const lettersTile = items.find((item) => item.id === 'letters-nav')
    // 行段階の先頭が「1字消す」になったため、予告にも先頭で出る(Issue #121)
    expect(lettersTile?.preview).toBe('1字消す・あ行・か行・さ行・た行・な行…')
  })

  it('項目数が上限(6)以下なら全項目を並べ「…」を付けない。遷移項目も名前で並べ矢印は付けない(Issue #74)', () => {
    const items = buildMenu('reply')
    const sixOrLess = items.filter(
      (i) => i.action.type !== 'emergency' && i.action.type !== 'back',
    ).length
    expect(sixOrLess).toBeLessThanOrEqual(6)
    const home = buildHomeMenu()
    const preview = home.find((i) => i.id === 'reply-nav')?.preview ?? ''
    expect(preview.endsWith('…')).toBe(false)
    expect(preview).not.toMatch(/→/)
  })

  it('ちょうど上限(6項目)は「…」なし、7項目になると先頭6項目＋「…」(Issue #74)', () => {
    // 予告の対象は「その他」の先に遷移項目を持たない画面にする(段階 4 で要望には末尾の
    // 「その他」が付いたため、discomfortMore を対象にする)
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => ({ id: x, label: x, text: x }))
    const exact = buildMenu('discomfortOther', { tree: treeWith({ discomfortMore: six }) }).find(
      (i) => i.id === 'discomfort-more-nav',
    )
    expect(exact?.preview).toBe('a・b・c・d・e・f')
    const seven = [...six, { id: 'g', label: 'g', text: 'g' }]
    const over = buildMenu('discomfortOther', { tree: treeWith({ discomfortMore: seven }) }).find(
      (i) => i.id === 'discomfort-more-nav',
    )
    expect(over?.preview).toBe('a・b・c・d・e・f…')
  })

  it('message/emergency/back などの navigate 以外のアイテムは preview を持たない', () => {
    const items = buildHomeMenu()
    for (const item of items) {
      if (item.action.type !== 'navigate') {
        expect(item.preview).toBeUndefined()
      }
    }
  })
})

describe('文字盤(§4.6)', () => {
  it('清音46字 + 長音「ー」を過不足なく持ち、濁点・半濁点・小書きを含まない', () => {
    const all = KANA_LETTER_ROWS.flatMap((row) => row.chars)
    expect(all).toHaveLength(47)
    expect(new Set(all).size).toBe(47)
    expect(all).toContain('ー')
    expect(all.join('')).toBe(
      'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんー',
    )
  })

  it('わ行は わ・を・ん・ー', () => {
    expect(KANA_LETTER_ROWS[9].chars).toEqual(['わ', 'を', 'ん', 'ー'])
  })

  it('行段階: 戻る→緊急→1字消す→あ〜わ行→確定(Issue #121)', () => {
    const labels = buildMenu('letters', homeOptions).map((item) => item.label)
    expect(labels).toEqual([
      '戻る',
      '緊急',
      '1字消す',
      ...KANA_LETTER_ROWS.map((row) => row.name),
      '確定',
    ])
  })

  it('文字段階: 戻る→緊急→その行の文字(8項目以内)', () => {
    KANA_LETTER_ROWS.forEach((row, index) => {
      const items = buildLettersRowMenu(index)
      expect(items.map((item) => item.label)).toEqual(['戻る', '緊急', ...row.chars])
      expect(items.length).toBeLessThanOrEqual(8)
    })
  })

  it('全行を選び直したときも、その行だけの文字候補と採用アクションを作る', () => {
    KANA_LETTER_ROWS.forEach((row, index) => {
      const items = buildLettersRowMenu(index)
      expect(
        items.slice(2).map((item) => item.label),
        row.name,
      ).toEqual(row.chars)
      expect(
        items.slice(2).map((item) => item.action),
        row.name,
      ).toEqual(row.chars.map((char) => ({ type: 'letterAppend', char })))
    })
    expect(
      buildLettersRowMenu(undefined)
        .slice(2)
        .map((item) => item.label),
    ).toEqual(KANA_LETTER_ROWS[0].chars)
  })

  it('行段階は14項目で、はい・いいえへの入口と lettersYesNo 画面を持たない(Issue #95)', () => {
    const items = buildMenu('letters', homeOptions)
    expect(items).toHaveLength(14)
    expect(items.some((item) => item.label === 'はい・いいえ')).toBe(false)
    expect(
      items.some(
        (item) => item.action.type === 'navigate' && String(item.action.screen) === 'lettersYesNo',
      ),
    ).toBe(false)
    expect(PATIENT_SCREEN_IDS as readonly string[]).not.toContain('lettersYesNo')
    expect(Object.keys(PARENT_SCREEN)).not.toContain('lettersYesNo')
  })
})

describe('モールス入力(Issue #14・#203 段階 6・#239 段 3)', () => {
  it('ホームにはモールスの入口を出さない(「その他」の中へ移った)', () => {
    for (const morseEnabled of [true, false]) {
      const items = buildMenu('home', { morseEnabled })
      expect(items.some((i) => i.id === 'morse-nav')).toBe(false)
      expect(items).toHaveLength(8)
    }
  })

  it('ホームの「その他」の並びは、モールスの設定で変わらない(モールスの入口は文字盤の中。#239 段 3)', () => {
    for (const morseEnabled of [true, false]) {
      expect(buildMenu('homeOther', { morseEnabled }).map((i) => i.label)).toEqual([
        '戻る',
        '緊急',
        '気持ち',
        'あいさつ',
        'まわり',
        '聞きたい',
        '私の言葉',
        '文字盤',
      ])
    }
  })

  it('有効にすると、文字盤の行を選ぶ画面の最後(確定の後ろ)に入口が出て、ほかの位置は変わらない(#239 段 3)', () => {
    const on = buildMenu('letters', { morseEnabled: true })
    expect(on).toHaveLength(15)
    expect(on.at(-1)?.id).toBe('morse-nav')
    expect(on.at(-1)?.label).toBe('モールス')
    expect(on.at(-2)?.id).toBe('commit')
  })

  it('無効にすると入口は出ず、末尾が空きマスになるだけで、文字盤のほかの位置は動かない(#239 段 3)', () => {
    const on = buildMenu('letters', { morseEnabled: true })
    const off = buildMenu('letters', { morseEnabled: false })
    expect(off.some((i) => i.id === 'morse-nav')).toBe(false)
    expect(off).toHaveLength(14)
    // 先頭から確定までの並び・添字は ON のときと完全に同じ
    expect(off.map((i) => i.label)).toEqual(on.slice(0, -1).map((i) => i.label))
  })

  it('モールス画面は戻る・緊急だけを構造として持ち、戻る先は文字盤の行', () => {
    const items = buildMenu('morse', homeOptions)
    expect(items.map((i) => i.action.type)).toEqual(['back', 'emergency'])
    expect(PARENT_SCREEN.morse).toBe('letters')
  })
})

describe('痛みの強さ・返事/要望・気分(Issue #12・#203 段階 3)', () => {
  const chest = { label: '胸', text: '胸が痛いです', tone: 'urgent' as const }
  const head = { label: '頭', text: '頭が痛いです' }

  it('痛い場所を選ぶと強さの画面へ進む(場所だけでは伝達しない)', () => {
    // 痛い画面(#203 段階 5): まとまりへの遷移と胸だけが並び、胸は直接強さへ進む
    const items = buildMenu('painLocation', homeOptions)
    expect(items.slice(2).map((i) => i.label)).toEqual([
      '頭・首',
      '胸',
      '肩・背中・腰',
      'おなか・お尻',
      '腕・手',
      '脚・足',
    ])
    expect(items.find((i) => i.label === '胸')?.action).toEqual({
      type: 'painLocation',
      label: '胸',
      text: '胸が痛いです。',
      tone: 'urgent',
    })
    // 細かい部位は、どれも選ぶと強さの画面へ進む
    for (const screen of ['painHead', 'painBack', 'painBelly', 'painArm', 'painLeg'] as const) {
      const sites = buildMenu(screen, homeOptions).slice(2)
      expect(sites, screen).toHaveLength(6)
      for (const item of sites) expect(item.action.type, screen).toBe('painLocation')
    }
  })

  it('強さの画面: 戻る→緊急→場所だけ→少し→かなり→とても(8項目以内)', () => {
    const items = buildMenu('painIntensity', { ...homeOptions, pain: head })
    expect(items.map((i) => i.label)).toEqual([
      '戻る',
      '緊急',
      '場所だけ',
      '少し',
      'かなり',
      'とても',
    ])
    expect(items.length).toBeLessThanOrEqual(8)
  })

  it('強さの画面の伝達文: 胸→とても = 胸がとても痛いです(緊急色)', () => {
    const items = buildMenu('painIntensity', { ...homeOptions, pain: chest })
    const text = (label: string) => {
      const item = items.find((i) => i.label === label)
      return item?.action.type === 'message' ? item.action : null
    }
    // 赤い項目は、帯の「伝えた状態:」に入れる文(伝える文から「です」を除いた形)を持つ(#203)
    expect(text('とても')).toEqual({
      type: 'message',
      text: '胸がとても痛いです',
      tone: 'urgent',
      detail: '胸がとても痛い',
    })
    expect(text('かなり')?.text).toBe('胸がかなり痛いです')
    expect(text('少し')?.text).toBe('胸が少し痛いです')
    expect(text('場所だけ')?.text).toBe('胸が痛いです')
  })

  it('痛みの強さは未設定時に選択候補を出さず、場所の選び直し後は全候補の文面を更新する', () => {
    expect(buildMenu('painIntensity', homeOptions).map((item) => item.label)).toEqual([
      '戻る',
      '緊急',
    ])

    const items = buildMenu('painIntensity', {
      ...homeOptions,
      pain: { label: 'おなか', text: 'おなかが痛いです' },
    })
    expect(items.slice(2).map((item) => item.label)).toEqual([
      '場所だけ',
      ...Object.values(PAIN_INTENSITY_WORDS),
    ])
    expect(items.slice(2).map((item) => item.action)).toEqual([
      { type: 'message', text: 'おなかが痛いです', tone: undefined },
      { type: 'message', text: 'おなかが少し痛いです', tone: undefined },
      { type: 'message', text: 'おなかがかなり痛いです', tone: undefined },
      {
        type: 'message',
        text: 'おなかがとても痛いです',
        tone: 'urgent',
        detail: 'おなかがとても痛い',
      },
    ])
  })

  it('「とても」は緊急色、場所の色(胸=緊急色)は少し/かなり/場所だけにも引き継ぐ', () => {
    const head1 = buildMenu('painIntensity', { ...homeOptions, pain: head })
    const tone = (items: typeof head1, label: string) => {
      const item = items.find((i) => i.label === label)
      return item ? transmissionTone(item.action) : undefined
    }
    expect(tone(head1, 'とても')).toBe('urgent')
    expect(tone(head1, '少し')).toBe('neutral')
    const chest1 = buildMenu('painIntensity', { ...homeOptions, pain: chest })
    expect(tone(chest1, '少し')).toBe('urgent')
    expect(tone(chest1, '場所だけ')).toBe('urgent')
  })

  it('場所が未選択でも、強さの画面は戻る・緊急を持つ', () => {
    const items = buildMenu('painIntensity', homeOptions)
    expect(items.map((i) => i.action.type)).toEqual(['back', 'emergency'])
  })

  it('強さの画面の戻る先は痛い場所', () => {
    expect(PARENT_SCREEN.painIntensity).toBe('painLocation')
  })

  it('返事: 戻る→緊急→続けて→やめて→変えて→待って→わからない→その他(8項目。要望の入口は置かない)', () => {
    const items = buildMenu('reply', homeOptions)
    expect(items.map((i) => i.label)).toEqual([
      '戻る',
      '緊急',
      '続けて',
      'やめて',
      '変えて',
      '待って',
      'わからない',
      'その他',
    ])
    expect(items.length).toBeLessThanOrEqual(8)
  })

  it('続けて・やめて・変えて は、はい・いいえと同じく編集できない固定項目(編集内容の影響を受けない)', () => {
    const tree = treeWith({ moodRequest: [], feelings: [] })
    const items = buildMenu('reply', { ...homeOptions, tree })
    expect(items.slice(2, 5).map((i) => i.label)).toEqual(['続けて', 'やめて', '変えて'])
    const texts = items.slice(2, 5).map((i) => (i.action.type === 'message' ? i.action.text : null))
    expect(texts).toEqual(['続けてください。', 'やめてください。', '変えてください。'])
  })

  it('要望はホーム直下、気持ちは その他 › 気持ち(段階 6 で移った。助けて(赤)が先頭)', () => {
    expect(PARENT_SCREEN.requests).toBe('home')
    expect(PARENT_SCREEN.feelingsMain).toBe('homeOther')
    expect(buildMenu('requests', homeOptions).map((i) => i.label)).toEqual([
      '戻る',
      '緊急',
      '来てほしい',
      '助けて',
      'トイレ',
      'おむつを替えてほしい',
      '眠りたい',
      'その他',
    ])
    expect(buildMenu('feelingsMain', homeOptions).map((i) => i.label)).toEqual([
      '戻る',
      '緊急',
      '助けて',
      '不安',
      'さみしい',
      'こわい',
      'つらい',
      'その他',
    ])
  })
})

describe('アイコンは項目の id でなく icon(種類)で決まる(Issue #194)', () => {
  it('痛い場所の細かい部位「背中」(id back)のアイコンは part-back-part で、「戻る」の back とは別キー(段階 7)', () => {
    const items = buildMenu('painBack', {})
    const backPhrase = items.find((i) => i.label === '背中')
    expect(backPhrase?.id).toBe('back')
    // 段階 7 で §6.2 の割り当てが入り、背中はフレーズの icon フィールドで part-back-part を持つ。
    // id が 'back' でも「戻る」のキーにはならない(id では決めない。#194 は維持)
    expect(backPhrase?.icon).toBe('part-back-part')
    expect(backPhrase?.icon).not.toBe('back')
    expect(items.find((i) => i.label === '戻る')?.icon).toBe('back')
  })

  it('介助者が追加したフレーズの id が icon キーと同じでも、アイコンは付かない', () => {
    const keys = [
      'emergency',
      'repeat',
      'yes',
      'no',
      'reply',
      'more',
      'discomfort',
      'requests',
      'back',
    ]
    const tree = treeWith({
      discomfort: keys.map((id) => ({ id, label: `x${id}`, text: `${id}。` })),
    })
    const items = buildMenu('discomfort', { tree })
    for (const id of keys) {
      const it = items.find((i) => i.label === `x${id}`)
      expect(it, id).toBeDefined()
      expect(it?.icon, id).toBeUndefined()
    }
  })

  it('ホームのシステム項目と全下位画面の「戻る」は従来どおりアイコンを持つ', () => {
    const home = buildHomeMenu({ morseEnabled: true })
    expect(home.map((i) => [i.id, i.icon])).toEqual([
      ['emergency', 'emergency'],
      ['repeat', 'repeat'],
      ['yes', 'yes'],
      ['no', 'no'],
      // 段階 7: 返事は comfort(廃止)でなく reply、その他は more を持つ(§6.2)。
      // どちらも絵は未採用なので、画面にはまだ出ない(TileIcon が何も描かない)
      ['reply-nav', 'reply'],
      ['discomfort-nav', 'discomfort'],
      ['requests-nav', 'requests'],
      ['home-other-nav', 'more'],
    ])
    // 文字盤のアイコンは「その他」の画面で、モールスのアイコンは文字盤の中で、従来どおり付く
    const other = buildMenu('homeOther', { morseEnabled: true })
    expect(other.find((i) => i.id === 'letters-nav')?.icon).toBe('letters')
    const letters = buildMenu('letters', { morseEnabled: true })
    expect(letters.find((i) => i.id === 'morse-nav')?.icon).toBe('morse')
    for (const screen of ALL_SCREENS.filter((s) => s !== 'home')) {
      expect(buildMenu(screen, {}).find((i) => i.action.type === 'back')?.icon, screen).toBe('back')
    }
  })
})
