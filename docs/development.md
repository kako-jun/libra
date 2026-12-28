# Libra 開発ガイドライン

## 方針

Libra は Esuna と同じ技術スタック・CI・docs 形態を使う兄弟アプリ。

ただし用途は異なる。Libra は病棟ベッドサイドの意思伝達に絞る。

## ディレクトリ

```text
libra/
├── frontend/              # Vite + SolidJS + TypeScript
├── backend/               # Hono on Cloudflare Workers
├── docs/                  # ドキュメント
├── .github/workflows/     # CI
├── DESIGN.md
├── CLAUDE.md
└── README.md
```

## ローカル起動

```bash
cd frontend
npm install
npm run dev

cd backend
npm install
npm run dev
```

## CI

`.github/workflows/ci.yml` で frontend は型チェック（`tsc --noEmit`）・単体テスト（`npm test`）・build、backend は型チェックを実行する。加えて e2e ジョブが `npm run build` の成果物に対して Playwright(Chromium) の e2e を全件実行する（種類ごとに job を分けて並列。layout は検査が多いので 5 つに分割する。どれかが落ちると CI が落ちる。層の分け方は下の「CI の層」）。ログには検査ごとに `--- checking: <検査名> ---` と `[<検査名>] OK` / `[<検査名>] FAILED` が出るので、どの検査が落ちたかはログで分かる。

## e2e 検証（実ブラウザ）

```bash
cd frontend
npm run build          # dist/ を作る(scripts/generate-precache-manifest.mjs が sw.js に precache 一覧を埋め込む。vite build だけでは足りない)
npm run e2e            # 下の6種類を順に全件実行する
npm run e2e:offline    # 種類ごとに単独でも実行できる(e2e:navigation / e2e:layout / e2e:theme / e2e:font / e2e:data)
E2E_ONLY=theme-parity npm run e2e:theme   # 検査名で絞る(カンマ区切りで複数可)
E2E_PORT=4490 npm run e2e                 # 全検査を 1 つのポートで順に実行する(ポートの衝突を避ける)
E2E_SHARD=2/5 npm run e2e:layout          # 検査を所要の重みで 5 分割した 2 番目だけ実行する(CI の layout-2 と同じ)
E2E_TIER=fast npm run e2e                 # 要点の検査(fast: true を付けたもの)だけ実行する(CI の速い層と同じ)
E2E_CONCURRENCY=1 npm run e2e:layout      # 検査内の画面サイズ並列を直列にする(既定 3。調べ物で順序を固定したいとき)
```

`frontend/e2e/` は検証の種類ごとに分かれている。共通の静的サーバー・Chromium 起動・実行ランナーは `lib.mjs`（各検査は名前を出力し、1件でも失敗すれば終了コード 1）。

- `offline.e2e.mjs`: 素の静的配信 / Cloudflare Pages 相当 / ドットファイル404環境の3パターンで、オフライン化した状態の reload とディープリンク(`/foo/bar` 等)への直接アクセスがアプリのシェルまで表示できること。install 時の 5xx で旧 SW とキャッシュが生き残ること。オフラインでフォントのライセンスを開くと、アプリではなく本文が返ること（Issue #149）
- `navigation.e2e.mjs`: 緊急詳細の戻る・状態保持、通常下位画面の戻る→緊急順、痛い場所から不快への親戻り、パンくずが省略されず祖先ボタンで戻れること。タッチとマウスで、ボタン以外を押すと黄色を選び、その押下で指の下に現れたボタンは動かないこと（`press-anywhere`。Issue #134）。無操作で起きる動きの円がホームに無く、下位画面と介助者メニューでは右下に重ならず描かれ、満ちる時刻に画面が動くこと（`idle-ring`。偽の時計を使う。Issue #139）
- `layout.e2e.mjs` の `message-panel-fixed` / `breadcrumb-center`: 伝達欄の高さと下のパネル位置が内容で変わらず長文が収まること・内容の色が過去の表示でも保たれ枠が付かないこと（#130・#131・#135）、パンくずの家アイコン・項目名・区切りが上下中央に揃うこと（#128）
- `layout.e2e.mjs`: 横向き小画面・極大文字・緊急中などで、文字盤の行段階の全項目表示（Issue #121）・ホームの格子と「はい」「いいえ」の並び・ラベルと予告の重なり（`home-grid`。Issue #126/#127）・介助者メニューの値の選択肢が1段（音声モードは狭い幅で2列2段）で44px以上あること（`caregiver-choices`。幅320px・390px・PC。Issue #147）・横向きの低い画面で文字が12px以上・はみ出し無し・ブラウザの文字を大きくしてもタブ列と見える高さが残ること（`caregiver-landscape`。Issue #239）・選んだタブの全体が見えること（`caregiver-tab-reveal`。Issue #151）・押しっぱなしのキーで介助者メニューの値が変わらずボタンが実行されないこと（`caregiver-key-repeat`）・案内領域と「介助者用」ボタンの重なり・見出しとラベルの収まり・プレビューの重なり・モールス凡例などが崩れないこと
- `theme.e2e.mjs`: スキャン枠が黄色一本で面が他のパネルと異なること、ライト/ダークでラベル・寸法が一致すること（テーマは色だけ）、赤いパネル（押すと緊急に合流するパネル）だけが専用の面になり、押すと緊急の帯が立つこと（`urgent-panel`。#203。伝達欄は赤くならない）
- `font.e2e.mjs`: 本人画面・介助者メニューの全タブ・入力欄で、同梱の BIZ UDGothic 以外の書体で描かれた字が無いこと（CDP で実描画の書体を調べる）。オフラインでも同じで、珍しい字（→ ● ℃ 髙 﨑 Ⅰ ≒ など）を入れても別の書体にならないこと、ライセンス全文が precache され原本と一致すること（Issue #156）。**同梱の書体に字があることは、この e2e では保証しない**（代わりの書体が OS に無い字は、同梱の書体の代替字形で描かれて合格する）。全字があることは、同梱ファイルの SHA-256 を固定する単体テスト `SingleFont.test.ts` が担う

### CI の層と layout の分割（Issue #186）

全 PR で全 e2e を回す運用は、検査が増えると待ちで破綻する（layout は直列で約 24 分かかっていた）。そこで 2 つの層に分ける（定義は `.github/workflows/ci.yml` の `changes` ジョブ）。

- **速い層**（コードに触る PR）: tsc・単体テスト・build・backend と、e2e の要点（`e2e (fast <種類>)`。緊急の保持と戻り・パンくず・オフライン/PWA 更新・伝達欄とパンくずの配置・緊急の面。各検査の `fast: true`）。offline の fast 範囲は `license-offline`・`plain`・`cf`・`404dot`・`install-5xx` の 5 本で、素の静的配信・Cloudflare Pages 相当・ドットファイル404環境の 3 パターンの reload / ディープリンクと、install 時 5xx で旧版が生き残ること、ライセンスのオフライン表示を含む（offline は全部が要点なので、全部の層と実質同じ）。
- **全部の層**（今の全検査。`e2e (offline|navigation|layout-1..5|theme|font)`）: 次のどれか。main への push／毎晩 3:00（日本時間）の schedule／手動実行（workflow_dispatch）／PR に `full-e2e` ラベル／PR が `frontend/src`（単体テスト・md 以外）・`frontend/e2e`・`frontend/public`・`frontend/scripts`・`index.html`・`frontend/` 直下の設定ファイル（`*.json`・`*.ts`・`*.mjs` など。tsconfig・vite・vitest 設定、package.json/lock）・workflow・`docs/masumel/`（画面とパネルの標準ツリーの YAML。アプリに同梱する本人画面の言葉と並びの正本なので、画面のコードと同じく全部の e2e を回す。Issue #239 段 2）に触れる。緊急機能のレイアウトは安全に直結するので判定は広め。
- **docs・台帳だけの PR**（`docs/`・`*.md`・LICENSE のみ）: e2e も tsc も回さない。`docs/masumel/` は docs の下だが、この扱いではなく全部の層になる（上の項目）。YAML だけを手で直した PR でも、ビルドの検査（`masumelStandardCheckPlugin`）・単体テスト（`panelTree.test.ts` が、検査に通ることと書き出しの形がそろっていることを縛る）・全部の e2e を回して壊れを落とすため。

layout の分割は `E2E_SHARD=i/N`。各検査の `weight`（ローカル実測の所要秒）で、重い順にいま最も軽い分割へ入れる貪欲法（`lib.mjs` の `assignShards`）。入力だけで決まるので、どのジョブでも同じ割り当てになる。重い 3 検査（`font-size-monotonic`・`message-panel-fixed`・`home-grid`）は、画面サイズごとに独立なので検査の中で 3 並列（`mapLimit`）にしている。検査の本数・基準・失敗メッセージは直列のときと同じ。

**全検査が必ず走る保証**: 単体テスト `frontend/scripts/__tests__/e2e-shards.test.ts` が、(1) どの分割数でも各検査がちょうど 1 つの分割に入る、(2) ci.yml の layout の shard が `1/N`〜`N/N` の全部あり N が一種類、(3) layout.e2e.mjs が export する検査の宣言（`layoutChecks`、18 本）が `weight` を持ち重複しない、(4) fast の matrix が `fast: true` を持つ種類と一致する、を検査する。実行時には、`runChecks` が重複した検査名や実行の取りこぼしを検出する（分割からの漏れを防ぐのは上記の単体テスト）。検査を足したら `weight` も付ける。分割数を変えるときは ci.yml の shard を全部直す（足りないと単体テストが落ちる）。

**将来 required check にする場合**: matrix や `if` で skip されたジョブは必須チェックが pending のままになりマージできなくなる。その際は、常時走って各ジョブの結果を集約する（skip は成功扱い）ジョブを 1 つ作り、それだけを required にする。

**main push・夜間の失敗通知**: GitHub の既定で、失敗した workflow は実行を起こした人（schedule は cron を最後に変えた人）へメールが届く。それに加えて `notify-failure` ジョブが、main への push・夜間の失敗で固定タイトル `CI 失敗(main push / 夜間の全 e2e)` の Issue（実行ログへのリンク付き）を使う。未クローズの同題 Issue があればコメントを足し、無ければ作る（連続失敗で Issue が増えない）。PR の失敗は PR のチェックで見る。PR の古い実行は `concurrency` で取り消し、main push・夜間・手動は取り消さない。

**ラベルでの再実行**: `full-e2e` ラベルを足すと `labeled` で再実行される（PR の古い run は cancel）。ラベルを外す `unlabeled` では再実行しない。

**flaky の切り分け**: flaky が出たら `E2E_CONCURRENCY=1`（画面サイズ並列を直列にする）で切り分ける。

Chromium の実行体が `playwright install` 済みでない場合は `PLAYWRIGHT_CHROMIUM_PATH` 環境変数で既存の Chromium 実行ファイルを指定する(例: `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium-1194/chrome-linux/chrome npm run e2e`)。

e2e の Chromium は `e2e/lib.mjs` の `launchBrowser` で起動し、`browser.newContext` と `browser.newPage` の両方を包んで locale を既定で `ja-JP` にする(`newPage` が内部で `newContext` を通るという Playwright の作りには頼らない)。Playwright の既定は `en-US` で、そのままだと初回起動の言語検出(`detectLocale`、Issue #208)で英語 UI になり、日本語のラベルを待つ検査が全部時間切れになるため。英語 UI を検査したいときは、そのコンテキストに `locale: 'en-US'` を渡す(呼び出し側の指定が勝つ)。`locale: undefined` は渡していないのと同じで `ja-JP` になる。

## PWA アイコンの再生成

`frontend/public/icon.svg` を変更したら、192px/512px の PNG(favicon・PWA アイコン・maskable すべて共通)を作り直す。

```bash
cd frontend
node scripts/render-icons.mjs public
```

このスクリプトも Playwright(Chromium) で SVG をレンダリング・スクリーンショットして PNG を書き出す(sharp 等の画像ライブラリは依存に入れない)。`playwright` は devDependency に入っているが、ブラウザ本体(`npx playwright install chromium`)は別途必要。既存の Chromium 実行体を使う場合は `PLAYWRIGHT_CHROMIUM_PATH` を指定する。

## UI

格子状で押しやすいデザインを維持する。9分割固定にはしない。

## 禁止

- 小さいボタンにしない
- 緊急導線を深い設定画面に混ぜない
- バックエンドが落ちると意思伝達できない設計にしない
