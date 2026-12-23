/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_OPENWEATHER_API_KEY: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** vite.config.ts の define で埋め込む(Issue #146)。公開版の最後の変更日(日本時間の YYYY-MM-DD) */
declare const __RELEASE_DATE__: string | undefined

/** #203 段階 7: アイコン画像を data URL として埋め込む(Vite の `?inline`。icons/registry.ts) */
declare module '*.png?inline' {
  const src: string
  export default src
}
declare module '*.webp?inline' {
  const src: string
  export default src
}

/** Issue #239 段 2: 標準ツリーの YAML を、ビルドのときにデータへ変えて埋め込む(scripts/masumel-yaml-plugin.mjs)。
 *  中身は検査(masumel の checkMasumel)を通すまで信用しない */
declare module '*.yaml' {
  const data: unknown
  export default data
}
