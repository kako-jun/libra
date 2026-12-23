# Libra アーキテクチャ設計書

## 構成

Esuna と同じ repository shape を採用する。

```text
libra/
├── frontend/              # Vite + SolidJS + TypeScript
├── backend/               # Hono on Cloudflare Workers
├── docs/                  # 仕様・状態・運用ドキュメント
├── .github/workflows/     # CI
├── DESIGN.md
├── CLAUDE.md
└── README.md
```

## Frontend

画面ごとの項目は、パネル定義（形式 `masumel/1`。下の「画面とパネルの標準ツリー」）から `frontend/src/lib/menus.ts` の `buildMenu` が組み立てる（Issue #239 段 2）。本人画面の伝達まわりの状態遷移は `frontend/src/lib/transmission.ts` の純関数（状態 `TransmissionState` と、実行すべき副作用を表す `TransmissionEffect` を返す）が正本で、`frontend/src/App.tsx` は状態を Solid のシグナルで持ち、遷移結果の適用と副作用（振動・読み上げ・スキャン再開・モールス開始/停止）の実行だけを行う（Issue #103）。本人の入力の振り分け（pointer / key / click の重複排除を含む）は `frontend/src/lib/inputDispatch.ts` の `createInputDispatch` が持ち、介助者メニューの UI は `frontend/src/CaregiverMenu.tsx` に分離した（設定・写真・入力テストの状態は App が持ち props で渡す）。

- 画面: 本人画面の全 `ScreenId`（home / urgentDetail / emergencyRelease / discomfort / discomfortOther / discomfortMore / painLocation / painHead / painBack / painBelly / painArm / painLeg / painIntensity / reply / replyMore / replyMore2 / requests / requestsMore / requestsMore2 / homeOther / feelingsMain / feelingsMore / greetingsMain / greetingsMore / surroundingsMain / surroundingsMore / questionsMain / questionsMore / myPhrases / letters / lettersRow / @sentence / @sentenceRegister / morse）。これは標準ツリーの画面と、中身をアプリが作る画面の一覧で、利用者のパネル定義で足した画面（任意の id）も描ける（`ScreenId` は文字列）。親子関係・戻り先の正本は `requirements.md` §4.1.1 と、パネル定義の木（`menus.ts` の `parentScreen`。パネル定義の画面は、その画面へ進む `screen` パネルを持つ画面が親。標準ツリーの表は `PARENT_SCREEN`）。介助者メニューは本人画面の階層に含めない
- 画面とパネルの標準ツリー（Issue #239 段 2）: 本人画面の言葉と並びの正本は `docs/masumel/libra-standard.ja.yaml`・`libra-standard.en.yaml`（形式 `masumel/1`。仕様は kako-jun/masumel の `docs/spec.ja.md`）。アプリはこの 2 つを同梱し、ビルドのときにデータ（JSON）へ変えて埋め込む（`frontend/scripts/masumel-yaml-plugin.mjs`。開発サーバーが frontend の外のこのファイルを読めるよう、`vite.config.ts` の `server.fs.allow` に足してある）。ビルドの始めに、この 2 つをアプリと同じ検査（`panelTree.ts` の `checkStandardTree`）に通し、エラーか警告があれば理由の文を並べてビルドを止める（同じファイルの `masumelStandardCheckPlugin`。壊れた標準ツリーを配ると本人の画面が開かないため）。標準ツリー自身の検査では、固定マスと取り違える言葉の規則から外すのは `STANDARD_WORD_EXCEPTIONS`（英語の「背中」= Back）だけである。言葉や並びを変えるときは、この YAML を直す（`phrases.ts` の既定の言葉や `menus.ts` の画面ごとの組み立ては無い）。YAML は masumel の `serializeMasumel` の書き方そのもので、単体テスト `lib/__tests__/panelTree.test.ts` が一字一句の一致・検査でエラーも警告も無いこと・日本語と英語の木の形が同じこと・英語の言葉が辞書の訳と同じことを縛る。一字一句で比べるので、改行は LF に固定し（`.gitattributes`）、Prettier の対象から外している（リポジトリ直下の `.prettierignore`）。`docs/masumel/` を変えた PR では、CI は画面のコードと同じく全部の e2e を回す。
  - 固定マス（ホームの 緊急・もう一度・はい・いいえ、ほかの画面の 戻る・緊急）、中身をアプリが作る画面（緊急の詳細・緊急を解除・痛みの強さ・文字盤の行と文字・できた文と登録する場所・モールス・パターン作文の段）、設定で出入りする項目（文字盤の行を選ぶ画面の最後のモールス。#239 段 3 でホームの「その他」から移した）は木に書かず、`buildMenu` が差し込む。できた文と登録する場所の画面 id は `@sentence`・`@sentenceRegister`（`menus.ts` の `SENTENCE_SCREEN`・`SENTENCE_REGISTER_SCREEN`）で、パネル定義の id には使えない `@` で始めて、利用者のファイルの画面 id と重ならないようにしている（入口は文字盤の「確定」だけで、仕様の builtin の名前にも無い）。パターン作文の段の画面 id も `@patternWhat`・`@patternAction`・`@patternAmount`・`@patternWhen`・`@patternWhere`（`pattern.ts` の `PATTERN_SCREENS`。#239 段 4）で、同じく `@` で始める。木に書くのは、それらの画面への入口（文字盤は `keyboard`、パターン作文は `pattern`、痛みの強さは定型文の `ask: painIntensity`）だけである。`builtin` のパネルは、この版では `letters`（文字盤の入口）だけを描き、ほかの名前は警告して描かない（役割が固定マスやほかの入口と重なり、仕様 §14 で未決のため。段 5 で決める）。空きマス（`empty`）は、何も書かれない押しても何も起きないマスとして位置を保つ。スキャンの枠は止まらずに飛ばし（`menus.ts` の `isScanStop`・`scan.ts` の `tick` の `isStop`）、無入力 3 周の数え方も枠が止まる項目の数で数える。固定マス（はい・いいえ・緊急など）の位置は変わらない
  - 利用者のパネル定義は、設定（`libra`）とは別の保存キー `libra:panels` に言語ごとに保存する（`lib/panelTree.ts` の `loadSavedPanels`・`saveSavedPanel`・`clearSavedPanels`。値は `{ "ja": パネル定義, "en": パネル定義 }` の JSON で、保存したものが無い言語は標準ツリーを使う。`treeFor`）。起動のたびに検査し、エラーのある言語は標準ツリーで開く（`loadSavedPanels` の `rejected`。App は直すまで介助者メニューの「使用準備」と「データ」タブに注意を出す）。保存は 1 つの言語ずつで、保存キーの生の値のその言語だけを書き換える（エラーで使っていない言語の値を消さない）。App は表示言語のパネル定義（`activeTree`）を `buildMenu`・パンくず・案内・「戻る」の行き先に渡す
  - 検査（仕様 10 章）は、両アプリで共通の masumel（kako-jun/masumel。`frontend/package.json` で git の依存として、マージしたコミットに固定して取り込む。#239 段 5 で `lib/masumel.ts` から移した）の `checkMasumel`。JSON Schema が決めている構造の規則と、Schema で表せない木の規則を、JSON Schema の検査器（ajv など）を使わずに書いたもの（PWA の大きさを増やさないため。esuna の規則も同じ関数にある）。結果は文ではなく「どこで・何が」（`MasumelIssue`）で返し、読める文にするのは `panelTree.ts` の `describeIssue`（`t()` で日本語と英語）。libra だけの扱い: 設定で差し込む項目（モールスの入口）は、#239 段 3 から中身をアプリが作る文字盤の行の画面（15 セル）に出るので、パネル定義の画面の 8 マスには数えない（検査に `insertedCells` を渡さない。仕様 §14 の未決「設定で差し込む項目と 8 マスの上限」は、libra ではパネル定義の画面に差し込まないことで避けている）。`checkPanels` が足す規則: 固定マスや緊急と取り違える言葉はエラー（`phrases.ts` の `phraseProblemKind`。「パネル」タブの編集画面でも、このエラーがあれば保存しない。標準ツリーと同じパネルは外す）、この版で描かない `builtin`・標準ツリーで位置と有無を変えないパネルの並びの違い・痛い場所の定型文の `ask` の欠けは警告。中身をアプリが作る画面の名前を画面の id や行き先にするのは、`checkMasumel` の libra の規則でエラー（`appScreenId`・`appScreenTarget`）
  - 標準ツリーの名前と版は `base: libra-standard/3`（`STANDARD_TREE_BASE`。#239 段 3 で ホーム › その他 に「私の言葉」（`myPhrases`）を足して 2 に、#239 段 4 で「私の言葉」の最後にパターン作文の入口（`pattern`）を足して 3 にした）。masumel の仕様 §12.2 のとおり、標準ツリーの中身（画面・パネル・文言・アイコン）を変えたら版を上げる（上げないと、アプリが利用者のファイルの `base` と新しい標準ツリーの違いを見分けられず、段 5 の「標準に増えたパネル」を示せない）。アプリが知っている版は `KNOWN_STANDARD_BASES`（`libra-standard/1`・`2`・`3`）で、古い版の `base` のファイルも警告なしで読む
  - 文字盤で作った文の出口と定型文の登録（#239 段 3。`requirements.md` §4.6・§4.6.1）: 文字盤の「確定」（`letterCommit`）は伝えずに `@sentence` へ進み、伝える（`sentenceTell`）・読み上げる（`sentenceReadAloud`。Effect `readAloud`。App は音声モードに依らず全文を読む）・定型文に登録（`@sentenceRegister` で画面を選ぶと `sentenceRegister`。Effect `registerSentence`）を選ぶ。置き場所の候補・置く位置・断る理由は `lib/sentenceRegister.ts`（`registerTargets`・`registerSentence`・`describeRefusal`。副作用なし。登録した後の木は `checkPanels` を通す）。保存（`saveSavedPanel` を通る App の `replacePanels`）と結果の一行（`.sentence-note`）・読み上げは App。保存したパネル定義に誤りがある言語（`rejected`）では登録しない
  - パターン作文（#239 段 4。`requirements.md` §4.6.2）: 段・選択肢・文の型は `lib/pattern.ts`（`PATTERN_OPTIONS`・`composePatternSentence`。副作用なし。言語ごとに持ち、パネル定義には書かない。選択肢は文法の情報（日本語は言い換え、英語は数える物か・名詞の前の形・動詞の後ろの形など）を持ち、型が語順と助詞を決める。全部の組み合わせの文は `pattern-sentences.test.ts` が `__snapshots__/pattern-sentences.md` に書き出す）。段の画面は `menus.ts` の `buildPatternStepMenu`（戻る・緊急・選択肢 4 つ・飛ばす・文字盤で書く）。状態は `TransmissionState` の `pattern`（段に入れたもの `slots`（選んだ選択肢の id `{ optionId }` か、文字盤で打った言葉 `{ typed }`。言葉そのものは持たず、文にするときに表示言語の選択肢から引くので、作りかけで言語を替えてもその言語の文になる）、文字盤で書いている段 `typing` と打っている言葉 `typed`、入口を押した画面 `entry`（何を の「戻る」とパンくずの行き先）。普段の文字盤の `letterText` とは別。伝えるまで消えず、入口を押し直しても残る）と `sentenceSource`（できた文を作った道。`letters` か `pattern`）。遷移は `transmission.ts` の `runMenuAction`（`patternStart`・`patternChoose`・`patternSkip`・`patternType`、文字盤の `letterAppend`・`letterBackspace`・`letterCommit` は `typing` のときその段の言葉を打つ）。`goToScreen` は、文字盤の行と文字の画面の外へ移るときに `typing` をやめる。できた文の画面の文は `sentenceText`（パターン作文なら型に入れた文）。できた文の「戻る」と、その段の文字盤の行・何を の段の「戻る」・パンくずは状態で決まるので、`runMenuAction` の `back` と `buildScreenBreadcrumb` の `dynamic`（`sentenceFromPattern`・`patternTyping`・`patternEntry`）が決める。パネルの種類 `pattern` は masumel の仕様 §6.2 の種類（kako-jun/masumel#5 で足した。書けるキーは `keyboard` と同じ）
  - 介助者メニューの「パネル」タブ（#239 段 5。`requirements.md` §6.1）は、両アプリで共通の編集画面（masumel の `masumel/editor` の `PanelEditor`。Solid の部品を JSX のまま配るので、vite-plugin-solid がアプリのビルドとテストで変換する。見た目は `masumel/editor.css` で、色は `globals.css` の `.mm-editor` で libra の役割の色に結ぶ）。libra の側は `PanelsTab.tsx` だけで、`panelTree.ts` の libra の決まり（`checkPanels`・`describeIssue`・`fixedPanelLabels`・`isLockedPanel`（返事の 続けて・やめて・変えて）・`newPanelIndex`（定型文は「その他」などの前）・`newPanelDefaults`（痛い場所の定型文の `ask`）・`editorScreenNote`・`editorPanelNotes`）と、足せる種類（`builtin` を除く）・赤フラグの切り替え・文字数の上限を渡す。下書きは App の `panelDrafts`
  - 介助者メニューの「データ」タブで、表示言語のパネル定義を YAML のファイルに書き出し（`serializeMasumel`。ファイル名 `libra-panels-言語-年-月-日.yaml`）、YAML のファイルを取り込む（`lib/panelFile.ts` の `parsePanelsYaml`。YAML を読む `yaml`（eemeli/yaml）は、ここで `import()` してはじめて読み込むので、本人の画面を開くだけなら読み込まれない）
- **#203（メニューツリーの練り直し）の新仕様（緊急の扱いの共通化は段階 2、返事は段階 3、不快と要望は段階 4、痛い場所の具体化は段階 5、ホームの「その他」は段階 6 で実装済み。段階 8 の編集済みのまとまりへの注意は、#239 段 2 で言葉の保存をパネル定義に替えたときに外した。アイコンなど段階 7 の分は追従するまで現行コードと異なる）**: 画面 ID は `comfort` → `reply`（実装済み）、新しく `replyMore`・`replyMore2`（実装済み）・`discomfortMore`・`requestsMore`・`requestsMore2`・`greetings`（段階 4 で駐車画面として実装し、段階 6 で `greetingsMain` に改名して入口を作った）・痛い場所の細かい部位の画面 `painHead`・`painBack`・`painBelly`・`painArm`・`painLeg`（段階 5 で実装済み。保存キーも同じ名前）・`homeOther`・`feelingsMain`・`feelingsMore`・`greetingsMain`・`greetingsMore`・`surroundingsMain`・`surroundingsMore`・`questionsMain`・`questionsMore`（段階 6 で実装済み。本体画面の ID は、保存キー `feelings`・`greetings`・`surroundings`・`questions` と衝突させないため Main を付けた）を足す（木は `requirements.md` §4.1.1、パネルは `menu-tree.md`）。緊急の扱いは `raiseEmergency(detail?)` に共通化済み（Issue #103 以降、実装は `lib/transmission.ts` の純関数で、App は薄いラッパーだけを持つ）で、赤フラグはパネル定義の定型文の `urgent: true`（項目では `action.tone === 'urgent'`。赤い `message` は `detail`（帯に入れる文）を持ち、`transmissionTone` は赤フラグの判定とパネルの面を同じ元から決める）。`emergencyState.ts` の復元は、詳細を固定の緊急の詳細に限らず空でない文字列（1 件 40 文字・30 件・重なりなし。上限は `EMERGENCY_DETAIL_MAX_LENGTH`・`EMERGENCY_DETAILS_MAX_COUNT`）で受ける。帯の解除ボタン（`.emergency-clear`）の 2 回押しの状態は `App.tsx` の `pressClearButton`（時間の定数は `CLEAR_CONFIRM_MIN_MS`・`CLEAR_CONFIRM_MAX_MS`）。アイコンはパネル定義のパネルの `icon`。#239 段 2 で、言葉の保存は設定の `phrases`（まとまりごとの保存キー）からパネル定義（`libra:panels`）に替わり、それより前の保存値は読まない（まだ配っていないので互換は持たない）。
- 画面IDの名前（Issue #93）: 画面ID `reply` は「返事」（旧 `comfort`「快」。#203 段階 3 で改名）、`requests` は「要望」。#239 段 2 より前は、要望の言葉の保存キーが `moodRequest` だったが、パネル定義では言葉を画面 id の下に書くので、保存キーの名前は無くなった
- 状態: 画面・直前に伝えたこと・伝達の履歴（端末のメモリ内だけ・最大 50 件。保存しない。Issue #120）・緊急状態（`libra:emergency`）・スキャン位置・文字盤の入力中文字列・介助者設定（`libra`）・好きな画像（`libra:photo`）。このうち伝達まわり（画面・直前に伝えたこと・トーン・無入力ステップ数・緊急の有無/詳細/副表示・文字盤の入力中文字列・痛い場所）は `lib/transmission.ts` の `TransmissionState` として1つにまとめ、遷移は純関数 `(state, action) => { state, effects }` で表す。無入力周回の数え（下位画面で 3 周したらホームへ戻る）も `applyIdleLap` として同じ場所に置く
- 入力: キー（任意のキー。Bluetooth シャッター等のキーを送る機器は非サポートだが、キーを送れば動くことがある）と、パネルの直接タップ/クリック。ボタン以外の押下は、キーと同じく現在のスキャン対象を実行する（`lib/inputDispatch.ts` の `OWN_OPERATION_SELECTOR` に当たらない場所）。マウス・ペンのボタンは区別しない（Issue #181）。設定 `pressMode`（`tile` 既定 / `anywhere`）が `anywhere` のときは、パネル（`.tile`）への押下も背景と同じ扱いで黄色を選ぶ。数字キー（1-9）は URL に `?dev` を付けたときだけ有効な開発補助
- 主な `lib/`: `sentenceRegister.ts`（文字盤やパターン作文で作った文の、定型文への登録。#239 段 3）/ `pattern.ts`（パターン作文の段・選択肢・文の型。#239 段 4）/ `transmission.ts`（伝達の状態遷移の純関数。`goToScreen` / `completeTransmission` / `raiseEmergency` / `clearEmergency` / `runMenuAction` / `applyIdleLap` / 履歴の振り返り）/ `inputDispatch.ts`（pointer / key / click の振り分けと重複排除、入力テストの記録振り分け）/ `scan.ts`（自動スキャン・先頭待機・連打無視）/ `switchInput.ts`（押す時間の下限・離して決定）/ `morse.ts`・`morseInput.ts`（モールス）/ `feedback.ts`・`tone.ts`（振動・効果音）/ `guidance.ts`（常時案内の文言。本人画面の緊急中の振動 `buildScreenNotes` / 設定の下の動作の説明 `buildBehaviorNoteMap`（配列版 `buildBehaviorNotes`））/ `gridLayout.ts`（固定格子。画面ごとの種類 `standard` 8 セル（ホームも同じ）・`letters` 15 セル）/ `panelTree.ts`（標準ツリー・`libra:panels` の保存・検査の結果の文・編集画面に渡す libra の決まり。形式 `masumel/1` の型・検査・YAML の書き出し・編集の関数は、git の依存の masumel にある）・`panelFile.ts`（YAML の取り込み）/ `phrases.ts`（編集画面や取り込んだパネル定義の言葉の検査・痛みの強さの文・緊急の主文）・`settings.ts`（設定。タブごとの初期値リセットの対象 `SETTINGS_SECTION_KEYS`・`resetSettingsSection`）/ `install.ts`（「使用準備」タブの PWA インストール。`beforeinstallprompt` の起動直後の捕捉とインストール済み判定。欄は `InstallSection.tsx`、矢印つきスライダーは `RangeField.tsx`）/ `photo.ts`（好きな画像の保存・縮小。`libra:photo`）/ `appInfo.ts`（「このアプリ」タブのリンク先・利用回数の取得・バージョン）/ `emergencyState.ts`・`wakeLock.ts`・`offlineReady.ts`・`fitHeading.ts`。パネルのアイコンは `TileIcon.tsx`、介助者メニューは `CaregiverMenu.tsx`
- 音声: Web Speech API
- レイアウト: `#app` と `.app-shell` は `height: 100%`（`body` が `position: fixed; inset: 0` で高さを確定するので、その連鎖で受ける。`100dvh` は dvh 非対応ブラウザで body より高くなり下端が切れるため使わない）で固定し、`overflow: hidden` を実際に効かせる。垂直方向の溢れは、セル数を超えた画面の `.grid-board`（`overflow-y: auto`。文字盤の行段階は Issue #121 で専用の 15 セル格子に収めたので溢れない）だけが引き受け、document 自体はスクロールしない（`html, body` は `overflow: hidden`、`body` は `position: fixed; inset: 0`。`html/body` に 100vh 基準の高さを置かない。Issue #84）。スキャン対象が変わるたびに `scrollIntoView({block:'nearest'})` で追従させる

### 多言語化（i18n、Issue #208）

実装は `frontend/src/lib/i18n/`（`index.ts` が本体、`ja.ts` / `en.ts` が辞書）。依存は増やさず、自作の軽い型付き辞書 + `t()` + 言語 signal で済ませる。

- **辞書の設計**: キーは日本語の原文文字列そのもの。`ja.ts` はキーと値が同じ恒等辞書（日本語が基準言語で、日本語表示は外出し前と同一になる）。`en.ts` は全キーを持たなければならず、欠けると `en.ts` 自身の型注釈 `Record<keyof typeof JA, string>` で型エラーになる。`t(key, params)` は文中の `{name}` を params で置換する（ICU 的な機能は持たない）。コードにリテラルで書かれた文は `t()` で引く
- **`tx()` を使う場面**: 緊急の詳細や痛みの強さの語・中身をアプリが作る画面の題など、リテラルでない動的な文字列は `tx(value)` で引く。辞書に無い文字列はそのまま返すので、本人が入力した文字などの利用者が作った文字列は自動翻訳されない（`emergencyMessage` がこの経路）。パネル定義の言葉（ラベル・文・画面の題）は、言語ごとのパネル定義そのものを使い、`tx()` は通さない
- **現在の言語**: `lib/i18n` の signal（`locale` / `setLocale` / `currentLocale`）が正本で、切り替えると `t()` を読んでいる画面はその場で描き直される。永続化は設定の `locale`（`lib/settings.ts`）で、キーが無い（未設定）ときは起動時に `detectLocale()` が `navigator.language` から決める（`en` / `en-*` なら英語、それ以外は日本語）。`locale` は設定の書き出し・取り込みに含めない（`exportSettingsJson` が除き、`parseBackup` も取り込まない。取り込んだ端末の言語が勝手に変わらないため）
- **定型フレーズの既定と編集**: 画面の言葉は言語ごとのパネル定義（標準ツリーは `libra-standard.ja.yaml` と `libra-standard.en.yaml`）。介助者の編集も言語ごとに `libra:panels` の `ja`・`en` に保存する（#239 段 2）。英語の標準ツリーの言葉は、辞書（`en.ts`）の訳と一致することを単体テスト（`panelTree.test.ts`・`i18n-gaps.test.ts`）が縛る
- **読み上げ・文書・オフライン**: 読み上げの言語タグは `speechLang()`（`ja-JP` / `en-US`）が返し、`SpeechSynthesisUtterance.lang` に渡す。`setLocale` は `<html lang>` と `<title>` も切り替える。初回描画より前のちらつきを避けるため、`frontend/index.html` の事前スクリプトも同じ規則（保存済み `locale` → 端末の言語検出）で `lang` とタイトルを先に決める。辞書は静的に import してバンドル（= precache）に入るので、言語切り替えはオフラインでも動く
- **言語を足す手順**: ①新しい辞書ファイル（例 `xx.ts`）を作り、全キーの訳を入れる（型が欠けを検出する） ②`Locale` 型と `LOCALES`、`dictionaries` に足す ③`detectLocale` の判定と、介助者メニューの言語セレクタ（`CaregiverMenu.tsx` の `LOCALE_OPTIONS` / `LOCALE_LABELS`）に足す ④`speechLang` と `formatNumber` の言語タグ、`index.html` 事前スクリプトの検出規則を合わせる ⑤その言語の文字盤（`menus.ts` の `LETTER_ROWS` 相当）とモールス符号表（`morse.ts` の `DECODE` 相当）をどうするか決める ⑥同梱フォント（BIZ UDGothic）がその文字体系を収録しているか確認する ⑦辞書・検出・フレーズまわりのテスト（`lib/__tests__/i18n*.test.ts`）にその言語の分を足す

## Backend

**Issue #67 で確定: 現在の機能はバックエンドを必要としない。** 緊急・はい/いいえ・スキャン・文字盤・パネルの編集・介助者メニュー・設定・オフラインを含むすべての現行機能は、フロントエンド単体（localStorage + Service Worker）で成立する（`requirements.md` §8 の原則どおり、伝達機能をバックエンドの可用性に依存させない）。フロントエンドはバックエンドを呼ばない。

`backend/` の scaffold（Hono on Cloudflare Workers）は、バックエンドが根本的に必要な唯一の将来機能である **Issue #9（画面外の緊急通知のための Web Push: 購読の保存・VAPID 署名・応答の中継）** の実装場所としてだけ残す。#9 の開始（アカウント・デプロイ先の用意）まではバックエンドはデプロイしない。

残っているエンドポイントは liveness 確認だけ:

- `GET /`
- `GET /health`

削除したもの（#67）: `GET /api/presets`（フロントエンドは一度も呼んでいなかった。当時の定型フレーズの正本は `frontend/src/lib/phrases.ts` で、今は標準ツリー `docs/masumel/`）と `POST /api/log`（`console.log` するだけで何も保存していなかった）。あわせて、どこからも読まれていなかった `VITE_API_URL` の配線（`compose.yaml` の frontend 環境変数と `frontend/src/env.d.ts` の型宣言）と、presets 専用だった型 `PhrasePresets`（`backend/src/types.ts`）も削除した。

## Offline（Service Worker）

`frontend/public/sw.js` が担う。requirements.md §8「バックエンドが落ちていても、すべての伝達機能はオフラインで動かなければならない」に対応する。

- ビルド時に `frontend/scripts/generate-precache-manifest.mjs` が `dist/` を走査し、precache 対象 URL 一覧と、その内容のハッシュ（`CACHE_NAME` に使う）を `sw.js` のプレースホルダへ埋め込む（`npm run build` から自動実行される。ドットファイル・`_headers`/`_redirects`は対象から除く）。このハッシュは precache 対象ファイルの内容だけでなく `sw.js` 自身のテンプレート本文（フェッチ/キャッシュ戦略のロジック部分）も含める。アセットは変えず SW のロジックだけを直したデプロイでも `CACHE_NAME` が変わるようにするためで、変わらないと新旧 SW が同じキャッシュ名を指すことになり、後述の install 失敗時のクリーンアップが稼働中のキャッシュを巻き込む恐れがある
- `install` は本名（`CACHE_NAME`）ではなく `${CACHE_NAME}-installing` という一時名のキャッシュに対して作業する。全 URL で1つの `AbortController` を共有しながら `fetch(url, { cache: 'reload' })`（60秒タイムアウト。掛かるのは応答ヘッダが届くまでで、本文のダウンロードには掛からない）で取得し、全件 `response.ok` を確認してから一時キャッシュへまとめて `put` し、全件成功して初めて本名へコピー（rename 相当）してから一時名を削除する。1件でも取得失敗/非 ok/タイムアウトがあれば、その時点で共有 `AbortController` を abort して残りの URL の取得も打ち切り（1件失敗すれば install はどうせ失敗するため、不安定な回線で precache 総量を律儀に取り切ってから失敗する無駄を避ける）、本名には一度も書き込まずに一時名だけを削除して install 自体を失敗させる（`cache.addAll()` は使わない）。install が失敗すればこの新しい SW は有効化されず、既存の（直前まで正常だった）SW とそのキャッシュがそのまま残って動き続ける。Cloudflare Pages 等が `/index.html` への直接アクセスを `/` へ 308 リダイレクトすることがあり、redirected なレスポンスをそのまま precache すると壊れたエントリになるため、precache キーは常に `/`（index.html を指す）に統一し、redirected な場合は本文だけを取り出して素の 200 レスポンスに作り直してから保存する
- **オフライン準備に必要な回線速度（Issue #156）**: precache は約 4.6MB（うちフォント2ファイルで約 4.4MB）。初回訪問はページと SW がそれぞれフォントを取得するので、合計約 9.2MB を受け取る。本文のダウンロードに効く制限は上の60秒ではなく、ブラウザが install 全体に設ける上限（Chromium で約5分）。全接続で帯域を分け合う静的サーバー（HTTP/1.1・応答ヘッダは即時・本文だけを制限）と headless Chromium の初回訪問で測ると、**0.5 Mbps は約148秒で完了**し、**0.2 Mbps は約308秒の時点で install が失敗**した（上限に当たったとみられる）。計算上の下限は約 0.25 Mbps（約 9.2MB / 300秒）で、この境目は実測していない。**0.5 Mbps 以上を目安にする**。それより遅い回線では、速い回線の場所で一度開いてから持ち込む。アプリの更新時も SW はフォントを取り直す（`cache: 'reload'`）。Safari・Firefox・HTTP/2 の本番配信では測っていない
- パネルのアイコン（#203 段階 7）は `?inline` の data URL として JS バンドルに埋め込むため、precache 対象の JS が増える。変換済みの 18 資産（9 種 × PNG/WebP）で約 +55KB。全約 70 種を採用すると数百 KB 規模の増加になる見込み（方式と見積もりは `menu-tree.md` §6.4）
- 同一オリジンの GET は stale-while-revalidate（キャッシュがあれば即返し、裏でネットワークから更新）。ナビゲーション（リロード・URL直入力等）は、precache キャッシュに `/` があれば 3 秒タイムアウト付き network-first（失敗・非 2xx 時はキャッシュ済みの `/` へフォールバック）。キャッシュに `/` が無い場合（初回アクセス等）は諦めてエラーを返すのではなく、タイムアウト無しでネットワークの応答を待ち続ける（非 ok 応答であってもそのまま返す）
- `/api/` 配下は SW で握らず常にネットワークのみ（将来バックエンド通信を追加した場合の指針）
- ページ側（`frontend/src/lib/offlineReady.ts`）が「オフライン準備ができているか」を確認する際は、SW に `postMessage({type:'GET_CACHE_NAME'})` で問い合わせて現在の `CACHE_NAME` を教えてもらい、そのキャッシュに `/` と実際に参照中の JS/CSS が揃っているかで判定する（キャッシュ名のプレフィックス一致等の推測はしない。一時名 `-installing` と取り違える恐れがあるため）。未完了のあいだは、既存の `registration` が無ければ `navigator.serviceWorker.register()` を呼び直し(初回 install 失敗時は registration 自体が残らないため)、あれば `registration.update()` を呼ぶ。再試行の間隔は5分から始まり失敗するたびに倍にして60分で打ち止め、成功したら5分にリセットする(指数バックオフ)。`navigator.onLine===false` のあいだは試みない
- `frontend/e2e/offline.e2e.mjs`(他の e2e は `navigation` / `layout` / `theme` / `font`。CI で全件実行する)が、素の静的配信・Cloudflare Pages 相当（`/index.html` 308 リダイレクト）・ドットファイル 404 環境の3パターンでオフライン起動（reload・ディープリンク直接アクセス）を Playwright で検証する。加えて、install 時の 5xx で旧 SW が生き残ること（新旧 CACHE_NAME が衝突する場合を含む）も検証する。レイアウトの崩れ・重なりは `layout.e2e.mjs` が検証する

### 更新の自動再起動（Issue #187）

`frontend/src/lib/pwaUpdate.ts`（配線は `src/index.tsx`、アプリ状態の問い合わせは `src/lib/appBusy.ts`）。新しい版を検知したら「新しいバージョンがあります。再起動します...」を出して自動で reload する。`sw.js` は install 完了時に自分で `skipWaiting()` するので、起動中のページには新 SW が制御を取った `controllerchange` として届く。元から controller があったときだけ更新とみなし（初回 install の claim では reload しない）、その判定は `register()` を呼ぶ前に読んだ `navigator.serviceWorker.controller` で行う。waiting な SW が残っていれば defer 後に `SKIP_WAITING` を送る。更新の確認（`registration.update()`）は起動時・1時間ごと・画面が visible に戻った時に行う（つけっぱなしの端末向け）。

**reload してよいか（defer）**: reload するとメモリ上の状態は消える。本人の入力を壊さないよう、次のいずれかが真の間は overlay も reload も出さず、3秒ごとに見直す。

- 文字入力中（text 系 input・textarea・contentEditable にフォーカス。スライダー等は対象外）
- アプリ状態が busy（`appBusy.computeBusy` が理由の強さ `hard`/`soft`/`none` を返す。App.tsx が `registerAppBusy` で登録）
  - **hard**（消えると本人の入力が失われる）: 文字盤の未送信テキスト（`letterText`）／モールスの未送信テキスト・入力途中の符号（`morseText`・`morseView.code`）／モールス・押下時間の下限の長押し中（`morseHold`・`holdProgress`）／スイッチ・キー・ポインターを押している最中。**上限なし**で、解除まで無期限に待つ
  - **soft**（消えても致命的でない）: 介助者メニューを開いている間（設定編集・入力テストを含む）／ホーム以外の画面（痛み部位選択など階層の途中。`screen`・`painChoice`・`scanState` は画面に紐づく）／直近30秒以内に入力があった（`keydown`・`pointerdown`・`touchstart`。Gamepad・音声入力は無い）／読み上げ中（`speechSynthesis.speaking`）。下の最大60秒で打ち切る
- soft busy・text 入力中の defer は最大60秒で打ち切り、強制的に進める（永久に更新できなくならないため）。この60秒は緊急中・hard busy 中は数えず（0に戻す）、解除後に改めて数え始める。**直近5秒以内に本人の入力（`keydown`・`pointerdown`・`touchstart`）があれば、その3秒チェックでは経過を進めない**（最初の defer からの単純な60秒ではなく、操作の最中に上限で打ち切って overlay を出さないため）。入力が5秒止まって初めて数え続け、合計60秒の「入力のない soft」で進む。操作し続ける限り延び続けるが、止まれば必ず進む
- **未確定の draft**: 介助者の設定編集欄は、**入力の度に localStorage へ即時保存**する（設定は `updateSettings` → `saveSettings`）。例外は「パネル」タブの編集画面（#239 段 5。設計 §4.6 の「保存の前に検査を通し、守れない変更は保存しない」）で、直したものは下書きに持ち、「保存」で検査を通ったときだけパネル定義へ保存する（`replacePanels` → `saveSavedPanel`。保存キーのその言語だけを書き換える。「全部の画面を標準に戻す」は `replacePanels(言語, null)` で、その言語の保存を消す）。下書きは App の `panelDrafts`（言語ごと。メモリだけ）にあり、介助者メニューを閉じても（60 秒で自動で閉じても）残るが、reload では失われる。介助者メニューを開いている間は soft busy なので、reload は最大 60 秒待つ。「データ」タブは貼り付け欄を持たず（Issue #210。ファイルの保存・選択）、reload で失われる入力欄は無い。かつての `data-draft`（貼り付けた未取り込みの値を守る印）と `isUnsavedDraftElement` は廃止した。設定・パネルとも、取り込み成功後は `window.location.reload()` でアプリ自身が読み直す（`DataSection.tsx`。保存後の約 1.5 秒の待ちの間、2 つのボタンを無効にする。タブを離れても読み直しの予約は止めない。連続で 2 つのファイルを選んだら、最後に選んだものだけを有効にする（世代番号））
- **緊急が成立中・復元中（`emergencyActive`／`awaitingFirstTouch`）は上限なしで defer する**。overlay は緊急表示（上部の帯）と本人の操作を覆うので、緊急が解除されるまで出さず reload もしない。解除後は待ち時間が0から数え直しになり、soft busy などの通常の保護が再び効く

保存済みの設定・緊急状態は localStorage にあるので reload で失われないが、上の未保存のメモリ状態は失われるため busy で守る。

- overlay 表示の1.5秒後に reload する（`controllerchange` が来ない場合の fallback も兼ねる）。**overlay 表示中は100ms間隔で緊急・hard busy を見張り、真になった瞬間に overlay を外して待機に戻る**（緊急表示を最大1.5秒覆い続けないため）。1.5秒後の最終確認では soft busy・text 入力中（上限未満）・直近5秒以内の本人の入力も見て、真なら同様に外して待機に戻る（`SKIP_WAITING` は1回だけ）。overlay は `pointer-events: none` で本人のタップを飲まない。見た目は `globals.css` の `.pwa-update-overlay`（テーマ変数 `--message-bg` / `--message-text`、文字の大きさは `--font-scale`）なので、ハイコントラスト・ダークでも読める
- reload ループ防止: 更新フロー進行中の二重起動は無視し、sessionStorage `libra:sw-update-time` で10秒の cooldown を持つ。cooldown の記録は **reload 実行の直前**（検知時や defer 中ではない）。cooldown 中に届いた更新は捨てず、cooldown が明けたあとページごとに1回だけ再試行する。再試行できなくても、新 SW は既に制御を取っているので次回起動で適用される
- **hard が残る間は更新が当たらない（旧 JS のまま動く）**: 新 SW は install 完了時の `skipWaiting()` で既に制御を取っているが、ページの JS（単一バンドル）は読み込み済みの旧版のまま動き続ける。reload は hard の解除後（テキストの送信・クリア後、またはメモリ上の状態が無くなった後）か、**次回起動**で当たる。hard が無期限に続く場合は更新も無期限に当たらない（本人の未送信入力を守る方を優先する仕様）。
- **「旧ページ + 新 SW」**: 新 SW は旧版のキャッシュを全削除するが、旧ページが後から取りに来るのは旧ハッシュのフォントだけ（JS/CSS は単一バンドルで読み込み済み）。取得できなくても swap の代替フォントで表示され、機能は変わらない。再起動で新版に揃う
- `offlineReady.ts` も `controllerchange` を購読するが、あちらは判定の再計算だけで互いに干渉しない
- `watchServiceWorkerUpdate` の解除関数は index.tsx では捨てている（ページ常駐で監視をやめる場面がないため）
- libra には shadow DOM・iframe が無いので、`document.activeElement` の1段だけで入力中の判定は足りる

## Storage

localStorage に4つのキーで保存する。

- `libra`: 介助者の設定（枠が移る間隔・文字サイズ・テーマ等）。実装: `frontend/src/lib/settings.ts`。Issue #208 で `locale`（言語。キーが無ければ端末の言語から検出）を追加した。`locale` は設定の書き出し・取り込みには含めない。言葉（パネル定義）は入れない（#239 段 2 で `phrases`・`phrasesEn`・`phrasesVersion` を外した。古い保存値にこれらのキーがあっても読まない）
- `libra:panels`: 利用者のパネル定義（言葉と画面。形式 `masumel/1`。Issue #239 段 2）。言語ごとに `{ "ja": …, "en": … }` で、無い言語は同梱の標準ツリーを使う。実装: `frontend/src/lib/panelTree.ts`。起動のたびに検査し、エラーのある言語は標準ツリーで開く（保存値は消さず、介助者メニューに注意を出す）。書き出し・取り込みは設定とは別の YAML のファイル
- `libra:emergency`: 緊急状態（下記）
- `libra:photo`: 好きな画像（data URL。長辺 480px に縮小して保存。Issue #122）。実装: `frontend/src/lib/photo.ts`。設定（`libra`）とは別キーで、設定の書き出し・取り込みには含めない。端末の外へは送らない

緊急状態（有効・詳細・副表示と、副表示が赤のときだけその色）は設定とは別キー `libra:emergency` に保存し、起動時に未解除なら復元して視覚表示を再開する。介助者の緊急解除（緊急の帯の右端の 2 回押しボタン。#203）、または本人の解除（緊急 → 緊急を解除 → 解除する。Issue #108）で、保存ごと消す（実装: `frontend/src/lib/emergencyState.ts`）。

複数タブでの同期（storage イベント）は行わない。

## 外部通信

アプリが外部へ通信するのは、介助者メニュー「このアプリ」タブの利用回数の取得だけ（Issue #118。`frontend/src/lib/appInfo.ts`）。Nostalgic のカウンター（公開 ID `libra-d59ef40c`）へ、起動ごとに 1 回、`increment`（本番のホスト `libra.llll-ll.com` で開いたとき）または `get`（それ以外のホスト）を送る。8 秒でタイムアウトし、失敗しても何も投げず「取得できません」と表示するだけで、伝達機能・スキャン・緊急には影響しない。画像・設定・緊急状態・履歴は送らない。画面のバージョンは公開版の最後の変更日で、`vite.config.ts` が `frontend/scripts/release-date.mjs`（HEAD の committer date を日本時間の YYYY-MM-DD にする。HEAD の 1 件だけを読むので浅い clone でも同じ値）をビルド時に呼んで埋め込む（`__RELEASE_DATE__`）。git から取れなければビルドは失敗する。Service Worker は、precache 済みの実ファイル（`/licenses/BIZUDGothic-OFL.txt` など）を直接開くナビゲーションでは、オフライン・失敗時にアプリ（`/`）ではなくそのファイルを返す。
