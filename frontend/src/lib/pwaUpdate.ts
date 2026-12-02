// PWA 更新検知時の自動再起動（Issue #187。3min / hanoba と同じ UX）。
//
// 手書き Service Worker（public/sw.js）は install 完了時に自分で skipWaiting() し activate 時に
// clients.claim() するので、新しい版が入ると controllerchange が来る。ここはその controllerchange
// （または waiting な SW の検知）から「overlay を出す → 入力中なら待つ → reload」までを担う。
// DOM・SW・sessionStorage への依存は deps で受け取り、単体テストできるようにしている。
// 実際の配線は index.tsx。offlineReady.ts も controllerchange を購読するが、互いに干渉しない
// （こちらは reload するだけ、あちらは判定を再計算するだけ）。

/** reload ループ防止のクールダウン（ミリ秒）。 */
export const UPDATE_COOLDOWN_MS = 10_000
/** 直近の更新時刻（sessionStorage）のキー。 */
export const SW_UPDATE_STORAGE_KEY = 'libra:sw-update-time'
/** 入力中かどうかを見直す間隔（ミリ秒）。 */
export const DEFER_CHECK_INTERVAL_MS = 3_000
/** 入力中が続いても、これだけ待ったら更新を進める最大 defer 時間（ミリ秒）。 */
export const MAX_DEFER_MS = 60_000
/** overlay を見せてから reload するまでの猶予（ミリ秒）。controllerchange が来ない場合の fallback も兼ねる。 */
export const OVERLAY_DELAY_MS = 1_500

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

/** まだ待つべきか。入力中でも deferredMs が上限に達したら false（無限 defer 防止）。 */
export function shouldContinueDeferring(
  el: Element | null,
  deferredMs: number,
  maxDeferMs: number = MAX_DEFER_MS,
): boolean {
  return isEditingElement(el) && deferredMs < maxDeferMs
}

/** 更新フローを新たに開始してよいか（進行中なら false。cooldown より先に評価する一次ガード）。 */
export function canStartUpdateFlow(isApplying: boolean): boolean {
  return !isApplying
}

export interface UpdateFlowDeps {
  getActiveElement: () => Element | null
  now: () => number
  readLastUpdatedAt: () => number | null
  markUpdated: (at: number) => void
  showOverlay: () => void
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

  function trigger(activate?: () => void): boolean {
    if (disposed) return false
    if (!canStartUpdateFlow(applying)) return false
    if (isUpdateCooldownActive(deps.readLastUpdatedAt(), deps.now())) return false
    applying = true
    // defer 待機に入る前に記録する（待機中に複数回検知しても 2 本目が走らない）
    deps.markUpdated(deps.now())

    let deferredMs = 0
    const waitForIdle = () => {
      if (disposed) return
      if (shouldContinueDeferring(deps.getActiveElement(), deferredMs)) {
        deferredMs += DEFER_CHECK_INTERVAL_MS
        deps.setTimeout(waitForIdle, DEFER_CHECK_INTERVAL_MS)
        return
      }
      deps.showOverlay()
      activate?.()
      // controllerchange 済み（または来ない）場合の両方をこの 1 本のタイマーで受ける
      deps.setTimeout(() => {
        if (disposed) return
        deps.reload()
      }, OVERLAY_DELAY_MS)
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
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.8);'
  const message = doc.createElement('div')
  message.style.cssText =
    'color:#fff;font-size:1.25rem;text-align:center;padding:1.5rem 2rem;background:rgba(255,255,255,0.1);border-radius:8px;'
  message.textContent = UPDATE_OVERLAY_TEXT
  overlay.appendChild(message)
  doc.body.appendChild(overlay)
}

/**
 * SW 登録後に呼ぶ配線。起動時に update() を確認し、controllerchange（初回 install 由来は除く）と
 * waiting な SW を検知したら flow を起動する。返り値は解除関数。
 */
export function watchServiceWorkerUpdate(
  registration: ServiceWorkerRegistration,
  flow: UpdateFlow,
  container: ServiceWorkerContainer = navigator.serviceWorker,
): () => void {
  // 初回 install の clients.claim() でも controllerchange は来るので、「元々 controller があった」
  // ときだけ更新とみなす
  let hadController = !!container.controller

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

  // 起動時に更新を確認（オフライン等の失敗は無視）
  registration.update().catch(() => {})

  return () => {
    container.removeEventListener('controllerchange', onControllerChange)
    registration.removeEventListener('updatefound', onUpdateFound)
  }
}
