/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL: string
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
