import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite'
import solidPlugin from 'vite-plugin-solid'
import { releaseDate } from './scripts/release-date.mjs'
import { masumelStandardCheckPlugin, masumelYamlPlugin } from './scripts/masumel-yaml-plugin.mjs'

// Issue #146: 介助者メニュー「このアプリ」に出す日付(公開版の最後の変更日。日本時間)を埋め込む
const lastChangeDate = releaseDate(fileURLToPath(new URL('.', import.meta.url)))

// Issue #156: 同梱フォントを配るので、ライセンス(OFL 1.1)の全文も配信物に入れる。原本は1つだけにして
// ビルド時にそのまま写す(dist/ に入るので Service Worker の precache にも含まれる)
const FONT_LICENSE_FILE = 'licenses/BIZUDGothic-OFL.txt'
const fontLicensePlugin: Plugin = {
  name: 'libra-font-license',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: FONT_LICENSE_FILE,
      source: readFileSync(new URL('./src/assets/fonts/OFL.txt', import.meta.url)),
    })
  },
}

export default defineConfig({
  // masumelStandardCheckPlugin: ビルドの始めに標準ツリーを検査し、だめならビルドを止める(Issue #239 段 2)
  plugins: [solidPlugin(), fontLicensePlugin, masumelYamlPlugin(), masumelStandardCheckPlugin()],
  define: {
    __RELEASE_DATE__: JSON.stringify(lastChangeDate),
  },
  build: {
    target: 'esnext',
  },
  server: {
    // 標準ツリーの YAML は frontend の外(リポジトリ直下の docs/masumel)にある(Issue #239 段 2)。
    // 開発サーバーがそのファイルを配れるよう、読める場所に足す
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), '../docs/masumel'] },
  },
})
