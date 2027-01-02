# 公開版の横断試験

現在の試験は Named Functions 0.36.2 を使う。以下の実行記録は 0.36.1 のもの。

[共通試験 #447](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447) のうち、複数の拡張にまたがる次の4つの記録。npm に公開された版だけを使い、2027年1月3日（日本時間）に公開中の Plus Editor（サイト `ff77528`）で確認した。

| 試験 | 確かめること | 結果 |
|---|---|---|
| A1 | スプライトを複製・取り込みしても、表が別のスプライトのリストに書き込まない | 合格。Table 0.0.3 では表のブロックが `NO_LIST` で動かなくなった（下記） |
| A2 | 状態を復元しても構造化データの観察が続き、復元だけでは回数も通知も増えない | 合格 |
| A3 | 依存する拡張がない、または古いときにエラーが分かり、残りのスクリプトが続く | 合格 |
| A4 | 全停止・緑の旗・作品の切替の後に、古い待機・購読・通知が残らない | 合格 |

コンパイラーの有効・無効とも、130件がすべて合格した。

## 対象の版

Named Values 0.11.5、Named Functions 0.36.1、Structured Data 0.19.9、Table 0.0.6、Data Observer 0.0.5、Events 0.0.3、Clones 0.0.4。Named Functions 0.33 以降で増えたブロック（繰り返しを抜ける、エラー、開始と待機）は、この試験では使っていない。Named Functions 0.31.2 と Structured Data 0.19.1、0.31.3 と 0.19.2 の組み合わせでは、Table 0.0.3 で A1 以外が合格した。

## 確認手順

ポート8000を使う。

```sh
node test/compat/cross.mjs            # すべて
node test/compat/cross.mjs a1 a3      # 選んだ試験だけ
VERSIONS="table=0.0.3" node test/compat/cross.mjs a1
LOCAL="table=/path/to/turbowarp-table/dist/turbowarp-table.js" node test/compat/cross.mjs  # 公開前のビルド
```

Chromium 161 は、公開サイトから `localhost` を読むときに許可を求める。試験はこの許可を、調べるサイトに限って与える。

`CHROMIUM_PATH` でブラウザー、`SITE` で調べる Plus Editor の場所を変えられる。作品は `cross-project.mjs` が組み立てる。

## A1 で見つかった問題（[Table #12](https://github.com/kubohiroya/turbowarp-table/issues/12)）

Table 0.0.4 で直した。0.0.3 では、スプライト用のリストを使う表のブロックが次のとき `NO_LIST` になり、読むことも書くこともできなかった。

| 操作 | 動かなくなるスプライト | 理由 |
|---|---|---|
| 複製する | 複製（そのクローンも） | リストには新しい ID が付くが、ブロックの選択は元の ID のまま |
| 書き出したスプライトを同じ作品に取り込む | **元のスプライトと取り込んだ方の両方** | 両方のリストの ID が同じになり、Table は持ち主を1つに決められない |

保存して開き直しても変わらなかった。0.0.4 では、取り込んだスプライトはそれぞれ自分のリストを使い、複製したブロックの選択は複製先のリストに付け替わる。0.0.3 以前で複製したスプライトは、ブロックのリストを選び直すと直る。選び直しは、メニューの値をそのスプライトのリストに書き換えて調べた。

## 範囲と限界

- 複製・書き出し・取り込みは、エディターの画面が呼ぶ VM の `duplicateSprite`・`exportSprite`・`addSprite` を直接呼ぶ。
- 拡張は npm の書庫から読み込み、Loader のサービス接続口に試験側で登録する。Data Observer は、そこに登録された Structured Data だけを使うため。画面からの導入は `release.mjs` で確かめている。
- A2 は、作品全体の記録とスプライトの状態の文字列の両方で調べる。復元で作り直されたクローンでは観察は始まっておらず、始め直す必要がある。構造化データの値は状態に入らない。
- A3 は、提供する拡張がない場合、Named Values 0.10.0・Named Functions 0.29.1 の場合、後から加えた場合を調べる。Named Values のブロックが作品に1つもないと、VM はイベントの定義を保存しない。Loader から入れた拡張では Loader が定義を残す。
- A4 の発生元は、`events/v1` に結んだ試験用のものと Data Observer。Camera、MIDI、通信などの実際の発生元は含まない。止めない場合には届くことも対照として確かめている。
