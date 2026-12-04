// #203 段階 3(返事)のテスト設計に基づく追加テスト。
// 既存の menus.test.ts / phrases.test.ts で満たされている観点(TC-01, TC-12/13, TC-18, TC-19, TC-24)は
// ここでは重複させない。
import { describe, expect, it } from 'vitest'
import {
  PATIENT_SCREEN_IDS,
  SCREEN_GUIDANCE,
  buildMenu,
  type MenuItem,
  type ScreenId,
} from '../menus'
import {
  DEFAULT_PHRASES,
  MAX_PHRASES_PER_GROUP,
  PHRASE_GROUPS,
  PHRASE_GROUP_SCREEN,
  normalizePhraseSets,
  phrasesFor,
  type Phrase,
  type PhraseGroup,
  type PhraseSets,
} from '../phrases'
import { normalizeSettings } from '../settings'

const labels = (items: MenuItem[]) => items.map((i) => i.label)
const texts = (items: MenuItem[]) =>
  items.map((i) => (i.action.type === 'message' ? i.action.text : null))

describe('TC-02: 返事 3 画面の案内文', () => {
  it.each(['reply', 'replyMore', 'replyMore2'] as const)(
    '%s の案内は「聞かれたことへの返事を選んでください。」',
    (screen) => {
      expect(SCREEN_GUIDANCE[screen]).toBe('聞かれたことへの返事を選んでください。')
    },
  )
})

describe('TC-03: buildMenu(replyMore) の並びと文', () => {
  it('戻る・緊急・編集できる 5 語・その他 の順で、文は menu-tree §2 のとおり。最後は replyMore2 へ進む', () => {
    const items = buildMenu('replyMore')
    expect(labels(items)).toEqual([
      '戻る',
      '緊急',
      'まちがえた',
      '大丈夫',
      'もう一度言って',
      'ゆっくり話して',
      '聞き方を変えて',
      'その他',
    ])
    expect(texts(items.slice(2, 7))).toEqual([
      'いまのは間違いです。',
      '大丈夫です。',
      'もう一度言ってください。',
      'ゆっくり話してください。',
      'ほかの聞き方をしてください。',
    ])
    expect(items.at(-1)?.action).toEqual({ type: 'navigate', screen: 'replyMore2' })
  })
})

describe('TC-04: buildMenu(replyMore2) の並びと文', () => {
  it('戻る・緊急・編集できる 6 語だけで、これ以上は進まない(navigate を持たない)', () => {
    const items = buildMenu('replyMore2')
    expect(labels(items)).toEqual([
      '戻る',
      '緊急',
      'あとで',
      'どちらでもない',
      '任せる',
      '考えさせて',
      '少し',
      'たくさん',
    ])
    expect(texts(items.slice(2))).toEqual([
      'あとでお願いします。',
      'どちらでもありません。',
      'お任せします。',
      '考えさせてください。',
      '少しです。',
      'たくさんです。',
    ])
    expect(items.some((i) => i.action.type === 'navigate')).toBe(false)
  })
})

describe('TC-05: 押す回数(ホーム→返事→その他→その他→言葉 = 4 回で上限以内)', () => {
  it('遷移 3 回 + 伝達 1 回 = 4 回', () => {
    let screen: ScreenId = 'home'
    let presses = 0
    for (const target of ['reply', 'replyMore', 'replyMore2'] as const) {
      const nav = buildMenu(screen).find(
        (i) => i.action.type === 'navigate' && i.action.screen === target,
      )
      expect(nav, `${screen} → ${target}`).toBeDefined()
      presses += 1
      screen = target
    }
    const message = buildMenu(screen).find((i) => i.action.type === 'message')
    expect(message).toBeDefined()
    presses += 1
    expect(presses).toBe(4)
    expect(presses).toBeLessThanOrEqual(4)
  })
})

describe('TC-07: 返事(reply)の既定と、編集による置き換え', () => {
  it('既定は 待って・わからない の 2 語だけ', () => {
    expect(DEFAULT_PHRASES.reply).toEqual([
      { id: 'wait', label: '待って', text: '待ってください。', icon: 'wait' },
      { id: 'dont-know', label: 'わからない', text: 'わかりません。' },
    ])
  })

  it('編集した reply はその 2 枠だけを置き換え、固定の 続けて・やめて・変えて は変わらない', () => {
    const phrases: PhraseSets = {
      reply: [{ id: 'custom-1', label: '保留', text: '保留してください。' }],
    }
    const items = buildMenu('reply', { phrases })
    expect(labels(items)).toEqual([
      '戻る',
      '緊急',
      '続けて',
      'やめて',
      '変えて',
      '保留',
      'その他',
    ])
    expect(texts(items.slice(2, 5))).toEqual([
      '続けてください。',
      'やめてください。',
      '変えてください。',
    ])
  })
})

describe('TC-08: 新グループの既定 id と、要望(moodRequest)から大丈夫が抜けたこと', () => {
  it('replyMore の id は [mistake, fine, say-again, speak-slowly, ask-differently]', () => {
    expect(DEFAULT_PHRASES.replyMore.map((p) => p.id)).toEqual([
      'mistake',
      'fine',
      'say-again',
      'speak-slowly',
      'ask-differently',
    ])
  })

  it('replyMore2 の id は [later, neither, leave-it, let-me-think, a-little, a-lot]', () => {
    expect(DEFAULT_PHRASES.replyMore2.map((p) => p.id)).toEqual([
      'later',
      'neither',
      'leave-it',
      'let-me-think',
      'a-little',
      'a-lot',
    ])
  })

  it('要望の既定は 5 件で、大丈夫(fine)は無い', () => {
    expect(DEFAULT_PHRASES.moodRequest).toHaveLength(5)
    expect(DEFAULT_PHRASES.moodRequest.map((p) => p.id)).not.toContain('fine')
    expect(DEFAULT_PHRASES.moodRequest.map((p) => p.label)).not.toContain('大丈夫')
  })
})

describe('TC-10: normalizePhraseSets のグループキーと画面対応', () => {
  it('23 グループすべてを受け入れ、未知のグループ(comfort / replyMore3)は捨てる(#203 段階 6 で 17 → 23)', () => {
    const one = (id: string) => [{ id, label: 'x', text: 'x。' }]
    const input: Record<string, unknown> = {}
    for (const group of PHRASE_GROUPS) input[group] = one(`id-${group}`)
    input.comfort = one('id-comfort')
    input.replyMore3 = one('id-replyMore3')
    const result = normalizePhraseSets(input)
    expect(Object.keys(result).sort()).toEqual([...PHRASE_GROUPS].sort())
    expect(PHRASE_GROUPS).toHaveLength(23)
    for (const group of PHRASE_GROUPS) expect(result[group]).toHaveLength(1)
  })

  it('グループキーは保存キー(libra / libra:emergency)と衝突しない', () => {
    for (const group of PHRASE_GROUPS) {
      expect(group).not.toBe('libra')
      expect(group.startsWith('libra')).toBe(false)
    }
  })

  it('PHRASE_GROUP_SCREEN は新グループを対応する画面へ結ぶ', () => {
    expect(PHRASE_GROUP_SCREEN.reply).toBe('reply')
    expect(PHRASE_GROUP_SCREEN.replyMore).toBe('replyMore')
    expect(PHRASE_GROUP_SCREEN.replyMore2).toBe('replyMore2')
    for (const group of PHRASE_GROUPS) {
      expect(PATIENT_SCREEN_IDS).toContain(PHRASE_GROUP_SCREEN[group])
    }
  })
})

describe('TC-16: メニューのグラフ到達可能性', () => {
  // navigate と、痛い場所→強さ(painLocation アクション)だけを辺とする
  const edges = (screen: ScreenId): ScreenId[] =>
    buildMenu(screen, { pain: { label: '胸', text: '胸が痛いです。' } }).flatMap((item) => {
      if (item.action.type === 'navigate') return [item.action.screen]
      if (item.action.type === 'painLocation') return ['painIntensity' as ScreenId]
      return []
    })

  const reachable = (morseEnabled: boolean): Set<ScreenId> => {
    const seen = new Set<ScreenId>(['home'])
    const queue: ScreenId[] = ['home']
    while (queue.length > 0) {
      const current = queue.shift() as ScreenId
      const next =
        current === 'home'
          ? buildMenu('home', { morseEnabled }).flatMap((item) =>
              item.action.type === 'navigate' ? [item.action.screen] : [],
            )
          : edges(current)
      for (const screen of next) {
        if (!seen.has(screen)) {
          seen.add(screen)
          queue.push(screen)
        }
      }
    }
    return seen
  }

  it.each([false, true])('モールス=%s: 気持ち(feelingsMain)はホーム › その他 から辿れ、返事 3 画面にも辿れる', (morse) => {
    const seen = reachable(morse)
    // 段階 6 で その他 › 気持ち の入口ができたため、段階 3〜5 の「辿れない」から逆転させた
    expect(seen.has('feelingsMain')).toBe(true)
    expect(seen.has('feelingsMore')).toBe(true)
    expect(seen.has('reply')).toBe(true)
    expect(seen.has('replyMore')).toBe(true)
    expect(seen.has('replyMore2')).toBe(true)
  })

  it('正の対照: 気持ちの画面は段階 6 の既定(助けて(赤)・不安・さみしい・こわい・つらい・その他)を返す', () => {
    expect(labels(buildMenu('feelingsMain'))).toEqual([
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

describe('TC-22: 返事 3 グループを全部空に編集したときの画面', () => {
  const empty: PhraseSets = { reply: [], replyMore: [], replyMore2: [] }

  it('reply は固定項目と「その他」だけ、replyMore は「その他」だけ、replyMore2 は戻る・緊急だけ', () => {
    expect(labels(buildMenu('reply', { phrases: empty }))).toEqual([
      '戻る',
      '緊急',
      '続けて',
      'やめて',
      '変えて',
      'その他',
    ])
    expect(labels(buildMenu('replyMore', { phrases: empty }))).toEqual(['戻る', '緊急', 'その他'])
    expect(labels(buildMenu('replyMore2', { phrases: empty }))).toEqual(['戻る', '緊急'])
  })

  it('空でも末尾の「その他」は正しい画面へ進む', () => {
    expect(buildMenu('reply', { phrases: empty }).at(-1)?.action).toEqual({
      type: 'navigate',
      screen: 'replyMore',
    })
    expect(buildMenu('replyMore', { phrases: empty }).at(-1)?.action).toEqual({
      type: 'navigate',
      screen: 'replyMore2',
    })
  })
})

describe('TC-23: 上限(20 件)まで編集しても、使えないラベルは除かれ先頭は固定', () => {
  const hostile20 = (): Phrase[] => [
    { id: 'bad-back', label: '戻る', text: '戻る。' },
    { id: 'bad-yes', label: 'はい', text: 'はい。' },
    { id: 'bad-emergency', label: '緊急ボタン', text: '押してください。' },
    { id: 'bad-empty', label: '', text: '空です。' },
    ...Array.from({ length: 16 }, (_, i) => ({
      id: `ok-${i}`,
      label: `言葉${i}`,
      text: `言葉${i}です。`,
    })),
  ]

  it.each([
    ['reply', 'reply'],
    ['replyMore', 'replyMore'],
    ['replyMore2', 'replyMore2'],
  ] as const)('%s: 20 件入れても 戻る・はい・緊急を含む・空 のラベルは出ず、items[0..1] は戻る・緊急', (group, screen) => {
    const list = hostile20()
    expect(list).toHaveLength(MAX_PHRASES_PER_GROUP)
    const phrases: PhraseSets = { [group]: list }
    expect(phrasesFor(group, phrases)).toHaveLength(16)
    const items = buildMenu(screen, { phrases })
    expect(items[0].action).toEqual({ type: 'back' })
    expect(items[1].action).toEqual({ type: 'emergency' })
    const shown = labels(items)
    expect(shown).not.toContain('はい')
    expect(shown.filter((l) => l === '戻る')).toHaveLength(1)
    expect(shown.some((l) => l.includes('緊急ボタン'))).toBe(false)
    expect(shown).not.toContain('')
    expect(shown).toContain('言葉0')
    expect(shown).toContain('言葉15')
  })
})

describe('TC-30: 「その他」タイルの予告(preview)', () => {
  it('返事画面の「その他」の予告は replyMore の中身(大丈夫を含む)', () => {
    const tile = buildMenu('reply').find((i) => i.id === 'reply-more-nav')
    expect(tile?.preview).toBe(
      'まちがえた・大丈夫・もう一度言って・ゆっくり話して・聞き方を変えて・その他',
    )
  })

  it('返事 › その他の「その他」の予告は replyMore2 の中身', () => {
    const tile = buildMenu('replyMore').find((i) => i.id === 'reply-more2-nav')
    expect(tile?.preview).toBe('あとで・どちらでもない・任せる・考えさせて・少し・たくさん')
  })

  it('編集した replyMore が予告へ流れる', () => {
    const phrases: PhraseSets = {
      replyMore: [{ id: 'custom-1', label: 'テレビ', text: 'テレビを見たいです。' }],
    }
    const tile = buildMenu('reply', { phrases }).find((i) => i.id === 'reply-more-nav')
    expect(tile?.preview).toBe('テレビ・その他')
  })
})

describe('TC-28 (pin): 旧い moodRequest の fine(句点なし)は、もう句点昇格されない', () => {
  it('phrasesVersion が古い保存値でも、大丈夫です(句点なし)のまま据え置く', () => {
    // 既知の帰結として固定する(利用者へ報告済みの論点):
    // 大丈夫(fine)は段階 3 で moodRequest の既定から replyMore へ移ったため、
    // 旧保存値の fine は「同じグループ・同じ id の既定」と一致せず、句点昇格(Issue #46)の対象にならない。
    const settings = normalizeSettings({
      phrasesVersion: 0,
      phrases: { moodRequest: [{ id: 'fine', label: '大丈夫', text: '大丈夫です' }] },
    })
    expect(settings.phrases.moodRequest).toEqual([
      { id: 'fine', label: '大丈夫', text: '大丈夫です' },
    ])
  })
})
