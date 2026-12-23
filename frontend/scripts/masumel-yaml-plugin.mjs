// 画面とパネルの標準ツリー(docs/masumel/libra-standard.{ja,en}.yaml。形式 masumel/1)を、
// ビルドのときにデータ(JSON)へ変えて埋め込む Vite のプラグイン(Issue #239 段 2)。
// アプリは起動のたびに YAML を読まずに済み、YAML を読むライブラリ(yaml)は、データタブで
// 利用者のファイルを取り込むときだけ読み込む(lib/panelFile.ts)。
// 対象は「.yaml」で終わる import だけ。`?raw` などの問い合わせ付きの import は触らない。
import { parse } from 'yaml'

export function masumelYamlPlugin() {
  return {
    name: 'libra-masumel-yaml',
    transform(code, id) {
      if (!id.endsWith('.yaml')) return null
      return { code: `export default ${JSON.stringify(parse(code))}`, map: null }
    },
  }
}
