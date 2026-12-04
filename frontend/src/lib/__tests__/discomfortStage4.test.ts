// #203 段階 4(不快と要望)のテスト設計に基づく lib レベルの追加テスト。
// 既存の menus.test.ts / phrases.test.ts / replyStage3.test.ts で満たされている観点は重複させない。
// 正本: docs/menu-tree.md §2(不快・要望の表)・§4.3(赤の最終一覧)・§4.4(赤フラグの持ち方)
import { describe, expect, it } from 'vitest'
import {
  PATIENT_SCREEN_IDS,
  SCREEN_GUIDANCE,
  SCREEN_TITLES,
  buildMenu,
  type MenuItem,
  type ScreenId,
} from '../menus'
import {
  DEFAULT_PHRASES,
  FIXED_ITEM_COUNT,
  MAX_PHRASES_PER_GROUP,
  PHRASE_GROUPS,
  PHRASE_GROUP_LABELS,
  PHRASE_GROUP_SCREEN,
  isOverItemLimit,
  normalizePhraseSets,
  phrasesFor,
  screenItemCount,
  type Phrase,
  type PhraseGroup,
  type PhraseSets,
} from '../phrases'
import { normalizeSettings, parseBackup } from '../settings'

const labels = (items: MenuItem[]) => items.map((i) => i.label)
const texts = (items: MenuItem[]) =>
  items.map((i) => (i.action.type === 'message' ? i.action.text : null))
const tones = (items: MenuItem[]) =>
  items.map((i) => (i.action.type === 'message' ? (i.action.tone ?? 'neutral') : null))

describe('S4-01: DEFAULT_PHRASES.discomfort の完全な固定(不快)', () => {
  it('id・ラベル・文・tone が §2 の表どおり(苦しい・息ができない が赤、トイレは無い)', () => {
    expect(DEFAULT_PHRASES.discomfort).toEqual([
      { id: 'suffering', label: '苦しい', text: '苦しいです。', tone: 'urgent' },
      { id: 'cant-breathe', label: '息ができない', text: '息ができません。', tone: 'urgent' },
      { id: 'phlegm', label: '痰を取ってほしい', text: '痰を取ってほしいです。' },
      {
        id: 'reposition',
        label: '体の向きを変えたい',
        text: '体の向きを変えたいです。',
        icon: 'turn',
      },
    ])
  })

  it('buildMenu(discomfort): 戻る・緊急・痛い(→painLocation)・4 語・その他(→discomfortOther)が最後', () => {
    const items = buildMenu('discomfort')
    expect(labels(items)).toEqual([
      '戻る',
      '緊急',
      '痛い',
      '苦しい',
      '息ができない',
      '痰を取ってほしい',
      '体の向きを変えたい',
      'その他',
    ])
    expect(items[2].action).toEqual({ type: 'navigate', screen: 'painLocation' })
    expect(texts(items.slice(3, 7))).toEqual([
      '苦しいです。',
      '息ができません。',
      '痰を取ってほしいです。',
      '体の向きを変えたいです。',
    ])
    expect(tones(items.slice(3, 7))).toEqual(['urgent', 'urgent', 'neutral', 'neutral'])
    expect(items.at(-1)?.action).toEqual({ type: 'navigate', screen: 'discomfortOther' })
  })
})

describe('S4-02: DEFAULT_PHRASES.discomfortOther の完全な固定(不快 › その他)', () => {
  it('赤い 4 つが先頭にまとまり、熱っぽい(赤でない)が続く', () => {
    expect(DEFAULT_PHRASES.discomfortOther).toEqual([
      { id: 'feel-unwell', label: '気分が悪い', text: '気分が悪いです。', tone: 'urgent' },
      { id: 'nausea', label: '吐きそう', text: '吐きそうです。', tone: 'urgent' },
      { id: 'tube-out', label: '管が抜けた', text: '管が抜けました。', tone: 'urgent' },
      { id: 'about-to-fall', label: '落ちそう', text: 'ベッドから落ちそうです。', tone: 'urgent' },
      { id: 'feverish', label: '熱っぽい', text: '熱っぽいです。', icon: 'fever' },
    ])
  })

  it('buildMenu(discomfortOther): 戻る・緊急・5 語・その他(→discomfortMore)が最後', () => {
    const items = buildMenu('discomfortOther')
    expect(labels(items)).toEqual([
      '戻る',
      '緊急',
      '気分が悪い',
      '吐きそう',
      '管が抜けた',
      '落ちそう',
      '熱っぽい',
      'その他',
    ])
    expect(texts(items.slice(2, 7))).toEqual([
      '気分が悪いです。',
      '吐きそうです。',
      '管が抜けました。',
      'ベッドから落ちそうです。',
      '熱っぽいです。',
    ])
    expect(tones(items.slice(2, 7))).toEqual([
      'urgent',
      'urgent',
      'urgent',
      'urgent',
      'neutral',
    ])
    expect(items.at(-1)?.action).toEqual({ type: 'navigate', screen: 'discomfortMore' })
  })
})

describe('S4-03: DEFAULT_PHRASES.discomfortMore の完全な固定(不快 › その他 › その他)', () => {
  it('暑い・寒い・喉が渇いた・かゆい・眠れない・しびれる の 6 語で、赤は無い', () => {
    expect(DEFAULT_PHRASES.discomfortMore).toEqual([
      { id: 'hot', label: '暑い', text: '暑いです。', icon: 'hot' },
      { id: 'cold', label: '寒い', text: '寒いです。', icon: 'cold' },
      { id: 'thirsty', label: '喉が渇いた', text: '喉が渇きました。', icon: 'drink' },
      { id: 'itchy', label: 'かゆい', text: 'かゆいです。' },
      { id: 'cant-sleep', label: '眠れない', text: '眠れません。' },
      { id: 'numb', label: 'しびれる', text: 'しびれます。' },
    ])
  })

  it('buildMenu(discomfortMore): 戻る・緊急・6 語だけで、これ以上は進まない(navigate を持たない)', () => {
    const items = buildMenu('discomfortMore')
    expect(labels(items)).toEqual([
      '戻る',
      '緊急',
      '暑い',
      '寒い',
      '喉が渇いた',
      'かゆい',
      '眠れない',
      'しびれる',
    ])
    expect(texts(items.slice(2))).toEqual([
      '暑いです。',
      '寒いです。',
      '喉が渇きました。',
      'かゆいです。',
      '眠れません。',
      'しびれます。',
    ])
    expect(items.some((i) => i.action.type === 'navigate')).toBe(false)
  })
})

describe('S4-04/S4-21/S4-22: DEFAULT_PHRASES.moodRequest の完全な固定(要望。トイレの置き場)', () => {
  it('来てほしい・助けて が赤、トイレは id toilet でここにあり、おむつを替えてほしい・眠りたい が続く', () => {
    expect(DEFAULT_PHRASES.moodRequest).toEqual([
      { id: 'come-here', label: '来てほしい', text: '来てほしいです。', tone: 'urgent' },
      { id: 'help', label: '助けて', text: '助けてください。', tone: 'urgent' },
      { id: 'toilet', label: 'トイレ', text: 'トイレに行きたいです。', icon: 'toilet' },
      {
        id: 'diaper',
        label: 'おむつを替えてほしい',
        text: 'おむつを替えてほしいです。',
        icon: 'diaper',
      },
      { id: 'sleep', label: '眠りたい', text: '眠りたいです。', icon: 'sleep' },
    ])
  })

  it('S4-21: トイレ(toilet)は要望の既定にだけあり、不快の既定・不快の画面には無い', () => {
    expect(DEFAULT_PHRASES.moodRequest.map((p) => p.id)).toContain('toilet')
    expect(DEFAULT_PHRASES.discomfort.map((p) => p.id)).not.toContain('toilet')
    expect(DEFAULT_PHRASES.discomfort.map((p) => p.label)).not.toContain('トイレ')
    expect(labels(buildMenu('discomfort'))).not.toContain('トイレ')
    expect(labels(buildMenu('requests'))).toContain('トイレ')
  })

  it('buildMenu(requests): 戻る・緊急・5 語・その他(→requestsMore)が最後', () => {
    const items = buildMenu('requests')
    expect(labels(items)).toEqual([
      '戻る',
      '緊急',
      '来てほしい',
      '助けて',
      'トイレ',
      'おむつを替えてほしい',
      '眠りたい',
      'その他',
    ])
    expect(texts(items.slice(2, 7))).toEqual([
      '来てほしいです。',
      '助けてください。',
      'トイレに行きたいです。',
      'おむつを替えてほしいです。',
      '眠りたいです。',
    ])
    expect(tones(items.slice(2, 7))).toEqual([
      'urgent',
      'urgent',
      'neutral',
      'neutral',
      'neutral',
    ])
    expect(items.at(-1)?.action).toEqual({ type: 'navigate', screen: 'requestsMore' })
  })
})

describe('S4-05: DEFAULT_PHRASES.requestsMore の完全な固定(要望 › その他)', () => {
  it('5 語とも赤でない。「その他」は最後で requestsMore2 へ進む', () => {
    expect(DEFAULT_PHRASES.requestsMore).toEqual([
      { id: 'quiet', label: '静かにしてほしい', text: '静かにしてほしいです。' },
      { id: 'talk', label: '話したい', text: '話したいです。' },
      { id: 'family', label: '家族に会いたい', text: '家族に会いたいです。' },
      { id: 'doctor', label: '先生と話したい', text: '先生と話したいです。', icon: 'doctor' },
      { id: 'medicine', label: '薬がほしい', text: '薬がほしいです。', icon: 'medicine' },
    ])
    const items = buildMenu('requestsMore')
    expect(labels(items)).toEqual([
      '戻る',
      '緊急',
      '静かにしてほしい',
      '話したい',
      '家族に会いたい',
      '先生と話したい',
      '薬がほしい',
      'その他',
    ])
    expect(texts(items.slice(2, 7))).toEqual([
      '静かにしてほしいです。',
      '話したいです。',
      '家族に会いたいです。',
      '先生と話したいです。',
      '薬がほしいです。',
    ])
    expect(items.at(-1)?.action).toEqual({ type: 'navigate', screen: 'requestsMore2' })
  })
})

describe('S4-06: DEFAULT_PHRASES.requestsMore2 の完全な固定(要望 › その他 › その他)', () => {
  it('6 語とも「ほしいです。」の形で、赤は無い', () => {
    expect(DEFAULT_PHRASES.requestsMore2).toEqual([
      { id: 'wet-mouth', label: '口を湿らせてほしい', text: '口を湿らせてほしいです。' },
      {
        id: 'wipe-body',
        label: '体を拭いてほしい',
        text: '体を拭いてほしいです。',
        icon: 'towel',
      },
      { id: 'stay-with', label: 'そばにいてほしい', text: 'そばにいてほしいです。' },
      { id: 'leave-alone', label: '一人にしてほしい', text: '一人にしてほしいです。' },
      {
        id: 'hold-hand',
        label: '手を握ってほしい',
        text: '手を握ってほしいです。',
        icon: 'hold-hand',
      },
      {
        id: 'raise-bed',
        label: 'ベッドを起こしてほしい',
        text: 'ベッドを起こしてほしいです。',
        icon: 'bed',
      },
    ])
  })

  it('buildMenu(requestsMore2): 戻る・緊急・6 語だけで、これ以上は進まない(navigate を持たない)', () => {
    const items = buildMenu('requestsMore2')
    expect(labels(items)).toEqual([
      '戻る',
      '緊急',
      '口を湿らせてほしい',
      '体を拭いてほしい',
      'そばにいてほしい',
      '一人にしてほしい',
      '手を握ってほしい',
      'ベッドを起こしてほしい',
    ])
    expect(texts(items.slice(2))).toEqual([
      '口を湿らせてほしいです。',
      '体を拭いてほしいです。',
      'そばにいてほしいです。',
      '一人にしてほしいです。',
      '手を握ってほしいです。',
      'ベッドを起こしてほしいです。',
    ])
    expect(items.some((i) => i.action.type === 'navigate')).toBe(false)
  })
})

describe('S4-14: tone: urgent の全体集合は、段階 4 の 8 語 + 胸(chest) + 気持ちの助けて(段階 6)だけ', () => {
  it('全グループを通して (group,id) の集合が §4.3 のとおりで、それ以外に赤は無い', () => {
    const urgent: string[] = []
    for (const group of PHRASE_GROUPS) {
      for (const phrase of DEFAULT_PHRASES[group]) {
        if (phrase.tone === 'urgent') urgent.push(`${group}:${phrase.id}`)
      }
    }
    expect(urgent.sort()).toEqual(
      [
        'discomfort:suffering',
        'discomfort:cant-breathe',
        'discomfortOther:feel-unwell',
        'discomfortOther:nausea',
        'discomfortOther:tube-out',
        'discomfortOther:about-to-fall',
        'moodRequest:come-here',
        'moodRequest:help',
        'painLocation:chest',
        // その他 › 気持ち の助けては、要望の助けてと同じ言葉で同じ扱い(§4.3。#203 段階 6)
        'feelings:help',
      ].sort(),
    )
  })
})

describe('S4-26/S4-27: メニューのグラフ到達可能性(段階 4)', () => {
  // navigate と、痛い場所→強さ(painLocation アクション)だけを辺とする(stage-3 TC-16 と同じ作り)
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

  it.each([false, true])(
    'モールス=%s: あいさつ(greetingsMain)にも気持ち(feelingsMain)にもホーム › その他 から辿れ、段階 4 の 6 画面にも辿れる',
    (morse) => {
      const seen = reachable(morse)
      // 段階 6 でホームの「その他」から あいさつ・気持ち への入口ができたため、段階 4 の
      // 「辿れない」から逆転させた
      expect(seen.has('greetingsMain')).toBe(true)
      expect(seen.has('feelingsMain')).toBe(true)
      for (const screen of [
        'discomfort',
        'discomfortOther',
        'discomfortMore',
        'requests',
        'requestsMore',
        'requestsMore2',
      ] as const) {
        expect(seen.has(screen), screen).toBe(true)
      }
    },
  )

  it('正の対照: あいさつの画面は段階 6 の既定 5 語(文はラベル+句点) + その他 を返す', () => {
    expect(DEFAULT_PHRASES.greetings).toEqual([
      { id: 'thanks', label: 'ありがとう', text: 'ありがとう。' },
      { id: 'good-morning', label: 'おはよう', text: 'おはよう。' },
      { id: 'good-night', label: 'おやすみ', text: 'おやすみ。' },
      { id: 'sorry', label: 'ごめんね', text: 'ごめんね。' },
      { id: 'see-you', label: 'またね', text: 'またね。' },
    ])
    const items = buildMenu('greetingsMain')
    expect(labels(items)).toEqual([
      '戻る',
      '緊急',
      'ありがとう',
      'おはよう',
      'おやすみ',
      'ごめんね',
      'またね',
      'その他',
    ])
    expect(texts(items.slice(2, 7))).toEqual([
      'ありがとう。',
      'おはよう。',
      'おやすみ。',
      'ごめんね。',
      'またね。',
    ])
  })
})

describe('S4-30: ありがとう(thanks)は要望のどの画面にも出ない', () => {
  it('requests / requestsMore / requestsMore2 の画面と、要望 3 グループの既定に無い', () => {
    for (const screen of ['requests', 'requestsMore', 'requestsMore2'] as const) {
      expect(labels(buildMenu(screen)), screen).not.toContain('ありがとう')
    }
    for (const group of ['moodRequest', 'requestsMore', 'requestsMore2'] as const) {
      expect(DEFAULT_PHRASES[group].map((p) => p.id), group).not.toContain('thanks')
      expect(DEFAULT_PHRASES[group].map((p) => p.label), group).not.toContain('ありがとう')
    }
  })
})

describe('S4-31: PHRASE_GROUPS は 23 キーをこの順で明示する(#203 段階 6 で「その他」の下の 6 キーを追加)', () => {
  it('並びは [reply, replyMore, replyMore2, discomfort, painLocation, painHead, painBack, painBelly, painArm, painLeg, discomfortOther, discomfortMore, moodRequest, requestsMore, requestsMore2, feelings, feelingsMore, greetings, greetingsMore, surroundings, surroundingsMore, questions, questionsMore]', () => {
    expect(PHRASE_GROUPS).toEqual([
      'reply',
      'replyMore',
      'replyMore2',
      'discomfort',
      'painLocation',
      'painHead',
      'painBack',
      'painBelly',
      'painArm',
      'painLeg',
      'discomfortOther',
      'discomfortMore',
      'moodRequest',
      'requestsMore',
      'requestsMore2',
      // 気持ち・あいさつは段階 6 で「その他」の下へ移ったため、この位置に並ぶ
      'feelings',
      'feelingsMore',
      'greetings',
      'greetingsMore',
      'surroundings',
      'surroundingsMore',
      'questions',
      'questionsMore',
    ])
    expect(PHRASE_GROUPS).toHaveLength(23)
  })

  it('新グループも PHRASE_GROUP_SCREEN で対応する画面へ結ばれ、その画面は実在する', () => {
    expect(PHRASE_GROUP_SCREEN.discomfortOther).toBe('discomfortOther')
    expect(PHRASE_GROUP_SCREEN.discomfortMore).toBe('discomfortMore')
    expect(PHRASE_GROUP_SCREEN.moodRequest).toBe('requests')
    expect(PHRASE_GROUP_SCREEN.requestsMore).toBe('requestsMore')
    expect(PHRASE_GROUP_SCREEN.requestsMore2).toBe('requestsMore2')
    // 画面 ID は保存キー(greetings)と衝突させないため greetingsMain(#203 段階 6)
    expect(PHRASE_GROUP_SCREEN.greetings).toBe('greetingsMain')
    for (const group of PHRASE_GROUPS) {
      expect(PATIENT_SCREEN_IDS).toContain(PHRASE_GROUP_SCREEN[group])
    }
  })

  it('normalizePhraseSets は 23 グループすべてを受け入れ、未知のグループは捨てる', () => {
    const one = (id: string) => [{ id, label: 'x', text: 'x。' }]
    const input: Record<string, unknown> = {}
    for (const group of PHRASE_GROUPS) input[group] = one(`id-${group}`)
    input.discomfortMore2 = one('id-discomfortMore2')
    input.questionsMore2 = one('id-questionsMore2')
    const result = normalizePhraseSets(input)
    expect(Object.keys(result).sort()).toEqual([...PHRASE_GROUPS].sort())
    for (const group of PHRASE_GROUPS) expect(result[group]).toHaveLength(1)
  })
})

describe('S4-32〜S4-34: parseBackup と段階 4 のグループキー', () => {
  const backupWith = (phrases: unknown): string =>
    JSON.stringify({ app: 'libra', version: 1, phrases })

  it('S4-32: 全 23 グループを含むバックアップを受け入れ、値をそのまま保つ', () => {
    const phrases: Record<string, unknown> = {}
    for (const group of PHRASE_GROUPS) {
      phrases[group] = [{ id: `id-${group}`, label: `ラベル${group}`, text: `文${group}。` }]
    }
    const result = parseBackup(backupWith(phrases))
    expect(result.ok).toBe(true)
    if (result.ok) {
      for (const group of PHRASE_GROUPS) {
        expect(result.settings.phrases[group], group).toEqual([
          { id: `id-${group}`, label: `ラベル${group}`, text: `文${group}。` },
        ])
      }
    }
  })

  it('S4-33: 新キーの無い旧いバックアップ(段階 3 までのキーだけ)も受け入れる', () => {
    const result = parseBackup(
      backupWith({
        discomfort: [{ id: 'suffering', label: '苦しい', text: '苦しいです。', tone: 'urgent' }],
        moodRequest: [{ id: 'sleep', label: '眠りたい', text: '眠りたいです。' }],
      }),
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.settings.phrases.discomfort).toHaveLength(1)
      expect(result.settings.phrases.moodRequest).toHaveLength(1)
      // 無いキーは base(既定)のまま = 編集なしとして残る
      expect(result.settings.phrases.discomfortMore).toBeUndefined()
      expect(result.settings.phrases.greetings).toBeUndefined()
    }
  })

  it.each(['discomfortMore2', 'questionsMore2'])(
    'S4-34: 未知のグループキー %s を含むバックアップは invalid で取り込まない',
    (key) => {
      const result = parseBackup(
        backupWith({ [key]: [{ id: 'x', label: 'x', text: 'x。' }] }),
      )
      expect(result).toEqual({ ok: false, reason: 'invalid' })
    },
  )
})

describe('S4-35〜S4-37: FIXED_ITEM_COUNT・画面の項目数・編集の警告の境界', () => {
  it('S4-35: FIXED_ITEM_COUNT の段階 4 分は discomfortOther=3, discomfortMore=2, moodRequest=3, requestsMore=3, requestsMore2=2, greetings=3(段階 6 で「その他」への遷移が付いた)', () => {
    expect(FIXED_ITEM_COUNT.discomfortOther).toBe(3)
    expect(FIXED_ITEM_COUNT.discomfortMore).toBe(2)
    expect(FIXED_ITEM_COUNT.moodRequest).toBe(3)
    expect(FIXED_ITEM_COUNT.requestsMore).toBe(3)
    expect(FIXED_ITEM_COUNT.requestsMore2).toBe(2)
    expect(FIXED_ITEM_COUNT.greetings).toBe(3)
  })

  it('S4-36: 段階 4 の 6 グループは、既定で screenItemCount がちょうど 8(目安いっぱい・超過ではない)', () => {
    for (const group of [
      'discomfort',
      'discomfortOther',
      'discomfortMore',
      'moodRequest',
      'requestsMore',
      'requestsMore2',
    ] as const) {
      expect(screenItemCount(group), group).toBe(8)
      expect(isOverItemLimit(group), group).toBe(false)
    }
  })

  // 警告の境界: 画面の総数が 8 までは警告なし、9 から警告。フレーズ数の境界は固定項目数で決まる
  it.each([
    ['discomfortOther', 5, 6],
    ['discomfortMore', 6, 7],
    ['moodRequest', 5, 6],
    ['requestsMore', 5, 6],
    ['requestsMore2', 6, 7],
  ] as const)(
    'S4-37: %s はフレーズ %s 件で警告なし・%s 件で警告あり',
    (group, atLimit, overLimit) => {
      const make = (n: number): Phrase[] =>
        Array.from({ length: n }, (_, i) => ({
          id: `c${i}`,
          label: `言葉${i}`,
          text: `言葉${i}です。`,
        }))
      expect(screenItemCount(group, { [group]: make(atLimit) })).toBe(8)
      expect(isOverItemLimit(group, { [group]: make(atLimit) })).toBe(false)
      expect(screenItemCount(group, { [group]: make(overLimit) })).toBe(9)
      expect(isOverItemLimit(group, { [group]: make(overLimit) })).toBe(true)
    },
  )

  it('S4-37: 警告に使う道順の名前(PHRASE_GROUP_LABELS)は段階 4 の画面どおり', () => {
    expect(PHRASE_GROUP_LABELS.discomfortOther).toBe('不快 › その他')
    expect(PHRASE_GROUP_LABELS.discomfortMore).toBe('不快 › その他 › その他')
    expect(PHRASE_GROUP_LABELS.moodRequest).toBe('要望')
    expect(PHRASE_GROUP_LABELS.requestsMore).toBe('要望 › その他')
    expect(PHRASE_GROUP_LABELS.requestsMore2).toBe('要望 › その他 › その他')
    expect(PHRASE_GROUP_LABELS.greetings).toBe('その他 › あいさつ')
  })
})

describe('S4-45: SCREEN_TITLES の段階 4 分', () => {
  it('discomfortMore / requestsMore / requestsMore2 の題は「その他」、greetingsMain は「あいさつ」', () => {
    expect(SCREEN_TITLES.discomfortMore).toBe('その他')
    expect(SCREEN_TITLES.requestsMore).toBe('その他')
    expect(SCREEN_TITLES.requestsMore2).toBe('その他')
    expect(SCREEN_TITLES.greetingsMain).toBe('あいさつ')
  })
})

describe('S4-46: SCREEN_GUIDANCE の段階 4 分', () => {
  it('不快の下は「つらいことを選んでください。」、要望の下は「してほしいことを選んでください。」', () => {
    expect(SCREEN_GUIDANCE.discomfortMore).toBe('つらいことを選んでください。')
    expect(SCREEN_GUIDANCE.requestsMore).toBe('してほしいことを選んでください。')
    expect(SCREEN_GUIDANCE.requestsMore2).toBe('してほしいことを選んでください。')
  })
})

describe('S4-47: 新しい「その他」タイルの予告(preview)', () => {
  it('不快の「その他」の予告は discomfortOther の中身(末尾に その他)', () => {
    const tile = buildMenu('discomfort').find((i) => i.id === 'discomfort-other-nav')
    expect(tile?.preview).toBe('気分が悪い・吐きそう・管が抜けた・落ちそう・熱っぽい・その他')
  })

  it('不快 › その他の「その他」の予告は discomfortMore の中身', () => {
    const tile = buildMenu('discomfortOther').find((i) => i.id === 'discomfort-more-nav')
    expect(tile?.preview).toBe('暑い・寒い・喉が渇いた・かゆい・眠れない・しびれる')
  })

  it('要望の「その他」の予告は requestsMore の中身(末尾に その他)', () => {
    const tile = buildMenu('requests').find((i) => i.id === 'requests-more-nav')
    expect(tile?.preview).toBe(
      '静かにしてほしい・話したい・家族に会いたい・先生と話したい・薬がほしい・その他',
    )
  })

  it('要望 › その他の「その他」の予告は requestsMore2 の中身', () => {
    const tile = buildMenu('requestsMore').find((i) => i.id === 'requests-more2-nav')
    expect(tile?.preview).toBe(
      '口を湿らせてほしい・体を拭いてほしい・そばにいてほしい・一人にしてほしい・手を握ってほしい・ベッドを起こしてほしい',
    )
  })

  it('S4-48: 編集した requestsMore が、要望の「その他」の予告へ流れる', () => {
    const phrases: PhraseSets = {
      requestsMore: [{ id: 'custom-1', label: 'テレビ', text: 'テレビを見たいです。' }],
    }
    const tile = buildMenu('requests', { phrases }).find((i) => i.id === 'requests-more-nav')
    expect(tile?.preview).toBe('テレビ・その他')
  })
})

describe('S4-49: 段階 4 の 7 画面を全部空に編集したときの画面', () => {
  const empty: PhraseSets = {
    discomfort: [],
    discomfortOther: [],
    discomfortMore: [],
    moodRequest: [],
    requestsMore: [],
    requestsMore2: [],
    greetings: [],
  }

  it('固定の遷移だけが残り、末尾の「その他」は正しい画面へ進む', () => {
    expect(labels(buildMenu('discomfort', { phrases: empty }))).toEqual([
      '戻る',
      '緊急',
      '痛い',
      'その他',
    ])
    expect(buildMenu('discomfort', { phrases: empty }).at(-1)?.action).toEqual({
      type: 'navigate',
      screen: 'discomfortOther',
    })
    expect(labels(buildMenu('discomfortOther', { phrases: empty }))).toEqual([
      '戻る',
      '緊急',
      'その他',
    ])
    expect(buildMenu('discomfortOther', { phrases: empty }).at(-1)?.action).toEqual({
      type: 'navigate',
      screen: 'discomfortMore',
    })
    expect(labels(buildMenu('discomfortMore', { phrases: empty }))).toEqual(['戻る', '緊急'])
    expect(labels(buildMenu('requests', { phrases: empty }))).toEqual([
      '戻る',
      '緊急',
      'その他',
    ])
    expect(buildMenu('requests', { phrases: empty }).at(-1)?.action).toEqual({
      type: 'navigate',
      screen: 'requestsMore',
    })
    expect(labels(buildMenu('requestsMore', { phrases: empty }))).toEqual([
      '戻る',
      '緊急',
      'その他',
    ])
    expect(buildMenu('requestsMore', { phrases: empty }).at(-1)?.action).toEqual({
      type: 'navigate',
      screen: 'requestsMore2',
    })
    expect(labels(buildMenu('requestsMore2', { phrases: empty }))).toEqual(['戻る', '緊急'])
    // あいさつは段階 6 で「その他」(greetingsMore)への遷移が付いたので、空でも遷移だけ残る
    expect(labels(buildMenu('greetingsMain', { phrases: empty }))).toEqual([
      '戻る',
      '緊急',
      'その他',
    ])
    expect(buildMenu('greetingsMain', { phrases: empty }).at(-1)?.action).toEqual({
      type: 'navigate',
      screen: 'greetingsMore',
    })
  })
})

describe('S4-50: 敵対的な編集(上限 20 件・使えないラベル)でも先頭は固定(段階 4 グループへの拡張)', () => {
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
    ['discomfortOther', 'discomfortOther'],
    ['discomfortMore', 'discomfortMore'],
    ['moodRequest', 'requests'],
    ['requestsMore', 'requestsMore'],
    ['requestsMore2', 'requestsMore2'],
    ['greetings', 'greetingsMain'],
  ] as const)('%s: 20 件入れても使えないラベルは出ず、items[0..1] は戻る・緊急', (group, screen) => {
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

describe('S4-25 (pin): 旧い discomfortOther の 暑い(hot)は、もう句点昇格されない', () => {
  it('phrasesVersion が古い保存値でも、暑いです(句点なし)のまま据え置く', () => {
    // 既知の帰結として固定する(stage-3 TC-28 と同じ論点):
    // 暑い(hot)は段階 4 で discomfortOther の既定から discomfortMore へ移ったため、
    // 旧保存値の hot は「同じグループ・同じ id の既定」と一致せず、句点昇格(Issue #46)の対象にならない。
    const settings = normalizeSettings({
      phrasesVersion: 0,
      phrases: { discomfortOther: [{ id: 'hot', label: '暑い', text: '暑いです' }] },
    })
    expect(settings.phrases.discomfortOther).toEqual([
      { id: 'hot', label: '暑い', text: '暑いです' },
    ])
  })
})
