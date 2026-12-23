// タイルのアイコンの種類の正本(#203 段階 7)。項目の id では決めない(Issue #194):
// フレーズの id は介助者が編集でき、たまたまシステムの項目と同じ id になりうるため、
// アイコンは MenuItem.icon / Phrase.icon の値だけで決める。
// キーの割り当ては docs/menu-tree.md §6.2。絵そのものは人が1枚ずつ採用する(§6.5)ため、
// ここにキーがあっても、採用済みの絵が無ければ何も出ない(TileIcon.tsx / icons/registry.ts)。

export type TileIconKey =
  // 既存(段階 7 で SVG から黒単色のラスターに変換した 9 種。comfort は §6.2 で廃止)
  | 'emergency'
  | 'repeat'
  | 'yes'
  | 'no'
  | 'discomfort'
  | 'requests'
  | 'letters'
  | 'morse'
  | 'back'
  // 新規(§6.2。絵は未採用)
  | 'reply'
  | 'more'
  | 'feelings'
  | 'greet'
  | 'question'
  | 'wait'
  | 'ear'
  | 'pain'
  | 'turn'
  | 'fever'
  | 'hot'
  | 'cold'
  | 'drink'
  | 'toilet'
  | 'diaper'
  | 'sleep'
  | 'doctor'
  | 'medicine'
  | 'towel'
  | 'bed'
  | 'hold-hand'
  | 'curtain'
  | 'tv'
  | 'music'
  | 'glasses'
  | 'phone'
  | 'aircon'
  | 'futon'
  | 'clock'
  | 'calendar'
  // 痛い場所のまとまり(§6.2)
  | 'part-head'
  | 'part-chest'
  | 'part-back'
  | 'part-belly'
  | 'part-arm'
  | 'part-leg'
  // 痛い場所の細かい部位(§6.2 の `part-<部位>`。ほかの場所・管・傷のところ・
  // 床ずれのところには付けない)。まとまりのキーと重なる 頭・背中 は -part を付けて分ける
  | 'part-head-part'
  | 'part-face'
  | 'part-eye'
  | 'part-ear'
  | 'part-mouth'
  | 'part-neck'
  | 'part-shoulder'
  | 'part-back-part'
  | 'part-waist'
  | 'part-flank'
  | 'part-solar-plexus'
  | 'part-stomach'
  | 'part-lower-belly'
  | 'part-buttocks'
  | 'part-genitals'
  | 'part-upper-arm'
  | 'part-elbow'
  | 'part-forearm'
  | 'part-wrist'
  | 'part-hand'
  | 'part-finger'
  | 'part-thigh'
  | 'part-knee'
  | 'part-shin'
  | 'part-calf'
  | 'part-ankle'
  | 'part-toes'

/** 正しいキーの一覧。isTileIconKey が参照する(パネル定義の検査で知らない絵の名前を警告し、項目に付ける絵を選ぶ) */
export const TILE_ICON_KEYS: readonly TileIconKey[] = [
  'emergency',
  'repeat',
  'yes',
  'no',
  'discomfort',
  'requests',
  'letters',
  'morse',
  'back',
  'reply',
  'more',
  'feelings',
  'greet',
  'question',
  'wait',
  'ear',
  'pain',
  'turn',
  'fever',
  'hot',
  'cold',
  'drink',
  'toilet',
  'diaper',
  'sleep',
  'doctor',
  'medicine',
  'towel',
  'bed',
  'hold-hand',
  'curtain',
  'tv',
  'music',
  'glasses',
  'phone',
  'aircon',
  'futon',
  'clock',
  'calendar',
  'part-head',
  'part-chest',
  'part-back',
  'part-belly',
  'part-arm',
  'part-leg',
  'part-head-part',
  'part-face',
  'part-eye',
  'part-ear',
  'part-mouth',
  'part-neck',
  'part-shoulder',
  'part-back-part',
  'part-waist',
  'part-flank',
  'part-solar-plexus',
  'part-stomach',
  'part-lower-belly',
  'part-buttocks',
  'part-genitals',
  'part-upper-arm',
  'part-elbow',
  'part-forearm',
  'part-wrist',
  'part-hand',
  'part-finger',
  'part-thigh',
  'part-knee',
  'part-shin',
  'part-calf',
  'part-ankle',
  'part-toes',
]

export function isTileIconKey(value: unknown): value is TileIconKey {
  return typeof value === 'string' && (TILE_ICON_KEYS as readonly string[]).includes(value)
}
