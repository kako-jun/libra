// Issue #208 観点 E21: ソース走査。「利用者に見える日本語の文字列は、すべて辞書引き
// (t() / tx() / locLabels())を通す」を、対象ファイルの文字列リテラルと JSX テキストを
// 機械的に拾って固定する。辞書引きを通らない日本語は、理由を書いた許容リスト
// (正本の定数・言語で分岐する枝・符号そのもの等)に挙げたものだけを認める。
// 許容リストの項目は「実際に現れたもの」だけに限る(陳腐化したらこの検査が落ちる)。
// 対象は src/ の全コンポーネントと src/lib/ の全モジュール。ただし辞書そのもの
// (lib/i18n/ja.ts・en.ts。全文がキー/訳で、走査しても意味が無い)と、利用者に見える
// 文言を持たない env.d.ts / test-setup.ts は対象外(下の EXCLUDED に理由を固定する)。
import { describe, expect, it } from 'vitest'
import appSrc from '../../App.tsx?raw'
import caregiverInputTestPanelSrc from '../../CaregiverInputTestPanel.tsx?raw'
import caregiverMenuSrc from '../../CaregiverMenu.tsx?raw'
import choiceFieldSrc from '../../ChoiceField.tsx?raw'
import dataSectionSrc from '../../DataSection.tsx?raw'
import idleRingSrc from '../../IdleRing.tsx?raw'
import installSectionSrc from '../../InstallSection.tsx?raw'
import phraseEditorSrc from '../../PhraseEditor.tsx?raw'
import rangeFieldSrc from '../../RangeField.tsx?raw'
import tileIconSrc from '../../TileIcon.tsx?raw'
import tilePreviewSrc from '../../TilePreview.tsx?raw'
import indexSrc from '../../index.tsx?raw'
import appBusySrc from '../appBusy.ts?raw'
import appInfoSrc from '../appInfo.ts?raw'
import emergencyStateSrc from '../emergencyState.ts?raw'
import feedbackSrc from '../feedback.ts?raw'
import fitHeadingSrc from '../fitHeading.ts?raw'
import gridLayoutSrc from '../gridLayout.ts?raw'
import i18nIndexSrc from '../i18n/index.ts?raw'
import iconKeysSrc from '../iconKeys.ts?raw'
import idleLapsSrc from '../idleLaps.ts?raw'
import idleProgressSrc from '../idleProgress.ts?raw'
import inputDispatchSrc from '../inputDispatch.ts?raw'
import installSrc from '../install.ts?raw'
import menusSrc from '../menus.ts?raw'
import guidanceSrc from '../guidance.ts?raw'
import morseSrc from '../morse.ts?raw'
import morseInputSrc from '../morseInput.ts?raw'
import offlineReadySrc from '../offlineReady.ts?raw'
import panelGridStandardSrc from '../panelGridStandard.ts?raw'
import photoSrc from '../photo.ts?raw'
import phrasesSrc from '../phrases.ts?raw'
import scanSrc from '../scan.ts?raw'
import settingsSrc from '../settings.ts?raw'
import switchInputSrc from '../switchInput.ts?raw'
import toneSrc from '../tone.ts?raw'
import transmissionSrc from '../transmission.ts?raw'
import inputTestSrc from '../inputTest.ts?raw'
import pwaUpdateSrc from '../pwaUpdate.ts?raw'
import wakeLockSrc from '../wakeLock.ts?raw'

const JP_CHAR = /[぀-ヿ一-鿿]/

// ---- 簡易トークナイザ(コメント除去・文字列リテラルの収集・テンプレートの ${} 対応) ----

interface Tok {
  kind: 'str' | 'id' | 'punct'
  value: string
}

function tokenize(src: string): { tokens: Tok[]; codeOnly: string } {
  const tokens: Tok[] = []
  const code: string[] = []
  let i = 0
  const n = src.length
  const interpDepths: number[] = []
  let braceDepth = 0
  let mode: 'code' | 'sq' | 'dq' | 'tpl' | 'lc' | 'bc' = 'code'
  let buf = ''
  while (i < n) {
    const c = src[i]
    const c2 = src[i + 1] ?? ''
    if (mode === 'lc') {
      if (c === '\n') {
        mode = 'code'
        code.push(c)
      }
      i += 1
      continue
    }
    if (mode === 'bc') {
      if (c === '*' && c2 === '/') {
        mode = 'code'
        i += 2
      } else i += 1
      continue
    }
    if (mode === 'sq' || mode === 'dq') {
      const q = mode === 'sq' ? "'" : '"'
      if (c === '\\') {
        buf += c + c2
        i += 2
        continue
      }
      if (c === q) {
        tokens.push({ kind: 'str', value: buf })
        buf = ''
        mode = 'code'
        code.push('""')
        i += 1
        continue
      }
      buf += c
      i += 1
      continue
    }
    if (mode === 'tpl') {
      if (c === '\\') {
        buf += c + c2
        i += 2
        continue
      }
      if (c === '`') {
        tokens.push({ kind: 'str', value: buf })
        buf = ''
        mode = 'code'
        code.push('""')
        i += 1
        continue
      }
      if (c === '$' && c2 === '{') {
        tokens.push({ kind: 'str', value: buf })
        buf = ''
        interpDepths.push(braceDepth)
        mode = 'code'
        code.push('{}')
        i += 2
        continue
      }
      buf += c
      i += 1
      continue
    }
    // code
    if (c === '/' && c2 === '/') {
      mode = 'lc'
      i += 2
      continue
    }
    if (c === '/' && c2 === '*') {
      mode = 'bc'
      i += 2
      continue
    }
    if (c === "'") {
      mode = 'sq'
      buf = ''
      i += 1
      continue
    }
    if (c === '"') {
      mode = 'dq'
      buf = ''
      i += 1
      continue
    }
    if (c === '`') {
      mode = 'tpl'
      buf = ''
      i += 1
      continue
    }
    if (c === '{') {
      braceDepth += 1
      code.push(c)
      tokens.push({ kind: 'punct', value: c })
      i += 1
      continue
    }
    if (c === '}') {
      if (interpDepths.length && braceDepth === interpDepths[interpDepths.length - 1]) {
        interpDepths.pop()
        mode = 'tpl'
        buf = ''
        code.push(c)
        i += 1
        continue
      }
      braceDepth -= 1
      code.push(c)
      tokens.push({ kind: 'punct', value: c })
      i += 1
      continue
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i
      while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j += 1
      const word = src.slice(i, j)
      tokens.push({ kind: 'id', value: word })
      code.push(word)
      i = j
      continue
    }
    if (c === '(' || c === ')' || c === ',') tokens.push({ kind: 'punct', value: c })
    code.push(c)
    i += 1
  }
  return { tokens, codeOnly: code.join('') }
}

/** t() / tx() / locLabels() の引数に直接書かれたリテラルは「辞書引き済み」として除く */
function uncoveredJapanese(src: string): string[] {
  const { tokens, codeOnly } = tokenize(src)
  const covered = new Set<string>()
  for (let k = 0; k < tokens.length; k += 1) {
    const tok = tokens[k]
    if (tok.kind !== 'id' || !['t', 'tx', 'locLabels'].includes(tok.value)) continue
    let j = k + 1
    if (!(tokens[j]?.kind === 'punct' && tokens[j].value === '(')) continue
    let depth = 0
    for (; j < tokens.length; j += 1) {
      const u = tokens[j]
      if (u.kind === 'punct' && u.value === '(') depth += 1
      if (u.kind === 'punct' && u.value === ')') {
        depth -= 1
        if (depth === 0) break
      }
      if (u.kind === 'str') covered.add(u.value)
    }
  }
  const hits = new Set<string>()
  for (const tok of tokens) {
    if (tok.kind === 'str' && JP_CHAR.test(tok.value) && !covered.has(tok.value)) {
      hits.add(tok.value)
    }
  }
  // JSX テキスト(文字列を除いたコードから、タグ/式の間の地の文を拾う)。
  // バックスラッシュを含む断片は、正規表現リテラルをコードと誤認した人工物なので除く
  // (このコードベースの JSX テキストにバックスラッシュは現れない)
  const fragRe = /(?:>|})([^<>{}]+)(?:<|{)/g
  let m: RegExpExecArray | null
  while ((m = fragRe.exec(codeOnly))) {
    const frag = m[1].trim()
    if (frag && JP_CHAR.test(frag) && !frag.includes('\\')) hits.add(`JSX:${frag}`)
  }
  return [...hits].sort()
}

// ---- 許容リスト(ファイルごと。すべて「正本の定数を、使用側で tx/locLabels に通す」等の理由つき) ----

/** App.tsx のモールス凡例: localeSignal で日本語枝/英語枝を出し分ける手書き JSX。
 * 日本語枝の断片と、符号そのもの(・・－－)は言語共通の記号としてここに挙げる */
const APP_MORSE_LEGEND_JA = [
  'JSX:1字消す。',
  'JSX:1文字が',
  'JSX:すぐ緊急になる。',
  'JSX:の',
  'JSX:パネルで',
  'JSX:・を5つ →',
  'JSX:・を6つ →',
  'JSX:・・・　－－－　・・・.',
  'JSX:・・・　－－－　・・・。',
  'JSX:・・・・・',
  'JSX:・・・・・・',
  // 英語枝の exit の符号(短点8つ。Issue #208 レビュー round 2 で英語の exit が 5 つから 8 つへ)
  'JSX:・・・・・・・・',
  'JSX:・－・－・－',
  'JSX:休まず続けて',
  'JSX:休むと、',
  'JSX:伝える。',
  'JSX:何も押さないと、',
  'JSX:入る。',
  'JSX:入力は、',
  'JSX:待たずに',
  'JSX:待つと',
  'JSX:戻る。',
  'JSX:打つと、',
  'JSX:押さないと、',
  'JSX:押しっぱなしの',
  'JSX:数えない。',
  'JSX:数え直す。',
  'JSX:最初から',
  'JSX:決まる。',
  'JSX:短く押す',
  'JSX:短押しは',
  'JSX:確定して',
  'JSX:秒',
  'JSX:秒を超えて',
  'JSX:秒以上押す',
  'JSX:秒未満',
  'JSX:緊急',
  'JSX:語の区切りが',
  'JSX:選ぶ画面へ',
  'JSX:＝短点「・」、',
  'JSX:＝長点「－」。',
]

const ALLOW: Record<string, string[]> = {
  'App.tsx': [
    // 定数として持ち、使用側で tx() に通す(帯の解除ボタン・押下ヒント)
    '解除',
    'もう一度押すと解除します',
    'ボタン以外を押すと、黄色を選びます',
    'ボタン以外を押すと、符号を入力します',
    'どこを押しても、黄色を選びます',
    'どこを押しても、符号を入力します',
    // モールスの押下中表示の符号そのもの(言語共通の記号)
    '・',
    ...APP_MORSE_LEGEND_JA,
  ],
  'CaregiverMenu.tsx': [
    // CAREGIVER_TABS のラベル正本。描画時に tx(tab.label) を通す
    // ('表示'・'フレーズ' は同じ文字列が t() の引数にも現れるため、走査上は辞書引き済みに数えられる)
    '使用準備',
    '入力テスト',
    'データ',
    'クレジット',
    'このアプリ',
    // 選択肢ラベルの正本 Record 群。描画時に locLabels() で一括して辞書引きする
    '読まない',
    '効果音だけ',
    '短く読む',
    '全部読む',
    '弱',
    '標準',
    '強',
    '大',
    '特大',
    '音で知らせる',
    '音と振動で知らせる',
    '音の代わりに振動で知らせる',
    '知らせない',
    '明るい',
    '暗い',
    '端末の設定に合わせる',
    '押した瞬間',
    '離した瞬間',
    '押した場所のパネルを選ぶ',
    'どこを押しても黄色を選ぶ',
    // 状態表示の文の正本(WAKE_LOCK_LABELS / OFFLINE_READY_LABELS)。表示時に tx を通す
    '画面を消さない設定: できています',
    '画面を消さない設定: できていません — 端末の設定で、画面が自動で消えないようにしてください。',
    '通信なしで使える準備: できています',
    '通信なしで使える準備: できていません — 通信できる場所で、このページを開き直してください。',
    // LOCALE_LABELS: 言語名はその言語自身の表記が正本(日本語/English)
    '日本語',
    // IdleRing のキャプション: localeSignal で日本語枝/英語枝を出し分ける
    '操作しないまま',
    '60秒たつと、',
    'ホームに戻ります。',
  ],
  'DataSection.tsx': [],
  'InstallSection.tsx': [
    // インストール手順の正本(STEPS)。描画時に tx(step) を通す
    '共有ボタンを押します。',
    '「ホーム画面に追加」を選びます。',
    '「追加」を押します。',
    '「ファイル」メニューを開きます。',
    '「Dockに追加」を選びます。',
    'Chrome か Edge でこのページを開きます。',
    '開いた画面で、この欄の案内に従います。',
    'ブラウザのメニューを開きます。',
    '「インストール」か「ホーム画面に追加」を選びます。',
  ],
  'PhraseEditor.tsx': [
    // PHRASE_TARGET_TREE の名前の正本。描画時に tx(node.name) を通す
    '返事',
    'その他',
    '不快',
    '痛い',
    '頭・首',
    '肩・背中・腰',
    'おなか・お尻',
    '腕・手',
    '脚・足',
    '要望',
    '気持ち',
    'あいさつ',
    'まわり',
    '聞きたい',
    // 表示文ではなく、痛みの強さの目印(日本語文の「痛いです」)を含むかの判定に使う文字列
    '痛いです',
  ],
  'RangeField.tsx': [],
  'lib/menus.ts': [
    // SCREEN_TITLES / SCREEN_GUIDANCE の正本。screenTitle / screenGuidance が tx を通す
    'ホーム',
    '不快・その他',
    '痛い場所',
    '痛みの強さ',
    '文字盤・文字',
    'モールス入力',
    '伝えたいことを選んでください。',
    '緊急です。いま伝えたい状態を選んでください。',
    '緊急を解除するときは「解除する」を選んでください。',
    'つらいことを選んでください。',
    '痛い場所を選んでください。',
    '痛みの強さを選んでください。',
    '聞かれたことへの返事を選んでください。',
    'してほしいことを選んでください。',
    'いまの気持ちを選んでください。',
    'あいさつを選んでください。',
    'まわりのことを選んでください。',
    '聞きたいことを選んでください。',
    '文字の行を選んでください。',
    '入力する文字を選んでください。',
    '短押し・長押しで文字を入力します。',
    // URGENT_DETAIL_ITEMS のラベル正本(保存・照合用)。表示は tx を通す
    '息ができない',
    '胸が痛い',
    '苦しい',
    '吐きそう',
    '管が抜けた',
    // 日本語の文字盤そのもの(LETTER_ROWS の行名と文字)。英語では LETTER_ROWS_EN に替わる
    'あ行',
    'か行',
    'さ行',
    'た行',
    'な行',
    'は行',
    'ま行',
    'や行',
    'ら行',
    'わ行',
    'あ',
    'い',
    'う',
    'え',
    'お',
    'か',
    'き',
    'く',
    'け',
    'こ',
    'さ',
    'し',
    'す',
    'せ',
    'そ',
    'た',
    'ち',
    'つ',
    'て',
    'と',
    'な',
    'に',
    'ぬ',
    'ね',
    'の',
    'は',
    'ひ',
    'ふ',
    'へ',
    'ほ',
    'ま',
    'み',
    'む',
    'め',
    'も',
    'や',
    'ゆ',
    'よ',
    'ら',
    'り',
    'る',
    'れ',
    'ろ',
    'わ',
    'を',
    'ん',
    'ー',
  ],
  'lib/guidance.ts': [],
  'lib/transmission.ts': [
    // DEFAULT_MESSAGE / EMERGENCY_RELEASED_MESSAGE の正本。同ファイルのアクセサが tx を通す
    '選んだ内容がここに大きく出ます。',
    '緊急を解除しました。',
  ],
  'lib/inputTest.ts': [],
  'lib/pwaUpdate.ts': [
    // UPDATE_OVERLAY_TEXT の正本。表示時に tx を通す
    '新しいバージョンがあります。再起動します...',
  ],
  'CaregiverInputTestPanel.tsx': [],
  'ChoiceField.tsx': [],
  'TilePreview.tsx': [
    // 予告の区切り文字そのもの(言語共通の記号として照合に使う)
    '・',
  ],
  'IdleRing.tsx': [],
  'TileIcon.tsx': [],
  'index.tsx': [],
  'lib/appBusy.ts': [],
  'lib/appInfo.ts': [],
  'lib/emergencyState.ts': [],
  'lib/feedback.ts': [],
  'lib/fitHeading.ts': [],
  'lib/gridLayout.ts': [],
  'lib/i18n/index.ts': [
    // 言語ごとの文書題と説明文の正本。setLocale がそのまま document へ書く
    'Libra - ベッドサイドコミュニケーション',
    '病棟ベッドサイド向けの超軽量コミュニケーション補助アプリ。緊急の用件やゆっくりした意思表示を、押しやすい格子状UIで伝えます。',
  ],
  'lib/iconKeys.ts': [],
  'lib/idleLaps.ts': [],
  'lib/idleProgress.ts': [],
  'lib/inputDispatch.ts': [],
  'lib/install.ts': [],
  'lib/morse.ts': [
    // モールスの復号表の正本データ(濁点・半濁点のかなと符号そのもの)。言語ではなく符号表の値
    'が',
    'ぎ',
    'ぐ',
    'げ',
    'ご',
    'ざ',
    'じ',
    'ず',
    'ぜ',
    'ぞ',
    'だ',
    'ぢ',
    'づ',
    'で',
    'ど',
    'ば',
    'ぱ',
    'び',
    'ぴ',
    'ぶ',
    'ぷ',
    'べ',
    'ぺ',
    'ぼ',
    'ぽ',
    'ゔ',
    '゛',
    '゜',
    '・',
  ],
  'lib/morseInput.ts': [],
  'lib/offlineReady.ts': [],
  'lib/panelGridStandard.ts': [],
  'lib/photo.ts': [],
  'lib/phrases.ts': [
    // DEFAULT_PHRASES / PHRASE_GROUP_LABELS / 予約語・緊急語の正本データ。表示側は
    // phrasesFor / phraseGroupLabel が tx / translateIn を通し、検証は phraseProblem が
    // そのまま照合に使う(日本語が基準言語なので、正本は日本語で持つ)
    'あとで',
    'あとでお願いします。',
    'ありがとう',
    'ありがとう。',
    'いいえ',
    'いってらっしゃい',
    'いってらっしゃい。',
    'いつ帰れますか？',
    'いつ帰れる',
    'いまのは間違いです。',
    'いま何時',
    'いま何時ですか？',
    'うれしい',
    'うれしいです。',
    'おかえり',
    'おかえり。',
    'おなか',
    'おなかが痛いです。',
    'おはよう',
    'おはよう。',
    'おむつを替えてほしい',
    'おむつを替えてほしいです。',
    'おやすみ',
    'おやすみ。',
    'お任せします。',
    'お尻',
    'お尻が痛いです。',
    'お疲れさま',
    'お疲れさま。',
    'かなり',
    'かゆい',
    'かゆいです。',
    'きんきゅう',
    'ここはどこ',
    'ここはどこですか？',
    'これから何をしますか？',
    'これから何をする',
    'こわい',
    'こわいです。',
    'こんにちは',
    'こんにちは。',
    'ごめんね',
    'ごめんね。',
    'さみしい',
    'さみしいです。',
    'しびれます。',
    'しびれる',
    'すね',
    'すねが痛いです。',
    'その他 › あいさつ',
    'その他 › あいさつ › その他',
    'その他 › まわり',
    'その他 › まわり › その他',
    'その他 › 気持ち',
    'その他 › 気持ち › その他',
    'その他 › 聞きたい',
    'その他 › 聞きたい › その他',
    'そばにいてほしい',
    'そばにいてほしいです。',
    'たくさん',
    'たくさんです。',
    'つらい',
    'つらいです。',
    'とても',
    'どちらでもありません。',
    'どちらでもない',
    'はい',
    'ひざ',
    'ひざが痛いです。',
    'ひじ',
    'ひじが痛いです。',
    'ふくらはぎ',
    'ふくらはぎが痛いです。',
    'ほかの場所',
    'ほかの場所が痛いです。',
    'ほかの聞き方をしてください。',
    'またね',
    'またね。',
    'まちがえた',
    'まぶしい',
    'まぶしいです。',
    'みぞおち',
    'みぞおちが痛いです。',
    'もう一度言って',
    'もう一度言ってください。',
    'ゆっくり話して',
    'ゆっくり話してください。',
    'よろしく',
    'よろしく。',
    'わからない',
    'わかりません。',
    'エアコン',
    'エアコンのことでお願いがあります。',
    'カーテン',
    'カーテンを動かしてほしいです。',
    'キンキュウ',
    'テレビ',
    'テレビのことでお願いがあります。',
    'トイレ',
    'トイレに行きたいです。',
    'ベッドから落ちそうです。',
    'ベッドを起こしてほしい',
    'ベッドを起こしてほしいです。',
    '一人にしてほしい',
    '一人にしてほしいです。',
    '下腹',
    '下腹が痛いです。',
    '不安',
    '不安です。',
    '不快',
    '不快 › その他',
    '不快 › その他 › その他',
    '不快 › 痛い',
    '不快 › 痛い › おなか・お尻',
    '不快 › 痛い › 肩・背中・腰',
    '不快 › 痛い › 脚・足',
    '不快 › 痛い › 腕・手',
    '不快 › 痛い › 頭・首',
    '二の腕',
    '二の腕が痛いです。',
    '今日は何日',
    '今日は何日ですか？',
    '任せる',
    '体の向きを変えたい',
    '体の向きを変えたいです。',
    '体はどうなっていますか？',
    '体はどうなっている',
    '体を拭いてほしい',
    '体を拭いてほしいです。',
    '何の薬',
    '何の薬ですか？',
    '先生と話したい',
    '先生と話したいです。',
    '写真',
    '写真のことでお願いがあります。',
    '前腕',
    '前腕が痛いです。',
    '助けて',
    '助けてください。',
    '口を湿らせてほしい',
    '口を湿らせてほしいです。',
    '口・歯',
    '口・歯が痛いです。',
    '吐きそう',
    '吐きそうです。',
    '喉が渇いた',
    '喉が渇きました。',
    '外の天気',
    '外の天気はどうですか？',
    '大丈夫',
    '大丈夫です。',
    '大好き',
    '大好き。',
    '太もも',
    '太ももが痛いです。',
    '安心した',
    '安心しました。',
    '家は大丈夫',
    '家は大丈夫ですか？',
    '家族に会いたい',
    '家族に会いたいです。',
    '家族はいつ来ますか？',
    '家族はいつ来る',
    '寒い',
    '寒いです。',
    '少し',
    '少しです。',
    '布団',
    '布団のことでお願いがあります。',
    '床ずれのところ',
    '床ずれのところが痛いです。',
    '待って',
    '待ってください。',
    '息ができない',
    '息ができません。',
    '悲しい',
    '悲しいです。',
    '戻る',
    '手',
    '手が痛いです。',
    '手を握ってほしい',
    '手を握ってほしいです。',
    '手首',
    '手首が痛いです。',
    '指',
    '指が痛いです。',
    '携帯電話',
    '携帯電話のことでお願いがあります。',
    '暑い',
    '暑いです。',
    '暗い',
    '暗いです。',
    '来てほしい',
    '来てほしいです。',
    '検査の結果',
    '検査の結果はどうですか？',
    '気分が悪い',
    '気分が悪いです。',
    '熱っぽい',
    '熱っぽいです。',
    '疲れた',
    '疲れました。',
    '痛いです',
    '痰を取ってほしい',
    '痰を取ってほしいです。',
    '目',
    '目が痛いです。',
    '眠りたい',
    '眠りたいです。',
    '眠れない',
    '眠れません。',
    '眼鏡',
    '眼鏡のことでお願いがあります。',
    '窓',
    '窓のことでお願いがあります。',
    '管が抜けた',
    '管が抜けました。',
    '管・傷のところ',
    '管・傷のところが痛いです。',
    '緊急',
    '緊急です。来てください。',
    '考えさせて',
    '考えさせてください。',
    '耳',
    '耳が痛いです。',
    '聞き方を変えて',
    '肩',
    '肩が痛いです。',
    '背中',
    '背中が痛いです。',
    '胸',
    '胸が痛いです。',
    '脇腹',
    '脇腹が痛いです。',
    '腰',
    '腰が痛いです。',
    '腹が立ちます。',
    '腹が立つ',
    '苦しい',
    '苦しいです。',
    '落ちそう',
    '落ち着かない',
    '落ち着かないです。',
    '薬がほしい',
    '薬がほしいです。',
    '要望',
    '要望 › その他',
    '要望 › その他 › その他',
    '話したい',
    '話したいです。',
    '足先',
    '足先が痛いです。',
    '足首',
    '足首が痛いです。',
    '返事',
    '返事 › その他',
    '返事 › その他 › その他',
    '陰部',
    '陰部が痛いです。',
    '静かにしてほしい',
    '静かにしてほしいです。',
    '音楽',
    '音楽のことでお願いがあります。',
    '頭',
    '頭が痛いです。',
    '顔',
    '顔が痛いです。',
    '首・のど',
    '首・のどが痛いです。',
  ],
  'lib/scan.ts': [],
  'lib/settings.ts': [],
  'lib/switchInput.ts': [],
  'lib/tone.ts': [],
  'lib/wakeLock.ts': [],
}

const SOURCES: Record<string, string> = {
  'App.tsx': appSrc,
  'CaregiverInputTestPanel.tsx': caregiverInputTestPanelSrc,
  'CaregiverMenu.tsx': caregiverMenuSrc,
  'ChoiceField.tsx': choiceFieldSrc,
  'DataSection.tsx': dataSectionSrc,
  'IdleRing.tsx': idleRingSrc,
  'InstallSection.tsx': installSectionSrc,
  'PhraseEditor.tsx': phraseEditorSrc,
  'RangeField.tsx': rangeFieldSrc,
  'TileIcon.tsx': tileIconSrc,
  'TilePreview.tsx': tilePreviewSrc,
  'index.tsx': indexSrc,
  'lib/appBusy.ts': appBusySrc,
  'lib/appInfo.ts': appInfoSrc,
  'lib/emergencyState.ts': emergencyStateSrc,
  'lib/feedback.ts': feedbackSrc,
  'lib/fitHeading.ts': fitHeadingSrc,
  'lib/gridLayout.ts': gridLayoutSrc,
  'lib/i18n/index.ts': i18nIndexSrc,
  'lib/iconKeys.ts': iconKeysSrc,
  'lib/idleLaps.ts': idleLapsSrc,
  'lib/idleProgress.ts': idleProgressSrc,
  'lib/inputDispatch.ts': inputDispatchSrc,
  'lib/install.ts': installSrc,
  'lib/menus.ts': menusSrc,
  'lib/guidance.ts': guidanceSrc,
  'lib/morse.ts': morseSrc,
  'lib/morseInput.ts': morseInputSrc,
  'lib/offlineReady.ts': offlineReadySrc,
  'lib/panelGridStandard.ts': panelGridStandardSrc,
  'lib/photo.ts': photoSrc,
  'lib/phrases.ts': phrasesSrc,
  'lib/scan.ts': scanSrc,
  'lib/settings.ts': settingsSrc,
  'lib/switchInput.ts': switchInputSrc,
  'lib/tone.ts': toneSrc,
  'lib/transmission.ts': transmissionSrc,
  'lib/inputTest.ts': inputTestSrc,
  'lib/pwaUpdate.ts': pwaUpdateSrc,
  'lib/wakeLock.ts': wakeLockSrc,
}

/** 走査の対象外とその理由。ここに挙げたファイルは「辞書引きを通す」保証の外にある */
const EXCLUDED: Record<string, string> = {
  'lib/i18n/ja.ts': '辞書そのもの。全文がキー=原文で、走査しても意味が無い',
  'lib/i18n/en.ts': '辞書そのもの。全文が英語の訳で、日本語はキー側にしか現れない',
  'env.d.ts': '型宣言のみで、利用者に見える文言を持たない',
  'test-setup.ts': 'テストの土台で、利用者に見える文言を持たない',
  'icons/registry.ts':
    'アイコン定義(画像の import と登録表)。利用者に見える文言は持たず、日本語はコメントにだけ現れる',
  'icons/svgReference.ts':
    'アイコン定義(SVG 参照データ)。利用者に見える文言は持たず、日本語はコメントにだけ現れる',
}

describe('E21: 対象外の明示', () => {
  it('対象外は理由つきで固定され、走査対象と重ならない', () => {
    for (const [file, reason] of Object.entries(EXCLUDED)) {
      expect(reason, file).not.toBe('')
      expect(SOURCES[file], file).toBeUndefined()
    }
  })

  it('src/ の全ソースファイル(.ts/.tsx)が走査対象か対象外のどちらかに入っている(round 2 N2)', async () => {
    // 「全コンポーネント・全 lib」という冒頭の主張を、実ファイルの列挙で裏付ける。
    // __tests__ ディレクトリとテストファイル自身は対象外(利用者に見える文言の正本ではない)
    // @ts-expect-error node:fs の型定義は無い(実行時には存在する)
    const fs = (await import('node:fs')) as {
      readdirSync: (path: string) => string[]
      statSync: (path: string) => { isDirectory: () => boolean }
    }
    const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
    const found: string[] = []
    const walk = (dir: string, prefix: string) => {
      for (const name of fs.readdirSync(dir)) {
        if (name === '__tests__') continue
        const path = `${dir}/${name}`
        if (fs.statSync(path).isDirectory()) {
          walk(path, `${prefix}${name}/`)
        } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) {
          found.push(`${prefix}${name}`)
        }
      }
    }
    walk(`${cwd}/src`, '')
    expect(found.length).toBeGreaterThan(0)
    const covered = new Set([...Object.keys(SOURCES), ...Object.keys(EXCLUDED)])
    expect(
      found.filter((file) => !covered.has(file)),
      'SOURCES にも EXCLUDED にも無いファイル(主張と実態のずれ)',
    ).toEqual([])
  })
})

describe('E21: 辞書引きを通らない日本語は許容リストのものだけ', () => {
  for (const [file, src] of Object.entries(SOURCES)) {
    it(file, () => {
      const hits = uncoveredJapanese(src)
      const allowed = new Set(ALLOW[file] ?? [])
      // 許容していない日本語が増えていないこと
      expect(
        hits.filter((h) => !allowed.has(h)),
        `${file}: 許容リストに無い日本語`,
      ).toEqual([])
      // 許容リストが陳腐化していないこと(直った・消えた項目は外す)
      expect(
        [...allowed].filter((a) => !hits.includes(a)),
        `${file}: 陳腐化した許容`,
      ).toEqual([])
    })
  }
})
