// 介助者メニューの「パネル」タブ(Issue #239)。両アプリで共通の編集画面(kako-jun/masumel の PanelEditor)に、
// libra の決まりを渡すだけにする。編集画面の部品・言葉・見た目は masumel にあり、esuna と同じ見た目・同じ操作になる
// (設計 §4.6)。libra が決めるのは、次のことだけ:
// - 検査(lib/panelTree.ts の checkPanels。masumel の検査に libra の規則を足したもの)と、その結果の文(describeIssue)
// - 固定マスの名前(ホームの 緊急・もう一度・はい・いいえ、ほかの画面の 戻る・緊急)
// - 変えられない定型文(返事の 続けて・やめて・変えて)
// - 赤フラグ(押すと緊急になる)の切り替えを出す。付け外しできるのは介助者だけ(仕様 8.2。編集画面は介助者メニューにだけある)
// - 足せるパネルの種類(定型文・下の画面・文字盤・パターン作文。builtin は足せない)
// - 新しい定型文を入れる位置(「その他は最後」#203)と、痛い場所の画面の既定(痛みの強さの段)
// - 文字数の上限(表示名 20 字・伝える文 100 字)と、パネルの絵
// - パネルのファイル(今の言語の masumel/1 の YAML)の名前・検査・置き換え
import { Show, createEffect, createSignal, on, onCleanup } from 'solid-js'
import { PanelEditor, type DraftStore, type PanelFileRead } from 'masumel/editor'
import type { MasumelDoc, PanelDef } from 'masumel'
import TileIcon from './TileIcon'
import { isTileIconKey } from './lib/iconKeys'
import { PANELS_MAX_BYTES, parsePanelsYaml } from './lib/panelFile'
import {
  PAIN_SCREENS,
  checkPanels,
  describeIssue,
  fixedPanelLabels,
  isLockedPanel,
  localeName,
  newPanelDefaults,
  newPanelIndex,
  editorBbsBoards,
  panelsFileName,
  rejectedPanelsTabNotice,
  standardTree,
} from './lib/panelTree'
import { PHRASE_LABEL_MAX, PHRASE_TEXT_MAX } from './lib/phrases'
import { t, type Locale } from './lib/i18n'

export interface PanelsTabProps {
  /** 表示言語のパネル定義(保存したものか標準ツリー) */
  tree: MasumelDoc
  /** tree の言語(編集画面の言葉の言語も同じ) */
  locale: Locale
  /** パネル定義を保存して反映する。null なら標準ツリーに戻す。保存できなければ false */
  save: (doc: MasumelDoc | null) => boolean
  /** 言語ごとの今のパネル定義(読み込む前の確認で、ファイルと比べる) */
  treeFor: (loc: Locale) => MasumelDoc
  /** 読み込んだパネル定義を、その言語の分として保存して反映する。保存できなければ false */
  applyPanels: (loc: Locale, doc: MasumelDoc) => boolean
  /** loc の言語に、確定していない変更があるか */
  hasDraft: (loc: Locale) => boolean
  /** 保存した値が検査を通らず、標準ツリーで開いている言語 */
  rejected: readonly Locale[]
  /** 保存していない変更の置き場(介助者メニューを閉じても残す) */
  draft: DraftStore
  /**
   * 本人が定型文を登録したとき、保存していない変更に置けなかったので変更を捨てた、という知らせ。
   * 無ければ null。編集画面の上に、介助者が「わかった」を押すまで出す
   */
  droppedNote?: string | null
  onDismissDropped?: () => void
}

/**
 * 知らせの文を、読み上げの領域(role="status")を空で出してから入れるまでの間(ミリ秒)。
 * 中身の入った領域を一度に出すと、スクリーンリーダーは変化として読み上げないため
 */
export const DROPPED_NOTE_DELAY_MS = 100

function panelIcon(panel: PanelDef) {
  const icon = panel.type === 'empty' ? undefined : panel.icon
  return icon !== undefined && isTileIconKey(icon) ? <TileIcon icon={icon} /> : null
}
export default function PanelsTab(props: PanelsTabProps) {
  // 知らせの文。タブを開いた時点で知らせがあっても、空の領域を先に出し、少し後に文を入れて読み上げさせる
  const [shownNote, setShownNote] = createSignal('')
  createEffect(
    on(
      () => props.droppedNote,
      (note) => {
        setShownNote('')
        if (!note) return
        const timer = setTimeout(() => setShownNote(note), DROPPED_NOTE_DELAY_MS)
        onCleanup(() => clearTimeout(timer))
      },
    ),
  )
  /** 選ばれたファイルを読んで検査する(Issue #239 段 2)。家族やほかの利用者から渡されたファイルも同じ道 */
  const readFile = async (file: File): Promise<PanelFileRead> => {
    const fail = (text: string): PanelFileRead => ({ ok: false, errors: [text] })
    if (file.size > PANELS_MAX_BYTES) return fail(t('ファイルが大きすぎます'))
    const result = await parsePanelsYaml(await file.text())
    if (!result.ok) {
      if (result.reason === 'invalid')
        return { ok: false, errors: result.check.errors.map(describeIssue) }
      if (result.reason === 'empty') return fail(t('ファイルが空です'))
      return fail(
        result.line !== undefined
          ? t('{line} 行目を読めません', { line: result.line })
          : t('ファイルを読めませんでした'),
      )
    }
    const doc = result.check.doc
    const loc = doc.locale as Locale
    const other = loc !== props.locale
    const warnings = result.check.warnings.map(describeIssue)
    if (other && props.hasDraft(loc)) warnings.unshift(t('確定していない変更は消えます'))
    return {
      ok: true,
      doc,
      current: props.treeFor(loc),
      warnings,
      ...(other ? { language: localeName(loc) } : {}),
    }
  }

  return (
    <>
      <Show when={props.droppedNote}>
        <div class="panels-dropped-draft">
          <p role="status">{shownNote()}</p>
          <button
            type="button"
            class="caregiver-action panels-dropped-dismiss"
            onClick={() => props.onDismissDropped?.()}
          >
            {t('わかった')}
          </button>
        </div>
      </Show>
      <Show when={props.rejected.length > 0}>
        <p class="panels-rejected" role="status">
          {rejectedPanelsTabNotice(props.rejected)}
        </p>
      </Show>
      <PanelEditor
        app="libra"
        uiLocale={props.locale}
        doc={props.tree}
        standard={standardTree(props.locale)}
        check={checkPanels}
        describe={describeIssue}
        save={props.save}
        fixedLabels={fixedPanelLabels}
        isLocked={isLockedPanel}
        addableTypes={['phrase', 'screen', 'keyboard', 'pattern', 'bbs']}
        bbsBoards={editorBbsBoards(props.locale)}
        urgent
        asks={(screenId) =>
          PAIN_SCREENS.includes(screenId)
            ? [{ name: 'painIntensity', label: t('痛みの強さを聞く') }]
            : []
        }
        newPanelDefaults={newPanelDefaults}
        insertIndex={newPanelIndex}
        limits={{ label: PHRASE_LABEL_MAX, text: PHRASE_TEXT_MAX, title: PHRASE_LABEL_MAX }}
        icon={panelIcon}
        file={{
          name: () => panelsFileName(props.locale),
          read: readFile,
          apply: (doc) => props.applyPanels(doc.locale as Locale, doc),
        }}
        draft={props.draft}
      />
    </>
  )
}
