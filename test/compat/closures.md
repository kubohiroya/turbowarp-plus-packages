# 変数を捕捉した関数の組み合わせ試験

現在の試験は Named Functions 0.36.2 を使う。以下の実行記録は 0.36.1 のもの。

[捕捉した変数と組み合わせ試験 #455](https://github.com/kubohiroya/turbowarp-plus-packages/issues/455) の記録。npm に公開された版だけを使う。2027年1月2日（日本時間）に Named Functions 0.30.0 で確認し、保存した無名関数の値を直した 0.31.0（[#117](https://github.com/kubohiroya/turbowarp-named-functions/issues/117)）で同じ日に確認し直した。

## 既定の試験対象

| 拡張 | 版 |
|---|---|
| Named Values | 0.11.5 |
| Named Functions | 0.36.1 |
| Table | 0.0.6 |
| Events | 0.0.3 |

2027年1月3日（日本時間）に公開中の Plus Editor（サイト `ff77528`）で上表の版を確認した。通常・編集・ファイルの3手順に合格し、読込順2通りで保存後の再読込とオフライン HTML の実行を確認した。

2027年1月2日（日本時間）に、Named Values 0.11.4、Named Functions 0.35.0 と当時公開中の Plus Editor（サイト `2ee842c`）と TurboWarp の GUI `1d25ab0` で、下の3つの手順がすべて成功した。

その前の Named Values 0.11.2、Named Functions 0.31.3、Table 0.0.4、Events 0.0.2 では、Plus Editor（サイト `91b36d3`）と TurboWarp の GUI `1d25ab0` の両方で成功した。

以前の 0.31.0 の検証に使ったのは当時公開中の Plus Editor（サイト `5146c3f`、GUI `5b86478`、VM `87679cf`、Loader 0.23.1）と、TurboWarp の GUI `1d25ab0` を手元でビルドしたもの。

## 確認手順

```sh
# TurboWarp の GUI を npm run build したディレクトリ。ポート8000を使う
export STOCK_GUI_DIR=/path/to/scratch-gui/build
node test/compat/closures.mjs                          # 読込順 × コンパイラー × 2エディター、保存して開き直し
node test/compat/closures.mjs --files                  # Plus Editor の画面で開く・保存する・HTMLにする
VERSIONS="nv=0.10.0&nf=0.29.1" node test/compat/closures.mjs --report  # 各部分の結果を並べるだけで、違っても失敗にしない。none は拡張なし
node test/compat/closures.mjs --edits                  # 編集と保存を繰り返した後の、無名関数の値
```

`VERSIONS` は4つの使い方のどれにも効く。指定しない拡張は既定の版になる。`--report` を付けなければ、既定の版と同じ条件をすべて調べ、1つでも違えば失敗する。

作品は `closures-project.mjs` が組み立てる。npm の書庫は integrity を照合してから使う。結果のリストは実行のたびに空にするので、保存された前回の結果では合格しない。

## Named Functions 0.31.0 での結果

両エディター、読込順の正逆、コンパイラーの有効・無効の8条件で、初回と SB3 に保存して開き直した後の計16回がすべて成功した。

| 内容 | 結果 |
|---|---|
| 最低価格100を捕捉し、200に変えてスコープを抜け、Table から150・100・80を渡す | 150だけ真 |
| 関数の中で捕捉した変数に代入する | その関数だけが止まり、外の変数は100のまま |
| 捕捉した配列・オブジェクト | 作ったときの値のまま |
| 再帰、3つ並行の呼び出し、3体のクローン | 混ざらない |
| 名前付き定数、改名した関数（固有ID）、名前だけの旧形式 | 呼び出せる |
| 存在しない関数、作品を開いたまま削除した無名関数・固有IDの関数 | `NOT_FOUND`。代わりの関数は呼ばれない |
| Named Values と Events のイベントで無名関数を登録し、送って待つ | 各1回 |
| 保存した無名関数の値 | 開き直した後も、作り直さずに元の関数を呼べる |
| 状態の保存と復元 | 関数の値は復元後も呼べる。購読は、解除した後に復元してもハンドルの文字列が戻るだけで、受信は再開しない |

`--files` は読込順の正逆で、画面から開く、保存して開き直す（2回）、単一 HTML をオフラインで開く（コンパイラー有効・無効）まで成功した。HTML の HTTP(S) 要求は0件。

`--edits` は、12個の無名関数の値を残したまま、ブロックを1つ消して保存し、開き直すことを12回繰り返す。両エディターで、144回すべてで元の関数につながった。0.30.0（`VERSIONS="nf=0.30.0"`）では元の関数につながるものはなく、18回は別の無名関数につながった。

カタログにない版は、開くときと HTML を作るとき、HTML を開くときに確認が出る。作品を開くときの初期選択は「サンドボックス内で動かす」なので、選び直す必要がある。4拡張ともカタログのコードと一致すれば、どの確認も出ない。

### 版違いと片方なし

| 組み合わせ | 結果 |
|---|---|
| Named Values 0.11.1 と Named Functions 0.31.0 | すべて成功。画面の操作と HTML は試していない |
| Named Values 0.11.0 と Named Functions 0.30.0 | すべて成功。ただし、保存した無名関数の値は使えず、別の関数を呼ぶことがある |
| Named Values 0.10.0 と Named Functions 0.29.1 | すべて成功。保存した無名関数の値は 0.30.0 と同じ |
| Named Values 0.11.0 と Named Functions 0.29.1 | Named Values のイベントの受信だけが動かない。エラーも出ない |
| Named Values 0.10.0 と Named Functions 0.31.0 | Named Values のイベントの受信だけが動かない。最後のエラーは `functions.call is not a function` |
| Named Functions 0.28.2 | 変数を捕捉できず、捕捉を使う関数の結果が空になる |
| Named Functions なし | Table は `UNAVAILABLE`。スコープ変数は動く |
| Named Values なし | 変数を捕捉しない無名関数は Table から使える |

Named Values 0.11.0 以降は Named Functions 0.30.0 以降と、0.10.0 以前は 0.29.1 以前と組み合わせる。戻すときは両方を一緒に戻し、元の SB3 を残しておく。0.31.0 より前に作って保存した無名関数の値は、0.31.0 では使えない。無名関数のブロックをもう一度実行して作り直す。

## 既知の失敗

1. TurboWarp のコンパイラーは、関数や値のC型ブロックを含むスクリプトをコンパイルできず、インタープリターで動かす。コンパイラーを有効にした条件でも、この試験の緑の旗のスクリプトはコンパイルされていない。Plus Editor ではコンパイルされる。
2. Named Functions の `compiled-calls.vm.test.ts` は、実行ポートのない Plus の VM で以前から10件、`recursion.vm.test.ts` は TurboWarp の VM で16件失敗する。0.31.0 で増えていない。

## 未検証

- Plus Editor と TurboWarp 以外の環境、Chromium 以外のブラウザー。
- TurboWarp の画面からの保存と、TurboWarp の Packager で作った HTML。
- 状態を、別の時点の作品へ復元したときの無名関数の値。
