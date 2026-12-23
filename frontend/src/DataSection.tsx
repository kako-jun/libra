// 介助者メニューの「データ」タブ(Issue #210)。設定と、パネル(言葉と画面)を、別々のファイルに保存し、
// 別の端末やデータ消去後にファイルを選んで取り込む(貼り付け欄は無い)。手本は esuna の DataSection。
// - 設定: JSON。取り込みは esuna と違い、ファイルに無い項目を今の値のまま残す
//   (正本: docs/requirements.md §6 介助者操作の「設定全体を JSON ファイルで書き出し・取り込み」)
// - パネル: 形式 masumel/1 の YAML(Issue #239 段 2)。今の言語のパネル定義を 1 つのファイルにする。
//   取り込みは検査(仕様 10 章)を通ったファイルだけで、エラーがあれば今のパネルを変えず、理由の文を出す。
//   家族やほかの利用者から渡されたファイルも同じ道で取り込む。置き換える前の確認に、ファイルのあらましと、
//   今のパネルから変わる画面を出す(Issue #239 段 9。masumel の仕様 11.2)

import { For, Show, createEffect, createSignal } from 'solid-js'
import { t, type Locale } from './lib/i18n'
import { serializeMasumel, type MasumelDoc, type MasumelIssue } from 'masumel'
import {
  describeIssue,
  importSummaryLines,
  localeName,
  panelsFileName,
  rejectedPanelsDataNotice,
  standardTree,
} from './lib/panelTree'
import { PANELS_MAX_BYTES, parsePanelsYaml } from './lib/panelFile'
import {
  BACKUP_MAX_BYTES,
  backupFileName,
  exportSettingsJson,
  parseBackup,
  type BackupFailure,
  type Settings,
} from './lib/settings'

/** 取り込みに成功してから読み込み直すまでの待ち(文を読めるように) */
export const RELOAD_DELAY_MS = 1500

/** 取り込めない理由を、画面に出す平易な文にする */
export function failureMessage(reason: BackupFailure | 'too-large'): string {
  switch (reason) {
    case 'empty':
      return t('ファイルが空です。このアプリで保存したファイルを選んでください。')
    case 'too-large':
      return t('ファイルが大きすぎます。このアプリで保存したファイルを選んでください。')
    case 'not-json':
      return t('ファイルを読めませんでした。このアプリで保存したファイルを選んでください。')
    case 'not-libra':
      return t('このアプリで保存したファイルではありません。')
    case 'version':
      return t('このファイルの形式には対応していません。')
    default:
      return t('ファイルの中身が正しくありません。')
  }
}

interface DataSectionProps {
  settings: Settings
  /** 取り込んだ設定を保存して反映する。保存できなければ false(今の設定は変わらない) */
  applySettings: (next: Settings) => boolean
  /** 表示言語のパネル定義(書き出すもの)。省略時はパネルの欄を出さない(単体テスト用) */
  panelTree?: MasumelDoc
  /** panelTree の言語 */
  panelLocale?: Locale
  /**
   * 言語ごとの今のパネル定義(取り込む前の確認で、ファイルと比べる)。省略時は、panelLocale の言語なら panelTree、
   * ほかの言語なら標準ツリーと比べる(単体テスト用)
   */
  panelTreeFor?: (loc: Locale) => MasumelDoc
  /** 取り込んだパネル定義を、その言語の分として保存して反映する。保存できなければ false */
  applyPanels?: (loc: Locale, doc: MasumelDoc) => boolean
  /** 保存した値が検査を通らず、標準ツリーで開いている言語(注意を出す) */
  rejectedPanels?: readonly Locale[]
  /** 読み込み直し。テストで差し替える */
  reload?: () => void
}

type Status = { text: string; ok: boolean }

export function DataSection(props: DataSectionProps) {
  const [status, setStatus] = createSignal<Status | null>(null)
  // 検査を通ったファイルの中身。「はい」を押すまで適用しない
  const [pending, setPending] = createSignal<{ name: string; settings: Settings } | null>(null)
  // 取り込み済みで読み直し待ち。この間は 2 つのボタンを使えなくする
  const [done, setDone] = createSignal(false)
  let fileInput: HTMLInputElement | undefined
  let importButton: HTMLButtonElement | undefined
  let noButton: HTMLButtonElement | undefined
  let statusEl: HTMLParagraphElement | undefined
  // 読み直しの予約は 1 回だけ。成功後にタブを離れて画面が消えても、読み直しは確実に行う(止めない)
  let reloadScheduled = false
  // 最後に選んだファイルだけを有効にする世代番号(非同期の読み込みの完了順で後勝ちが入れ替わらないように)
  let generation = 0

  // 確認が出たら、誤って決定しないよう「いいえ」にフォーカスを置く
  createEffect(() => {
    if (pending()) queueMicrotask(() => noButton?.focus())
  })

  const doExport = () => {
    const blob = new Blob([exportSettingsJson(props.settings)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = backupFileName()
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setPending(null)
    setStatus({
      text: t(
        'ファイルの保存を始めました。ファイル名は {name} です。ダウンロードの一覧で確認してください。',
        { name: link.download },
      ),
      ok: true,
    })
  }

  // 状態の文を出し、失敗でも成功でもフォーカスを移して、固定フッターの下に隠れず見える位置へ寄せる
  const showStatus = (next: Status) => {
    setStatus(next)
    queueMicrotask(() => {
      statusEl?.focus()
      statusEl?.scrollIntoView?.({ block: 'nearest' })
    })
  }

  const fail = (reason: BackupFailure | 'too-large') => {
    showStatus({ text: failureMessage(reason), ok: false })
  }

  const onFileChosen = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    const mine = ++generation
    // 同じファイルをもう一度選んでも change が起きるよう、選択をすぐ空に戻す
    input.value = ''
    setPending(null)
    if (!file) return
    if (file.size > BACKUP_MAX_BYTES) {
      fail('too-large')
      return
    }
    let text: string
    try {
      text = await file.text()
    } catch {
      if (mine === generation) fail('not-json')
      return
    }
    // 読んでいる間に別のファイルが選ばれていたら、この結果は捨てる
    if (mine !== generation) return
    const result = parseBackup(text, props.settings)
    if (!result.ok) {
      fail(result.reason)
      return
    }
    setPending({ name: file.name, settings: result.settings })
    setStatus({
      text: t(
        '「{name}」を取り込みます。ファイルにある項目は、ファイルの内容に書き換わります。よろしいですか。',
        { name: file.name },
      ),
      ok: true,
    })
  }

  const confirmImport = () => {
    const current = pending()
    if (!current) return
    setPending(null)
    if (!props.applySettings(current.settings)) {
      showStatus({ text: t('保存できませんでした。今の設定は変わっていません。'), ok: false })
      return
    }
    setDone(true)
    setStatus({ text: t('取り込みました。アプリを読み込み直します。'), ok: true })
    // 押したボタンは使えなくなるので、フォーカスを状態の文へ移す
    statusEl?.focus()
    if (!reloadScheduled) {
      reloadScheduled = true
      const reload = props.reload ?? (() => window.location.reload())
      setTimeout(reload, RELOAD_DELAY_MS)
    }
  }

  const cancelImport = () => {
    setPending(null)
    setStatus({ text: t('取り込みをやめました。今の設定は変わっていません。'), ok: true })
    importButton?.focus()
  }

  return (
    <section class="data-section" aria-label={t('設定データ')}>
      <p class="caregiver-lead">
        {t(
          'この端末の設定と、パネル（言葉と画面）を、別々のファイルに保存します。端末を替えるときや、データを消す前に使います。',
        )}
      </p>
      <div class="caregiver-item data-group">
        <p class="caregiver-lead data-label">{t('端末を替えるとき')}</p>
        <ol class="data-list data-steps-move">
          <li>{t('前の端末で、設定のファイルとパネルのファイルを、2 つとも保存します。')}</li>
          <li>{t('新しい端末で、2 つのファイルを 1 つずつ取り込みます。')}</li>
        </ol>
      </div>

      <h3 class="data-heading">{t('設定')}</h3>

      <div class="caregiver-item data-group">
        <p class="caregiver-lead data-label">{t('含まれるもの')}</p>
        <ul class="data-list data-included">
          <li>{t('スキャンの速さ・選び方')}</li>
          <li>{t('モールスの設定')}</li>
          <li>{t('音と振動・表示の設定')}</li>
        </ul>
        <p class="caregiver-lead data-label">{t('含まれないもの')}</p>
        <ul class="data-list data-excluded">
          <li>{t('パネル（言葉と画面）。下の「パネル」で、別のファイルに保存します')}</li>
          <li>{t('好きな画像')}</li>
          <li>{t('緊急の状態')}</li>
          <li>{t('言語の設定')}</li>
        </ul>
      </div>

      <div class="caregiver-item data-group">
        <p class="caregiver-status warn data-privacy">
          <span class="caregiver-status-mark" aria-hidden="true">
            !
          </span>
          <span class="caregiver-status-text">
            <span>
              {t(
                '設定のファイルには、この端末の設定が入ります。パネルのファイルには、画面に並ぶ言葉が入ります。',
              )}
            </span>
            <span>{t('他の人に見せないでください。安全な場所に置いてください。')}</span>
            <span>
              {t(
                'パネルのファイルを家族やほかの利用者に渡すときは、名前や病院のことなど、知られたくない言葉が入っていないか確かめてください。',
              )}
            </span>
          </span>
        </p>
      </div>

      <div class="caregiver-item data-group">
        <p class="caregiver-lead data-label">{t('書き出すとき')}</p>
        <ol class="data-list data-steps-export">
          <li>{t('「ファイルに保存」を押します。')}</li>
          <li>{t('ダウンロードに、ファイルが保存されます。')}</li>
        </ol>
        <p class="caregiver-lead data-label">{t('取り込むとき')}</p>
        <ol class="data-list data-steps-import">
          <li>{t('「ファイルを選んで取り込み」を押します。')}</li>
          <li>{t('保存したファイルを選びます。')}</li>
          <li>{t('確認で「はい、取り込む」を押します。')}</li>
        </ol>
        <p class="caregiver-hint">
          {t('ファイルにない項目は、今のままです。取り込むと、アプリを読み込み直します。')}
        </p>
      </div>

      <div class="phrase-actions data-actions">
        <button
          type="button"
          class="caregiver-action data-export"
          onClick={doExport}
          disabled={done()}
        >
          {t('ファイルに保存')}
        </button>
        <button
          type="button"
          class="caregiver-action data-import"
          ref={importButton}
          disabled={done()}
          onClick={() => fileInput?.click()}
        >
          {t('ファイルを選んで取り込み')}
        </button>
      </div>
      <input
        ref={fileInput}
        type="file"
        class="data-file-input"
        accept="application/json,.json"
        tabIndex={-1}
        aria-hidden="true"
        onChange={onFileChosen}
      />

      <p
        id="data-status"
        class="caregiver-status data-status"
        classList={{ warn: status() !== null && !status()!.ok }}
        role="status"
        aria-live="polite"
        tabIndex={-1}
        ref={statusEl}
      >
        <Show when={status()}>
          {(s) => (
            <>
              <span class="caregiver-status-mark" aria-hidden="true">
                {s().ok ? '✓' : '!'}
              </span>
              <span class="caregiver-status-text">{s().text}</span>
            </>
          )}
        </Show>
      </p>

      <Show when={pending()}>
        <div class="data-confirm phrase-actions" role="group" aria-labelledby="data-status">
          <button
            type="button"
            class="caregiver-action caregiver-reset-cancel data-confirm-no"
            ref={noButton}
            onClick={cancelImport}
          >
            {t('いいえ、やめる')}
          </button>
          <button type="button" class="caregiver-action data-confirm-yes" onClick={confirmImport}>
            {t('はい、取り込む')}
          </button>
        </div>
      </Show>

      <Show when={props.panelTree && props.panelLocale && props.applyPanels}>
        <PanelData
          tree={props.panelTree as MasumelDoc}
          locale={props.panelLocale as Locale}
          treeFor={(loc) =>
            props.panelTreeFor?.(loc) ??
            (loc === props.panelLocale ? (props.panelTree as MasumelDoc) : standardTree(loc))
          }
          applyPanels={props.applyPanels as (loc: Locale, doc: MasumelDoc) => boolean}
          rejected={props.rejectedPanels ?? []}
          reload={props.reload}
        />
      </Show>
    </section>
  )
}

/** パネルのファイルの形(masumel/1)の仕様・JSON Schema・例を置いた公開ページ */
export const MASUMEL_PUBLIC_URL = 'https://kako-jun.github.io/masumel/'

/** 画面に出す検査の結果の数の上限。超えた分は数だけを出す */
export const PANEL_ISSUES_SHOWN = 20

/**
 * データタブの「パネル」(Issue #239 段 2)。今の言語のパネル定義を YAML のファイルに保存し、
 * YAML のファイルを選んで取り込む。取り込みは検査を通ったときだけ確認を出し、「はい」で保存して読み込み直す
 */
function PanelData(props: {
  tree: MasumelDoc
  locale: Locale
  treeFor: (loc: Locale) => MasumelDoc
  applyPanels: (loc: Locale, doc: MasumelDoc) => boolean
  rejected: readonly Locale[]
  reload?: () => void
}) {
  const [status, setStatus] = createSignal<Status | null>(null)
  /** 検査で見つけたこと(取り込めない理由のエラー、または確認の前に出す警告) */
  const [issues, setIssues] = createSignal<MasumelIssue[]>([])
  // summary は確認に並べるファイルのあらましと、今のパネルから変わること(importSummaryLines)
  const [pending, setPending] = createSignal<{
    name: string
    doc: MasumelDoc
    summary: string[]
  } | null>(null)
  const [done, setDone] = createSignal(false)
  let fileInput: HTMLInputElement | undefined
  let importButton: HTMLButtonElement | undefined
  let noButton: HTMLButtonElement | undefined
  let statusEl: HTMLParagraphElement | undefined
  let reloadScheduled = false
  let generation = 0

  createEffect(() => {
    if (pending()) queueMicrotask(() => noButton?.focus())
  })

  const showStatus = (next: Status) => {
    setStatus(next)
    queueMicrotask(() => {
      statusEl?.focus()
      statusEl?.scrollIntoView?.({ block: 'nearest' })
    })
  }

  const doExport = () => {
    const blob = new Blob([serializeMasumel(props.tree)], { type: 'application/yaml' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = panelsFileName(props.locale)
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setPending(null)
    setIssues([])
    setStatus({
      text: t(
        'パネルのファイルの保存を始めました。ファイル名は {name} です。ダウンロードの一覧で確認してください。',
        { name: link.download },
      ),
      ok: true,
    })
  }

  const onFileChosen = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    const mine = ++generation
    input.value = ''
    setPending(null)
    setIssues([])
    if (!file) return
    if (file.size > PANELS_MAX_BYTES) {
      showStatus({ text: failureMessage('too-large'), ok: false })
      return
    }
    let text: string
    try {
      text = await file.text()
    } catch {
      if (mine === generation) showStatus({ text: failureMessage('not-json'), ok: false })
      return
    }
    if (mine !== generation) return
    let result: Awaited<ReturnType<typeof parsePanelsYaml>>
    try {
      result = await parsePanelsYaml(text)
    } catch {
      // YAML を読む部品(別の塊)を読み込めなかった(アプリの更新で古い塊が無くなったなど)
      if (mine === generation)
        showStatus({
          text: t(
            'ファイルを読めませんでした。アプリを読み込み直してから、もう一度選んでください。',
          ),
          ok: false,
        })
      return
    }
    if (mine !== generation) return
    if (!result.ok) {
      if (result.reason === 'empty') {
        showStatus({ text: failureMessage('empty'), ok: false })
      } else if (result.reason === 'yaml') {
        showStatus({
          text:
            result.line !== undefined
              ? t(
                  'ファイルを YAML として読めませんでした。{line} 行目のあたりを確かめてください。',
                  {
                    line: result.line,
                  },
                )
              : t(
                  'ファイルを YAML として読めませんでした。このアプリで保存したパネルのファイルを選んでください。',
                ),
          ok: false,
        })
      } else if (result.reason === 'invalid') {
        setIssues(result.check.errors)
        showStatus({
          text: t(
            'このファイルは取り込めません。今のパネルは変わっていません。理由は次のとおりです。',
          ),
          ok: false,
        })
      }
      return
    }
    const doc = result.check.doc
    setIssues(result.check.warnings)
    setPending({
      name: file.name,
      doc,
      summary: importSummaryLines(doc, props.treeFor(doc.locale as Locale)),
    })
    setStatus({
      text: t(
        '「{name}」（{language}のパネル）を取り込みます。今の{language}のパネルは、ファイルの内容に置き換わります。よろしいですか。',
        { name: file.name, language: localeName(doc.locale) },
      ),
      ok: true,
    })
  }

  const confirmImport = () => {
    const current = pending()
    if (!current) return
    setPending(null)
    setIssues([])
    if (!props.applyPanels(current.doc.locale as Locale, current.doc)) {
      showStatus({ text: t('保存できませんでした。今のパネルは変わっていません。'), ok: false })
      return
    }
    setDone(true)
    setStatus({ text: t('取り込みました。アプリを読み込み直します。'), ok: true })
    statusEl?.focus()
    if (!reloadScheduled) {
      reloadScheduled = true
      const reload = props.reload ?? (() => window.location.reload())
      setTimeout(reload, RELOAD_DELAY_MS)
    }
  }

  const cancelImport = () => {
    setPending(null)
    setIssues([])
    setStatus({ text: t('取り込みをやめました。今のパネルは変わっていません。'), ok: true })
    importButton?.focus()
  }

  return (
    <div class="panels-data">
      <h3 class="data-heading">{t('パネル（言葉と画面）')}</h3>
      <div class="caregiver-item data-group">
        <p class="caregiver-lead">
          {t(
            '今の言語のパネル（画面に並ぶ言葉と、画面のつながり）を、YAML のファイルに保存します。言語ごとに 1 つのファイルです。ファイル名は {name} のようになります。',
            { name: panelsFileName(props.locale) },
          )}
        </p>
        <p class="caregiver-hint">
          {t(
            '取り込めるのは、このアプリのパネルの形（masumel/1）に合っているファイルだけです。合っていないときは、今のパネルを変えずに、どこが違うかを出します。',
          )}
        </p>
        <p class="caregiver-lead data-label">{t('渡されたパネルのファイルを取り込むとき')}</p>
        <ul class="data-list panels-shared">
          <li>
            {t(
              '家族やほかの利用者から渡されたパネルのファイルも、「パネルのファイルを選ぶ」で取り込めます。',
            )}
          </li>
          <li>
            {t(
              '取り込む前に、ファイルの名前と作った人、画面とパネルの数、今のパネルから変わる画面が出ます。確かめてから「はい、取り込む」を押します。',
            )}
          </li>
          <li>{t('取り込んでも、設定（スキャンの速さ・声など）は変わりません。')}</li>
          <li>
            {/* 介助者が開けるよう、公開ページの URL はリンクにする({url} の前後を文のまま出す) */}
            {(() => {
              const [before, after] = t(
                'パネルのファイルの形（masumel/1）の説明は、公開ページ {url} にあります。',
              ).split('{url}')
              return (
                <>
                  {before}
                  <a
                    class="panels-public-link"
                    href={MASUMEL_PUBLIC_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {MASUMEL_PUBLIC_URL}
                  </a>
                  {after}
                </>
              )
            })()}
          </li>
        </ul>
        {/* 保存したパネル定義が検査を通らず、標準ツリーで開いているときは、直すまで出し続ける */}
        <Show when={props.rejected.length > 0}>
          <p class="caregiver-status warn panels-rejected">
            <span class="caregiver-status-mark" aria-hidden="true">
              !
            </span>
            <span class="caregiver-status-text">{rejectedPanelsDataNotice(props.rejected)}</span>
          </p>
        </Show>
      </div>

      <div class="phrase-actions data-actions">
        <button
          type="button"
          class="caregiver-action panels-export"
          onClick={doExport}
          disabled={done()}
        >
          {t('パネルのファイルを保存')}
        </button>
        <button
          type="button"
          class="caregiver-action panels-import"
          ref={importButton}
          disabled={done()}
          onClick={() => fileInput?.click()}
        >
          {t('パネルのファイルを選ぶ')}
        </button>
      </div>
      <input
        ref={fileInput}
        type="file"
        class="panels-file-input"
        accept=".yaml,.yml,application/yaml,text/yaml"
        tabIndex={-1}
        aria-hidden="true"
        onChange={onFileChosen}
      />

      <p
        id="panels-status"
        class="caregiver-status data-status panels-status"
        classList={{ warn: status() !== null && !status()!.ok }}
        role="status"
        aria-live="polite"
        tabIndex={-1}
        ref={statusEl}
      >
        <Show when={status()}>
          {(s) => (
            <>
              <span class="caregiver-status-mark" aria-hidden="true">
                {s().ok ? '✓' : '!'}
              </span>
              <span class="caregiver-status-text">{s().text}</span>
            </>
          )}
        </Show>
      </p>

      <Show when={pending()}>
        {(p) => (
          <ul id="panels-summary" class="data-list panels-summary">
            <For each={p().summary}>{(line) => <li>{line}</li>}</For>
          </ul>
        )}
      </Show>

      <Show when={issues().length > 0}>
        <Show when={pending()}>
          <p class="caregiver-lead data-label">{t('取り込む前に、次のことを確かめてください。')}</p>
        </Show>
        <ul id="panels-issues" class="data-list panels-issues">
          <For each={issues().slice(0, PANEL_ISSUES_SHOWN)}>
            {(issue) => <li>{describeIssue(issue)}</li>}
          </For>
          <Show when={issues().length > PANEL_ISSUES_SHOWN}>
            <li>
              {t('ほかに {count} 件あります。', { count: issues().length - PANEL_ISSUES_SHOWN })}
            </li>
          </Show>
        </ul>
      </Show>

      <Show when={pending()}>
        {/* 確認のボタンの組に、あらましと警告(出ているものだけ)の説明を結びつける */}
        <div
          class="panels-confirm phrase-actions"
          role="group"
          aria-labelledby="panels-status"
          aria-describedby={issues().length > 0 ? 'panels-summary panels-issues' : 'panels-summary'}
        >
          <button
            type="button"
            class="caregiver-action caregiver-reset-cancel panels-confirm-no"
            ref={noButton}
            onClick={cancelImport}
          >
            {t('いいえ、やめる')}
          </button>
          <button type="button" class="caregiver-action panels-confirm-yes" onClick={confirmImport}>
            {t('はい、取り込む')}
          </button>
        </div>
      </Show>
    </div>
  )
}
