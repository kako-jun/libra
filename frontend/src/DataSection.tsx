// 介助者メニューの「設定の保存」タブ(Issue #210)。設定を JSON のファイルに保存し、
// 別の端末やデータ消去後にファイルを選んで読み込む(貼り付け欄は無い)。手本は esuna の DataSection。
// 読み込みは、ファイルに無い項目を今の値のまま残す
// (正本: docs/requirements.md §6 介助者操作の「設定全体を JSON ファイルで書き出し・取り込み」)。
// パネル(言葉と画面)のファイルは、ここではなく「パネル」タブで扱う。説明文は置かない

import { Show, createEffect, createSignal } from 'solid-js'
import { t } from './lib/i18n'
import {
  BACKUP_MAX_BYTES,
  backupFileName,
  exportSettingsJson,
  parseBackup,
  type BackupFailure,
  type Settings,
} from './lib/settings'

/** 読み込みに成功してから画面を読み込み直すまでの待ち(文を読めるように) */
export const RELOAD_DELAY_MS = 1500

/** 読み込めない理由を、画面に出す短い文にする */
export function failureMessage(reason: BackupFailure | 'too-large'): string {
  switch (reason) {
    case 'empty':
      return t('ファイルが空です')
    case 'too-large':
      return t('ファイルが大きすぎます')
    case 'not-json':
      return t('ファイルを読めませんでした')
    case 'not-libra':
      return t('このアプリのファイルではありません')
    case 'version':
      return t('対応していない形式のファイルです')
    default:
      return t('ファイルの中身が正しくありません')
  }
}

interface DataSectionProps {
  settings: Settings
  /** 読み込んだ設定を保存して反映する。保存できなければ false(今の設定は変わらない) */
  applySettings: (next: Settings) => boolean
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
    setStatus({ text: t('保存: {name}', { name: link.download }), ok: true })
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
    setStatus({ text: file.name, ok: true })
  }

  const confirmImport = () => {
    const current = pending()
    if (!current) return
    setPending(null)
    if (!props.applySettings(current.settings)) {
      showStatus({ text: t('保存できませんでした'), ok: false })
      return
    }
    setDone(true)
    setStatus({ text: t('読み込みました'), ok: true })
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
    setStatus(null)
    importButton?.focus()
  }

  return (
    <section class="data-section" aria-label={t('設定の保存')}>
      <div class="phrase-actions data-actions">
        <button
          type="button"
          class="caregiver-action data-export"
          onClick={doExport}
          disabled={done()}
        >
          {t('保存')}
        </button>
        <button
          type="button"
          class="caregiver-action data-import"
          ref={importButton}
          disabled={done()}
          onClick={() => fileInput?.click()}
        >
          {t('読み込む')}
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
            {t('やめる')}
          </button>
          <button type="button" class="caregiver-action data-confirm-yes" onClick={confirmImport}>
            {t('読み込む')}
          </button>
        </div>
      </Show>
    </section>
  )
}
