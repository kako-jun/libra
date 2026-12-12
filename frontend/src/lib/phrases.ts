// 定型フレーズ(不快・返事・要望・痛い場所・その他(気持ち・あいさつ・まわり・聞きたい))の既定値と、介助者による編集内容の検証。
// 正本: docs/requirements.md §4.4, §4.5, §6 / Issue #8
//
// ここで編集できるのは「伝達メッセージ」の項目だけ。緊急・戻る・はい・いいえ・下位画面への
// 遷移項目は menus.ts のビルダーが構造で固定するため、編集内容がどうであっても
// ホームは先頭が緊急、通常下位画面は「戻る→緊急」、緊急詳細は「戻る→詳細候補」(§4.1)を保つ。

import type { ScreenId, Tone } from './menus'
import { isTileIconKey, type TileIconKey } from './iconKeys'
import { currentLocale, t, translateIn, tx, type Locale } from './i18n'

export type PhraseGroup =
  | 'discomfort'
  | 'discomfortOther'
  | 'discomfortMore'
  | 'painLocation'
  | 'painHead'
  | 'painBack'
  | 'painBelly'
  | 'painArm'
  | 'painLeg'
  | 'moodRequest'
  | 'requestsMore'
  | 'requestsMore2'
  | 'greetings'
  | 'greetingsMore'
  | 'feelings'
  | 'feelingsMore'
  | 'surroundings'
  | 'surroundingsMore'
  | 'questions'
  | 'questionsMore'
  | 'reply'
  | 'replyMore'
  | 'replyMore2'

export interface Phrase {
  id: string
  /** タイルに出す短い表示ラベル */
  label: string
  /** 伝達として表示・読み上げる全文 */
  text: string
  tone?: Tone
  /** タイルに添えるアイコンの種類(#203 段階 7。docs/menu-tree.md §6)。持つのは既定の言葉だけ。
   *  アイコンは id ではなくこのフィールドで決める(Issue #194)。介助者がラベルを書き換えると
   *  外れる(PhraseEditor)。赤い言葉・緊急の詳細・痛みの強さ・気持ち・あいさつには付けない */
  icon?: TileIconKey
}

/** 介助者が編集した項目。キーが無いグループは既定値を使う */
export type PhraseSets = Partial<Record<PhraseGroup, Phrase[]>>

/** パネルの並びの順(Issue #145): 返事(とその下の その他)、不快、不快の下の 痛い と その他、要望、
 *  その他(気持ち・あいさつ・まわり・聞きたい。#203 段階 6) */
export const PHRASE_GROUPS: PhraseGroup[] = [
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
  // ホームの「その他」の下(#203 段階 6)。気持ち・あいさつは段階 3・4 で先に作った
  // グループ(feelings・greetings)をそのまま使う(保存キーは変えない)
  'feelings',
  'feelingsMore',
  'greetings',
  'greetingsMore',
  'surroundings',
  'surroundingsMore',
  'questions',
  'questionsMore',
]

/** フレーズの編集先の名前(Issue #145): ホームからの道順を、実際のパネル名で示す。警告などもこの名前を使う */
export const PHRASE_GROUP_LABELS: Record<PhraseGroup, string> = {
  reply: '返事',
  replyMore: '返事 › その他',
  replyMore2: '返事 › その他 › その他',
  // 気持ちは段階 3・4 では返事の下に画面だけ残した駐車グループだった。段階 6 で その他 › 気持ち へ
  // 移した(保存キー `feelings` は変えない。画面 ID は保存キーと衝突させないため feelingsMain)
  feelings: 'その他 › 気持ち',
  feelingsMore: 'その他 › 気持ち › その他',
  discomfort: '不快',
  painLocation: '不快 › 痛い',
  // 痛い場所の細かい部位(#203 段階 5)。まとまりごとのグループで、介助者が編集できる
  painHead: '不快 › 痛い › 頭・首',
  painBack: '不快 › 痛い › 肩・背中・腰',
  painBelly: '不快 › 痛い › おなか・お尻',
  painArm: '不快 › 痛い › 腕・手',
  painLeg: '不快 › 痛い › 脚・足',
  discomfortOther: '不快 › その他',
  discomfortMore: '不快 › その他 › その他',
  requestsMore: '要望 › その他',
  requestsMore2: '要望 › その他 › その他',
  // あいさつは段階 4 では入口の無い駐車グループとして先に作り、段階 6 で その他 › あいさつ に入口を作った
  greetings: 'その他 › あいさつ',
  greetingsMore: 'その他 › あいさつ › その他',
  surroundings: 'その他 › まわり',
  surroundingsMore: 'その他 › まわり › その他',
  questions: 'その他 › 聞きたい',
  questionsMore: 'その他 › 聞きたい › その他',
  // 保存キー名 `moodRequest` は「要望」のフレーズグループ(画面ID `requests`)。保存済み設定を壊さないため
  // キー名は変えない(Issue #93 で画面ID `moodRequest` は `comfort`(旧・快)へ改名し、#203 段階 3 で `reply`(返事)へ改名した)。
  // 返事の続けて/やめて/変えては編集できない固定項目
  moodRequest: '要望',
}

/** 各フレーズの一覧を表示する画面 */
export const PHRASE_GROUP_SCREEN: Record<PhraseGroup, ScreenId> = {
  reply: 'reply',
  replyMore: 'replyMore',
  replyMore2: 'replyMore2',
  discomfort: 'discomfort',
  discomfortOther: 'discomfortOther',
  discomfortMore: 'discomfortMore',
  painLocation: 'painLocation',
  painHead: 'painHead',
  painBack: 'painBack',
  painBelly: 'painBelly',
  painArm: 'painArm',
  painLeg: 'painLeg',
  moodRequest: 'requests',
  requestsMore: 'requestsMore',
  requestsMore2: 'requestsMore2',
  // 画面 ID は保存キー(feelings・greetings・surroundings・questions)と衝突させないため、
  // 本体画面には Main を付け、その他の画面はグループと同じ名前にする(#203 段階 6。menu-tree.md §8)
  greetings: 'greetingsMain',
  greetingsMore: 'greetingsMore',
  feelings: 'feelingsMain',
  feelingsMore: 'feelingsMore',
  surroundings: 'surroundingsMain',
  surroundingsMore: 'surroundingsMore',
  questions: 'questionsMain',
  questionsMore: 'questionsMore',
}

/** 1画面の項目数の目安(緊急・戻る・遷移項目を含む)。超えたら警告する(requirements.md §4.1) */
export const SCREEN_ITEM_LIMIT = 8

/** 1グループに置ける上限（これは警告ではなく保存時の安全上限） */
export const MAX_PHRASES_PER_GROUP = 20
export const PHRASE_LABEL_MAX = 20
export const PHRASE_TEXT_MAX = 100

/** 編集不可の固定項目の数(緊急・戻る + 下位画面へ進む項目)。フレーズ以外で画面を占める数 */
export const FIXED_ITEM_COUNT: Record<PhraseGroup, number> = {
  reply: 6, // 緊急・戻る・続けて・やめて・変えて(固定)・その他→
  replyMore: 3, // 緊急・戻る・その他→
  replyMore2: 2, // 緊急・戻る
  discomfort: 4, // 緊急・戻る・痛い→・その他→
  discomfortOther: 3, // 緊急・戻る・その他→
  discomfortMore: 2, // 緊急・戻る
  // 痛い場所の画面(#203 段階 5): 戻る・緊急・5 つのまとまりへの遷移が固定で、フレーズとして
  // 画面に出るのは胸だけ(screenItemCount の注記を見る)。固定 7 + 胸 1 = 8 で満ちる
  painLocation: 7,
  painHead: 2, // 緊急・戻る
  painBack: 2, // 緊急・戻る
  painBelly: 2, // 緊急・戻る
  painArm: 2, // 緊急・戻る
  painLeg: 2, // 緊急・戻る
  moodRequest: 3, // 緊急・戻る・その他→
  requestsMore: 3, // 緊急・戻る・その他→
  requestsMore2: 2, // 緊急・戻る
  greetings: 3, // 緊急・戻る・その他→
  greetingsMore: 2, // 緊急・戻る
  feelings: 3, // 緊急・戻る・その他→
  feelingsMore: 2, // 緊急・戻る
  surroundings: 3, // 緊急・戻る・その他→
  surroundingsMore: 2, // 緊急・戻る
  questions: 3, // 緊急・戻る・その他→
  questionsMore: 2, // 緊急・戻る
}

/** 編集で作らせない表示ラベル(応答や操作と取り違える・位置を奪うのを防ぐ) */
const RESERVED_LABELS = ['戻る', 'はい', 'いいえ']

/** 緊急と取り違えさせない。ラベルにこれらを含む項目は作れない */
const EMERGENCY_WORDS = ['緊急', 'きんきゅう', 'キンキュウ']
/** 緊急の主文(上部の緊急表示・読み上げ・緊急と同じ文の拒否判定の正本)。本文なので句点を付ける(requirements.md §4.1.3) */
export const EMERGENCY_MESSAGE = '緊急です。来てください。'

/** 句読点・「…」「・」の有無や違いで同一判定を回避されないよう、比較用にこれらと空白を除く */
function stripPunctuation(value: string): string {
  return compact(value).replace(/[。、．，.,！!？?…・]/g, '')
}

/** 全角/半角・空白の違いで予約語を回避されないよう揃える */
function compact(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, '')
}

export const DEFAULT_PHRASES: Record<PhraseGroup, Phrase[]> = {
  // 不快(#203 段階 4)。トイレは要望(moodRequest)へ移した。息ができないは新しく足す赤い言葉
  discomfort: [
    { id: 'suffering', label: '苦しい', text: '苦しいです。', tone: 'urgent' },
    { id: 'cant-breathe', label: '息ができない', text: '息ができません。', tone: 'urgent' },
    { id: 'phlegm', label: '痰を取ってほしい', text: '痰を取ってほしいです。' },
    {
      id: 'reposition',
      label: '体の向きを変えたい',
      text: '体の向きを変えたいです。',
      icon: 'turn',
    },
  ],
  // 不快 › その他(#203 段階 4 で既定を差し替え)。赤い 4 つを先にまとめ、熱っぽいは赤にしない。
  // 保存キー `discomfortOther` は変えない。編集済みの端末では保存した値がそのまま使われ、
  // この新しい既定は出ない(§4.4。自動で書き換えない)
  discomfortOther: [
    { id: 'feel-unwell', label: '気分が悪い', text: '気分が悪いです。', tone: 'urgent' },
    { id: 'nausea', label: '吐きそう', text: '吐きそうです。', tone: 'urgent' },
    // 管が抜けたは現場の言い回しが要確認(#203)
    { id: 'tube-out', label: '管が抜けた', text: '管が抜けました。', tone: 'urgent' },
    { id: 'about-to-fall', label: '落ちそう', text: 'ベッドから落ちそうです。', tone: 'urgent' },
    { id: 'feverish', label: '熱っぽい', text: '熱っぽいです。', icon: 'fever' },
  ],
  // 不快 › その他 › その他(#203 段階 4 で新設)。すべて編集でき、赤い言葉は置かない。
  // 暑い〜眠れないの 5 つは discomfortOther の旧既定からここへ移した(id は元のまま)
  discomfortMore: [
    { id: 'hot', label: '暑い', text: '暑いです。', icon: 'hot' },
    { id: 'cold', label: '寒い', text: '寒いです。', icon: 'cold' },
    { id: 'thirsty', label: '喉が渇いた', text: '喉が渇きました。', icon: 'drink' },
    { id: 'itchy', label: 'かゆい', text: 'かゆいです。' },
    { id: 'cant-sleep', label: '眠れない', text: '眠れません。' },
    { id: 'numb', label: 'しびれる', text: 'しびれます。' },
  ],
  // 痛い場所(#203 段階 5 で具体化)。保存キー `painLocation` は変えない。
  //
  // 【互換の判断】段階 5 より前は、このグループの既定が 頭・胸・おなか・背中腰・手足・その他 の
  // 6 か所で、介助者がこの一覧を編集して保存している端末がある。段階 5 の 痛い 画面は
  // 「頭・首 / 胸 / 肩・背中・腰 / おなか・お尻 / 腕・手 / 脚・足」の並びで、まとまりへの遷移は
  // menus.ts の構造で固定し、細かい部位はまとまりごとの新しいグループ(painHead など)に置く。
  // このグループから画面に出るのは胸(id 'chest'。tone: 'urgent' の赤い経路)だけで、段階 5 より
  // 前に保存された一覧に胸があれば、その編集内容(ラベル・文・赤フラグ)をそのまま使う。
  // 胸以外の旧項目(頭・おなか・背中腰・手足・その他)は、保存データには残るが画面には出ない
  // (部位は新しいグループの既定に置き換わったため。頭は painHead の 頭、おなかは painBelly の
  // おなか、など)。保存値を自動で書き換え・削除はしない。正規化(normalizePhraseSets)は
  // このグループを従来どおり受け入れるので、旧データでも壊れない。
  painLocation: [
    { id: 'chest', label: '胸', text: '胸が痛いです。', tone: 'urgent', icon: 'part-chest' },
  ],
  // 痛い場所の細かい部位(#203 段階 5)。まとまりごとに 6 か所、全部で 30 か所。
  // どれも「○○が痛いです。」の文で、選ぶと強さの画面へ進む。左右はパネルで持たない
  // (介助者が編集で「右ひざ」のような言葉を足せる)。かかとは既定に入れない(編集で足せる)
  painHead: [
    { id: 'head', label: '頭', text: '頭が痛いです。', icon: 'part-head-part' },
    { id: 'face', label: '顔', text: '顔が痛いです。', icon: 'part-face' },
    { id: 'eye', label: '目', text: '目が痛いです。', icon: 'part-eye' },
    { id: 'ear', label: '耳', text: '耳が痛いです。', icon: 'part-ear' },
    { id: 'mouth', label: '口・歯', text: '口・歯が痛いです。', icon: 'part-mouth' },
    { id: 'neck', label: '首・のど', text: '首・のどが痛いです。', icon: 'part-neck' },
  ],
  painBack: [
    { id: 'shoulder', label: '肩', text: '肩が痛いです。', icon: 'part-shoulder' },
    { id: 'back', label: '背中', text: '背中が痛いです。', icon: 'part-back-part' },
    { id: 'waist', label: '腰', text: '腰が痛いです。', icon: 'part-waist' },
    // 脇腹・床ずれのところは現場の言い回しが要確認(#203)
    { id: 'flank', label: '脇腹', text: '脇腹が痛いです。', icon: 'part-flank' },
    { id: 'bedsore', label: '床ずれのところ', text: '床ずれのところが痛いです。' },
    // 「ほかの場所」は、このまとまりの最後に置く(menu-tree.md §2)
    { id: 'other-place', label: 'ほかの場所', text: 'ほかの場所が痛いです。' },
  ],
  painBelly: [
    {
      id: 'solar-plexus',
      label: 'みぞおち',
      text: 'みぞおちが痛いです。',
      icon: 'part-solar-plexus',
    },
    { id: 'stomach', label: 'おなか', text: 'おなかが痛いです。', icon: 'part-stomach' },
    { id: 'lower-belly', label: '下腹', text: '下腹が痛いです。', icon: 'part-lower-belly' },
    { id: 'buttocks', label: 'お尻', text: 'お尻が痛いです。', icon: 'part-buttocks' },
    // 陰部・管・傷のところは現場の言い回しが要確認(#203)
    { id: 'genitals', label: '陰部', text: '陰部が痛いです。', icon: 'part-genitals' },
    { id: 'tube-wound', label: '管・傷のところ', text: '管・傷のところが痛いです。' },
  ],
  painArm: [
    { id: 'upper-arm', label: '二の腕', text: '二の腕が痛いです。', icon: 'part-upper-arm' },
    { id: 'elbow', label: 'ひじ', text: 'ひじが痛いです。', icon: 'part-elbow' },
    // 前腕は現場の言い回しが要確認(#203。現場では「腕」と言うことも多い)
    { id: 'forearm', label: '前腕', text: '前腕が痛いです。', icon: 'part-forearm' },
    { id: 'wrist', label: '手首', text: '手首が痛いです。', icon: 'part-wrist' },
    { id: 'hand', label: '手', text: '手が痛いです。', icon: 'part-hand' },
    { id: 'finger', label: '指', text: '指が痛いです。', icon: 'part-finger' },
  ],
  painLeg: [
    { id: 'thigh', label: '太もも', text: '太ももが痛いです。', icon: 'part-thigh' },
    { id: 'knee', label: 'ひざ', text: 'ひざが痛いです。', icon: 'part-knee' },
    { id: 'shin', label: 'すね', text: 'すねが痛いです。', icon: 'part-shin' },
    { id: 'calf', label: 'ふくらはぎ', text: 'ふくらはぎが痛いです。', icon: 'part-calf' },
    { id: 'ankle', label: '足首', text: '足首が痛いです。', icon: 'part-ankle' },
    { id: 'toes', label: '足先', text: '足先が痛いです。', icon: 'part-toes' },
  ],
  // 要望(#203 段階 4)。来てほしい・助けては新しく足す赤い言葉。トイレは不快から移した(id は元の 'toilet' のまま)。
  // 静かにしてほしい・話したい・家族に会いたいは 要望 › その他(requestsMore)へ移した。
  // ありがとうは あいさつ(段階 6)の言葉なので、要望には置かず greetings へ駐車した(下の注記を見る)
  moodRequest: [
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
  ],
  // 要望 › その他(#203 段階 4 で新設)。すべて編集でき、赤い言葉は置かない。
  // 静かにしてほしい・話したい・家族に会いたいは moodRequest の旧既定からここへ移した(id は元のまま)。
  // 薬がほしいは現場の言い回しが要確認(#203)
  requestsMore: [
    { id: 'quiet', label: '静かにしてほしい', text: '静かにしてほしいです。' },
    { id: 'talk', label: '話したい', text: '話したいです。' },
    { id: 'family', label: '家族に会いたい', text: '家族に会いたいです。' },
    { id: 'doctor', label: '先生と話したい', text: '先生と話したいです。', icon: 'doctor' },
    { id: 'medicine', label: '薬がほしい', text: '薬がほしいです。', icon: 'medicine' },
  ],
  // 要望 › その他 › その他(#203 段階 4 で新設)。すべて編集でき、赤い言葉は置かない。
  // 伝える文は、どれもラベルに「ほしいです。」を付けた形
  requestsMore2: [
    { id: 'wet-mouth', label: '口を湿らせてほしい', text: '口を湿らせてほしいです。' },
    { id: 'wipe-body', label: '体を拭いてほしい', text: '体を拭いてほしいです。', icon: 'towel' },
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
  ],
  // あいさつ(#203 段階 4 で駐車として新設し、段階 6 で その他 › あいさつ に入口を作った)。
  // ありがとうは要望(moodRequest)の旧既定からここへ移した(id は元の 'thanks' のまま)。
  // 伝える文は、どれもラベルに句点を付けた形(menu-tree.md §2)
  greetings: [
    { id: 'thanks', label: 'ありがとう', text: 'ありがとう。' },
    { id: 'good-morning', label: 'おはよう', text: 'おはよう。' },
    { id: 'good-night', label: 'おやすみ', text: 'おやすみ。' },
    { id: 'sorry', label: 'ごめんね', text: 'ごめんね。' },
    { id: 'see-you', label: 'またね', text: 'またね。' },
  ],
  // あいさつ › その他(#203 段階 6 で新設)。すべて編集でき、赤い言葉は置かない。
  // 伝える文は、どれもラベルに句点を付けた形
  greetingsMore: [
    { id: 'hello', label: 'こんにちは', text: 'こんにちは。' },
    { id: 'welcome-back', label: 'おかえり', text: 'おかえり。' },
    { id: 'go-safely', label: 'いってらっしゃい', text: 'いってらっしゃい。' },
    { id: 'regards', label: 'よろしく', text: 'よろしく。' },
    { id: 'good-work', label: 'お疲れさま', text: 'お疲れさま。' },
    { id: 'love', label: '大好き', text: '大好き。' },
  ],
  // まわり(#203 段階 6 で新設)。すべて編集でき、赤い言葉は置かない。
  // 物の名前の伝える文は「○○のことでお願いがあります。」。例外はカーテン(動かしてほしい)と
  // まぶしい・暗い(「〜です。」)の 3 つ(menu-tree.md §2。言い回しは要確認)
  surroundings: [
    { id: 'dazzling', label: 'まぶしい', text: 'まぶしいです。' },
    { id: 'dark', label: '暗い', text: '暗いです。' },
    { id: 'curtain', label: 'カーテン', text: 'カーテンを動かしてほしいです。', icon: 'curtain' },
    { id: 'tv', label: 'テレビ', text: 'テレビのことでお願いがあります。', icon: 'tv' },
    { id: 'music', label: '音楽', text: '音楽のことでお願いがあります。', icon: 'music' },
  ],
  // まわり › その他(#203 段階 6 で新設)。すべて編集でき、赤い言葉は置かない。
  // どれも物の名前なので、伝える文は「○○のことでお願いがあります。」
  surroundingsMore: [
    { id: 'window', label: '窓', text: '窓のことでお願いがあります。' },
    { id: 'aircon', label: 'エアコン', text: 'エアコンのことでお願いがあります。', icon: 'aircon' },
    { id: 'futon', label: '布団', text: '布団のことでお願いがあります。', icon: 'futon' },
    { id: 'glasses', label: '眼鏡', text: '眼鏡のことでお願いがあります。', icon: 'glasses' },
    { id: 'phone', label: '携帯電話', text: '携帯電話のことでお願いがあります。', icon: 'phone' },
    { id: 'photo', label: '写真', text: '写真のことでお願いがあります。' },
  ],
  // 聞きたい(#203 段階 6 で新設)。すべて編集でき、赤い言葉は置かない。
  // 伝える文は「〜ですか？」の形(requirements.md §4.1.3。疑問形は「？」で終え、句点を重ねない)
  questions: [
    { id: 'what-time', label: 'いま何時', text: 'いま何時ですか？', icon: 'clock' },
    { id: 'what-day', label: '今日は何日', text: '今日は何日ですか？', icon: 'calendar' },
    { id: 'family-visit', label: '家族はいつ来る', text: '家族はいつ来ますか？' },
    { id: 'what-next', label: 'これから何をする', text: 'これから何をしますか？' },
    { id: 'body-state', label: '体はどうなっている', text: '体はどうなっていますか？' },
  ],
  // 聞きたい › その他(#203 段階 6 で新設)。すべて編集でき、赤い言葉は置かない。
  // 伝える文は「〜ですか？」の形
  questionsMore: [
    { id: 'when-home', label: 'いつ帰れる', text: 'いつ帰れますか？' },
    { id: 'where-here', label: 'ここはどこ', text: 'ここはどこですか？' },
    { id: 'weather', label: '外の天気', text: '外の天気はどうですか？' },
    { id: 'home-safe', label: '家は大丈夫', text: '家は大丈夫ですか？' },
    { id: 'what-medicine', label: '何の薬', text: '何の薬ですか？' },
    { id: 'test-result', label: '検査の結果', text: '検査の結果はどうですか？' },
  ],
  // 返事の編集できる言葉だけ(続けて・やめて・変えては menus.ts の固定項目。#203 段階 3)
  reply: [
    { id: 'wait', label: '待って', text: '待ってください。', icon: 'wait' },
    { id: 'dont-know', label: 'わからない', text: 'わかりません。' },
  ],
  replyMore: [
    { id: 'mistake', label: 'まちがえた', text: 'いまのは間違いです。' },
    // 大丈夫は要望(moodRequest)の既定からここへ移した(#203 段階 3)。id は元の 'fine' のまま
    { id: 'fine', label: '大丈夫', text: '大丈夫です。' },
    { id: 'say-again', label: 'もう一度言って', text: 'もう一度言ってください。', icon: 'ear' },
    { id: 'speak-slowly', label: 'ゆっくり話して', text: 'ゆっくり話してください。' },
    { id: 'ask-differently', label: '聞き方を変えて', text: 'ほかの聞き方をしてください。' },
  ],
  replyMore2: [
    { id: 'later', label: 'あとで', text: 'あとでお願いします。' },
    { id: 'neither', label: 'どちらでもない', text: 'どちらでもありません。' },
    { id: 'leave-it', label: '任せる', text: 'お任せします。' },
    { id: 'let-me-think', label: '考えさせて', text: '考えさせてください。' },
    { id: 'a-little', label: '少し', text: '少しです。' },
    { id: 'a-lot', label: 'たくさん', text: 'たくさんです。' },
  ],
  // 気持ち(#203 段階 6 で その他 › 気持ち へ移し、既定を表の 5 つに差し替えた)。
  // 保存キー `feelings` は変えない。助けては赤い言葉(要望の助けてと同じ言葉で、同じ扱い。§4.3)。
  // 落ち着かないは 気持ち › その他(feelingsMore)へ移した(id は元のまま)。
  // 段階 6 より前にこのグループを編集して保存した端末では、保存した値がそのまま使われ、
  // この新しい既定(助けて・こわい・つらい)は出ない(§4.4 と同じ扱い。自動で書き換えない)
  feelings: [
    { id: 'help', label: '助けて', text: '助けてください。', tone: 'urgent' },
    { id: 'anxious', label: '不安', text: '不安です。' },
    { id: 'lonely', label: 'さみしい', text: 'さみしいです。' },
    { id: 'scared', label: 'こわい', text: 'こわいです。' },
    { id: 'hard', label: 'つらい', text: 'つらいです。' },
  ],
  // 気持ち › その他(#203 段階 6 で新設)。すべて編集でき、赤い言葉は置かない。
  // 落ち着かないは feelings の旧既定からここへ移した(id は元のまま)
  feelingsMore: [
    { id: 'happy', label: 'うれしい', text: 'うれしいです。' },
    { id: 'restless', label: '落ち着かない', text: '落ち着かないです。' },
    { id: 'sad', label: '悲しい', text: '悲しいです。' },
    { id: 'angry', label: '腹が立つ', text: '腹が立ちます。' },
    { id: 'tired', label: '疲れた', text: '疲れました。' },
    { id: 'relieved', label: '安心した', text: '安心しました。' },
  ],
}

const TONES: Tone[] = ['neutral', 'urgent']

/** 英語の予約語(戻る・はい・いいえの英訳。Issue #208) */
const RESERVED_LABELS_EN = ['back', 'yes', 'no']

/**
 * 表示に使えない理由。使える項目なら null(編集画面で理由を示すのに使う)。
 * 予約語・緊急語・緊急文の判定は、画面の言語ではなく、そのフレーズのまとまりが属する
 * 言語(loc)で決める(Issue #208)。日本語のまとまりには日本語の規則だけ、英語のまとまりには
 * 英語の規則だけが効く(例: 英語のまとまりの「はい」は日本の予約語では弾かれない)。
 * 理由の文言は表示する画面の言語(t())で返す。
 */
export function phraseProblem(phrase: Phrase, loc: Locale): string | null {
  const label = compact(phrase.label)
  const text = compact(phrase.text)
  if (label === '') return t('表示ラベルが空です。')
  if (text === '') return t('伝える文が空です。')
  if (loc === 'ja') {
    if (RESERVED_LABELS.includes(stripPunctuation(label)))
      return t('「{label}」は予約された名前です。', { label })
    if (EMERGENCY_WORDS.some((word) => label.includes(word))) {
      return t('緊急と取り違えるため「緊急」を含むラベルは使えません。')
    }
    if (stripPunctuation(text) === stripPunctuation(EMERGENCY_MESSAGE)) {
      return t('緊急の表示と同じ文は使えません。')
    }
    return null
  }
  if (RESERVED_LABELS_EN.includes(stripPunctuation(label).toLowerCase()))
    return t('「{label}」は予約された名前です。', { label })
  // 英語の "Emergency" も、日本語の「緊急」と同じく緊急と取り違えるため使えない(Issue #208)
  if (label.toLowerCase().includes('emergency')) {
    return t('緊急と取り違えるため「緊急」を含むラベルは使えません。')
  }
  if (
    stripPunctuation(text).toLowerCase() ===
    stripPunctuation(translateIn('en', EMERGENCY_MESSAGE)).toLowerCase()
  ) {
    return t('緊急の表示と同じ文は使えません。')
  }
  return null
}

/** 表示に使える項目か(loc はそのフレーズのまとまりの言語) */
export function isUsablePhrase(phrase: Phrase, loc: Locale): boolean {
  return phraseProblem(phrase, loc) === null
}

/**
 * そのグループで表示するフレーズ。編集がなければ既定、編集内容のうち使えない項目は除く。
 * 既定の言葉は言語に合わせて辞書から引く(Issue #208)。編集済みの言葉(sets)は、その言語用に
 * 編集されたものが呼び出し側から渡される前提で、そのまま使う(自動翻訳はしない)
 */
export function phrasesFor(
  group: PhraseGroup,
  sets?: PhraseSets,
  loc: Locale = currentLocale(),
): Phrase[] {
  const custom = sets?.[group]
  if (!custom) {
    if (loc === 'ja') return DEFAULT_PHRASES[group]
    return DEFAULT_PHRASES[group].map((p) => ({
      ...p,
      label: translateIn(loc, p.label),
      text: translateIn(loc, p.text),
    }))
  }
  return custom.filter((p) => isUsablePhrase(p, loc))
}

/** フレーズの編集先の名前を、現在の言語で返す(Issue #208) */
export function phraseGroupLabel(group: PhraseGroup): string {
  return tx(PHRASE_GROUP_LABELS[group])
}

/** 緊急の主文を、現在の言語で返す(Issue #208)。EMERGENCY_MESSAGE は日本語の正本 */
export function emergencyMessage(): string {
  return tx(EMERGENCY_MESSAGE)
}

/**
 * 編集済みのまとまりで、画面に出ていない既定の言葉(#203 段階 8)。
 * そのまとまりを保存した端末では保存した値がそのまま使われ、あとから足された既定の言葉
 * (新しい赤い言葉を含む)は出ない(§4.4。自動で書き換えない)。編集していないまとまりは
 * 既定そのままを使うので、欠けている言葉は無い(空を返す)。
 * 介助者メニューのフレーズ編集で注意を出すために使う(本人の画面には出さない)
 */
export function missingDefaultPhrases(
  group: PhraseGroup,
  sets?: PhraseSets,
  loc: Locale = currentLocale(),
): Phrase[] {
  const saved = sets?.[group]
  if (!saved) return []
  // id があっても表示に使えない項目(空欄など)は本人の画面に出ないので、出ているとは数えない
  // (phrasesFor が isUsablePhrase で除くのと同じ基準)
  const savedIds = new Set(saved.filter((p) => isUsablePhrase(p, loc)).map((p) => p.id))
  return DEFAULT_PHRASES[group].filter((p) => !savedIds.has(p.id))
}

/**
 * 痛い場所として扱うフレーズグループ(#203 段階 5)。painLocation(胸)と、まとまりごとの
 * 細かい部位(painHead など)。これらの項目は、選ぶと強さの画面へ進む(menus.ts)
 */
export const PAIN_PHRASE_GROUPS: PhraseGroup[] = [
  'painLocation',
  'painHead',
  'painBack',
  'painBelly',
  'painArm',
  'painLeg',
]

/**
 * その画面の総項目数(緊急・戻る・遷移項目を含む)。
 * loc は sets が属する言語(phrasesFor / phraseProblem と同じ規則。Issue #208 レビュー round 2)。
 * 省略時は現在の表示言語で、呼び出し側が表示言語の sets を渡す場合に限る
 */
export function screenItemCount(
  group: PhraseGroup,
  sets?: PhraseSets,
  loc: Locale = currentLocale(),
): number {
  // 痛い画面に出る painLocation のフレーズは胸(id 'chest')だけなので、数えるのも胸だけ
  // (段階 5 より前の保存一覧の胸以外の項目は画面に出ない。上の DEFAULT_PHRASES の注記を見る)。
  // これにより、旧一覧を保存した端末でも痛い画面は 8 項目を超えない
  if (group === 'painLocation') {
    return (
      FIXED_ITEM_COUNT[group] + (phrasesFor(group, sets, loc).some((p) => p.id === 'chest') ? 1 : 0)
    )
  }
  return FIXED_ITEM_COUNT[group] + phrasesFor(group, sets, loc).length
}

/** 目安(SCREEN_ITEM_LIMIT)を超えているか。超えたら2段階化か削除を促す */
export function isOverItemLimit(
  group: PhraseGroup,
  sets?: PhraseSets,
  loc: Locale = currentLocale(),
): boolean {
  return screenItemCount(group, sets, loc) > SCREEN_ITEM_LIMIT
}

/** 絵文字などのサロゲートペアを途中で切らずに、文字数で切り詰める */
function truncate(value: string, max: number): string {
  return Array.from(value).slice(0, max).join('')
}

function normalizePhrase(input: unknown): Phrase | null {
  if (typeof input !== 'object' || input === null) return null
  const raw = input as Record<string, unknown>
  if (typeof raw.id !== 'string' || raw.id === '') return null
  if (typeof raw.label !== 'string' || typeof raw.text !== 'string') return null
  const phrase: Phrase = {
    id: raw.id.slice(0, 64),
    label: truncate(raw.label, PHRASE_LABEL_MAX),
    text: truncate(raw.text, PHRASE_TEXT_MAX),
  }
  if (TONES.includes(raw.tone as Tone) && raw.tone !== 'neutral') phrase.tone = raw.tone as Tone
  // アイコンは正しいキーだけを受け入れる(#203 §6.1)。違う値なら、その項目ごとではなく
  // icon だけを落として言葉は残す
  if (isTileIconKey(raw.icon)) phrase.icon = raw.icon
  return phrase
}

/**
 * フレーズ保存値の世代。設定(settings.ts の phrasesVersion)に印として保存・書き出しする。
 * 1 = 句点導入(Issue #46)後。印が無い・1 未満の保存値と取り込みJSONだけを一度だけ昇格し、
 * 昇格後は印を付けて以降の読み込みでは昇格しない(介助者が句点を意図的に消した文を戻さない)。
 */
export const PHRASES_VERSION = 1

/**
 * 句点導入(Issue #46)前に保存された「既定そのままの文」を、新しい既定(句点つき)へ揃える。
 * 同じグループ・同じ id の既定と、句点を除いて完全一致するときだけ。介助者が書き換えた文は触らない。
 * 呼び出すのは印(phrasesVersion)が古い保存値だけ。
 */
function upgradeLegacyDefaultText(group: PhraseGroup, phrase: Phrase): Phrase {
  const base = DEFAULT_PHRASES[group].find((p) => p.id === phrase.id)
  if (base && base.text.endsWith('。') && phrase.text === base.text.slice(0, -1)) {
    return { ...phrase, text: base.text }
  }
  return phrase
}

/** 未知の値を安全な PhraseSets へ丸める。壊れた項目は捨て、id の重複は後ろを捨てる。 */
export function normalizePhraseSets(
  input: unknown,
  /** 旧既定(句点なし)を新既定へ昇格するか。既定は false。settings.ts が印の古い保存値・取り込みにだけ true を渡す */
  upgradeLegacy = false,
): PhraseSets {
  if (typeof input !== 'object' || input === null) return {}
  const raw = input as Record<string, unknown>
  const result: PhraseSets = {}
  for (const group of PHRASE_GROUPS) {
    const list = raw[group]
    if (!Array.isArray(list)) continue
    const seen = new Set<string>()
    const phrases: Phrase[] = []
    for (const item of list) {
      const parsed = normalizePhrase(item)
      if (!parsed || seen.has(parsed.id)) continue
      seen.add(parsed.id)
      phrases.push(upgradeLegacy ? upgradeLegacyDefaultText(group, parsed) : parsed)
      if (phrases.length >= MAX_PHRASES_PER_GROUP) break
    }
    result[group] = phrases
  }
  return result
}

/** 追加フレーズの id。既存と重ならない値にする */
export function newPhraseId(existing: Phrase[]): string {
  const used = new Set(existing.map((p) => p.id))
  let n = existing.length + 1
  while (used.has(`custom-${n}`)) n += 1
  return `custom-${n}`
}

/** 痛みの強さ(Issue #12)。場所を選んだあとに選ぶ */
export type PainIntensity = 'little' | 'quite' | 'very'

export const PAIN_INTENSITY_WORDS: Record<PainIntensity, string> = {
  little: '少し',
  quite: 'かなり',
  very: 'とても',
}

/**
 * 痛い場所の全文に強さを入れる。「胸が痛いです」→「胸がとても痛いです」。
 * 全文に「痛いです」が無い(介助者が自由に編集した)ときは、強さを読点の後ろに足す。
 * 句点で終わる文は句点の前に入れ(「…変です、とても。」)、句点がない文は末尾に足す。
 */
export function composePainText(text: string, intensity: PainIntensity): string {
  const word = PAIN_INTENSITY_WORDS[intensity]
  if (currentLocale() === 'en') {
    // 英語は強さを文末(句点の前)に足す: "My chest hurts." → "My chest hurts a little."
    const enWord = { little: 'a little', quite: 'a lot', very: 'very much' }[intensity]
    if (text.endsWith('.')) return `${text.slice(0, -1)} ${enWord}.`
    return `${text} ${enWord}`
  }
  if (text.includes('痛いです')) return text.replace('痛いです', `${word}痛いです`)
  // 句点で終わる文は、強さを句点の前に入れる(本人の伝達文に括弧書きを混ぜない)
  if (text.endsWith('。')) return `${text.slice(0, -1)}、${word}。`
  return `${text}、${word}`
}
