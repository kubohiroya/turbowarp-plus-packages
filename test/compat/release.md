# 6拡張と Extension Loader の公開版・配布候補を検証する

[Epic #442](https://github.com/kubohiroya/turbowarp-plus-packages/issues/442)・[共通試験 #447](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447) の対象は Table・Chat が各 0.0.6、Data Observer が 0.0.5、Chat UI・Clones が各 0.0.4、Events が 0.0.3、Extension Loader が 0.23.1。既存の作品で使う ID と opcode を維持する。

| 拡張 | 保存用 ID | カタログで直接要求する拡張 | 非サンドボックス実行 |
|---|---|---|---|
| Events | kubohiroyaevents | Named Values | 必須 |
| Clones | kubohiroyaactors | Events | 必須 |
| Table | kubohiroyatable | なし | 必須 |
| Data Observer | kubohiroyadataobserver | Structured Data | 必須 |
| Chat UI | kubohiroyachatui | なし | 必須 |
| Chat | kubohiroyachat | なし | 作品用ホストとの通信時に必要 |

## 公開カタログから検証する（`--published`）

Plus Editor で Loader 0.23.1 を固定し、`npm ci` と通常の `npm run build:pages` を済ませる。配布物は差し替えない。ビルドに使った Plus Editor の作業ツリーを `PLUS_EDITOR_DIR`、`build-info.json` と `editor.html` があるディレクトリを `EDITOR_SITE_DIR` に絶対パスで指定する。本リポジトリで次を実行する。各拡張の作業ツリーやローカルのアーカイブは不要。

```sh
npm ci
npx playwright install chromium --only-shell
export EDITOR_REVISION="$(git -C "$PLUS_EDITOR_DIR" rev-parse HEAD)"
node --import tsx test/compat/editor.mjs --published
```

- Plus Editor・GUI・VM・Packager のリビジョン、Loader の固定版とビルドに記録された npm の integrity を照合する。
- [公開カタログ](https://kubohiroya.github.io/turbowarp-plus-packages/extensions-v1.json) の6件から依存をたどり、Named Values 0.11.5、Structured Data 0.19.9、Named Functions 0.36.2、Named Data 0.10.1、YAML JSON 0.14.5、Document Data 0.10.6 を含む12件の配信 URL、版、SHA-256 を検証する。公開版が変わったら信頼できる配布元と変更内容を確認してから `release.mjs` の期待値を更新する。
- ヘッドレス Chromium でも公開カタログと jsDelivr から直接取得する。対象外の TurboWarp ギャラリーは空にする。6件の選択から6依存が自動追加され、保存した SB3 のコード・権限・ハッシュが一致することを確かめる。この一覧で共通作品を構成し、通常順と逆順について下記と同じ再読込・単一 HTML 試験を行う。

### 新規作品から全6拡張のブロックを置く（#429・#449・#453）

上の環境変数を設定して次を実行する。配布前の候補では `--published` を `--release` に替える。通常の実行試験とは別に行う。

```sh
node --import tsx test/compat/editor.mjs --published --palette
```

1. ヘッドレス Chromium の「新規」で始め、公開カタログから6拡張を追加する。標準の「変数を作る」で HP と MP を「このスプライトのみ」に作る。
2. 各カテゴリのパレットと VM が対象別に宣言した公開ブロックを照合する。パレットのスクロール位置を合わせ、ブラウザー内のポインターで1個ずつドラッグする。ドロップ後は ScratchBlocks で重ならない位置に整列する。ステージに切り替え、Clones のステージ専用ハットも置く。
3. Clones の個体変数読み取りで MP を選び、コピーを保存する。別タブで開いて保存し、再びメニューから HP を選んで保存する。各 SB3 の格納先別 opcode と変数 ID を確認する。動作試験用の作品データは注入しない。

2027年1月2日、[Plus Editor `5146c3f`](https://github.com/kubohiroya/turbowarp-plus-editor/commit/5146c3f12ae35e0894a3c34ae13c203f52d6d414) と上記12拡張で確認した。スプライト117個（Clones 25、Events 8、Table 21、Data Observer 15、Chat UI 27、Chat 21）とステージ1個、合計118個の配置・再読込と変数の選び直しに成功した。メニューなどの入力用ブロックは件数に含めない。

同じ構成で通常の `--published` も実施した。拡張許可直後の保存操作でメニューを取得できないことがあり、許可画面が閉じるのを待ってから操作するようにした。保存設定OFFの通常順、ONの逆順でSB3を各2回再読込し、単一HTMLをそれぞれコンパイラーON・OFFで実行した。HTTP(S)要求は0件。全ブロックを置いた作品の各機能の実行、OSの保存先ダイアログや実端末の入力はこの試験の対象外。

試験のみの変更で、製品の既定設定は変更しない。切り戻すときは試験と期待版を一緒に戻す。公開一覧の版が異なる場合に照合を省略しない。

### 直前のビルドで読み込む

Plus Editor の `49b5df1`（Loader 0.23.0）または `845d6f8`（Loader 0.22.0）を別の作業ツリーでビルドする。その出力先を指定すると、保存設定ごとに現行版が最後に保存した SB3 を、新しいブラウザー環境で旧版に読み込む。元のファイルには書き込まない。

```sh
ROLLBACK_SITE_DIR=/path/to/previous/build node --import tsx test/compat/editor.mjs --published
```

旧版のリビジョン、GUI、VM、Packager、Loader の版を照合する。旧版ではコンパイラーを有効にして、現行版と同じ作品の実行結果を検査する。Loader 0.23.0 で加わった `getById` の検査は 0.22.0 の場合だけ省略する。旧版での再保存は保証しない。

### 公開構成と同梱候補（2027年1月3日・日本時間）

[Plus Editor の CI 成果物](https://github.com/kubohiroya/turbowarp-plus-editor/actions/runs/53311927933) と公開サイトのリビジョンは `ff77528`。Loader は 0.23.1。公開カタログの生成時刻は 2027年1月2日 14時02分39秒（UTC）。

- Named Values 0.11.5、Named Functions 0.36.1、Structured Data 0.19.9、YAML JSON 0.14.4 を含む12件の URL・版・ハッシュと、SB3 の埋め込み内容が一致した。
- 保存設定オフの通常順とオンの逆順で、初回と2回の再読込、作品切替、オフライン HTML に合格した。`--palette` ではスプライト117個、ステージ1個の再読込と変数選択の変更を確認した。
- 同じカタログの12件で行った[同時負荷試験](host.md)には、未公開の4パッケージを組み込んだローカルの Plus Editor を使用した。この時点の Chat 配布 JS は 0.0.5 で、作品用の入室画面は開発中のホストから提供した。公開中の Plus Editor に対する試験と区別する。

### Named Functions 0.35.0・Structured Data 0.19.8・Table 0.0.6（2027年1月2日・日本時間）

公開カタログから依存をたどった12件の版・配信 URL・SHA-256 の一致を確かめた。公開一覧は 2027-01-02 11:29:51 UTC 生成で、SHA-256 は `813891c86a6b41e9413863b4d36ae972b70c19b2505a415e3eed8d4b226e6497`。

Plus Editor [`fcce0d5`](https://github.com/kubohiroya/turbowarp-plus-editor/commit/fcce0d5cb8a6c4491f0815efae6fa7162633ee37)（GUI `5b86478`、VM `87679cf`、Loader 0.23.1）をビルドし、画面から導入する2つの試験も行った。

- `--published`：保存設定OFFの通常順とONの逆順で、SB3の再読込と、オフラインの単一HTMLの実行に成功した。
- `--palette`：スプライト117個とステージ1個、合計118個の配置・再読込と、変数の選び直しに成功した。

### Named Functions 0.31.3・Structured Data 0.19.4・Table 0.0.4 での実行結果（2027年1月2日・日本時間）

Plus Editor `762371c`（Loader 0.23.1、Workspace Hub 0.3.8）のローカルビルドで成功した。公開サイトも同じリビジョン。公開一覧は 2027-01-02 01:03:23 UTC 生成の57件で、SHA-256 は `0c5d6eedab325fcecfd5326bfa0c1574fbac5af1c607f80ec55d54047fa28886`。

- 通常の `--published` は4回続けて成功した。`--palette` はスプライト117個とステージ1個の配置・再読込と変数の選び直しに成功した。
- 直前の Plus Editor `91b36d3`（Workspace Hub 0.3.7）では、「ファイル」を押してもメニューが開かず、保存で止まることがあった。共有を始めてから編集の権利を得るまでの約10ミリ秒の入力を捨てていたためで、[Workspace Hub 0.3.8](https://github.com/kubohiroya/turbowarp-plus-editor-workspace-hub/pull/43) で直した。
- 公開一覧が更新された直後は、配信元によって新旧の一覧が混ざる。その間に、版の照合の失敗が2回と、拡張の導入が30秒で終わらない失敗が1回あった。後者の原因は特定できていない。一覧が揃ってからは起きていない。
- 直前のビルドで読み込む試験（`ROLLBACK_SITE_DIR`）は行っていない。

### Named Functions 0.31.0 での実行結果（2027年1月2日・日本時間）

Plus Editor `5146c3f`（Loader 0.23.1）のローカルビルドで成功した。公開一覧は 2027-01-01 18:30:11 UTC 生成の57件で、SHA-256 は `1d8140440712065f536ce6dc2d52e6bd5e703f2e70dcebdd75939fd2eded627e`。

- 前回の期待値から、Named Values 0.9.0 → 0.11.1、Named Functions 0.29.1 → 0.31.0、Structured Data 0.19.0 → 0.19.1 の3件が変わった。12件とも、jsDelivr と npm の書庫のファイルが一覧の SHA-256 と一致した。
- 未使用拡張の保存 OFF・通常順と ON・逆順で、12件の導入、SB3 の別タブでの再読込各2回、オフラインの単一 HTML に成功した。2条件は別々のプロセスで動かした。
- 直前のビルドで読み込む試験（`ROLLBACK_SITE_DIR`）は行っていない。
- HTTPS のプロキシを通す環境では `NODE_USE_ENV_PROXY=1` を付ける。付けないと、Node からの一覧や配信 JS の取得に失敗する。

### Loader 0.23.0 での実行結果（2027年1月1日）

Plus Editor `845d6f8` の Loader を 0.23.0 に固定したローカルビルド `90ee2f8` で成功した。公開一覧は 2026-12-31 21:50:16 UTC 生成の56件で、SHA-256 は `c4e64e7fd319e2824fee23bdc86809e26428bd78303eb8e5ef39e786d2ec8d1d`。

- 未使用拡張の保存 OFF・通常順と ON・逆順で、12件の導入と SB3 の別タブでの再読込各2回に成功した。単一 HTML は両条件ともコンパイラー有効・無効で再生でき、HTTP(S) 要求は0件だった。
- 両条件の保存後の SB3 を別のブラウザー環境で Plus Editor `845d6f8`（Loader 0.22.0）に読み込んだ。上書きせずに実行し、現行版と同じ結果を確認した。
- 原本の HP は100、クローンは23。通常受信は1回で、キー指定では浦島太郎だけが「指定席」を1回受信した。作品切替後の旧参照は2件とも `NO_TARGET`。列の合計30、比較・書き込み各1回、会話履歴1件、Chat の未入室状態 `out` を確認した。
- この試験ではブロックを手動で配置していない。Chat の実際の入室・通信、録画合成と OS の保存ダイアログは対象外。

### 関連試験と制約

- Plus Editor の型検査、配布パッケージ9件、拡張ホスト56件、Workbench の保存7件が成功した。Loader 関連のブラウザー試験では67件に加え、Template 0.13.0 の npm と GitHub Release からの読み込み2件も成功した。未使用の拡張を保存する試験では設定を明示的に有効にし、クラシック表示の置換結果は編集したパレットを選び直して確認した。
- Plus Editor の結線、サイトのビルド成果物、12件の配信 JS を検索し、廃止した `public-variables/v1` ポートへの参照がないことを確認した。
- #449 では Named Values 0.8.0、Events と Clones 0.0.1 の3件を使い、旧作品を含むダウンロード7条件とファイル保存7条件で再読込とオフライン再生が成功した。OS の保存先選択はメモリー上のファイルハンドルで代替した。複製とスプライト取り込みでクローンの HP は31と32、原本は100のまま。
- #450 では、Named Values のブロックを配置せずに他拡張の欄からローカルシンボルを参照するスプライトを単独で書き出すと、Loader 0.23.0 で定義が失われた。別作品への二重取り込みでグローバル定義を共有してしまう。Loader の修正候補だけを組み込んだ別ビルドでは、二重取り込み後のローカル ID は別々になり、グローバル参照は共有された。[Loader #105](https://github.com/kubohiroya/turbowarp-extension-loader/pull/105) の修正は 0.23.1 に含まれる。旧版に戻す場合は元の SB3 を保管し、この条件でのスプライト単体の移植を避ける。失われた定義は元の SB3 から修正版で書き出し直す。
- #467 の実 VM ではキー配送時の対象外読み取りが起動ポートの外で0件、対象ハットの起動が1件。起動ポート内の所属確認は10・100・250個体に対して索引 OFF で11・101・251件、ON で各1件。今回の並行試験では時間を採用判断に使わず、所属索引は既定 OFF を維持した。
- #436・#437 の別試験では Guide 表示中に模擬 IME の変換確定で送信されず、次の Enter で1回だけ受信した。作品用ホスト未設定では接続試行0回。試験用の入室確認とローカル中継では再接続、重複排除、共同編集用チャットとの履歴分離を確認し、ステージ画像と SB3 に招待コードが混入しなかった。製品の接続先、同意画面、録画合成、実機入力は未検証。

## 公開前の配布候補での検証範囲（`--release`）

公開一覧の取得時刻は 2026-12-31 20:32:52 UTC。50件にローカルの6件を加えた。Plus Editor の「機能拡張の追加」で新設6件だけを選択し、自動で追加される Named Values 0.7.1、Structured Data 0.19.0、Named Data 0.10.1、Named Functions 0.29.1、YAML JSON 0.14.1、Document Data 0.10.4 を含む12件を確認した。

- 6拡張の ZIP と npm アーカイブの配布コードと記述子を照合した。公開済みの依存は一覧の SHA-256 と照合した。必須依存の欠落、コードの不一致、失効済みのハッシュがあれば実行前に止める。
- [保存試験](editor.md) と同じく、選択後の SB3 の権限・コード・ハッシュを照合し、同じ拡張一覧で共通作品を構成する。未使用拡張の保存が OFF の通常順と ON の逆順で、別タブでの再読込を2回行った。単一 HTML はコンパイラー有効・無効とも HTTP(S) 要求0件で再生できた。
- 原本の HP は100、クローンは23。通常配送とキー指定の受信が各1回、列の合計30、比較と書き込みが各1回、会話履歴1件、Chat は未入室。Data Observer が利用する Loader v1 の `getById` で同じ VM の Structured Data の `observe` を取得できることも確認した。
- Chat の通信は別試験。単体版の登録前にホストが `provideProjectChat` で作品用の中継と参加確認を提供する。ローカル中継と2つのブラウザー環境で取消・承認・相互送信・再接続・退出を確認した。試験用ステージの WebM に招待画面が映らないことを確認した。製品の入室画面、録画時の合成、画面共有、実機の日本語入力、Guide・共同編集との併用は未検証。

## 配布候補での再現手順

1. [共通試験の配置](README.md) で Playwright の Chromium を用意する。このリポジトリでは `npm ci` を実行する。Node.js 26、tar、unzip、zip を使用した。以下は本リポジトリを起点に、専用の作業ディレクトリで行う。各候補のフォルダーには対象版のアーカイブ1組だけを置く。

```sh
export EPIC_442_DIR="$(dirname "$PWD")"
for slug in events clones table data-observer chat-ui chat
do
  (
    set -e
    cd "$EPIC_442_DIR/turbowarp-$slug"
    out="$EPIC_442_DIR/artifacts/$slug"
    mkdir -p "$out"
    pnpm install --frozen-lockfile
    pnpm check
    npm pack --ignore-scripts --pack-destination "$out"
    node scripts/prepare-release.ts "$out/turbowarp-extension.zip"
  ) || exit 1
done
```

2. [公開カタログ](https://kubohiroya.github.io/turbowarp-plus-packages/extensions-v1.json) を `$EPIC_442_DIR/catalog.json` に保存する。上の公開済み6依存の `url` を確認し、対応する JavaScript を `$EPIC_442_DIR/deps/<拡張ID>.js` に保存する。一覧が更新されたときは依存とバージョンも再確認する。この試験は信頼できるコードに非サンドボックス実行を許可するため、取得元を確認してから実行する。

3. [保存試験のビルド方法](editor.md) に沿って Plus Editor の別作業ツリーを用意する。今回の固定先は Plus Editor `845d6f8`、GUI `5b86478`、VM `87679cf`、Packager `d690225`。Loader の `npm run check` 後に `npm pack --ignore-scripts` で作った候補の `package/dist` で、検証用 Plus Editor の `node_modules/@kubohiroya/turbowarp-extension-loader/dist` 一式を置き換えて `npm run build:pages` を実行した。検証用の `build-info.json` は固定元の 0.22.0 を示す。このビルドは配布しない。

4. `PLUS_EDITOR_DIR` と `EDITOR_SITE_DIR` に検証用作業ツリーとビルド先の絶対パスをそれぞれ指定する。

```sh
export EDITOR_REVISION=845d6f806f987b0d049b7b863d07a9a97d18fe20
node --import tsx test/compat/editor.mjs --release
```

試験用カタログは本番の生成処理に、ローカルの npm アーカイブから得た応答を渡して作る。配布サーバーや公開カタログは更新しない。

## 公開前後の確認と切り戻し

1. 7件のリリース設定、版、公開権限を確認する。新設6件は [初回公開時の記録](../../docs/editor-migration-plan.ja.md) を参照し、初回 npm 公開と各リポジトリの Trusted Publisher 設定を確認する。タグだけで初回公開が完了すると想定しない。
2. Loader の公開後に Plus Editor の依存を固定し、通常のビルドで版とリビジョンを照合する。新設6件では Events を Clones より先に公開する。Chat はホストの設定が必要な拡張として案内する。
3. npm、GitHub Release、配信先の実ファイルと SHA-256 を照合し、公開一覧から依存が揃うことを確認する。正式な固定版で SB3 と HTML の再検証を行い、実ホストでの通信と録画の結果を区別して記録する。
4. 問題時には対象の掲載を止め、接続と購読を解除し、利用側の固定版と結線を戻す。元の SB3 と対応版を保持し、新ブロックを使う作品を旧版で上書きしない。
