# 作品向け12機能の共通事項（案）

- 状態: 案（未合意）
- 作成: 2026-12-31
- 対象: [Epic #442](https://github.com/kubohiroya/turbowarp-plus-packages/issues/442) の「着手前に決める共通事項」
- 関連: [Editorの構成・責務](editor-architecture.ja.md)、[依存の範囲指定と版上げの方針](dependency-range-policy.ja.md)、[Editor用機能拡張カタログ](editor-extension-catalog.md)

## 0. 決めること

合意が必要な点と推奨案です。理由は各節にあります。

| # | 決めること | 推奨案 |
|---|---|---|
| 1 | 拡張間の受け渡し | `vm.runtime` 上の版付き `Symbol.for` キーに窓口を置く。窓口の補助関数は runtime-adapter に置く |
| 2 | 実行の区切り | `PROJECT_STOP_ALL` で活動を止める。S3 の計測結果だけは次の `PROJECT_START` まで残す |
| 3 | 失敗の形 | `{ok: false, code, path?, row?, problems?}` に揃える |
| 4 | ハットの連続起動 | 「順番」「最新」「破棄」「再起動」の4方式から、ハットごとに選ぶ |
| 5 | 所有と ID | 新設は4パッケージ。4件は既存 ID に追加し、8件は新しい ID にする |
| 6 | 対応する配布 HTML | Plus Editor の単一HTML出力とする。標準の Packager は完了条件に含めない |
| 7 | 検証の分担 | 挙動は所有パッケージで確かめ、Plus Editor では共用作品1本の結線だけを確かめる |

## 1. 拡張間の受け渡し

### 前提

拡張は個別にバンドルされるため、モジュール内の変数は共有されません。ファミリーにはすでに、VM ごとのオブジェクトに `Symbol.for` のキーで1つだけ置く前例が3つあります。

| 前例 | 窓口がないとき | 同じ提供元が重複したとき |
|---|---|---|
| named-data 0.10.1 | `undefined` を返す | 拒否する |
| document-data 0.10.4 | 空の窓口を作る。提供元がなければ `DOCUMENT_TREE_UNAVAILABLE` | 新しい登録を使う |
| algorithm-trace 0.2.0 | 作る | （提供元の登録はない） |

### 案

- 置き場所は `vm.runtime`。キーは `@kubohiroya/<パッケージ>/<窓口>/v1` とする。列挙されないプロパティにする。
- 契約（型とキー）は機能を所有するパッケージが持つ。窓口を取得・登録する補助関数だけを runtime-adapter に加える。

```ts
interface ServicePort<T> {
  readonly apiVersion: 1
  provide(owner: string, service: T): () => void   // 戻り値は登録解除
  current(): T | undefined
  watch(fn: (service: T | undefined) => void): () => void
}
function servicePort<T>(runtime: object, key: string): ServicePort<T>
```

| 場合 | 扱い |
|---|---|
| 提供側が後から読み込まれる | 利用側が先に空の窓口を作り、`watch` で待つ。読み込み順に依存しない |
| 提供側がない | `current()` は `undefined`。利用側は `UNAVAILABLE` を返し、例外を投げない |
| 同じ `owner` の再登録 | 新しい登録に置き換える。古い登録の解除で新しい登録を消さない |
| 別の `owner` の登録 | 拒否し、先の登録を残す |
| 互換のある追加 | 任意の項目だけを加え、`v1` のままにする |
| 互換のない変更 | キーを `v2` にする。提供側は移行期間中、両方に登録する |

`RUNTIME_DISPOSED` は作品の読み込みのたびに発生し、VM の破棄を意味しません。作品切替で消すのは作品ごとの状態だけで、登録は残します。

最初に作る窓口は次の3つです。生の VM オブジェクトは渡しません。

| 窓口 | 提供 | 利用 |
|---|---|---|
| 個体参照 | S1 | B2 |
| ステージの矩形 | A2 | S4、B2 |
| 機能状態 | A2、S4、A4、B1、B2、B4 が機能 ID ごとに登録 | B3 |

機能状態の窓口だけは提供元が複数あるので、`provide` の代わりに B3 の `register(id, provider)` を使います。重複の扱いは同じ規則です。

## 2. 実行の区切り・エラー・ハット

### 2.1 実行の区切り

[フォークの VM](https://github.com/kubohiroya/scratch-vm/blob/e623546e0e173d70e0314d06d8a17bf84c72afeb/src/engine/runtime.js) で確認したイベントの順序です。

| 操作 | 順序 |
|---|---|
| 全停止 | `PROJECT_STOP_ALL` → クローンの破棄 → スレッドの消去 |
| 緑の旗 | 全停止と同じ処理 → `PROJECT_START` → 旗のハット |
| 作品の読み込み | `PROJECT_STOP_ALL` → `RUNTIME_DISPOSED` → `PROJECT_LOADED` |

どの場合も最初に `PROJECT_STOP_ALL` が来ます。そこで、状態を「活動」と「結果」に分けます。

| 種類 | 例 | 解放する時点 |
|---|---|---|
| 活動 | 購読、待機、接続、録画、押下中のキー、位置の固定、未配信のハット | `PROJECT_STOP_ALL` |
| 結果 | S3 の回数と履歴 | `PROJECT_START`、`RUNTIME_DISPOSED`、または同じ対象の観察の再開始 |

- S3 の結果を残すのは、停止ボタンを押した後に交換回数を読めるようにするためです。#303 のパネルとも揃います。停止後の S3 は「終了済み」になり、購読は残りません。#431 の「全停止で解放」はこの形に変えます。
- S1 の参照、S4 の履歴、A1 の記録、A4 の履歴は、各 Issue のとおり `PROJECT_STOP_ALL` で解放します。
- 非同期処理は開始時の世代番号を持ちます。世代番号は `PROJECT_STOP_ALL` のたびに1増やし、番号が違う応答は捨てます。
- 「このスクリプトを止める」には専用のイベントがありません。待機中の処理は、各ステップで呼出元スレッドが `runtime.threads` に残っているかを調べて解放します。

### 2.2 失敗の形

```ts
type Problem = {code: string, path?: string, row?: number}
type Failure = Problem & {ok: false, problems?: readonly Problem[]}
type Result<T> = {ok: true, value: T} | Failure
```

- `code` は必須。S2 は `row`、A1 は `problems` を使う。複数の問題があるときは、最初の1件を先頭の `code` と `path` にも入れる。
- コードは大文字と `_`。同じ意味には次の共通コードを使い、機能固有のコードだけを各 Issue で定義する。
- 共通コードは `NOT_FOUND`、`AMBIGUOUS`、`UNAVAILABLE`、`BUSY`、`LIMIT`、`CANCELLED`、`STALE_REF`、`INVALID_ARGUMENT`。
- Actor State の既存 API は小文字のコードと `problems` を返す。既存の口は変えず、新しい公開口で変換する。

ブロックの規則:

- 失敗時は、命令なら無変更、値なら空文字、真偽なら偽。
- 「直前の〇〇のエラー」は拡張ごとに1つ。スレッドをキーにした `WeakMap` で持つ。成功で消し、照会では消さない。正常時は空文字。
- 非同期の失敗で呼出元がないものは、エラー用のハットで通知する。

### 2.3 ハットの起動

素朴に `startHats` を呼ぶと通知を失います。フォークの VM で、待機を含むハットに同じステップで A・B・C を通知した結果です。コンパイラーの有効・無効で結果は同じでした。

| 方法 | 実行されたもの |
|---|---|
| `shouldRestartExistingThreads: true` | C だけ |
| `shouldRestartExistingThreads: false` | A だけ |
| スクリプトごとの待ち行列 | A、B、C の順にすべて |

ハットごとに次の方式を選びます。

| 方式 | 動作 | 使うハット |
|---|---|---|
| 順番 | スクリプトと個体の組ごとに並べ、前の実行が終わってから次を始める | S1 の増減、S3 の変更、S4 の入力、A4 の発言・入退室・エラー、B1 の結果 |
| 最新 | 待っている間の通知を、最後の状態1件にまとめる | A2 の見える範囲、A4 の接続状態、B3 の機能状態 |
| 破棄 | 実行中なら新しい通知を捨てる | B4 の押した・離した |
| 再起動 | 実行中のスクリプトを最初からやり直す。標準のメッセージと同じ | S1 の個別メッセージ |

- 「順番」の待ち行列は1スクリプト100件まで。超えたら新しい通知を捨て、デバッガーに1回だけ警告する。
- 通知は発生したステップでは起動せず、次の `BEFORE_EXECUTE` で起動する。S1 の `send` は起動数を返すため、その場で起動する。
- 受信値はスレッドをキーにした `WeakMap` に結び付ける。
- `startHats` のフィールド照合は大文字と小文字を区別しない。完全一致が必要なハット（S3 のデータ名、B4 のコードなど）は `HAT` 型にし、ブロックの関数で名前を比べて、一致したときに受信値を結び付ける。この方法で `a` と `A` を区別し、4件が順に届くことを両モードで確認した。
- S1 の個別メッセージは「再起動」のため、フィールド照合を使う。標準のメッセージと同じく大文字と小文字を区別しない。#429 の「完全一致」はこの形に変える。

### 2.4 共通テスト

runtime-adapter に、次の場面を流す試験用の関数を置き、各パッケージのテストから呼びます。

1. 待機中の全停止、旗での再実行、作品切替の後に、購読・待機・ハットが残らない。
2. 前の世代の非同期応答が、次の実行に影響しない。
3. 同じステップの連続通知が、選んだ方式どおりに届く。
4. 並行する2スクリプトで、エラーと受信値が混ざらない。
5. 提供側が先、後、なしの3通りで、窓口が規則どおりに動く。

## 3. 所有パッケージ・拡張 ID・opcode

新設を増やすと公開の連鎖も増えるため、既存パッケージで責務が合うものは既存に置きます。ID と名称は仮です。

| 機能 | 所有パッケージ | 拡張 ID | 表示分類 | 提供 |
|---|---|---|---|---|
| S1 #429 | 新設 `turbowarp-actors` | 新 `kubohiroyaactors` | 04 ステージと演出 | カタログ |
| S2 #430 | named-values に追加 | 既存 `kubohiroyanamedvalues` | 01 変数と関数 | カタログ |
| S3 #431 | algorithm-trace の公開サブパス | 新 `kubohiroyadataobserver` | 02 データと保存 | カタログ |
| S4 #436 | 新設 `turbowarp-chat-ui` | 新 `kubohiroyachatui` | 04 ステージと演出 | カタログ |
| A1 #433 | plus-editor-actor-state に追加 | 既存 `twplusactorstate` | 14 Plus Editor 同梱 | 同梱 |
| A2 #434 | plus-editor-workbench に追加 | 既存 `plusstage` | 14 Plus Editor 同梱 | 同梱 |
| A3 #435 | plus-editor-project-model の公開サブパス | 新 `twplusmessages` | 14 Plus Editor 同梱 | 同梱 |
| A4 #437 | 新設 `turbowarp-chat` | 新 `kubohiroyachat` | 09 通信とWebアプリ | 同梱 |
| B1 #438 | plus-editor-recorder の公開口 | 新 `twplusrecorder` | 14 Plus Editor 同梱 | 同梱 |
| B2 #439 | plus-editor-guide の公開口 | 新 `twplusstageguide` | 14 Plus Editor 同梱 | 同梱 |
| B3 #440 | API は runtime-adapter、ブロックは新設 `turbowarp-runtime-info` | 新 `kubohiroyaruntimeinfo` | 10 計算とテスト | カタログ |
| B4 #441 | async-input に追加 | 既存 `kubohiroyaasyncinput` | 05 入力と機器 | カタログ |

迷いやすい点の理由:

- **S2**　リストの宣言・保持・再読込の正本が named-values にあります。別パッケージにすると、同じ格納方式の処理が2か所に分かれます。パレットが長くなりすぎる場合は、新設 `turbowarp-table` を代案とします。
- **B2**　既存の Guide の ID には、編集画面を対象にしたブロックがあります。同じ ID に加えると、配布 HTML で動くものと動かないものが混ざります。
- **B3**　runtime-adapter は、ブロックの定義を持たない方針を README で明示しています。
- **A4・B1**　確認画面をホストが出す必要があるため、同梱にします。A4 を分類09に置くには、同梱の拡張を通常の分類に載せられるよう、表示定義の確認が必要です。

確定までの手順:

1. 所有パッケージ、ID、表示分類を、上の表で合意する。
2. opcode の一覧を、各 Issue の最初の PR で提示して合意する。
3. 試用版はプレリリースで公開し、カタログには載せない。カタログで試用を募る場合は、既定ではブロックを出さず、`availability: setup` と `startupLink` で有効にした版を案内する。同梱の拡張には、起動時に固定するフラグ（既定はオフ）を使う。
4. 安定版の公開後は、ID、opcode、引数名、保存されるメニュー値を変えない。不要になったブロックは、削除せずパレットから隠す。

## 4. 配布 HTML への経路

### 確認したこと

[plus-editor の `builtins.ts`](https://github.com/kubohiroya/turbowarp-plus-editor/blob/de5b19ed342a95d88d80e21ad40ae97de6cf045b/site/extension-host/builtins.ts) には、同梱の3拡張（`plusstage`、`twplusactorstate`、`kubohiroyaeditorguide`）を単一HTMLの再生側にも登録する処理があります。出力側でも、これらを使う作品は標準の Packager ではなく、単一HTML出力に渡されます。

**A1 と A2 には既存の経路があります。** Guide は登録されますが、案内の実体がない状態（`() => null`）なので、B2 には再生側の実体を渡す結線が必要です。A3、A4、B1、B2 の新しい ID も、この一覧と登録処理に加えます。

これはコードを読んで確認した結果です。生成した HTML ではまだ動かしていません。

### 案

| 出力 | 扱い |
|---|---|
| Plus Editor の単一HTML | 「対応する配布 HTML」とする。12件すべての完了条件に含める |
| 標準の Packager、標準の TurboWarp | カタログ提供の拡張は動く可能性があるが、完了条件に含めない。同梱の拡張は対象外と明記する |

同梱の拡張を使う作品は、標準の TurboWarp では開けません。この制約を各拡張の説明に書きます。

最初に次の作品を作り、経路を確認します。

- 既存の `plusstage` と `twplusactorstate` のブロックを1つずつ使う。編集パネルを開かずに、単一HTMLで動くことを確かめる。
- 新しい ID の空の拡張を1つ、一覧と登録処理に加える。値ブロックが1つ動くことを確かめ、試験後に外す。
- A3 のために、単一HTMLの中でメッセージのブロックと宣言が残っているかを調べる。

ファイルを直接開いた場合（`file:`）は、録画や通信が使えないことがあります。その場合は B3 が `unavailable` を返し、本編が続くことを確認します。

## 5. 検証用作品と手順

[Editor の構成](editor-architecture.ja.md)の「機能の振る舞いは、その機能を持つパッケージのテストで確かめる」に合わせます。

| 段階 | 場所 | 内容 |
|---|---|---|
| 単体・共通テスト | 所有パッケージ | 純粋な処理と、2.4 の共通テスト |
| VM テスト | 所有パッケージ | ヘッドレスの VM で小作品を実行する。コンパイラー有効・無効の両方 |
| 結線 | plus-editor | 共用作品1本を、Editor と単一HTMLの2環境 × コンパイラー有無の4通りで実行する |
| 手動 | 各 Issue に記録 | 実際の IME、画面共有の選択、2台の端末での通信 |

- 共用作品 `project-capabilities.sb3` は、機能ごとに1スプライトとする。各スプライトは結果をリスト `results` に `S1:ok` の形で1行書く。
- 自動テストは `results` だけを照合する。機能が完成するたびに、スプライトと期待値を1件ずつ加える。
- Epic の組み合わせ確認は、共用作品にシーンを加えて行う。12機能の総当たりはしない。
- これで結線の確認は、12件 × 4通りの個別実行ではなく、1作品 × 4通りで済む。

## 6. 着手の順序

1. この案の合意（0節の7項目）。
2. 4節の経路確認と、runtime-adapter への窓口・ハット・共通テストの追加。この2つは並行できる。
3. S1〜S4、A2 の矩形、B3 の契約に着手する。以降は #442 の順序に従う。

runtime-adapter の追加は任意の新機能だけで、既存の API は変えません。問題があれば利用側の版固定を戻します。

## 7. この案の確認範囲

- npm の公開版を読んだもの: runtime-adapter 0.6.1、named-data 0.10.1、document-data 0.10.4、algorithm-trace 0.2.0、plus-editor-actor-state 0.1.5、plus-editor-workbench 0.108.2、plus-editor-guide 0.20.9、extension-loader 0.19.21。
- 実行して確認したもの: フォークの VM（`e623546`）でのイベントの順序と、2.3 のハットの挙動。Node.js 上で、描画なし。
- 未確認: 単一HTMLの実際の出力、描画を伴う動作、named-values と async-input に追加した場合のパレットの使い勝手。
