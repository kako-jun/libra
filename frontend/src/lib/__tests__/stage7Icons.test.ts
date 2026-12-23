// #203 段階 7(アイコンの仕組み)の lib レベルの追加テスト。
// 正本: docs/menu-tree.md §6.1(方針・赤には付けない)・§6.2(割り当て)・§6.4(ラスター方式)。
// レジストリの中身・既定フレーズへの割り当て・phraseItems の受け渡し・取り込みの検証を固定する。
// 描画(TileIcon)と編集規則(PhraseEditor)は AppStage7.test.tsx が見る。
import { beforeAll, describe, expect, it } from 'vitest'
import { ICON_ASSETS } from '../../icons/registry'
import { TILE_ICON_KEYS, isTileIconKey, type TileIconKey } from '../iconKeys'
import { buildHomeMenu, buildMenu, buildPainIntensityMenu } from '../menus'
import { checkPanels } from '../panelTree'
import { DEFAULT_PHRASES, treeWith, type LegacyPhrase } from './panelKit'

type Phrase = LegacyPhrase
type PhraseGroup = keyof typeof DEFAULT_PHRASES

const CONVERTED_KEYS: TileIconKey[] = [
  'emergency',
  'repeat',
  'yes',
  'no',
  'discomfort',
  'requests',
  'letters',
  'morse',
  'back',
]

const allDefaults = (): { group: PhraseGroup; phrase: Phrase }[] =>
  (Object.entries(DEFAULT_PHRASES) as [PhraseGroup, Phrase[]][]).flatMap(([group, list]) =>
    list.map((phrase) => ({ group, phrase })),
  )

describe('S7-01: レジストリは変換済みの 9 種だけを持ち、絵は 256x256 の PNG と WebP の対', () => {
  it('レジストリのキーは変換済み 9 種とちょうど一致する(⊆ でなく一致)', () => {
    expect(Object.keys(ICON_ASSETS).sort()).toEqual([...CONVERTED_KEYS].sort())
    for (const key of Object.keys(ICON_ASSETS)) expect(isTileIconKey(key)).toBe(true)
  })

  it('各 PNG は data URL で、IHDR が 256x256 を示す', () => {
    for (const [key, asset] of Object.entries(ICON_ASSETS)) {
      expect(asset.png.startsWith('data:image/png;base64,'), key).toBe(true)
      const bytes = Uint8Array.from(atob(asset.png.split(',')[1]), (c) => c.charCodeAt(0))
      // PNG 署名
      expect([...bytes.slice(0, 8)], key).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
      expect(String.fromCharCode(...bytes.slice(12, 16)), key).toBe('IHDR')
      const view = new DataView(bytes.buffer, bytes.byteOffset)
      expect(view.getUint32(16), key).toBe(256)
      expect(view.getUint32(20), key).toBe(256)
    }
  })

  it('各 WebP は data URL で、RIFF/WEBP のヘッダを持つ(PNG と対で存在する)', () => {
    for (const [key, asset] of Object.entries(ICON_ASSETS)) {
      expect(asset.webp.startsWith('data:image/webp;base64,'), key).toBe(true)
      const bytes = Uint8Array.from(atob(asset.webp.split(',')[1]), (c) => c.charCodeAt(0))
      expect(String.fromCharCode(...bytes.slice(0, 4)), key).toBe('RIFF')
      expect(String.fromCharCode(...bytes.slice(8, 12)), key).toBe('WEBP')
    }
  })

  it('comfort はキー一覧から廃止され、正しいキーとして通らない(§6.2)', () => {
    expect(TILE_ICON_KEYS).not.toContain('comfort')
    expect(isTileIconKey('comfort')).toBe(false)
    expect(isTileIconKey('reply')).toBe(true)
    expect(isTileIconKey('more')).toBe(true)
  })
})

describe('S7-02: §6.2 の割り当て(既定フレーズ)', () => {
  it('要望: トイレ・おむつ・眠りたい にアイコンがある', () => {
    const byId = new Map(DEFAULT_PHRASES.moodRequest.map((p) => [p.id, p.icon]))
    expect(byId.get('toilet')).toBe('toilet')
    expect(byId.get('diaper')).toBe('diaper')
    expect(byId.get('sleep')).toBe('sleep')
  })

  it('不快: 体の向きを変えたい に turn、不快 › その他: 熱っぽい に fever', () => {
    expect(DEFAULT_PHRASES.discomfort.find((p) => p.id === 'reposition')?.icon).toBe('turn')
    expect(DEFAULT_PHRASES.discomfortOther.find((p) => p.id === 'feverish')?.icon).toBe('fever')
  })

  it('まわり: カーテン・テレビ・音楽、その他: エアコン・布団・眼鏡・携帯電話', () => {
    const s = new Map(DEFAULT_PHRASES.surroundings.map((p) => [p.id, p.icon]))
    expect(s.get('curtain')).toBe('curtain')
    expect(s.get('tv')).toBe('tv')
    expect(s.get('music')).toBe('music')
    const sm = new Map(DEFAULT_PHRASES.surroundingsMore.map((p) => [p.id, p.icon]))
    expect(sm.get('aircon')).toBe('aircon')
    expect(sm.get('futon')).toBe('futon')
    expect(sm.get('glasses')).toBe('glasses')
    expect(sm.get('phone')).toBe('phone')
  })

  it('聞きたい: いま何時 に clock、今日は何日 に calendar', () => {
    const q = new Map(DEFAULT_PHRASES.questions.map((p) => [p.id, p.icon]))
    expect(q.get('what-time')).toBe('clock')
    expect(q.get('what-day')).toBe('calendar')
  })

  it('返事: 待って に wait、返事 › その他: もう一度言って に ear', () => {
    expect(DEFAULT_PHRASES.reply.find((p) => p.id === 'wait')?.icon).toBe('wait')
    expect(DEFAULT_PHRASES.replyMore.find((p) => p.id === 'say-again')?.icon).toBe('ear')
  })

  it('細かい部位 27 か所は §6.2 の part-* キーをちょうど持ち、それ以外は持たない', () => {
    const expected: Record<string, string> = {
      head: 'part-head-part',
      face: 'part-face',
      eye: 'part-eye',
      ear: 'part-ear',
      mouth: 'part-mouth',
      neck: 'part-neck',
      shoulder: 'part-shoulder',
      back: 'part-back-part',
      waist: 'part-waist',
      flank: 'part-flank',
      'solar-plexus': 'part-solar-plexus',
      stomach: 'part-stomach',
      'lower-belly': 'part-lower-belly',
      buttocks: 'part-buttocks',
      genitals: 'part-genitals',
      'upper-arm': 'part-upper-arm',
      elbow: 'part-elbow',
      forearm: 'part-forearm',
      wrist: 'part-wrist',
      hand: 'part-hand',
      finger: 'part-finger',
      thigh: 'part-thigh',
      knee: 'part-knee',
      shin: 'part-shin',
      calf: 'part-calf',
      ankle: 'part-ankle',
      toes: 'part-toes',
    }
    const partGroups: PhraseGroup[] = ['painHead', 'painBack', 'painBelly', 'painArm', 'painLeg']
    const withIcon = partGroups.flatMap((g) => DEFAULT_PHRASES[g]).filter((p) => p.icon)
    expect(withIcon).toHaveLength(27)
    expect(Object.fromEntries(withIcon.map((p) => [p.id, p.icon]))).toEqual(expected)
  })

  it('付けない場所: ほかの場所・管・傷のところ・床ずれのところ にはアイコンが無い(§6.2)', () => {
    expect(DEFAULT_PHRASES.painBack.find((p) => p.id === 'other-place')?.icon).toBeUndefined()
    expect(DEFAULT_PHRASES.painBack.find((p) => p.id === 'bedsore')?.icon).toBeUndefined()
    expect(DEFAULT_PHRASES.painBelly.find((p) => p.id === 'tube-wound')?.icon).toBeUndefined()
  })

  it('赤い言葉(tone: urgent)にはアイコンが無い。唯一の例外は §6.2 で割り当ての明記がある胸(part-chest)', () => {
    const urgentWithIcon = allDefaults().filter(
      ({ phrase }) => phrase.tone === 'urgent' && phrase.icon,
    )
    expect(urgentWithIcon.map(({ phrase }) => [phrase.id, phrase.icon])).toEqual([
      ['chest', 'part-chest'],
    ])
  })

  it('気持ち・あいさつの既定には、どの言葉にもアイコンが無い(§6.2)', () => {
    for (const group of ['feelings', 'feelingsMore', 'greetings', 'greetingsMore'] as const) {
      for (const p of DEFAULT_PHRASES[group]) expect(p.icon, `${group}/${p.id}`).toBeUndefined()
    }
  })

  it('痛みの強さの項目にはアイコンの概念が無い(場所だけ・少し・かなり・とても)', () => {
    const items = buildPainIntensityMenu({ label: '胸', text: '胸が痛いです。', tone: 'urgent' })
    const intensity = items.filter((i) => i.id.startsWith('pain-'))
    expect(intensity.length).toBe(4)
    for (const i of intensity) expect(i.icon, i.id).toBeUndefined()
  })
})

describe('S7-03: ホーム・遷移項目の割り当てと phraseItems の受け渡し', () => {
  it('ホーム: 返事は reply(旧 comfort でない)、その他は more', () => {
    const home = buildHomeMenu({})
    expect(home.find((i) => i.id === 'reply-nav')?.icon).toBe('reply')
    expect(home.find((i) => i.id === 'home-other-nav')?.icon).toBe('more')
    expect(home.some((i) => i.icon === ('comfort' as TileIconKey))).toBe(false)
  })

  it('下位の「その他」遷移も more を持つ', () => {
    for (const screen of [
      'discomfort',
      'discomfortOther',
      'reply',
      'replyMore',
      'requests',
      'requestsMore',
      'feelingsMain',
      'greetingsMain',
      'surroundingsMain',
      'questionsMain',
    ] as const) {
      const nav = buildMenu(screen, {}).find((i) => i.label === 'その他')
      expect(nav?.icon, screen).toBe('more')
    }
  })

  it('気持ち・あいさつ・まわり・聞きたいの「その他」の下には、もう「その他」は無い(1 段だけ)', () => {
    for (const screen of [
      'feelingsMore',
      'greetingsMore',
      'surroundingsMore',
      'questionsMore',
    ] as const) {
      const nav = buildMenu(screen, {}).find((i) => i.label === 'その他')
      expect(nav, screen).toBeUndefined()
    }
  })

  it('phraseItems はフレーズの icon をそのまま項目へ通す', () => {
    const items = buildMenu('requests')
    expect(items.find((i) => i.id === 'toilet')?.icon).toBe('toilet')
    expect(items.find((i) => i.id === 'diaper')?.icon).toBe('diaper')
    expect(items.find((i) => i.id === 'sleep')?.icon).toBe('sleep')
    const pain = buildMenu('painBack', {})
    expect(pain.find((i) => i.label === '背中')?.icon).toBe('part-back-part')
  })

  it('介助者が作った言葉は、id がシステム項目と同じ(back)でもアイコンを持たない(icon はフィールドで決める。#194)', () => {
    const items = buildMenu('discomfort', {
      tree: treeWith({
        discomfort: [{ id: 'back', label: 'もどる風', text: 'もどる風です。' }],
      }),
    })
    expect(items.find((i) => i.label === 'もどる風')?.icon).toBeUndefined()
  })

  it('介助者が作った言葉でも、icon フィールドがあればそのまま通る(id ではなくフィールド)', () => {
    const items = buildMenu('requests', {
      tree: treeWith({
        moodRequest: [
          { id: 'custom-1', label: 'トイレ風', text: 'トイレ風です。', icon: 'toilet' },
        ],
      }),
    })
    expect(items.find((i) => i.id === 'custom-1')?.icon).toBe('toilet')
  })
})

describe('S7-04: パネル定義の icon はアプリが知っている名前だけを描く(仕様 6.3)', () => {
  it('知っている名前なら、項目に絵が付く', () => {
    const tree = treeWith({
      feelings: [{ id: 'a', label: 'あ', text: 'あです。', icon: 'toilet' }],
    })
    expect(checkPanels(tree).warnings).toEqual([])
    expect(buildMenu('feelingsMain', { tree }).find((i) => i.id === 'a')?.icon).toBe('toilet')
  })

  it('知らない名前は警告で、言葉は出し、絵だけ付けない', () => {
    const tree = treeWith({
      moodRequest: [{ id: 'a', label: 'あ', text: 'あです。', icon: 'comfort' }],
    })
    expect(checkPanels(tree).warnings.map((w) => w.code)).toEqual(['iconUnknown'])
    const item = buildMenu('requests', { tree }).find((i) => i.id === 'a')
    expect(item?.label).toBe('あ')
    expect(item?.icon).toBeUndefined()
  })
})

describe('S7-05: 下の画面のラベル規則(globals.css の静的ピン)', () => {
  // フレーズタイルの絵はまだ 1 枚も採用されていないので、e2e のタイト画面検査
  // (checkTightScreenLabelsAndRing)では絵のあるフレーズタイルを実測できない。
  // 絵が採用されたときに規則が効く前提として、規則そのものの存在をここで縛る
  // (menu-tree.md §8 段階 7 の注記。CSS の実体は vitest が空にするため fs で読む)
  let css = ''
  beforeAll(async () => {
    // @ts-expect-error node:fs の型定義は無い(実行時には存在する)
    const fs = (await import('node:fs')) as { readFileSync: (path: string, enc: string) => string }
    const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
    css = fs.readFileSync(`${cwd}/src/styles/globals.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  })

  const ruleBody = (selector: string): string => {
    const i = css.indexOf(selector)
    expect(i, selector).toBeGreaterThanOrEqual(0)
    const open = css.indexOf('{', i)
    const close = css.indexOf('}', open)
    return css.slice(open, close)
  }

  it('5.3 文字ぶんの規則は、ホーム・文字盤以外の格子で絵のあるタイル(:has(.tile-icon))に掛かる', () => {
    const body = ruleBody('.grid-board:not(.grid-home):not(.grid-letters) .tile:has(.tile-icon)')
    expect(body).toContain('--label-fit-chars: 5.3')
  })

  it('高いセルでアイコンを縮める規則も下の画面にあり、確保する高さは 3.55em', () => {
    const body = ruleBody('.grid-board:not(.grid-home):not(.grid-letters) .tile-icon')
    expect(body).toContain('width: min(1.9em, calc(100cqb - 3.55em))')
    expect(body).toContain('height: min(1.9em, calc(100cqb - 3.55em))')
  })
})
