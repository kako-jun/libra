/* @refresh reload */
import { render } from 'solid-js/web'
import App from './App'
import { isAppBusy, isEmergencyHeld, isInputActive } from './lib/appBusy'
import { initInstallCapture } from './lib/install'
import {
  SW_UPDATE_STORAGE_KEY,
  createUpdateFlow,
  hideUpdateOverlay,
  showUpdateOverlay,
  watchServiceWorkerUpdate,
} from './lib/pwaUpdate'
// BIZ UDGothic(全字)を同梱してオフラインでも動くようにする（requirements.md §8、Issue #156）。
import './styles/fonts.css'
// Issue #239 段 5: パネルの編集画面(masumel の共通の部品)の見た目。色は globals.css の .mm-editor で libra に合わせる
import 'masumel/editor.css'
import './styles/globals.css'

// Issue #158: beforeinstallprompt は起動直後に 1 回出て、取り直せないので、描画より前に預かる
initInstallCapture()

// Issue #5: iOS Safari はピンチ拡大を touch-action だけでは抑止できないため、
// gesturestart(非標準だが Safari 系のみが発火する)を止める。他ブラウザには存在しないイベントで
// 実害はないため常時登録してよい
window.addEventListener('gesturestart', (event) => event.preventDefault())

// Issue #5: Service Worker はアプリ本体をキャッシュしてオフライン動作を成り立たせる。
// dev サーバーでは古いビルドのキャッシュに悩まされるため、本番ビルドでのみ登録する
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // Issue #187: 新しい版を検知したら overlay を出して自動で再起動する（入力中は待つ）
  const updateFlow = createUpdateFlow({
    getActiveElement: () => document.activeElement,
    isBusy: isAppBusy,
    isEmergency: isEmergencyHeld,
    isInputActive,
    now: () => Date.now(),
    readLastUpdatedAt: () => {
      try {
        const raw = sessionStorage.getItem(SW_UPDATE_STORAGE_KEY)
        const n = raw === null ? NaN : Number(raw)
        return Number.isFinite(n) ? n : null
      } catch {
        return null
      }
    },
    markUpdated: (at) => {
      try {
        sessionStorage.setItem(SW_UPDATE_STORAGE_KEY, String(at))
      } catch {
        // sessionStorage が使えなくても更新自体は進める
      }
    },
    showOverlay: () => showUpdateOverlay(),
    hideOverlay: () => hideUpdateOverlay(),
    reload: () => window.location.reload(),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  })
  // 初回 install（controller なし）かの判定は register() より前に取る（S4）
  const hadControllerAtStart = !!navigator.serviceWorker.controller
  navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then((registration) => {
      // 解除関数は捨てる: このページは常駐し、監視はページの寿命と同じなので解除する場面がない
      watchServiceWorkerUpdate(
        registration,
        updateFlow,
        navigator.serviceWorker,
        hadControllerAtStart,
      )
    })
    .catch((error: unknown) => {
      console.error('Service Worker registration failed:', error)
    })
}

const root = document.getElementById('app')

if (!root) {
  throw new Error('Root element #app not found')
}

render(() => <App />, root)
