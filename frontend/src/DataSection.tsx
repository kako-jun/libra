// 介助者メニューの「データ」タブ(Issue #210)。設定と定型文を 1 つのファイルに保存し、別の端末や
// データ消去後にファイルを選んで取り込む(貼り付け欄は無い)。手本は esuna の DataSection。
// 取り込みは esuna と違い、ファイルに無い項目を今の値のまま残す(正本: docs/requirements.md §6 介助者操作の「設定全体を JSON ファイルで書き出し・取り込み」)。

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
          'この端末の設定と定型文を、ファイルに保存します。端末を替えるときや、データを消す前に使います。',
        )}
      </p>

      <div class="caregiver-item data-group">
        <p class="caregiver-lead data-label">{t('含まれるもの')}</p>
        <ul class="data-list data-included">
          <li>{t('書き換えた定型文')}</li>
          <li>{t('スキャンの速さ・選び方')}</li>
          <li>{t('モールスの設定')}</li>
          <li>{t('音と振動・表示の設定')}</li>
        </ul>
        <p class="caregiver-lead data-label">{t('含まれないもの')}</p>
        <ul class="data-list data-excluded">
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
            <span>{t('ファイルには、この端末の設定と定型文が入ります。')}</span>
            <span>{t('他の人に見せないでください。安全な場所に置いてください。')}</span>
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
    </section>
  )
}
