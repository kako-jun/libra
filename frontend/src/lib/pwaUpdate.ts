// PWA 更新検知時の自動再起動（Issue #187。3min / hanoba と同じ UX）。
//
// 手書き Service Worker（public/sw.js）は install 完了時に自分で skipWaiting() し activate 時に
// clients.claim() するので、新しい版が入ると controllerchange が来る。ここはその controllerchange
// （または waiting な SW の検知）から「overlay を出す → 入力中なら待つ → reload」までを担う。
// DOM・SW・sessionStorage への依存は deps で受け取り、単体テストできるようにしている。
// 実際の配線は index.tsx。offlineReady.ts も controllerchange を購読するが、互いに干渉しない
// （こちらは reload するだけ、あちらは判定を再計算するだけ）。

import type { BusyLevel } from './appBusy'

/** reload ループ防止のクールダウン（ミリ秒）。 */
export const UPDATE_COOLDOWN_MS = 10_000
/** 直近の更新時刻（sessionStorage）のキー。 */
export const SW_UPDATE_STORAGE_KEY = 'libra:sw-update-time'
/** 入力中かどうかを見直す間隔（ミリ秒）。 */
export const DEFER_CHECK_INTERVAL_MS = 3_000
/** 入力中が続いても、これだけ待ったら更新を進める最大 defer 時間（ミリ秒）。 */
export const MAX_DEFER_MS = 60_000
/** 更新確認（registration.update()）の定期間隔（ミリ秒）。 */
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000
/** overlay を見せてから reload するまでの猶予（ミリ秒）。controllerchange が来ない場合の fallback も兼ねる。 */
export const OVERLAY_DELAY_MS = 1_500
/** overlay 表示中に緊急・hard busy を見張る間隔（ミリ秒）。緊急が成立したら 1 周期以内に overlay を外す。 */
export const OVERLAY_WATCH_INTERVAL_MS = 100
/** 直近の入力がこの時間（ミリ秒）以内なら、soft の経過カウントを進めず上限を延長する（本人が操作の最中）。 */
export const ACTIVE_INPUT_EXTEND_MS = 5_000

export const UPDATE_OVERLAY_TEXT = '新しいバージョンがあります。再起動します...'

/** 文字を入力する input の種類（App.tsx の TEXT_INPUT_TYPES と同じ。スライダー等は入力中とみなさない）。 */
const TEXT_INPUT_TYPES = ['text', 'search', 'url', 'email', 'tel', 'password', 'number']

/** 直近のクールダウン期間内に既に更新を適用済みか。未来時刻（時計の巻き戻し）は cooldown とみなさない（sessionStorage の異常値で更新が永久に止まらないように）。 */
export function isUpdateCooldownActive(
  lastUpdatedAt: number | null,
  now: number,
  durationMs: number = UPDATE_COOLDOWN_MS,
): boolean {
  if (lastUpdatedAt === null) return false
  const elapsed = now - lastUpdatedAt
  return elapsed >= 0 && elapsed < durationMs
}

/**
 * 渡された要素が「未確定の draft を持つ text 入力」か。data-draft 属性を持ち、値が空でないもの
 * （設定の取り込み欄に貼り付けた未取り込みの JSON など。消えると貼り直しになる）。
 * フォーカス中なら hard 相当として上限なしで待つ。
 */
export function isUnsavedDraftElement(el: Element | null): boolean {
  if (!el || !isEditingElement(el)) return false
  if (!(el as HTMLElement).hasAttribute('data-draft')) return false
  const value = (el as HTMLInputElement | HTMLTextAreaElement).value
  return typeof value === 'string' && value !== ''
}

/** 渡された要素が文字入力中（text 系 input / textarea / contentEditable）か。 */
export function isEditingElement(el: Element | null): boolean {
  if (!el) return false
  if (el.tagName === 'TEXTAREA') return true
  if (el.tagName === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase()
    return TEXT_INPUT_TYPES.includes(type)
  }
  return (el as HTMLElement).isContentEditable === true
}

/**
 * まだ待つべきか。
 * - 緊急が成立中・復元中、または hard busy（未送信テキスト・入力途中の符号・押下中）は上限なしで待つ
 * - soft busy・text 入力中は deferredMs が上限に達したら false（無限 defer 防止）
 */
export function shouldContinueDeferring(
  state: { el: Element | null; busy: BusyLevel; emergency: boolean },
  deferredMs: number,
  maxDeferMs: number = MAX_DEFER_MS,
): boolean {
  if (state.emergency || state.busy === 'hard' || isUnsavedDraftElement(state.el)) return true
  return (isEditingElement(state.el) || state.busy === 'soft') && deferredMs < maxDeferMs
}

/** 更新フローを新たに開始してよいか（進行中なら false。cooldown より先に評価する一次ガード）。 */
export function canStartUpdateFlow(isApplying: boolean): boolean {
  return !isApplying
}

export interface UpdateFlowDeps {
  getActiveElement: () => Element | null
  /** アプリ状態から見た本人入力の最中か（appBusy.isAppBusy）。未送信テキスト・押下中・階層の途中など */
  isBusy: () => BusyLevel
  /** 緊急が成立中・復元中か（appBusy.isEmergencyHeld）。真の間は無期限に待つ */
  isEmergency: () => boolean
  /** 直近 ACTIVE_INPUT_EXTEND_MS 以内に本人の入力があったか（soft の経過カウントを進めない判定）。省略時は false */
  isInputActive?: () => boolean
  now: () => number
  readLastUpdatedAt: () => number | null
  markUpdated: (at: number) => void
  showOverlay: () => void
  /** 出した overlay を外す（最終確認で再 defer するとき） */
  hideOverlay: () => void
  reload: () => void
  setTimeout: (fn: () => void, ms: number) => unknown
}

export interface UpdateFlow {
  /** 更新を検知したときに呼ぶ。多重呼び出し・cooldown 中は無視される。開始したら true。 */
  trigger: (activate?: () => void) => boolean
  /** アンマウント等で止める。予約済みの処理は reload せずに終わる。 */
  dispose: () => void
}

export function createUpdateFlow(deps: UpdateFlowDeps): UpdateFlow {
  // reload でページごと消えるので、成功パスでは false に戻さない
  let applying = false
  let disposed = false
  let retryScheduled = false

  function trigger(activate?: () => void): boolean {
    if (disposed) return false
    if (!canStartUpdateFlow(applying)) return false
    const last = deps.readLastUpdatedAt()
    const now = deps.now()
    if (isUpdateCooldownActive(last, now)) {
      // 捨てずに、cooldown が明けたら 1 回だけ再試行する（ページごと 1 回。waiting が残り続けても reload ループにしない）。
      // 次回起動では新 SW が既に制御しているので、再試行できなくても更新は適用される
      if (!retryScheduled && last !== null) {
        retryScheduled = true
        deps.setTimeout(() => trigger(activate), Math.max(0, UPDATE_COOLDOWN_MS - (now - last)) + 1)
      }
      return false
    }
    applying = true

    let deferredMs = 0
    let activated = false
    const stateNow = () => ({
      el: deps.getActiveElement(),
      busy: deps.isBusy(),
      emergency: deps.isEmergency(),
    })
    const isHard = (state: ReturnType<typeof stateNow>) =>
      state.emergency || state.busy === 'hard' || isUnsavedDraftElement(state.el)
    const waitForIdle = () => {
      if (disposed) return
      const state = stateNow()
      if (shouldContinueDeferring(state, deferredMs)) {
        // 緊急中・hard busy・未確定 draft の入力中は待ち時間を数えない（解除直後に通常の保護なしで進まないように）。
        // 直近 5 秒以内に入力があれば soft の経過も進めない（操作の最中に上限で打ち切らない）
        if (isHard(state)) deferredMs = 0
        else if (!deps.isInputActive?.()) deferredMs += DEFER_CHECK_INTERVAL_MS
        deps.setTimeout(waitForIdle, DEFER_CHECK_INTERVAL_MS)
        return
      }
      deps.showOverlay()
      if (!activated) {
        activated = true
        activate?.()
      }
      // controllerchange 済み（または来ない）場合の両方をこの見張りで受ける。
      // overlay は緊急表示と本人の操作を覆うので、表示中も短い間隔で緊急・hard を見張り、
      // 真になった瞬間に外す（最終確認まで待たない）
      let elapsed = 0
      const watch = () => {
        if (disposed) return
        const state = stateNow()
        if (isHard(state)) {
          deps.hideOverlay()
          waitForIdle()
          return
        }
        elapsed += OVERLAY_WATCH_INTERVAL_MS
        if (elapsed < OVERLAY_DELAY_MS) {
          deps.setTimeout(watch, OVERLAY_WATCH_INTERVAL_MS)
          return
        }
        // 最終確認: soft busy・入力中（上限未満）なら overlay を外して待機に戻る（本人の操作を飲まない）
        if (shouldContinueDeferring(state, deferredMs)) {
          deps.hideOverlay()
          waitForIdle()
          return
        }
        // cooldown の記録は reload の直前（検知時でなく）。defer 中の二重起動は applying で防ぐ
        deps.markUpdated(deps.now())
        deps.reload()
      }
      deps.setTimeout(watch, OVERLAY_WATCH_INTERVAL_MS)
    }
    waitForIdle()
    return true
  }

  return {
    trigger,
    dispose: () => {
      disposed = true
    },
  }
}

/** overlay を作って body に付ける（既にあれば何もしない）。 */
export function showUpdateOverlay(doc: Document = document): void {
  if (doc.getElementById('pwa-update-overlay')) return
  const overlay = doc.createElement('div')
  overlay.id = 'pwa-update-overlay'
  overlay.setAttribute('role', 'status')
  // 見た目は globals.css の .pwa-update-overlay（テーマ変数）。色・寸法をここに直書きしない
  overlay.className = 'pwa-update-overlay'
  const message = doc.createElement('div')
  message.className = 'pwa-update-overlay-message'
  message.textContent = UPDATE_OVERLAY_TEXT
  overlay.appendChild(message)
  doc.body.appendChild(overlay)
}

/** overlay を外す（なければ何もしない）。 */
export function hideUpdateOverlay(doc: Document = document): void {
  doc.getElementById('pwa-update-overlay')?.remove()
}

/**
 * SW 登録後に呼ぶ配線。起動時・1 時間ごと・画面が visible に戻った時に update() を確認し、
 * controllerchange（初回 install 由来は除く）と waiting な SW を検知したら flow を起動する。
 * hadControllerAtStart は register() 呼び出し前に読んだ controller の有無（register 後に読むと、
 * 初回 install の claim 済みで true になり、初回でも reload してしまう恐れがある）。返り値は解除関数。
 */
export function watchServiceWorkerUpdate(
  registration: ServiceWorkerRegistration,
  flow: UpdateFlow,
  container: ServiceWorkerContainer = navigator.serviceWorker,
  hadControllerAtStart: boolean = !!container.controller,
  doc: Document = document,
): () => void {
  // 初回 install の clients.claim() でも controllerchange は来るので、「元々 controller があった」
  // ときだけ更新とみなす
  let hadController = hadControllerAtStart

  const onControllerChange = () => {
    if (!hadController) {
      hadController = true
      return
    }
    flow.trigger()
  }
  container.addEventListener('controllerchange', onControllerChange)

  const handleWaiting = (worker: ServiceWorker | null) => {
    if (!worker || !container.controller) return
    flow.trigger(() => worker.postMessage({ type: 'SKIP_WAITING' }))
  }
  handleWaiting(registration.waiting)
  const onUpdateFound = () => {
    const installing = registration.installing
    if (!installing) return
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed') handleWaiting(registration.waiting)
    })
  }
  registration.addEventListener('updatefound', onUpdateFound)

  // 起動時・定期・visible 復帰時に更新を確認（オフライン等の失敗は無視）。
  // 長時間つけっぱなしの端末は起動時の 1 回だけでは新しい版に気づけない
  const checkUpdate = () => {
    registration.update().catch(() => {})
  }
  checkUpdate()
  const intervalId = setInterval(checkUpdate, UPDATE_CHECK_INTERVAL_MS)
  const onVisibility = () => {
    if (doc.visibilityState === 'visible') checkUpdate()
  }
  doc.addEventListener('visibilitychange', onVisibility)

  return () => {
    clearInterval(intervalId)
    doc.removeEventListener('visibilitychange', onVisibility)
    container.removeEventListener('controllerchange', onControllerChange)
    registration.removeEventListener('updatefound', onUpdateFound)
  }
}
