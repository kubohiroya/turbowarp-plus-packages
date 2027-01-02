# TurboWarp Plus

リリース手順: [plus-family の更新からダッシュボードまで](docs/release-executor.md)。

自動化: [スクリプトとAI](docs/release-automation.ja.md)。

実行できるサンプル: [配信方式と全機能拡張のデモ計画一覧](docs/sample-projects/plan.ja.md)。

講座の台詞: [プラとモコの人物設定と口調](docs/pura-moko-characters.ja.md)。

Editor向け: [機能拡張メタデータJSONと依存関係の契約](docs/editor-extension-catalog.md)。

データ・ドキュメント: [内部構造の投影と、反復・ASTの組み合わせ方（設計案）](docs/data-projection.ja.md)。

作品向け機能: [12機能の共通事項（案）](docs/project-capabilities-common.ja.md)。

Editorの構成: [TurboWarp-Plus-Editorの構成・責務・ライセンスの切り分け](docs/editor-architecture.ja.md)。

[**入口ページ → kubohiroya.github.io/turbowarp-plus-packages**](https://kubohiroya.github.io/turbowarp-plus-packages/) · [パッケージのダッシュボード](https://kubohiroya.github.io/turbowarp-plus-packages/dashboard.html)

[TurboWarp](https://turbowarp.org/) に機能を足す拡張・ツールチェーン・アプリケーション・
ドキュメントサイト群「TurboWarp Plus」の索引です。

> **非公式。** TurboWarp プロジェクトおよび Scratch 財団とは提携しておらず、
> 承認も受けていません。本家を置き換えるものではなく、補完するものです。

[English](README.md) | 日本語

## ダッシュボードの見方

ダッシュボード冒頭の関係図は、初期状態では折りたたまれています。
「**カテゴリ間の依存関係を表示**」をクリックするか、キーボードのEnter／Spaceで開閉できます。
開くと「**カテゴリ間の依存関係**」の図と設定を表示します。
カテゴリを選ぶと、そのカテゴリを使う側が左に、選んだカテゴリの依存先が右に並びます。
開発時のみの関係も切り替えて表示できます。中央の箱からパッケージ相関図を開けます。
「**全カテゴリの依存を一覧**」を開くと、行を利用側、列を依存先としてパッケージの組数を確認できます。

`site/index.html` は、作る人・学ぶ人・紙芝居を使う人に向けた入口ページで、手で編集します（日英）。
ダッシュボードは `dashboard.html` です。以前の住所に付いた `#category-…` や `#package-…` などの
ブックマークは、入口ページがダッシュボードへ転送します。

`extensions.html` は、作品に使う拡張を用途別に探すページです。説明・デモ・使い方・必要な権限を示します。
開発状況はダッシュボードで確認します。同じ拡張はダッシュボードの一覧にも残し、`#category-…` と `#package-…` は
どちらのページでも使えます。`dashboard.html#group-heading-extensions` だけは `extensions.html` へ移動します。

`apps.html`（アプリ）は、エディター・アプリ・ブラウザ上のツールを開くページです。
`develop.html`（開発）は、エディターの構成部品・ツールチェーン・開発実行基盤・上流フォークと、まだ使えるブロックがない「準備中の拡張」を載せます。
すべてのパッケージは、用途別のページ（アプリ・拡張・紙芝居作品・講座一覧・開発、教育課程は `curriculum/`）のどれか1つに必ず載ります。
どの目次にも、そのページにある見出しだけが並びます。ダッシュボードはこれらとは別に、ファミリー全体を開発状況付きで一覧にします。

上部のナビゲーションで、アプリ（`apps.html`）、拡張（`extensions.html`）、紙芝居作品（`kamishibai-works.html`）、
講座一覧（`courses.html`）、開発（`develop.html`）と、ダッシュボード（`dashboard.html`）を切り替えます。検索と絞り込みは表示中の一覧が対象です。

講座一覧ページには、公開講座を横断する「推奨学習経路」を表示します。学習段階・前提技能・実習環境・単元別の推奨関係の正本は
[turbowarp-plus-curriculum](https://github.com/kubohiroya/turbowarp-plus-curriculum) の
`overview/unit-learning.json` と `overview/course-paths.json` です。各講座は教材・実習・評価課題そのものを管理します。
packages は固定コミットで生成した `site/curriculum/v1/course-paths.json`（schema 3）を、講座一覧の公開状態・URLと照合して表示し、難易度や前提条件を独自に決めません。
グラフの実線は該当単元の先行学習を推奨し、破線は任意・補完として切り替えられます。全講座の修了条件ではありません。
単元段階・推奨前提知識・実習環境は同じ単元で一致するものを絞り込み、各講座の該当単元を直接開けます。
開始・最高到達段階の絞り込みと並べ替え、従来の分野・種類・タグ・単元数・名称も利用可能です。
教育課程対応・評価・授業設計は curriculum 側で管理します。講座の正式追加や固定教材版の更新では、両リポジトリのIDと精査済み単元データを照合し公開時の整合性チェックを通します。未公開の企画講座は含めません。
ダッシュボードの集計・一覧・依存関係図には、紙芝居作品・講座・教育課程も含みます。
DSL版ごとの作品のブックマーク（`#work-…`）だけは、紙芝居作品のページへ移動します。

ダッシュボードの「**パッケージ一覧**」と目次は、次の順に分けています。

- 「**アプリ**」：エディター（Web版とデスクトップ版）、紙芝居（アプリ本体・ガイド・作品集）、補助ツール（素材・モデル作成）、用途別のアプリ、公開プロジェクト集
- 「**紙芝居作品**」、「**講座・教育課程**」
- 「**TurboWarp-Plus機能拡張**」：作品に読み込む拡張。共通データ・式・UI連携などは「共通機能・UI」、タイトルやメニューの操作は「アプリ操作」
- 「**エディターの構成部品**」：エディター拡張（専用ライブラリ）、エディターのテスト基盤
- 「**ツールチェーン**」：単独で使うツール（SB3 ツールチェーンとプロジェクト移行用 starter）、組み込み用ツール（Vite プラグイン・SB3 ソース生成・ローカルプレビュー基盤）
- 「**開発・実行基盤**」：拡張開発基盤、アプリ実行基盤、補助ライブラリ、共通サイト基盤、紙芝居サイトの共通部品
- 「**上流フォーク**」：scratch-gui・VM・描画・音声・フォントと rubygana

広い画面では左側の目次がスクロール中も固定され、カテゴリ名から該当見出しへ移動できます。
狭い画面では目次を一覧の上に表示します。検索・状態フィルタで空になったカテゴリは目次からも消えます。
集計カード・検索・状態フィルタ・「ファミリー外の依存もすべて表示」は一覧とともに表示し、
タブ状の画面切り替えUIは設けません。各カテゴリの見出しのすぐ右にあるグラフアイコンを押すと、
そのカテゴリの相関図をダイアログで表示します。一覧の絞り込み条件とスクロール位置は維持し、
相関図には絞り込みにかかわらず、元の依存カテゴリ全体を表示します。
例えば「カメラ・コード」の図には、別の表示グループにあるカメラ拡張と連結QRライブラリの両方が含まれます。
閉じるボタン・Escape・背景のクリックで閉じると、開いたアイコンにフォーカスが戻ります。
ダイアログ表示中はキーボードフォーカスをダイアログ内に保ちます。

矢印は「利用側 → 依存先」です。実行時・ホスト側・任意依存と、検証済みの固定GUIのビルド関係は青い実線、
開発時の依存は細い破線で表示し、チェックを外すと開発時の依存を隠します。固定GUIはsite/source.jsonとreadPins・verifyHost・buildPagesの契約を、コードを実行せず照合します。
固定SHAと収集時のHEADは別に保持します。欠落・未対応の情報はエラーとして示し、矢印を推測しません。
カテゴリ内の矢印は実際の関係です。左右の半透明の枠には接続するカテゴリ名だけを表示します。
左は中央のパッケージを使うカテゴリ、右は中央のパッケージが使うカテゴリで、矢印はすべて左から右へ向かいます。
カテゴリ間の依存は循環させません。収集したデータに循環が含まれる場合は、該当カテゴリを左右の両方に表示し、
一覧と該当カテゴリのダイアログに警告を出します。
枠との矢印は外部カテゴリと中央の実際の依存元・依存先を結び、数字はカテゴリ・中央のパッケージ・
方向ごとに重複を除いたパッケージの組数です（開発時のみの組は別に数えます）。
数字にマウスを乗せるとその組の一覧を表示し、枠にマウスを乗せるとその枠と接続する矢印を赤で強調します。
拡張共通の契約の図では、`turbowarp-extension-data-editor`に「データ編集の契約・API」を併記し、
機能拡張から同契約への依存先が分かるようにします。中央のパッケージ間の依存関係は維持します。
正確な関係と種類は詳細を展開して確認でき、狭い画面では図を横スクロールできます。
カタログ未登録の自前依存は、カテゴリを推測せず詳細に明記します。
ダイアログでは図を先に表示し、詳しい関係と取得元は図の下で必要なときだけ展開します。
取得時点は表示し、古いデータ・カテゴリ不一致・収集エラーは警告します。

パッケージ1行、カテゴリ別。60以上のリポジトリにまたがると見失いやすい項目を列にしています。

| 列 | 内容 |
| --- | --- |
| **Package** | 拡張名の下にサンドボックスなしの要求を表示します。🔓 必須、◐ 任意、🛡 不要、? 不明。 |
| **Demo** | 再生マーク付きの小サイズ版「デモ」を押すと、そのパッケージの公開済みSB3を新しいタブで開きます。取得可能なデモがなければ `—` を表示します。 |
| **Issues** / **PRs** | GitHub の未クローズ issue 数・PR 数。 |
| **Revision** | 既定ブランチの先頭にタグが付いているか。`released` は最新タグ＝先頭、`N ahead` は最新タグ以降に N コミット積まれている状態。 |
| **GitHub Pages** | Pages が設定されているか、実際にアクセスして応答したか、およびダッシュボードと同じ配色で撮ったトップページのスクリーンショット。 |
| **npm** | 公開バージョン、最終公開からの経過、および最新 git タグと npm のバージョンが食い違う場合の `⚠️ tag ≠ npm`。 |
| **Upstream dependencies** | 宣言されている npm 依存とそのレンジ。💀 はローカルパス参照（`file:`, `link:`, `workspace:` など）、⚠️ はレンジが最新公開版を含まなくなった状態（stale）。 |

サンドボックスなしの要求は各リポジトリの既定ブランチから収集します。
`vite.config.ts` の `turboWarpExtension({ unsandboxed: ... })` の明示指定を優先し、
指定がなければ `src/config.ts` の `extensionConfig.unsandboxed` を読みます。
`required` / `true` は必須、`optional` は任意、`not-needed` / `false` は不要です。
拡張の宣言があっても値が未設定・動的・解析不能なら不明とし、不要とはみなしません。
これは宣言値の表示で、実行による互換性の検証結果ではありません。
アプリケーションと機能拡張は、直接・間接の依存先に「必須」の拡張があれば同じ「必須」を表示します。
拡張自身の宣言が「不要」「任意」「不明」でも、依存先の「必須」を表示に優先します。
SB3へ同梱する拡張をビルド用依存に置く構成もあるため、アプリの
prod / peer / optional / dev依存をたどります。アプリ以外の中間パッケージでは
prod / peer / optionalのみを対象にし、そのパッケージの開発専用依存は継承しません。
根拠となる拡張のrepo名はラベルの
ツールチップと収集JSONの `unsandboxedRequiredBy` に記録します。必須と確認できない場合は
アプリを「不要」とは推定しません。収集した拡張自身の宣言は変更しません。
宣言も継承元も確認できないパッケージや、この項目を収集していない旧JSONには表示しません。
宣言の変更は次回の収集で反映されます。コードを実行せずTypeScriptの構文として解析します。

各リポジトリの `samples/manifest.json` にある `samples` の `name` と任意の `title` を読み、
[版を固定したデモ](demos/README.md)はこのサイトに同梱したSB3のSHA-256を照合します。
それ以外は配布元のPagesにある `samples/<name>.sb3` の公開CORSとZIPの先頭シグネチャを確認します。
最初に利用できるデモに再生マーク付きの小サイズ版「デモ」ボタンを表示します。
ホバー時は「TurboWarp-Plus-Editorでデモを開く」のツールチップを表示し、言語切替にも追従します。パッケージのサンプル作品を開くための入口です。
ボタンはページと同じ配色で、通常・ホバー・キーボードフォーカスに対応します。
テーマは既定でOS設定に追従（auto）し、`<html data-theme="light">` / `dark` で固定、`auto` または属性の削除で自動へ戻せます。
反映は次回のデータ収集時です。
起動先は `catalog.yaml` の `site.demoEditorUrl`、読み込むSB3は `project_url` で渡します。
既定の起動先は [TurboWarp-Plus-Editor](https://kubohiroya.github.io/turbowarp-plus-editor/) です。
[公式カタログ掲載の機能拡張](docs/editor-extension-catalog.md#公式機能拡張の権限確認)は、実行時の権限確認が不要です。

「プラとモコの講座」は、`catalog.yaml` の `overrides.<repo>.demoUrl` に各講座のGitHub Pagesに
ある公開SB3のURLを指定します。Pagesは講座のmainと同じ最新版を配るため、講座を更新すると
次の収集を待たずに「デモ」ボタンが最新版を開きます。
`demoPath` にリポジトリ内のパスを指定すると、収集した既定ブランチのコミットに固定したURLを
開きます。固定したURLは次の収集まで古い版を指すため、最新版を見せる作品には使いません。

「講座一覧」は講座・体験教材、ソース、リリースを表示します。「紙芝居作品」は作品・ソース・リリースを表示します。
GitHub Pagesのサムネイルはパッケージ一覧と共通です。Issue・PR・リビジョン・
Pages・npm・上流依存は「開発情報」にまとまり、検索・状態フィルタは各リポジトリの情報を使います。

紙芝居作品では公開されている生成記録と実際の SB3・Web 版のハッシュを照合し、作品名の下に配布版の紙芝居 App を表示します。両形式の版が異なる場合は形式ごとに表示し、照合できない場合は「版未確認」と表示します。

各パッケージの説明文はページの言語に追従します。英語は GitHub のリポジトリ
description、無ければ `README.md` の冒頭段落から取ります。日本語は各リポジトリの
`README.ja.md` の、冒頭見出し直下の最初の段落です。その上にあるバッジ行や
`English | 日本語` の切り替え行は読み飛ばし、先頭の `@scope/名前 は、` は
行見出しと重複するため落とします。`README.ja.md` が無いリポジトリは、両言語とも
英語の説明を表示します。日本語の説明を与える正攻法はそのリポジトリの README を
書くことで、そうすればリポジトリを読む人にも役立ちます。`catalog.yaml` の
`descriptionJa` は、その文章が表のセルに向かない場合の逃げ道です。

読み込むだけでは使えない拡張には、`catalog.yaml` の `availability` を指定します。`setup` は起動時の設定なしでは
ブロックが出ない拡張で、拡張のページに「設定が必要」と表示します。`unimplemented` は実用のブロックがまだ無い拡張で、
拡張のページには載せず、ダッシュボードと `develop.html` に載せます。状態が変わったら指定を外してください。

`setup` の拡張に `startupLink` を付けると、公開済みの `*.startup-flags.js` を読み込んだ Plus Editor を開くリンクを出します。
先に読み込む拡張は `with`、リンクから使えない機能は `note` に書きます。URLは `extensions-v1.json` の版に合わせて
毎回作り直します。必要なファイルが公開されていなければ、リンクの代わりに使い方の説明へ案内します。
同じ指定は `extensions-v1.json` の `startup` にも出力され、Plus Editor の追加の画面がブロックを有効にした版を選べるようにします。

ページは日英両対応です。ブラウザが日本語を要求すれば日本語で開き、そうでなければ
英語で開きます。右上のスイッチで切り替わり、選択は記憶されます。両言語は同じ HTML
に入っていて、切り替えは `<html lang>` を書き換えるだけ、該当する語句だけを
スタイルシートが表示します。別ページを並行保守する必要も、再読み込みもありません。
カテゴリと冒頭文の日本語は `catalog.yaml` に英語と並べて置いてあります。

依存先の npm 名がカタログに登録されていれば「ファミリー内」、それ以外は「ファミリー外」です。
「更新あり」は、依存先の最新公開版が指定範囲に入らないパッケージを示します。集計の単位は利用側のパッケージです。
ファミリー内の依存は常に表示します。ファミリー外の依存は更新ありかローカル参照の場合に表示し、
残りは **ファミリー外の依存もすべて表示** で確認できます。
devDependencies はファミリー内だけを収集します。ビルドツールチェーンが
各拡張の上流として現れるのはこの経路です。

## パッケージの追加・移動

手で保守するのは [`catalog.yaml`](catalog.yaml) だけです。カテゴリと、どのリポジトリが
どこに属するかを書きます。それ以外はすべて API から収集します。

```yaml
categories:
  - id: sensing
    title: Sensing & Input
    packages:
      - turbowarp-your-new-package
```

カテゴリ間の依存は、開発時の依存も含めて循環させません。カテゴリAのいずれかの
パッケージがカテゴリBを使うなら、Bのパッケージは直接にも他のカテゴリ経由でもAを
使えません。循環する場合は、下位のパッケージを移動するか、独立したカテゴリに分けます。
現在の分け方の基準は `catalog.yaml` に書いてあり、収集したデータに循環があると
ダッシュボードが警告します。

一覧・目次の表示グループと依存カテゴリは別に管理します。`overrides` の
`dashboardGroup: extensions` または `dashboardGroup: infrastructure` で表示上の役割を指定できます。
既定ではアプリシェルと拡張共通の契約は開発・実行基盤、データ・表示・3D・カメラ・入力・通信・APIの
各用途カテゴリは機能拡張です。混在するカテゴリの例外は明示します。公開保留・未公開を理由に
機能拡張をライブラリへ分類せず、依存解析やEditor向け拡張カタログの所属は変更しません。
指定変更後は再収集してから生成します。古い収集データには新しい表示指定が含まれません。

npm 名は既定で `@kubohiroya/<repo>` です。異なる場合は `npm:` で指定し、npm
パッケージではないリポジトリ（ドキュメントサイト、サンプル集、デプロイ済み
アプリ）は `npm: false` にします。既定のままのリポジトリは npm に出るまで
`unpublished` と表示されます。これは意図的で、見えているべき状態です。

「紙芝居作品」には、作品ごとに1行を表示します。作品名から作品ページを開け、
講座と同じ「紙芝居を開く」ボタンで、その作品の検証済みSB3をPlus Editorの新しいタブで開けます。
同一リポジトリに複数版がある作品は `workspacePackages.works.<name>.projectPath` にPagesサイトからの相対SB3パスを、
独立作品は `overrides.<repo>.demoUrl` に公開SB3のURLを指定します。収集時にHTTPS・CORS・
ZIPシグネチャを確認し、取得できない作品の起動ボタンは表示しません。
浦島太郎の行から、DSL 3.2・4.0 の各版と実習用ファイル `my-urashima` を開けます。
実習用ファイルの `practiceFor` に親作品のリポジトリ名を指定します。開発情報と配布先は個別に保持します。
ソースは作品のリポジトリへ、リリースは公開済みリリースまたはリリース一覧へリンクします。
日英の作品名・package名で検索できます。
`workspacePackages.prefix` で指定した接頭辞を持つ、リポジトリ内の `private: true` の
パッケージを検出します。`workspacePackages.works` に各版の日英の表示名と共通の Pages
サイトからの相対リンクを設定できます。作品リポジトリには `workPageUrl` に作品ページを、
`workTitle.en` / `workTitle.ja` に作品名を設定します。集計と状態フィルタはリポジトリ単位です。

## ローカルでの実行

Node.js 22 以上を使用します。更新スクリプトは TypeScript で記述し、
npm コマンドから `tsx` を読み込んで実行します。事前の JavaScript 生成は不要です。

```bash
npm install
npx playwright install chromium   # サムネイルとアイコン PNG の生成時のみ必要

npm run typecheck                 # スクリプトとテストの strict 型チェック
npm test                          # 依存レンジと説明文抽出のテスト
npm run icons                     # ブランド素材 -> site/assets/
npm run collect                   # GitHub + npm  -> data/dashboard.json
npm run editor:catalog            # 公開npm成果物 -> site/extensions-v1.json
npm run thumbnails                # スクリーンショット -> site/thumbs/
npm run render                    # ダッシュボードと作品一覧2画面を site/ に生成
npm run serve                     # http://localhost:4180/
```

各サイトは `prefers-color-scheme` のライトとダークで2回撮ります。ダッシュボード自身が
その設定に追従するためで、暗いページに明るいスクリーンショットが並ぶと表に穴が空いたように
見えるからです。ダークに対応していないサイトは2枚が同一になるのでダーク側を捨て、
`<picture>` がライト側にフォールバックします。実際に見た目が変わるサイトだけが2枚目を持ちます。

`npm run build` は collect → editor:catalog → thumbnails → render を順に実行します。

`editor:catalog` は通常、`dist/*.js` のヘッダーからパッケージごとに1つの拡張を見つけます。複数の拡張、または
1つの拡張の複数ビルドを配るパッケージは、`package.json` の `turbowarpExtension.catalog` に列挙します
（形式は英語版 README を参照）。各項目は公開済みの版から読む1つのカタログ項目になり、`variants` の各ビルドは
ヘッダーの `ID` が同じでなければならず、`variants: [{url, sha256}]` として載ります（同じバイト列は1回だけ）。
`dependencies` は拡張IDで、既定は空です（バンドルのnpm依存は同梱物であり、作品が読み込むものではないため）。
項目の `resourceDeclaration` はパッケージのものより優先します。このパッケージは `src/config.ts` がなくても収集します。
`npm run build:no-thumbnails` は時間のかかる部分を飛ばします。

サムネイルは前回の画像と版情報を `site/thumbs/` に保存し、package.jsonの版・Gitタグ・
npm配布タグが変わったサイトだけ再撮影します。privateパッケージ、npm公開の対象外のサイト、
版情報がないサイトではHEADのSHAも判定に使い、版を上げずに更新したDocs等も再撮影します。
初回、URL変更、画像欠落時も撮影し、失敗した更新は前の画像を保持して次回再試行します。
GitHub Actionsではこのディレクトリをキャッシュして再利用します。
キャッシュがない場合や旧形式からの初回移行時は全対象を撮影します。

[Pages冒頭の機能紹介](docs/pages-overview/README.ja.md)を導入したサイトでは、
用途の一文と図を含む冒頭を撮影します。公開HTMLとリビジョンの変更も再撮影の対象です。
日本語の案内を提供している場合は、日本語表示でその画像とリンク先を使います。

収集には GitHub トークンが必要です。`GITHUB_TOKEN` を読み、なければ
`gh auth token` にフォールバックします。未認証は 1 時間あたり 60 リクエストに
制限され、1 パッケージ分にも足りません。

## 再帰的リリースの計画

依存の更新・互換性のための固定・npm対象外の理由は[メンテナンス方針](docs/dependency-compatibility.ja.md)を参照してください。

作業全体は[手順書](docs/release-executor.md)を参照してください。ここではコマンドの規則を説明します。

既存の解析結果から、指定パッケージとその上流だけの処理順・依存更新・バージョン変更・
公開対象を確認できます。入力は既定で `data/dashboard.json` です。ローカルにない場合は、
Pages workflow の `dashboard-data` artifact にある JSON を配置するか、`--data` で指定します。

```bash
npm run bump -- @kubohiroya/turbowarp-title-menu
npm run bump -- turbowarp-title-menu --data /path/to/dashboard.json
npm run --silent bump -- turbowarp-title-menu --json > /tmp/release-plan.json
```

このコマンドは計画の標準出力だけを行います。解析JSON・対象repo・package.json・lockfileを
変更せず、ネットワークアクセス、Git操作、タグ・Release作成、npm公開も行いません。
`--apply` などの実行オプションはありません。

- `family: true` の prod・dev・peer・optional 依存を深さ優先の後行順で探索します。
  共有上流は1回だけ処理し、循環や解析結果に存在しない上流は入力エラーとして停止します。
- 上流の予定公開版、予定がなければ解析済みnpm公開版を依存元へ伝播します。通常依存の
  `^`・`~` が対象版を含む場合は書き換えず、伝播はそこで止まります。止まった依存は計画の
  `satisfiedDependencies` と表示の「範囲内」に出ます。完全固定と、対象版を含まない `^`・`~` は
  記法を保って下限を更新します。新しい依存指定を古い版へ下げません。
  複雑な通常依存レンジは対象版を含む場合に維持し、未対応のレンジ・workspace・aliasは保留します。
  方針は[ファミリー依存の範囲指定と版上げの方針](docs/dependency-range-policy.ja.md)を参照してください。
- ライブラリが公開されるときは、そのライブラリのファミリー依存（通常・dev・optional）の完全固定を、
  同じ編集で `^` に変えます（表示は「固定を範囲へ」、計画では `pinRelaxed: true`）。これ自体は公開の
  理由にならず、版上げの種類も変えません。アプリ（`application: true`、`apps`・`foundation` カテゴリ）
  は完全固定のまま残し、peer とプレリリース版への固定も変えません。
- package.json の `turbowarpPlus.testOnlyDependencies` に名前を挙げた devDependencies は、
  テスト専用の依存として扱います。ほかの依存と同じく最新へ更新しますが、テスト専用の依存の
  更新だけで計画に入った依存元は公開しません。executor が版を上げずに更新を merge し、その依存元の
  依存元は公開済みの版のままです。循環を作るテスト専用の依存は、公開済みの最新の安定版を使います
  （`test-only-cycle-baseline`）。同じ宣言は catalog.yaml の各リポジトリの `testOnlyDependencies` にも書けます。
  リポジトリにコミットすると、それ自体が公開の理由になるので、既存のリポジトリには
  catalog.yaml での宣言を使います。devDependencies にない名前や、通常依存・peer にもある
  名前は、collect がエラーとして報告します。
- ファミリー依存はルートの package.json に書きます。入れ子の package.json にあるものは依存の更新で
  版が上がらないため、collect が報告します。学習者が複製するテンプレートのように、意図して版を固定する
  ファイルは、catalog.yaml の `pinnedManifests` に理由を付けて挙げます。
- peerは対象版を許容する場合に維持し、許容しない場合は完全固定・`^`・`~` の記法を保って
  対象版へ更新する案を出します。複雑なpeerレンジは `^<対象版>` へ置き換える案です。
  `|| <対象版>` を追加すると、どの版で確認したのかが読み取れなくなるためです。
  ファミリーの記録済みGitHub repoへのGit参照は、すでにnpm公開済みならnpmの完全固定版へ
  置換する案を出します。peer互換性・Git/npm配布内容の同等性は未検証として
  `requiresReview: true` の警告を付けます。privateやnpm対象外のrepoは公開対象に入りません。
- 先行コミットがあればminorを1回上げます。理由が依存更新だけで、ソースが公開版から変わって
  いない（`sourceChanges: none`）場合はpatchを1回上げます。ただしpeerを更新する場合は、利用側に
  新しいpeerを求めるのでminorです。`--patch` を付けると、すべてpatchにします。
  package.jsonとnpm公開版の大きい方を基準に、使用済みの番号を避けます。すでに用意された未公開版は再bumpせず、初回公開も
  現在の番号を使います。RC等のプレリリースも準備済み版を再利用し、必要なら同じ系列の
  次番号へ進めて使用済み番号を避けます。暗黙に通常版へ昇格せず、配布先dist-tagの確認を
  必須とします。private等のバージョン付きrepoの変更は `update-only` として表示します。
- 各stepの `sourceChanges` は `none`（基準タグとHEADが一致）、`ahead`（npm公開版に対応する
  タグから先行）、`unknown`（未判定）です。タグ不足・npm版との不一致・先行数不明は警告として
  表示し、それだけを理由にminorを上げません。既存npm版への依存更新や準備済み版の公開計画は
  作成できます。未判定は「ソース変更なし」の確認ではありません。
- 収集漏れ・収集エラー・不正バージョン・未対応レンジ・循環等の停止条件は維持します。
  `steps` には保留中の仮の変更も含み、`publishTargets` はレビューが必要な案も含む公開予定です。
  `ready` は阻害事項がなく計画を生成できたこと、`applyReady` はさらに要レビュー警告がなく
  ローカル適用に進めることを表します。peer・Git参照・RC版は変更先を確定して計画を完了できても、
  レビュー前の自動適用を停止します。`ready: true` は互換性や全repoの公開要否の確定を
  意味しません。警告と `sourceChanges` を併せて確認してください。

計画には解析日時・JSON全体のSHA-256（JSON再シリアライズ後）・各repoのHEAD SHAを含みます。
現在のGitHub/npm状態や互換性を確認したものではなく、記録されたスナップショットに基づく
計画です。終了コードは `0` が生成成功、`1` が引数/入力エラー、`2` が未解決事項ありです。
実行は[作業手順](docs/release-executor.md#作業手順)に従います。

## 依存元へのbump

公開まで進める場合は[手順書](docs/release-executor.md)を参照してください。

上流パッケージを指定し、それに直接・間接に依存するパッケージの更新を、依存関係の順に
計画・適用できます。開発依存も対象なので、拡張ビルド用プラグインの変更を伝播できます。

```bash
# 既定は計画のみ。入力は既存のdata/dashboard.json
npm run bump:downstream -- vite-plugin-turbowarp-extension
npm run --silent bump:downstream -- @kubohiroya/vite-plugin-turbowarp-extension --json

# <親dir>/<repo名>に各repoの独立したcheckoutがある場合にローカル適用
npm run bump:downstream -- vite-plugin-turbowarp-extension \
  --data /path/to/dashboard.json --apply --repos-dir /path/to/checkouts
```

- 起点自身とその依存元を列挙し、上流を先に処理します。共有依存は1回だけ処理します。
  直接・間接の依存元を特定するには、入力JSONに依存元のrepoがすべて収録され、各repoの
  依存一覧が必要です。未収録repoは発見できません。
- 起点が公開済みならそのnpm版を利用し、準備済みの未公開版があれば再bumpせず使います。
  依存指定の更新と版上げの規則は`bump`と共通です。すでに更新済みなら再bumpせず、
  対象版を含む `^`・`~`・peer・複雑なレンジは維持します。
- 対象外の上流は公開済み版と収集結果を参照するだけです。その上流の未公開変更・
  準備済み版や、対象外への古い依存指定を根拠としたbumpは行いません。
- `--apply`は既定OFFです。`--repos-dir`と同時に指定すると、全対象checkoutのHEAD SHA・
  作業ツリー・manifestのname/version・変更対象の依存指定を事前確認します。
  SHA不一致、未コミット変更、未追跡ファイル、checkout不足、計画の阻害事項や要レビューの案があれば、
  全体を変更前に停止します。起点が変更不要でもcheckoutは必要です。
- 適用するのは`package.json`の依存指定とversionだけです。lockfile更新・再ビルド・検証・
  commit・push・タグ・Release・npm公開は別途行ってください。予定上流版がまだnpmに
  存在しない場合、下流のlockfile生成には上流の公開が必要になります。
- 後続ファイルの書き込みに失敗した場合、適用済みファイルを元の内容へ復元します。
  同時編集等で復元できないファイルがあればそのパスを報告します。成功後の取り消しは、
  表示された変更ファイルをdiffで確認したうえでGitから復元してください。

出力JSONは`direction: "downstream"`を持ちます。適用成功時は
`{ "mode": "apply", "plan": ..., "files": [...] }`を返します。
終了コードは`0`が成功、`1`が引数・入力・適用エラー、`2`が計画の未解決事項、または
`--apply`時のレビュー必要です。計画のみなら`ready: true`・`applyReady: false`でも`0`です。
スナップショットの警告と実際の互換性を確認してから適用してください。

## 範囲の下限の検証

ライブラリが範囲で宣言したファミリー依存が、範囲の下限の版でも動くかを確かめる共有のワークフローです
（方針は[ファミリー依存の範囲指定と版上げの方針](docs/dependency-range-policy.ja.md)の 3.5）。
各ライブラリの CI から呼び出します。

```yaml
jobs:
  lowest-dependencies:
    uses: kubohiroya/turbowarp-plus-packages/.github/workflows/lowest-dependencies.yml@main
    with:
      node-version: '26'        # 省略時は .nvmrc、なければ 24
      test-command: npm test    # 省略時は npm test / pnpm test
```

- `scripts/lowest-dependencies.mjs` が、`@kubohiroya/` への範囲指定を下限の版へ固定します。
  下限は `npm view <name>@<range> version` で得られる最も古い公開版です。通常の依存は package.json の
  指定を書き換え、peer は devDependency を peer の下限の版にします。
- lockfile を消して入れ直し、テストを実行します。npm と pnpm（`pnpm-lock.yaml` があるとき）に対応します。
- 範囲指定がなければ、何も入れずに成功します。範囲に該当する公開版がない指定は失敗にします。
- 手元では `node scripts/lowest-dependencies.mjs --dry-run` をライブラリの repo で実行すると、
  下限の一覧だけを表示します。

## 公開の仕組み

リリース後の更新は[ダッシュボードの手順](docs/release-executor.md#6-ダッシュボードを更新する)を参照してください。

[`.github/workflows/pages.yml`](.github/workflows/pages.yml) が `main` への push、
1 日 1 回のスケジュール、および手動実行でパイプライン全体を回し、`site/` を
GitHub Pages にデプロイします。生成物はコミットしません。`data/`、
`site/dashboard.html`、`site/apps.html`、`site/develop.html`、`site/extensions.html`、`site/demos-v1.json`（共通ヘッダの「エディターで試す」が読むデモ一覧）、`site/kamishibai-works.html`、`site/courses.html`、`site/thumbs/` は毎回作り直されます。

## ブランド素材

[`scripts/icons.ts`](scripts/icons.ts) がマーク・ファビコン・OG 画像の唯一の
生成元です。マークは「ハットブロック（Scratch 系エディタでスクリプトの先頭に
置くブロックの形）＋ ＋」で、そこで描き起こしています。TurboWarp のロゴや
Scratch キャットから字形・配色・図案を取っていません。

## ライセンス

GPL-3.0-only。[LICENSE](LICENSE) を参照してください。
