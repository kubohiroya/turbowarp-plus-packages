# 6拡張と Extension Loader の公開版・配布候補を検証する

[Epic #442](https://github.com/kubohiroya/turbowarp-plus-packages/issues/442)・[共通試験 #447](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447) の対象は6拡張が各 0.0.1、Extension Loader が 0.23.0。既存の作品で使う ID と opcode を維持する。

| 拡張 | 保存用 ID | カタログで直接要求する拡張 | 非サンドボックス実行 |
|---|---|---|---|
| Events | kubohiroyaevents | Named Values | 必須 |
| Clones | kubohiroyaactors | Events | 必須 |
| Table | kubohiroyatable | なし | 必須 |
| Data Observer | kubohiroyadataobserver | Structured Data | 必須 |
| Chat UI | kubohiroyachatui | なし | 必須 |
| Chat | kubohiroyachat | なし | 作品用ホストとの通信時に必要 |

## 公開カタログから検証する（`--published`）

Plus Editor で Loader 0.23.0 を固定し、`npm ci` と通常の `npm run build:pages` を済ませる。配布物は差し替えない。ビルドに使った Plus Editor の作業ツリーを `PLUS_EDITOR_DIR`、`build-info.json` と `editor.html` があるディレクトリを `EDITOR_SITE_DIR` に絶対パスで指定する。本リポジトリで次を実行する。各拡張の作業ツリーやローカルのアーカイブは不要。

```sh
npm ci
npx playwright install chromium --only-shell
export EDITOR_REVISION="$(git -C "$PLUS_EDITOR_DIR" rev-parse HEAD)"
node --import tsx test/compat/editor.mjs --published
```

- Plus Editor・GUI・VM・Packager のリビジョン、Loader の固定版とビルドに記録された npm の integrity を照合する。
- [公開カタログ](https://kubohiroya.github.io/turbowarp-plus-packages/extensions-v1.json) の6件から依存をたどり、Named Values 0.8.0、Structured Data 0.19.0、Named Functions 0.29.1、Named Data 0.10.1、YAML JSON 0.14.1、Document Data 0.10.4 を含む12件の配信 URL、版、SHA-256 を検証する。公開版が変わったら信頼できる配布元と変更内容を確認してから `release.mjs` の期待値を更新する。
- ヘッドレス Chromium でも公開カタログと jsDelivr から直接取得する。対象外の TurboWarp ギャラリーは空にする。6件の選択から6依存が自動追加され、保存した SB3 のコード・権限・ハッシュが一致することを確かめる。この一覧で共通作品を構成し、通常順と逆順について下記と同じ再読込・単一 HTML 試験を行う。

### 2027年1月1日の実行結果

Plus Editor `845d6f8` の Loader を 0.23.0 に固定したローカルビルド `90ee2f8` で成功した。公開一覧は 2026-12-31 21:50:16 UTC 生成の56件で、SHA-256 は `c4e64e7fd319e2824fee23bdc86809e26428bd78303eb8e5ef39e786d2ec8d1d`。

- 未使用拡張の保存 OFF・通常順と ON・逆順で、12件の導入と SB3 の別タブでの再読込各2回に成功した。単一 HTML は両条件ともコンパイラー有効・無効で再生でき、HTTP(S) 要求は0件だった。
- 原本の HP は100、クローンは23。通常受信は1回で、キー指定では浦島太郎だけが「指定席」を1回受信した。作品切替後の旧参照は2件とも `NO_TARGET`。列の合計30、比較・書き込み各1回、会話履歴1件、Chat の未入室状態 `out` を確認した。
- この試験ではブロックを手動で配置していない。Chat の実際の入室・通信、録画合成と OS の保存ダイアログは対象外。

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
