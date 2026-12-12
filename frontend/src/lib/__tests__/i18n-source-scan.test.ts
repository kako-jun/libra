// Issue #208 観点 E21: ソース走査。「利用者に見える日本語の文字列は、すべて辞書引き
// (t() / tx() / locLabels())を通す」を、対象ファイルの文字列リテラルと JSX テキストを
// 機械的に拾って固定する。辞書引きを通らない日本語は、理由を書いた許容リスト
// (正本の定数・言語で分岐する枝・符号そのもの等)に挙げたものだけを認める。
// 許容リストの項目は「実際に現れたもの」だけに限る(陳腐化したらこの検査が落ちる)。
//
// SUSPECTED_UNTRANSLATED に挙げた 3 件は、辞書に
// 英訳があるのに t() を通さず JSX に直書きされている、利用者に見える未訳文字列
// (実装側のバグ疑い)。直ったらこのリストから外すこと(外し忘れると陳腐化で落ちる)。
import { describe, expect, it } from 'vitest'
import appSrc from '../../App.tsx?raw'
import caregiverMenuSrc from '../../CaregiverMenu.tsx?raw'
import dataSectionSrc from '../../DataSection.tsx?raw'
import installSectionSrc from '../../InstallSection.tsx?raw'
import phraseEditorSrc from '../../PhraseEditor.tsx?raw'
import rangeFieldSrc from '../../RangeField.tsx?raw'
import menusSrc from '../menus.ts?raw'
import guidanceSrc from '../guidance.ts?raw'
import transmissionSrc from '../transmission.ts?raw'
import inputTestSrc from '../inputTest.ts?raw'
import pwaUpdateSrc from '../pwaUpdate.ts?raw'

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
}

/** 辞書に英訳があるのに t() を通っていない、利用者に見える未訳文字列(実装バグ疑い)。
 * 直ったらここから外れる(陳腐化の検査で気づけるよう、通常の許容とは分けておく) */
const SUSPECTED_UNTRANSLATED: Record<string, string[]> = {
  // DataSection の書き出しボタンと取り込み確認ボタンが JSX 直書き(辞書には
  // 'ファイルに保存' → 'Save to a file'、'はい、取り込む' → 'Yes, import' がある)
  'DataSection.tsx': ['JSX:ファイルに保存', 'JSX:はい、取り込む'],
  // CaregiverMenu の写真を消すボタンが JSX 直書き(辞書には '画像を消す' → 'Remove photo' がある)
  'CaregiverMenu.tsx': ['JSX:画像を消す'],
}

const SOURCES: Record<string, string> = {
  'App.tsx': appSrc,
  'CaregiverMenu.tsx': caregiverMenuSrc,
  'DataSection.tsx': dataSectionSrc,
  'InstallSection.tsx': installSectionSrc,
  'PhraseEditor.tsx': phraseEditorSrc,
  'RangeField.tsx': rangeFieldSrc,
  'lib/menus.ts': menusSrc,
  'lib/guidance.ts': guidanceSrc,
  'lib/transmission.ts': transmissionSrc,
  'lib/inputTest.ts': inputTestSrc,
  'lib/pwaUpdate.ts': pwaUpdateSrc,
}

describe('E21: 辞書引きを通らない日本語は許容リストのものだけ', () => {
  for (const [file, src] of Object.entries(SOURCES)) {
    it(file, () => {
      const hits = uncoveredJapanese(src)
      const allowed = new Set([...(ALLOW[file] ?? []), ...(SUSPECTED_UNTRANSLATED[file] ?? [])])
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
