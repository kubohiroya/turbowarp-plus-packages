# 6拡張を使った作品の保存・再生試験

[共通試験 #447](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447) のうち、[Epic #442](https://github.com/kubohiroya/turbowarp-plus-packages/issues/442) の新設6拡張を横断する最小例。依存先を含めて手元でビルドしたものを使うため、ファミリー単独の通常テストには含めていない。

変数を捕捉した関数と、Named Values・Named Functions の公開版の組み合わせは [closures.md](closures.md) に記録する。

複製・状態の復元・依存の不足・停止をまたぐ、公開版どうしの横断試験は [cross.md](cross.md) に記録する。

同梱ブロックの配布 HTML と、計測・通信・録画を同時に行う試験は [host.md](host.md) を参照する。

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

### 変数の一覧からの選択と編集

公開中の Plus Editor の画面を操作し、公開カタログから追加した Clones 0.0.4 で確かめる。ビルドは要らない。`PLUS_EDITOR_DIR` は `npm ci` を済ませた Plus Editor の作業ツリーで、SB3 の検査に使う JSZip だけを読む。

```sh
PLUS_EDITOR_DIR=/path/to/turbowarp-plus-editor node --import tsx test/compat/variables.mjs
```

新規作品でスプライト変数 HP・MP を作り、「の変数」ブロックを置いて一覧から MP を選ぶ。続けてスプライトの改名、複製、書き出したファイルの取り込み、SB3 の保存と別タブでの再読込、変数の使用数と削除の確認、スプライトの削除を行う。各段階でブロックの表示と、スプライトごとに違う値を持たせたクローンから読んだ値を照合する。クローンの作成と参照の受け渡しだけは VM を直接使う。

- 取り込んだスプライトは書き出し元と変数 ID が同じなので、1つの選択肢「勇者, 勇者3 / MP」になる。値は対象のクローンの原本で決まる。
- ブロックが使う変数は、別のスプライトからの参照も「読み取り」に数えられ、削除できない。どのブロックも使わなくなれば削除できる（[#490](https://github.com/kubohiroya/turbowarp-plus-packages/issues/490)）。
- 変数を持つスプライトを削除すると、ほかのスプライトのブロックには「（削除された変数）」と表示される。
- 2027年1月2日（日本時間）、公開カタログ（2027-01-01 22:34:17 UTC 生成）の Named Values 0.11.2、Events 0.0.2、Clones 0.0.3 と、公開中の Plus Editor `eec8fa7` で全手順に成功した。Project Model 0.4.4 以前を使う Plus Editor では、使用数が 0 になり失敗する。Clones 0.0.1 は、スプライトの改名が表示に反映されず失敗する。
- 公開前の Plus Editor のビルドは `SITE=http://127.0.0.1:8000/turbowarp-plus-editor/` のように URL を指定して確かめる。
- カタログに載る前のビルドは `CLONES_BUNDLE=/path/to/turbowarp-clones.js` で差し替える。Playwright 以外の Chromium は `CHROMIUM_PATH`、HTTPS のプロキシを通す環境では `NODE_USE_ENV_PROXY=1` を指定する。

## キー指定配送（[#467](https://github.com/kubohiroya/turbowarp-plus-packages/issues/467)・[#462](https://github.com/kubohiroya/turbowarp-plus-packages/issues/462)）

上の手順に加え、同じ親ディレクトリの `turbowarp-extension-loader` で `npm ci --ignore-scripts` と `npm run build` を実行する。別の場所でビルドした場合は、下の `LOADER_DIR` にその絶対パスを渡す。Events は #462 の修正を含む版を使う。テスト用のVM、配布用ランタイム、拡張は手元のビルドを使い、製品の設定は変更しない。

```sh
export EPIC_442_DIR="${EPIC_442_DIR:-$(dirname "$PWD")}"
export PLUS_EDITOR_DIR="${PLUS_EDITOR_DIR:-$EPIC_442_DIR/turbowarp-plus-editor}"
export LOADER_DIR="${LOADER_DIR:-$EPIC_442_DIR/turbowarp-extension-loader/dist/scratch-vm}"
node test/compat/run.mjs
node test/compat/run.mjs --keys
node test/compat/key-vm.mjs
node test/compat/key-vm.mjs --phases
node test/compat/load.mjs
```

### #467 初回と個体の削除後を含む再測定（2027年1月2日）

Plus Editor `5146c3f` の固定 VM `87679cf`、Loader 0.23.1、Clones と Events 各 0.0.1、Named Values 0.11.1 の npm 配布物を使用した。Apple M1 Max、Darwin 27.3.0 arm64、Node.js v26.7.0。

通常の `key-vm.mjs` で Named Values 0.11.0 はクローン10体のときに起動ポート外で原本・宛先以外を18回読み、検査に失敗した。0.11.1 では全12条件でポート外15回、うち無関係な読み取り0回。起動ポート内は索引OFFで11・101・251回、ONで各1回。専用ハット起動1件、スクリプト一覧再取得0件を維持した。

`--phases` は毎回新しい VM に原本と N 体のクローンを作り、末尾のキーへ初めて送る場合、同じ宛先にもう一度送る場合、先頭のクローンを削除して別の個体を末尾に作り、位置が変わった元の宛先へ送る場合を測る。各回で受理から実行後の全個体の受信内容まで照合する。時間は送信開始から受理までで、VM 構築、個体生成・削除、VM ステップ、受信内容の照合を除く。2回目は長い予熱後の定常値とは異なる。

索引のON/OFFの実行順を交互に入れ替え、条件ごとに10回を除いて50回を集計した。各セルは中央値 / p95（µs）。JIT、GC、並行作業による変動がある。計測時間には合格閾値を設けない。

| コンパイラー | 所属索引 | N | 初回 | 2回目 | 位置変更後 |
|---|---|---:|---:|---:|---:|
| OFF | OFF | 10 | 62.250 / 136.000 | 47.583 / 134.375 | 41.584 / 113.166 |
| OFF | ON | 10 | 57.437 / 146.708 | 53.208 / 171.125 | 46.104 / 141.833 |
| OFF | OFF | 100 | 88.833 / 401.959 | 42.022 / 196.917 | 53.042 / 142.625 |
| OFF | ON | 100 | 101.125 / 455.708 | 47.584 / 213.625 | 55.000 / 153.375 |
| OFF | OFF | 250 | 138.271 / 312.709 | 46.480 / 172.292 | 68.958 / 188.292 |
| OFF | ON | 250 | 153.959 / 322.041 | 55.251 / 110.833 | 86.396 / 296.542 |
| ON | OFF | 10 | 237.291 / 627.208 | 58.709 / 216.625 | 42.104 / 95.083 |
| ON | ON | 10 | 245.104 / 638.792 | 57.438 / 121.458 | 48.708 / 110.250 |
| ON | OFF | 100 | 283.979 / 684.125 | 55.105 / 186.416 | 61.563 / 241.750 |
| ON | ON | 100 | 280.125 / 608.334 | 64.958 / 120.000 | 74.812 / 170.375 |
| ON | OFF | 250 | 359.146 / 930.667 | 74.855 / 207.500 | 93.313 / 230.125 |
| ON | ON | 250 | 375.938 / 1304.375 | 91.626 / 158.417 | 95.833 / 222.125 |

宛先以外の受信と二重配送は0件。250体・コンパイラーONの初回では、索引ONで中央値と p95 がどちらも高くなった。読み取り回数は減っても時間が一貫して短くなるとは確認できず、所属索引の既定はOFFのままとする。

### 共通作品

| 試験 | 条件 | 結果 |
|---|---|---|
| 既存作品 | コンパイラー両設定 × 4段階 | 8件成功。HPのみの作品で既存の実行結果を維持 |
| `--keys` | 日英 × コンパイラー両設定 × 所属索引ON/OFF × 4段階 | 32件成功。浦島太郎の専用ハットだけが「指定席」を1回受信 |

4段階は初回、同じVMへのSB3再読込2回、再読込に使ったSB3から生成したPlus単一HTML。新作品では同じスプライトの亀・浦島太郎・乙姫がそれぞれキーを登録する。受信時に浦島太郎の `actorName` を「太郎」に変更しても、元のキーと旧名前検索が同じ個体を指す。解除後は未登録になる。通常送信の `jump` はステージだけに1回届く。起動したハットの種類、起動先、コンパイル状態を検査する。

再読込時は以前の3参照が `STALE_REF` になり、同じキーを再登録できる。保存時には旧拡張ID、opcode、変数IDを照合する。新作品の個体変数は `HP` と `actorName`。同一の個体についてキーなし・再登録中・解除後のすべてで HP 23、存在判定は真、一覧は `["HP","actorName"]` となり、原本は HP 100 を維持する。

以前の試験用作品16条件では保存側の Test Runtime 0.3.6 に実行ポートがあり、Loader の索引指定が反映されなかった。新作品では保存側も固定VMを使ってテスト用ランタイムを再構築し、保存側とHTMLの双方で初回接続時に Loader が設定を読み取ることを必須にした。製品画面での操作は [#447](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447) で確認する。

### 実VMと負荷試験

`key-vm.mjs` はコンパイラー両設定と索引ON/OFFの4条件で、異なるスプライトの同一キー、ハットのイベント欄変更、提供者の取り外し・復旧、満杯待ち中の削除とキー再利用、停止と再実行を確認する。Events `2b8b417` では取り外し前のポートから個別送信できた。修正版では `UNAVAILABLE` になり、通常送信は3体すべてに届いた。満杯待ちの旧送信は `STALE_REF` となり、代わりの個体には届かなかった。

同じスクリプトで原本1体、ステージなし、クローン10・100・250体の末尾に送信した。12条件すべてで専用ハットの起動は1件、スクリプト一覧の再取得は0件。起動ポート外の対象配列の添字読み取りは各17回で、原本・宛先以外は0回。起動ポート内は索引OFFで11・101・251回、ONで各1回だった。通常送信は毎回原本と全クローンに届いた。

各欄は `sendToKey` 呼び出しから受理までの中央値 / p95（µs）。10回の予熱後に50回計時し、読み取り回数は別に計数した。ブロックの実行と次の送信までのキュー解消は計時外。時間は環境や実行順の影響を受けるため合否に使わない。

| コンパイラー | 索引 | 10体 | 100体 | 250体 |
|---|---|---:|---:|---:|
| OFF | OFF | 15.875 / 22.458 | 14.437 / 31.833 | 11.771 / 34.292 |
| OFF | ON | 9.084 / 21.917 | 7.375 / 13.542 | 7.937 / 21.459 |
| ON | OFF | 10.021 / 16.667 | 9.708 / 17.333 | 9.062 / 15.834 |
| ON | ON | 7.604 / 11.083 | 8.375 / 11.416 | 12.250 / 58.541 |

索引で読み取りは減ったが、250体・コンパイラー有効時には時間が増えた。初回・削除後の再構築も含め、製品での有効化は保留する。個体数と無関係な登録数を独立に変える9条件は [模擬VMでの負荷試験](load.md) を参照。

### 検証版

2026年12月31日、Apple M1 Max、Darwin 27.3.0 arm64、Node.js 26.7.0。Clones `4dd5aee`、Events `9505d16`、Extension Loader `2930cec`、Named Values 0.7.1、Table `c1b17bd`、Data Observer `23825d0`、Chat UI `39525a5`、Chat `7fe51ef` を使用。Plus Editor `907f5ef` の固定先と同じ GUI `5b86478`、VM `87679cf`、Packager `d690225` を使用した。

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

Clones・Events・Named Values の3拡張での保存・書き出し、記載順の逆転、複製と取り込み、接続解除と作品切替の結果は[Plus Editor の検証記録](editor.md)を参照。6拡張と依存2件をローカルの一覧から追加し、保存とオフライン再生まで確かめるには [カタログ試験](editor.md#6拡張をローカルカタログから追加する試験) の `--catalog` を使う。公開カタログ経由の検証、実際の中継・確認画面と録画の分離は別途確認する。試験用の結線で製品対応を判定しない。不一致があれば該当経路の公開を止め、元のSB3を保持したまま依存版と結線を直前の互換版に戻して再実行する。
