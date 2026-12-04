// #203 段階 5: 痛い場所の具体化(5 つのまとまりと胸、細かい部位 30 か所)。
// 正本: docs/menu-tree.md §2「不快 › 痛い」・§4.3・§8 段階 5。
//
//   痛い画面        | 戻る・緊急・頭・首・胸・肩・背中・腰・おなか・お尻・腕・手・脚・足(体の上から下。8 項目ちょうど)
//   まとまり画面    | どれも 戻る・緊急 + 部位 6 か所 = 8 項目。部位は全て「○○が痛いです。」で強さへ進む
//   胸の経路        | 痛い › 胸 › 強さ(4 回押し)。強さ 4 つ全部が赤
//   部位の経路      | 痛い › まとまり › 部位 › 強さ(5 回押し)。赤は「とても」だけ
//   painLocation    | 保存キーは変えない。画面に出るのは胸(id 'chest')だけ。段階 5 より前の
//                     保存一覧でも壊れず、胸の編集内容はそのまま使われ、胸以外は画面に出ない
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PHRASES,
  PAIN_PHRASE_GROUPS,
  PHRASE_GROUP_LABELS,
  normalizePhraseSets,
  phrasesFor,
  screenItemCount,
  type PhraseGroup,
} from '../phrases'
import { buildMenu, transmissionTone, type ScreenId, type Tone } from '../menus'

const SITE_GROUPS = ['painHead', 'painBack', 'painBelly', 'painArm', 'painLeg'] as const
const GROUP_SCREENS: Record<(typeof SITE_GROUPS)[number], ScreenId> = {
  painHead: 'painHead',
  painBack: 'painBack',
  painBelly: 'painBelly',
  painArm: 'painArm',
  painLeg: 'painLeg',
}

const EXPECTED_SITES: Record<(typeof SITE_GROUPS)[number], string[]> = {
  painHead: ['頭', '顔', '目', '耳', '口・歯', '首・のど'],
  painBack: ['肩', '背中', '腰', '脇腹', '床ずれのところ', 'ほかの場所'],
  painBelly: ['みぞおち', 'おなか', '下腹', 'お尻', '陰部', '管・傷のところ'],
  painArm: ['二の腕', 'ひじ', '前腕', '手首', '手', '指'],
  painLeg: ['太もも', 'ひざ', 'すね', 'ふくらはぎ', '足首', '足先'],
}

describe('S5-1: 痛い画面は 頭・首・胸・肩・背中・腰・おなか・お尻・腕・手・脚・足(8 項目)', () => {
  it('並びは体の上から下で、胸だけがフレーズ(強さへ進む)、ほかはまとまりへの遷移', () => {
    const items = buildMenu('painLocation')
    expect(items.map((i) => i.label)).toEqual([
      '戻る',
      '緊急',
      '頭・首',
      '胸',
      '肩・背中・腰',
      'おなか・お尻',
      '腕・手',
      '脚・足',
    ])
    for (const item of items.slice(2)) {
      if (item.label === '胸') {
        expect(item.action).toEqual({
          type: 'painLocation',
          label: '胸',
          text: '胸が痛いです。',
          tone: 'urgent',
        })
      } else {
        expect(item.action.type, item.label).toBe('navigate')
        // 遷移先の予告は、まとまりの部位を並べたもの(既存の preview の仕組み)
        expect(item.preview, item.label).toBe(
          DEFAULT_PHRASES[
            SITE_GROUPS.find((g) => GROUP_SCREENS[g] === (item.action as { screen: ScreenId }).screen)!
          ]
            .map((p) => p.label)
            .join('・'),
        )
      }
    }
  })
})

describe('S5-2: まとまり画面は部位 6 か所(8 項目ちょうど)', () => {
  it.each(SITE_GROUPS)('%s: 戻る・緊急 + 部位 6 か所で、文は「○○が痛いです。」', (group) => {
    const items = buildMenu(GROUP_SCREENS[group])
    expect(items).toHaveLength(8)
    expect(items.slice(0, 2).map((i) => i.label)).toEqual(['戻る', '緊急'])
    const sites = items.slice(2)
    expect(sites.map((i) => i.label)).toEqual(EXPECTED_SITES[group])
    for (const item of sites) {
      expect(item.action, item.label).toEqual({
        type: 'painLocation',
        label: item.label,
        text: `${item.label}が痛いです。`,
        tone: undefined,
      })
    }
    expect(DEFAULT_PHRASES[group].map((p) => p.label)).toEqual(EXPECTED_SITES[group])
    expect(screenItemCount(group)).toBe(8)
  })

  it('部位は全部で 30 か所、左右のパネルとかかとは既定に無い', () => {
    const labels = SITE_GROUPS.flatMap((g) => DEFAULT_PHRASES[g].map((p) => p.label))
    expect(labels).toHaveLength(30)
    expect(labels).not.toContain('かかと')
    for (const label of labels) {
      expect(label.startsWith('右')).toBe(false)
      expect(label.startsWith('左')).toBe(false)
    }
  })

  it('「ほかの場所」は肩・背中・腰の最後', () => {
    expect(DEFAULT_PHRASES.painBack.at(-1)?.label).toBe('ほかの場所')
  })
})

describe('S5-3: 赤の規則(胸は強さ全部、部位は「とても」だけ)', () => {
  const tones = (pain: { label: string; text: string; tone?: Tone }) =>
    buildMenu('painIntensity', { pain })
      .slice(2)
      .map((i) => [i.label, transmissionTone(i.action)] as const)

  it('胸: 場所だけ・少し・かなり・とても の全部が赤', () => {
    const chest = DEFAULT_PHRASES.painLocation[0]
    expect(tones(chest)).toEqual([
      ['場所だけ', 'urgent'],
      ['少し', 'urgent'],
      ['かなり', 'urgent'],
      ['とても', 'urgent'],
    ])
  })

  it('細かい部位 30 か所すべて: 赤は「とても」だけ', () => {
    for (const group of SITE_GROUPS) {
      for (const site of DEFAULT_PHRASES[group]) {
        expect(tones(site), `${group}/${site.id}`).toEqual([
          ['場所だけ', 'neutral'],
          ['少し', 'neutral'],
          ['かなり', 'neutral'],
          ['とても', 'urgent'],
        ])
      }
    }
  })
})

describe('S5-4: painLocation の互換(保存キーは変えず、胸だけが画面に出る)', () => {
  // 段階 5 より前の既定そのままの保存一覧(頭・胸・おなか・背中腰・手足・その他)
  const legacyList = [
    { id: 'head', label: '頭', text: '頭が痛いです。' },
    { id: 'chest', label: '胸', text: '胸が痛いです。', tone: 'urgent' as const },
    { id: 'stomach', label: 'おなか', text: 'おなかが痛いです。' },
    { id: 'back', label: '背中腰', text: '背中・腰が痛いです。' },
    { id: 'limbs', label: '手足', text: '手足が痛いです。' },
    { id: 'other', label: 'その他', text: 'その他の場所が痛いです。' },
  ]

  it('旧一覧でも壊れず、痛い画面は 8 項目のまま。胸以外は画面に出ない', () => {
    const sets = normalizePhraseSets({ painLocation: legacyList })
    expect(sets.painLocation).toHaveLength(6) // 保存値は書き換えない
    const items = buildMenu('painLocation', { phrases: sets })
    expect(items.map((i) => i.label)).toEqual([
      '戻る',
      '緊急',
      '頭・首',
      '胸',
      '肩・背中・腰',
      'おなか・お尻',
      '腕・手',
      '脚・足',
    ])
    expect(screenItemCount('painLocation', sets)).toBe(8)
  })

  it('旧一覧で胸を編集していれば、その内容(ラベル・文・赤フラグ)がそのまま使われる', () => {
    const edited = legacyList.map((p) =>
      p.id === 'chest' ? { ...p, label: '胸のあたり', text: '胸のあたりが痛いです。' } : p,
    )
    const sets = normalizePhraseSets({ painLocation: edited })
    const chest = buildMenu('painLocation', { phrases: sets }).find((i) => i.id === 'chest')
    expect(chest?.action).toEqual({
      type: 'painLocation',
      label: '胸のあたり',
      text: '胸のあたりが痛いです。',
      tone: 'urgent',
    })
  })

  it('胸が保存一覧に無ければ、胸の項目は出ない(画面は 7 項目。壊れない)', () => {
    const sets = normalizePhraseSets({
      painLocation: [{ id: 'custom-1', label: '首', text: '首が痛いです。' }],
    })
    const items = buildMenu('painLocation', { phrases: sets })
    expect(items).toHaveLength(7)
    expect(items.map((i) => i.label)).not.toContain('首')
    expect(screenItemCount('painLocation', sets)).toBe(7)
  })

  it('新しい部位グループの保存値も正規化で受け入れ、編集した部位が画面に出る', () => {
    const sets = normalizePhraseSets({
      painLeg: [
        ...DEFAULT_PHRASES.painLeg,
        { id: 'custom-1', label: 'かかと', text: 'かかとが痛いです。' },
      ],
    })
    expect(phrasesFor('painLeg', sets).at(-1)?.label).toBe('かかと')
    const labels = buildMenu('painLeg', { phrases: sets }).map((i) => i.label)
    expect(labels).toContain('かかと')
  })
})

describe('S5-5: 編集先の名前とグループ構成', () => {
  it('部位グループの道順ラベルは 不快 › 痛い › まとまり', () => {
    expect(PHRASE_GROUP_LABELS.painHead).toBe('不快 › 痛い › 頭・首')
    expect(PHRASE_GROUP_LABELS.painBack).toBe('不快 › 痛い › 肩・背中・腰')
    expect(PHRASE_GROUP_LABELS.painBelly).toBe('不快 › 痛い › おなか・お尻')
    expect(PHRASE_GROUP_LABELS.painArm).toBe('不快 › 痛い › 腕・手')
    expect(PHRASE_GROUP_LABELS.painLeg).toBe('不快 › 痛い › 脚・足')
  })

  it('PAIN_PHRASE_GROUPS は胸と部位 5 グループ', () => {
    const expected: PhraseGroup[] = [
      'painLocation',
      'painHead',
      'painBack',
      'painBelly',
      'painArm',
      'painLeg',
    ]
    expect(PAIN_PHRASE_GROUPS).toEqual(expected)
  })
})
