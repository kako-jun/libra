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
import panelsTabSrc from '../../PanelsTab.tsx?raw'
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
import bbsSrc from '../bbs.ts?raw'
import guidanceSrc from '../guidance.ts?raw'
import morseSrc from '../morse.ts?raw'
import morseInputSrc from '../morseInput.ts?raw'
import offlineReadySrc from '../offlineReady.ts?raw'
import panelTreeSrc from '../panelTree.ts?raw'
import sentenceRegisterSrc from '../sentenceRegister.ts?raw'
import patternSrc from '../pattern.ts?raw'
import panelFileSrc from '../panelFile.ts?raw'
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
    // ('表示' は同じ文字列が t() の引数にも現れるため、走査上は辞書引き済みに数えられる)
    '使用準備',
    'パネル',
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
  'PanelsTab.tsx': [],
  'RangeField.tsx': [],
  'lib/menus.ts': [
    // SCREEN_TITLES(中身をアプリが作る画面の題) / SCREEN_GUIDANCE の正本。screenTitle / screenGuidance が tx を通す。
    // パネル定義の画面の題は、パネル定義(標準ツリー)の title(言語ごとのファイル)を使う(Issue #239 段 2)
    '文字盤',
    '痛みの強さ',
    '文字盤・文字',
    'モールス入力',
    'できた文',
    '登録する場所',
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
    'できた文をどうするか選んでください。',
    '定型文を置く画面を選んでください。',
    // パターン作文の段の題と案内(#239 段 4)
    '何を',
    'どうしたい',
    'どれだけ',
    'いつ',
    'どこ',
    '何のことか選んでください。',
    'どうしてほしいか選んでください。',
    'どれくらいか選んでください。',
    'いつか選んでください。',
    'どこか選んでください。',
    // 掲示板の画面の題と案内(#239 段 7)
    '板を選ぶ',
    '掲示板',
    '板を選んでください。',
    '読みたい投稿を選んでください。',
    // 掲示板に書く画面の題と案内(#239 段 8)
    '定型文を選ぶ',
    '書く前に確かめる',
    '掲示板に書く定型文を選んでください。',
    '書く文を確かめて、「書き込む」を選んでください。',
    // URGENT_DETAIL_ITEMS のラベル正本(保存・照合用)。表示は tx を通す
    '息ができない',
    '胸が痛い',
    '苦しい',
    '吐きそう',
    '痛い',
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
  'lib/panelTree.ts': [
    // 表示文ではなく、痛みの強さの目印(日本語文の「痛いです」)を含むかの判定に使う文字列(編集画面の説明。#239 段 5)
    '痛いです',
  ],
  'lib/sentenceRegister.ts': [],
  'lib/pattern.ts': [
    // 日本語のパターン作文の選択肢そのもの(PATTERN_OPTIONS.ja の名前と、文に入れる言葉・言い換え)。
    // 英語では PATTERN_OPTIONS.en に替わる(言語で分ける正本。文字盤の LETTER_ROWS と同じ扱い。#239 段 4)
    '水',
    '枕',
    'ベッド',
    'テレビ',
    'ください',
    '置いてください',
    '上げて',
    '上げてください',
    '大きく',
    'いっぱいまで',
    '下げて',
    '下げてください',
    'いちばん下まで',
    '止めて・消して',
    '止めてください',
    '消してください',
    '少しの間',
    'もう少しの間',
    'しばらく',
    '完全に',
    '少し',
    'もう少し',
    'たくさん',
    '全部',
    '今すぐ',
    'あとで',
    '朝',
    '朝に',
    '夜',
    '夜に',
    '手もと',
    'そば',
    '足もと',
    'テーブル',
    // 物を動かす言葉のときの言い換え(ベッド × 足もと、テレビ × 上げて・下げて の「音」)
    'ベッドの足側',
    '音',
    // 日本語の型の助詞と「物」(composeJa の言語で分ける枝)。へ は文字盤で打った どこ の終わりから外す助詞
    'を',
    'に',
    'の',
    'へ',
    '物',
  ],
  'lib/panelFile.ts': [],
  'lib/photo.ts': [],
  'lib/phrases.ts': [
    // 予約語・緊急語・緊急の主文の正本データ。検証は phraseProblem がそのまま照合に使い、
    // 緊急の主文の表示は emergencyMessage が tx を通す(日本語が基準言語なので、正本は日本語で持つ)
    'いいえ',
    'きんきゅう',
    'はい',
    'キンキュウ',
    '戻る',
    '緊急',
    '緊急です。来てください。',
    // PAIN_INTENSITY_WORDS(痛みの強さの語の正本。表示は tx を通す)と、日本語の文に強さを入れる目印
    'かなり',
    'とても',
    '少し',
    '痛いです',
  ],
  'lib/bbs.ts': [],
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
  'PanelsTab.tsx': panelsTabSrc,
  'RangeField.tsx': rangeFieldSrc,
  'TileIcon.tsx': tileIconSrc,
  'TilePreview.tsx': tilePreviewSrc,
  'index.tsx': indexSrc,
  'lib/appBusy.ts': appBusySrc,
  'lib/appInfo.ts': appInfoSrc,
  'lib/bbs.ts': bbsSrc,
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
  'lib/panelTree.ts': panelTreeSrc,
  'lib/sentenceRegister.ts': sentenceRegisterSrc,
  'lib/pattern.ts': patternSrc,
  'lib/panelFile.ts': panelFileSrc,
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
