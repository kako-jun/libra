import { searchForWorkspaceRoot } from 'vite'
import { defineConfig } from 'vitest/config'
import solidPlugin from 'vite-plugin-solid'
import { masumelYamlPlugin } from './scripts/masumel-yaml-plugin.mjs'

export default defineConfig({
  // Windows で solid-refresh の HMR が file:///@solid-refresh を解決できず落ちるため無効化
  plugins: [solidPlugin({ hot: false }), masumelYamlPlugin()],
  test: {
    environment: 'jsdom',
    globals: false,
    // 外部への通信を既定で止める(Issue #118 の利用回数の取得が、テストから本番の API を叩かないようにする)
    setupFiles: ['./src/test-setup.ts'],
  },
  server: {
    // 標準ツリーの YAML(リポジトリ直下の docs/masumel)を、テストから ?raw でも読めるようにする(Issue #239 段 2)
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), '../docs/masumel'] },
  },
  resolve: {
    // solid-js は test 用に client 版のエクスポート条件を要求する
    conditions: ['development', 'browser'],
  },
})
