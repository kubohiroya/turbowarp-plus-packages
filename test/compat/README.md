# 6拡張を使った作品の保存・再生試験

[共通試験 #447](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447) のうち、[Epic #442](https://github.com/kubohiroya/turbowarp-plus-packages/issues/442) の新設6拡張を横断する最小例。依存先を含めて手元でビルドしたものを使うため、ファミリー単独の通常テストには含めていない。

## 再現手順

1. 同じ親ディレクトリに本リポジトリと下表の作業ツリーを配置する。Named Values は `named-values-public`、ほかはリポジトリ名で配置する。各拡張で `pnpm install --frozen-lockfile` と `pnpm build` を実行する。Named Values で Playwright の Chromium を用意する。
2. 別途 TurboWarp Plus Editor の依存をインストールし、同リポジトリの `site/source.json` が指定する GUI、VM と Packager のソースを用意する。GUI は固定した依存をインストールする。GUI、Packager、配布用ランタイム出力先をそれぞれ環境変数 `E2E_GUI_ROOT`、`TW_PLUS_PACKAGER_ROOT`、`TW_PLUS_SCAFFOLDING_ROOT` に絶対パスで設定し、Plus Editor で `node scripts/site/build-plus-scaffolding.cts` を実行する。
3. 環境変数を保持したまま、本リポジトリで次を実行する。

```sh
PLUS_EDITOR_DIR=/path/to/turbowarp-plus-editor node test/compat/run.mjs
```

作業ツリーの親を別に置く場合は `EPIC_442_DIR` で指定できる。試験はローカルのテスト用ページとヘッドレスChromiumを使用する。中継への接続や録画は行わない。SB3 と HTML はメモリー上で生成し、既存の作品を変更しない。

## 個体変数の検証（#429・#453）

Clones の `readVariable`、`hasVariable`、`listVariables` を使い、すべての条件でクローンの HP が23、存在判定が真、変数名の一覧が `["HP"]` になることを確認する。保存側の6条件では原本の HP が100のまま、変数IDを持つメニューが復元され、変数の公開指定が生成されないことも検査する。Named Values はイベントのシンボル用で、変数の読み取りには使わない。[改称後の Clones](https://github.com/kubohiroya/turbowarp-clones/issues/5) を `turbowarp-clones` に配置する。保存済みの拡張 ID `kubohiroyaactors` と opcode は維持する。ほかのパッケージは個体変数対応を含む版を使う。

## 2026年12月31日の旧構成での検証

| 参照先 | ローカル検証版 | 確認した結果 |
|---|---|---|
| F3 turbowarp-events #446 | `fdf3b25` | ステージの受信は1回、データは `jump` |
| S1 turbowarp-actors #429 | `60dc4b8` | クローンのHPは23。原本は100を保持 |
| S2 turbowarp-table #430 | `8e826e6` | JSON文字列2行のprice合計は30 |
| S3 turbowarp-data-observer #431 | `284004e` | 明示的な比較を1回記録 |
| S4 turbowarp-chat-ui #436 | `f462f87` | 会話の履歴は1行 |
| A4 turbowarp-chat #437 | `659440c` | 初期状態は未入室の `out` |
| turbowarp-named-values #449 | `eb5d578` | 自身のブロックが0個でもイベント定義を維持 |

- 保存前と SB3 再読込2回、2回目の SB3 から生成した単一 HTML の計4条件をコンパイラー無効・有効でそれぞれ実行した。8条件とも上表の作品の実行結果が一致した。原本とクローンの比較、ターゲットID変更と変数・リストのメニュー値は再生用HTMLを除く6条件で確認した。
- 保存側は Plus Editor Test Runtime 0.3.6。VM の `saveProjectSb3` の出力に Extension Loader 0.19.21 の `projectExtensions` で使用中の保存データを戻す。VM 単体では、ブロックを置かない Named Values の保存領域が落ちる。拡張を登録した同じVMで再読込し、状態の破棄も検査する。
- HTML は Packager 3.14.0 の Node API に Plus の配布用ランタイムと試験用の登録処理を渡して作成した。Plus Editor の `main`（`ef3b86c`）の固定先は GUI `5b86478`、VM `87679cf`、Packager `d690225`。配布物のビルド情報とVMソース・ファイルのハッシュを照合する。実行ポートは Loader の `installHostServices` で接続する。
- 標準の Packager のランタイムで同じ登録を試したときは、イベント受信用スレッドを起動できず、受信値が初期値のままだった。この試験は実行ポートのない環境を未対応として停止する。

## 残る確認と切り戻し

製品のカタログ・保存画面・書き出し画面を通す検証、別バンドルの読み込み順、複製や取り込み、実際の中継・確認画面と録画の分離は別途確認する。試験用の結線で製品対応を判定しない。不一致があれば該当経路の公開を止め、元のSB3を保持したまま依存版と結線を直前の互換版に戻して再実行する。
