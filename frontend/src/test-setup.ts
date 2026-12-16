// 単体テストの共通の準備。
//
// App はマウント時に利用回数(Issue #118)を取りに行く(lib/appInfo.ts の fetchUsageCount)。Node には fetch が
// あるので、差し止めないと App を描画するテストのたびに、本番の Nostalgic API へ実際の通信が出てしまう
// (テストが通信の有無・速さに左右され、公開中のサービスへ毎回数百件の要求を送ることになる)。
// 既定では通信を失敗させ(アプリから見ればオフラインと同じ)、通信を検査するテストだけが自分で fetch を差し替える。
import { beforeEach } from 'vitest'

// Issue #208: テスト環境の端末言語は日本語にする。既存の単体テストは日本語 UI が前提で、
// jsdom の既定(en-US)のままだと、初回起動の言語検出(detectLocale)で英語 UI になってしまう。
// 検出そのものの検査は lib/__tests__/i18n.test.ts で detectLocale に言語を渡して行う。
// setupFiles は `// @vitest-environment node` のファイル(scripts/__tests__ など)でも読まれ、そこには
// window が無いので、window があるときだけ設定する
if (typeof window !== 'undefined') {
  Object.defineProperty(window.navigator, 'language', { value: 'ja-JP', configurable: true })
  Object.defineProperty(window.navigator, 'languages', { value: ['ja-JP'], configurable: true })
}

beforeEach(() => {
  globalThis.fetch = (() =>
    Promise.reject(
      new TypeError('単体テストでは外部へ通信しない(必要なテストは fetch を差し替える)'),
    )) as typeof fetch
})
