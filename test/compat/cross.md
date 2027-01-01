# 公開版の横断試験

[共通試験 #447](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447) のうち、複数の拡張にまたがる次の4つの記録。npm に公開された版だけを使い、2027年1月2日（日本時間）に公開中の Plus Editor（サイト `eec8fa7`）で確認した。

| 試験 | 確かめること | 結果 |
|---|---|---|
| A1 | スプライトを複製・取り込みしても、表が別のスプライトのリストに書き込まない | 書き込まない。ただし**表のブロックが `NO_LIST` で動かなくなる**（下記） |
| A2 | 状態を復元しても構造化データの観察が続き、復元だけでは回数も通知も増えない | 合格 |
| A3 | 依存する拡張がない、または古いときにエラーが分かり、残りのスクリプトが続く | 合格 |
| A4 | 全停止・緑の旗・作品の切替の後に、古い待機・購読・通知が残らない | 合格 |

どれもコンパイラーの有効・無効で同じ結果だった。A1 の問題が直るまで、この試験は失敗で終わる。

## 対象の版

Named Values 0.11.2、Named Functions 0.31.3、Structured Data 0.19.3、Table 0.0.3、Data Observer 0.0.3、Events 0.0.2、Clones 0.0.3。Named Functions 0.31.2 と Structured Data 0.19.1、0.31.3 と 0.19.2 の組み合わせでも同じ結果だった。

## 確認手順

ポート8000を使う。

```sh
node test/compat/cross.mjs            # すべて
node test/compat/cross.mjs a1 a3      # 選んだ試験だけ
VERSIONS="table=0.0.4" node test/compat/cross.mjs a1
LOCAL="table=/path/to/turbowarp-table/dist/turbowarp-table.js" node test/compat/cross.mjs  # 公開前のビルド
```

`CHROMIUM_PATH` でブラウザー、`SITE` で調べる Plus Editor の場所を変えられる。作品は `cross-project.mjs` が組み立てる。

## A1 で見つかった問題（[Table #12](https://github.com/kubohiroya/turbowarp-table/issues/12)）

スプライト用のリストを使う表のブロックは、次のとき `NO_LIST` になり、読むことも書くこともできない。

| 操作 | 動かなくなるスプライト | 理由 |
|---|---|---|
| 複製する | 複製（そのクローンも） | リストには新しい ID が付くが、ブロックの選択は元の ID のまま |
| 書き出したスプライトを同じ作品に取り込む | **元のスプライトと取り込んだ方の両方** | 両方のリストの ID が同じになり、Table は持ち主を1つに決められない |

保存して開き直しても変わらない。複製はリストを選び直せば直る。取り込みでは選択肢の値も同じなので、選び直しても直らない。選び直しは、メニューの値をそのスプライトのリストに書き換えて調べた。Table の README は ID が重複したときの `NO_LIST` を仕様として書いている。

## 範囲と限界

- 複製・書き出し・取り込みは、エディターの画面が呼ぶ VM の `duplicateSprite`・`exportSprite`・`addSprite` を直接呼ぶ。
- 拡張は npm の書庫から読み込み、Loader のサービス接続口に試験側で登録する。Data Observer は、そこに登録された Structured Data だけを使うため。画面からの導入は `release.mjs` で確かめている。
- A2 は、作品全体の記録とスプライトの状態の文字列の両方で調べる。復元で作り直されたクローンでは観察は始まっておらず、始め直す必要がある。構造化データの値は状態に入らない。
- A3 は、提供する拡張がない場合、Named Values 0.10.0・Named Functions 0.29.1 の場合、後から加えた場合を調べる。Named Values のブロックが作品に1つもないと、VM はイベントの定義を保存しない。Loader から入れた拡張では Loader が定義を残す。
- A4 の発生元は、`events/v1` に結んだ試験用のものと Data Observer。Camera、MIDI、通信などの実際の発生元は含まない。止めない場合には届くことも対照として確かめている。
