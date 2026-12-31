# Plus Editor での保存と個別配送

[共通試験 #447](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447) のうち、[定義の保持 #449](https://github.com/kubohiroya/turbowarp-plus-packages/issues/449)、[個体変数 #453](https://github.com/kubohiroya/turbowarp-plus-packages/issues/453)、[個別配送 #462](https://github.com/kubohiroya/turbowarp-plus-packages/issues/462)、[キー指定 #467](https://github.com/kubohiroya/turbowarp-plus-packages/issues/467) を扱う。2027年1月1日のローカル検証。

公開カタログの12件と Loader 0.23.0 を使う手順、直前の版への切り戻し、スプライト単体の書き出しに関する制約は [公開版の統合試験](release.md) を参照してください。以下は公開前の試験記録です。

## 6拡張をローカルカタログから追加する試験

2027年1月1日、Plus Editor `845d6f8` の別作業ツリーで、[Loader #103](https://github.com/kubohiroya/turbowarp-extension-loader/pull/103) のマージ後の `c3b8939` を使った。GUI・VM・Packager・Workbench は下記の従来試験と同じ。3拡張の保存試験は Events `5b8b19f`、Clones `4dd5aee`、Named Values 0.7.1 でダウンロード7条件、ファイル保存7条件とも成功した。

6拡張の試験では、上の3件に Structured Data 0.19.0、Table `3f33db7`、Data Observer `5fa5633`、Chat UI `39525a5`、Chat `7fe51ef` を加えた。全8件を同じ作品に含める。Named Values と Structured Data のバンドルは確認時の公開カタログの SHA-256 と一致した。新設6件は未掲載のため手元の候補版を使った。

1. [共通試験](README.md) と同じ配置で8件の配布物を用意する。Structured Data は Data Observer のインストール済み依存から読む。Plus Editor の別作業ツリーで `npm ci` を実行し、Loader の別作業ツリーで `npm run build` した `dist` 一式を `node_modules/@kubohiroya/turbowarp-extension-loader/dist` と入れ替えてから `npm run build:pages` を実行する。`build-info.json` の Loader 表示は固定元の 0.22.0 のままであり、このビルドは配布しない。
2. 下記の再現方法と同様にディレクトリを指定し、次を実行する。既存の3拡張試験は最初の2つの node コマンドで、カタログ試験は最後の行で実行できる。

```sh
export EDITOR_REVISION=845d6f806f987b0d049b7b863d07a9a97d18fe20
node test/compat/editor.mjs
node test/compat/editor.mjs --files
node test/compat/editor.mjs --catalog
```

Playwright でカタログと配布 URL への応答だけをローカルの一覧とコードで代替する。依存指定は Data Observer から Structured Data への参照に絞った。Plus Editor の「作品の設定」から「機能拡張の追加」を開き、8件を「作品の中から」で追加する。保存した SB3 の全コードとハッシュ、実行権限を照合する。保存された拡張一覧と同一のコードを共通試験のブロック入り作品に組み込み、以後は配布 URL の代替を解除した状態で操作する。試験側から VM に拡張の実装を注入しない。

- 未使用の拡張を含める設定が OFF の通常順と ON の逆順を検査する。ダウンロードと別タブでの再読込を2回繰り返し、最後の SB3 を単一 HTML に変換する。HTML はコンパイラー OFF・ON とも HTTP(S) 要求0件で再生できた。
- 修正前の Table `c1b17bd` と Data Observer `23825d0` は同じ8件を読み込んでも合計、比較回数、書き込み回数が空文字だった。修正後は専用リストの price 列の合計が30、比較1回、Structured Data で A に `[1]` を設定した書き込みが1回。会話履歴1件、Chat の未入室状態 `out`、HP 23、通常受信1回、浦島太郎宛ての個別受信1回も照合する。
- Data Observer は VM の `_loadedExtensions` でサービス名を調べ、Loader の v1 ポートが所有するインスタンスの `observe` を使う。VM の更新時は登録方式も再確認する。接続できないときは `UNAVAILABLE` になる。

公開カタログの全依存の解決、実際の中継への入室・通信、録画の分離は検証範囲外。切り戻しは元の SB3 を保持し、検証用ビルドを使用せず、固定版と従来のホスト接続に戻す。

## 3拡張の従来の版と結果

Plus Editor [907f5ef のCI成果物](https://github.com/kubohiroya/turbowarp-plus-editor/actions/runs/52948215502) と、同じ固定先で Extension Loader を差し替えた検証用ビルドを使用した。GUI は `5b86478`、VM は `87679cf`、Packager は `d690225`、Workbench は 0.111.1。いずれも下記の独立した3本をSB3に同梱した。拡張の製品カタログへの登録やリリースを前提にしない。

| 拡張 | 版 | 検証時のバンドル SHA-256 |
|---|---|---|
| Named Values | 0.7.1 | `9b1726d76cced090d5aa061069173eee24b3a4cb0e884abb2497edcdb25e633b` |
| Events | `9505d16` | `c1213de85342af0a429f1a15093f593315df9eae2cc2f2353688649d99298a92` |
| Clones | `4dd5aee` | `7fea1d64ad36547cbc652b715ee10bd82291e5f6c2523b3399f5474ab8adb264` |

| Plus Editor の構成 | 保存結果 |
|---|---|
| CI成果物、Loader 0.21.0、作品情報なし | 初回は通常・個別とも1回。コピーのSB3に3拡張が残ってもステージの定義が消え、別VMでは両方とも0回。HPは23 |
| 同成果物、未使用の拡張を含める設定を明示したOFF・ON | コピーを2回ダウンロードして別VMで再読込。どちらも通常・個別各1回。オフラインHTMLも成功 |
| Loader `1c86c05` の検証用ビルド | 下記7ケースでダウンロードとファイル保存の両経路を検証。いずれも定義を維持 |

Loader は設定がない場合に、現在の作品のマニフェストにありロード済みの拡張について、VM全体と原本ごとの保存領域を補う。未登録の拡張や実行中のクローンの値は加えない。設定のON・OFFや許可の手順は変えない。

## 再現方法

1. [共通試験](README.md) と同じ環境で、上記の3拡張の `dist`、Playwright の Chromium、Plus Editor の依存を用意する。信頼できるローカルビルドだけを使う。試験は拡張のマニフェストとバンドルのハッシュを照合し、許可画面でそのコードの非サンドボックス実行を選ぶ。
2. 上記CI成果物を展開するか、同じリビジョンの作業ツリーで Plus Editor の `npm run build:pages` を実行する。検証用ビルドでは別作業ツリーで Loader `1c86c05` を `npm run build` し、Plus Editor のビルド前に `node_modules/@kubohiroya/turbowarp-extension-loader/dist/scratch-vm/` の `project-loader.js` と `project-extensions.js` のみを同じ名前のビルド結果で置き換えた。検証用の `build-info.json` にも固定元の 0.21.0 が表示される。CI成果物と分け、配布には使用しない。
3. `EDITOR_SITE_DIR` は `build-info.json` と `editor.html` があるディレクトリを指定する。別作業ツリーの場合は `EPIC_442_DIR` と `PLUS_EDITOR_DIR` も設定する。

```sh
export EDITOR_REVISION=907f5efe682f622bbb57cd09497ff082a21b4e3e
EDITOR_SITE_DIR=/path/to/ci-site node test/compat/editor.mjs --explicit
export EDITOR_SITE_DIR=/path/to/local-site
node test/compat/editor.mjs
node test/compat/editor.mjs --files
```

未修正のCI成果物で設定なしの消失を再現するには `--explicit` を外す。新規作品の設定だけを調べるには `--fresh` を使う。

## 確認範囲

- 日本語の画面をヘッドレスChromiumで開く。作品情報なし、設定項目なし、明示OFF、明示ON、新規作成時の5条件で Named Values のブロックを置かずに試す。新規は「メモリ上の SB3」を作成し、実際の作品情報から既定OFFを確認して共通作品に移す。設定項目なしと明示ONではマニフェストの記載順を逆にする。加えて作品情報なしで定数ブロックを使う作品と、キー指定を使わない従来作品も試す。
- 通常は「プロジェクトのコピーを保存…」でダウンロードする。`--files` はOSの保存先選択をメモリー上のファイルハンドルで代替する。初回の名前指定、別名のコピー、元のファイルへの上書きの3出力を検査し、上書き結果を次の入力に使う。いずれも初期値のまま保存し、別タブのVMへ2回読み込む。各回で拡張の許可画面を確認する。
- シンボル `go` の用途・範囲、文字列定数 `005` と未知項目、拡張の重複とハッシュ、HPの変数IDと原本の100を照合する。定数ブロックのある作品では実行結果も文字列 `005`。クローンのHPは23。通常配送はステージで `jump` を1回、キー指定は浦島太郎だけが「指定席」を1回受信する。
- ダウンロード経路のキー指定作品では2回目の再読込後にVM上で Events の接続を外し、保持した送信口とキー経由の両方で `UNAVAILABLE` を確認する。接続を戻し、同じVMで拡張を含まない別作品に切り替えると、旧送信口はどちらも `NO_TARGET`。通常受信の増加とScratch標準のメッセージ起動は0件。
- ファイル保存経路では再読込後にVMの複製とスプライト取り込みを実行。取り込み用のsprite.jsonは同名のHPに別IDを設定する。複製・取り込み後の個体はそれぞれ31と32で、原本は100。旧IDと別の所有者による読み取りは `INVALID_VARIABLE`。
- 2回目のSB3を Plus Packager の画面で単一HTMLに変換し、ネットワークを切って開く。HTTP(S)要求は0件。コンパイラーはVMのAPIで切り替え、緑の旗のスレッドで実際の状態を照合する。Plus Editor は初回・再読込1回目・2回目の順にOFF・ON・OFF、HTMLはOFFとONを別々に起動する。

この3拡張の試験では OS の実ダイアログ、新規作成から全ブロックを手で配置する操作、カタログ経由の導入は扱わない。

## 所属索引と切り戻し

Clones のキー登録と、Loader がスクリプト起動先の所属を確認する索引は別々に扱う。[実VMでの計測](README.md) では250体で所属確認の配列読み取りが251回から1回に減った。一方、コンパイラーONで送信受理のp95は15.834 µsから58.541 µsに増えた。製品の `indexedTargetMembership` は既定OFFを維持する。

有効化を再検討する条件は、ホストが生成・削除・作品切替を確実に通知でき、古い参照の失効と誤配送0件を保ち、実際の生成・削除頻度で初回・再構築を含む計測を繰り返して中央値・p95が悪化しないこと。切り戻しは同オプションを省略またはfalseにしてホストを再起動する。

保存に問題があれば配布を止め、元のSB3を保管して修正前のビルドを別に展開し、明示OFF・ONの両方で再確認する。設定がない作品は旧版で上書きしない。すでに定義を失ったSB3は元の作品やバックアップから復元する。
