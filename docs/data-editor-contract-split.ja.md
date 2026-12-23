# data-editor の契約と実装の分離（設計案）

**契約・検証・実装の分離は設計案である。** テスト専用の依存の扱いと、成果物が同じ場合に公開を省く仕組みは導入済みである。以下では、2026-11-24 の調査・試算と、現在の[リリース手順](release-executor.md)を区別する。

## 背景

2026-11-23〜24 に `@kubohiroya/turbowarp-extension-data-editor`（以下 data-editor）の 0.11.4 と 0.11.5 を公開した際、いずれも約 40 件の依存元が更新対象になった。主な変更はエディタの実装だったが、拡張機能が使う契約と実装が同じパッケージに入っていたため、契約だけを使う側にも更新が波及した。

## 依存元の使い方（2026-11-24 の main で調査）

直接の依存元 34 件の import を、エントリポイントと記号ごとに数えた。「src」は公開物に入るコード、それ以外はテスト・スクリプトだけで使うもの。

| 区分 | 記号 | 使う件数（うち src） |
| --- | --- | --- |
| データの型 | `JsonValue`、`LiteralValue`、`JsonObject`、`BlockSnapshot`、`ArgumentSlot`、`LiteralArgumentChange`、`ValidationIssue` | 28（26） |
| 固定入力の型 | `FixedInputBinding`、`FixedInputEditorOptions`、`FixedBlockSnapshot`、`FixedInputDraft`、`FixedHostCommitRequest` | 28（28） |
| スキーマの型 | `SchemaBundle`、`SchemaDocument`、`SchemaJsonValue`、`SourceBinding`、`SourceEditorOptions`、`SyncOwnerValidator` ほか | 31（31） |
| 依存のない関数 | `parseFixedNumberInput`、`jsonValueSchemaBundle` | 15（15）、3（2） |
| 検証エンジン（ajv） | `compileSchemaBundle`、`validateSchemaInput` | 13（8）、10（8） |
| エディタの実装 | `EditorRegistry`、`createFixedInputEditor`、`sameFixedSnapshot`、`BlockEditorConflictError`、`createBlockEditorService` ほか | 28（**0**） |
| ホスト統合 | `/turbowarp`、`/plus`、`/react` の記号 | plus-editor、document-editor（src は `bindBlockEditorIcon` のみ）、bubble・svg-text（テストのみ） |

調査から次のことが分かった。

1. 拡張機能が公開物の中で使うのは、型、依存のない関数 2 つ、ajv を使う検証エンジンだけである。
2. エディタの実装は、拡張機能ではテストでしか使われていない。実装を src で使うのは plus-editor と document-editor だけである。
3. 拡張機能は、プレビュー、セッション、レジストリ、ホストの型（`BlockPreviewDefinition`、`EditorViewContext`、`EditorDefinition`、`BlockEditorHost` ほか）を src で使っていない。
4. 公開された型定義（d.ts）が、data-editor の型を参照している。確認したのは asset-cache 0.10.1、time-space-sync 0.8.1、web-speech 0.6.1 である。一方で、data-editor は devDependencies にしか入っていない。そのため、型を使う側は data-editor を自分で入れないと型を解決できない（調査時点）。

## 過去の版に当てはめると

0.10.0〜0.11.5 の各版で src の何が変わったかを調べた。そのうえで、下の案のとおりに分かれていたら、どこまで更新の対象になったかを当てはめた。

| 版 | 変わったもの | 調査時の構成 | 分離後の想定 |
| --- | --- | --- | --- |
| 0.10.0 | 固定入力の型と関数（`fixed-input-types.ts`、`types.ts`、`schema.ts` ほか 15 ファイル） | 依存元全体 | **依存元全体（契約の変更なので必要）** |
| 0.10.1 | Playwright（devDependencies）だけ | 依存元全体 | 実装だけ。テスト用の依存更新だけなら公開を省ける場合がある |
| 0.11.0 | test-runtime 0.2.0 → 0.3.0（devDependencies）だけ | 依存元全体 | 同上 |
| 0.11.1 | ajv-formats 2 → 3、fast-uri 3 → 4、test-runtime | 依存元全体 | **検証を bundle する 8 件とその下流**。型だけを使う約 20 件は対象外 |
| 0.11.2 | test-runtime（devDependencies）だけ | 依存元全体 | 0.10.1 と同じ |
| 0.11.3 | `plus.ts`、`plus.css` | 依存元全体 | document-editor → plus-editor だけ |
| 0.11.4 | `preview.ts` | 依存元全体 | 同上 |
| 0.11.5 | 実装と、`types.ts` の `BlockPreviewDefinition.mount` への省略可能な引数の追加 | 依存元全体 | 同上（`BlockPreviewDefinition` を実装の側に置く場合） |

8 版のうち、依存元の多数への波及が本当に必要だったのは 0.10.0 と、0.11.1 の検証を bundle する 8 件だけである。

## 案: 3 つのパッケージに分ける

```
contract（契約）      拡張機能が使う型 + 依存のない関数        依存: なし
validation（検証）    SchemaBundle のコンパイルと入力検証       依存: contract、ajv、ajv-formats、fast-uri
data-editor（実装）   registry、session、rjsf、react、plus、turbowarp   依存: contract、validation、RJSF、React
```

### 境界は「誰が使うか」で引く

「型かコードか」では分けない。0.11.5 の `BlockPreviewDefinition` は型だが、使うのはホストとエディタの側である。これを契約に入れると、エディタの改良のたびに契約の版が上がり、分けた意味がなくなる。

今の型のファイルには、拡張機能の型とホストの型が混ざっている。例を挙げる。

- `types.ts`: 拡張機能の型（`JsonValue`、`BlockSnapshot` など）と、ホストの型（`BlockEditorHost`、`EditorDefinition`、`EditorViewContext`、`BlockPreviewDefinition`）が同じファイルにある。
- `fixed-input-types.ts`: 拡張機能の型（`FixedBlockSnapshot`、`FixedInputControl`、`FixedInputDeclaration` など）と、`FixedInputEditorDefinition extends EditorDefinition` が同じファイルにある。`BlockEditorHost` も import している。
- `fixed-input-editor.ts`: 拡張機能の型（`FixedInputBinding`、`FixedInputEditorOptions`、`FixedInputBranchPolicy`）が、実装のファイルに定義されている。

そのため、ファイルを丸ごと移すのではなく、拡張機能の型を契約のファイルへ切り出す作業になる。

### contract

依存のないパッケージ。版を上げるのは、拡張機能が使う型・関数の意味が変わるときだけにする。

- データの型: `JsonValue`、`JsonObject`、`LiteralValue`、`BlockReference`、`BlockSnapshot`、`ArgumentSlot`、`LiteralArgumentChange`、`CommitRequest`、`ValidationIssue`
- 固定入力の型: `FixedBlockSnapshot`、`FixedInputControl`、`FixedInputDeclaration`、`FixedInputDraft`、`FixedHostCommitRequest`、`FixedInputBinding`、`FixedInputEditorOptions`、`FixedInputBranchPolicy`
- スキーマの型: `schema-types.ts`、`source-types.ts` のうち、拡張機能が使うもの
- 関数: `parseFixedNumberInput`（24 行）、`jsonValueSchemaBundle`（14 行）。どちらも依存がない。

公開した d.ts が参照するので、利用側の `dependencies` に入れる。調査で見つかった型解決の問題も、これで解消する。

契約に入れないもの: `EditorDefinition`、`EditorViewContext`、`BlockPreviewDefinition`、`BlockEditorHost`、`FixedInputEditorDefinition`、セッションと子孫ブロック（`descendant-types.ts`）の型。拡張機能がテストで使う `BlockEditorHost` などは、テストが data-editor から読む。

### validation

`compileSchemaBundle`、`validateSchemaInput` と、その下の `schema-engine.ts`、`schema-compose.ts`、`schema-json.ts`。

contract とは別のパッケージにする。0.11.1 のように ajv まわりを更新すると、検証を bundle する 8 件は作り直しが必要になる。同じパッケージにすると、契約の版も上がり、型だけを使う約 20 件まで巻き込む。

### data-editor（実装）

残りのすべて。contract と validation に依存する。

- 互換のため、今の root、`/schema`、`/rjsf` から contract と validation の記号を再 export する。分離した版で、既存の利用側が壊れないようにするためである。
- 再 export の終了は、利用側の移行が終わった後の 0.12 系以降を想定する。

## 依存元の側の変更

| 依存元 | 変更 |
| --- | --- |
| 型と関数だけを使う拡張機能（約 20 件） | src の import を contract に替え、`dependencies` に入れる。 |
| 検証も使う拡張機能（8 件） | 上に加えて、validation も `dependencies` に入れる。 |
| 拡張機能のテスト | `EditorRegistry`、`createBlockEditorService` などのために、data-editor は devDependencies に残す（テスト専用）。 |
| document-editor | `/turbowarp` の `bindBlockEditorIcon` を使うので、data-editor に依存し続ける。 |
| plus-editor | ホストなので、data-editor（実装）に依存し続ける。 |

## 現行のリリース計画での扱い

[リリース計画](../scripts/lib/release-plan.ts)は、依存の指定を書き換える必要があるかを先に判定する。例えば `^0.11.4` は 0.11.5 を含むため、通常は下限を上げない。0.12.0 はこの範囲に入らないので更新候補になる（[#179](https://github.com/kubohiroya/turbowarp-plus-packages/pull/179)）。紙芝居 App は組み込む拡張機能の版と下限を照合するため、範囲内でも下限をそろえる。

[実行時の判定](../scripts/lib/release-driver.ts)では、依存の更新だけを理由に公開候補になったパッケージを次のように扱う。

| 条件 | 依存の更新 | 版と公開 |
| --- | --- | --- |
| 上流の公開済み版に向け直すと更新が残らない | 作業を取りやめる（`cancelled`）。PR は作らない | 据え置き |
| 更新がテスト専用の依存だけ | 成果物の比較を省き、PR と CI を経て main にマージする | 据え置き（`withoutRelease`） |
| それ以外で、成果物が公開済みの版と同じ | 現行版で準備・検証し直し、PR と CI を経て main にマージする | 据え置き（`withoutRelease`） |
| 成果物に差がある | 通常の公開手順に進む | 版を上げて公開する |

公開しないマージではタグ、GitHub Release、npm の新しい版を作らない。下流の計画では公開済みの版（`keptVersion`）を使う。対象自身に未公開の変更があるなど、ほかにも公開理由がある場合は、上の比較による公開の省略は行わない。

## 避けられない波及

次の場合は、分けた後も依存元の多数が更新の対象になる。どれも正当な波及である。

- **契約の意味が変わる**（0.10.0 の固定入力のような機能追加）。拡張機能が新しい型・関数を使うには、更新が必要である。
- **拡張機能に bundle されるコードが変わる**。たとえば `parseFixedNumberInput` の不具合を直すと、bundle している 15 件は作り直しが必要である。検証エンジンや ajv を更新すると、8 件は作り直しが必要である。

型を追加しただけで、既存の利用側がその型を使わず、指定範囲も新しい版を含むなら、通常は依存の書き換えは発生しない。新しい型を使い始める側では、その型が提供される版を下限にする。

## family 全体で連鎖をさらに狭める

data-editor の分離だけでは、連鎖の大部分は残る。family 全体を調べると、data-editor より下流の多い上流があり、再公開した版の中身もほとんど変わっていなかった。

### 実測: 再公開した 35 件の中身

2026-11-24 の連鎖では、依存の更新を理由に 35 件の新しい版を公開した。前の版とファイルのハッシュを比べた（jsDelivr の一覧で、package.json を除く）。

- 22 件は、実行時に読み込むファイルが 1 バイトも変わっていなかった。
- 残る 13 件について、変わったファイルの差分を見た。機能に関わる違いは 1 件もなかった。違いは次のものだけである。
  - パッケージ自身の版の文字列
  - bundler が入れる注釈（`//#region node_modules/.pnpm/@kubohiroya+turbowarp-extension-data-editor@0.11.4…`）。依存先のパスと版を含む。
  - dist に埋め込んだ依存の範囲（teachable-machine の `"@kubohiroya/turbowarp-camera-source": "^0.25.1"`）、rmc-app の `embedded-extensions.json` の版
  - http-server の許可リストへの 0.12.2 の追加。連鎖を通すために、例外設定のフックで足したもの。

この調査では実行時のファイルに注目し、利用者がインストールする依存の範囲を比較から外していた。[リリース手順に記載した再判定](release-executor.md)では、上流からの波及も含め、35 件中 **22 件** が公開不要だった。残り 13 件のうち 8 件は `dependencies` の範囲が変わっていた。

### 連鎖の大きな上流（2026-11-24 の試算）

当時の依存関係で、各起点だけを変更した場合の更新対象数を試算した。依存の範囲はすべて最新にそろっていると仮定した。現在の公開判断については上の「現行のリリース計画での扱い」を参照。

| 起点 | 依存元の使い方 | 当時 | test-runtime をテスト専用に | 開発用の依存もすべて除く |
| --- | --- | --- | --- | --- |
| plus-editor-host | → test-runtime-blocks → test-runtime → 7 件の devDependencies | 50 | **3** | 3 |
| plus-editor-test-runtime | 7 件すべてテストだけ（`test/runtime/*.browser.ts` など） | 49 | **1** | 1 |
| vite-plugin-turbowarp-extension | 46 件すべて `vite.config.ts` だけ（ビルド専用） | 50 | 50 | **1** |
| extension-manifest | 38 件が devDependencies で、テストとビルド設定だけ。src で使うのは asset-cache と security-dialog | 48 | 48 | **5** |
| extension-data-editor | 25 件が devDependencies、9 件が dependencies | 38 | 38 | **13** |
| sb3-toolchain | 12 件が devDependencies（ビルド専用） | 14 | 14 | **4** |
| app-shell | 8 件が dependencies | 18 | 18 | 18 |
| camera-source | 実行時の依存と peer | 12 | 12 | 12 |
| named-data | 実行時の依存と peer | 10 | 10 | 10 |

「開発用の依存もすべて除く」は、test-runtime、data-editor、extension-manifest、vite-plugin、sb3-toolchain の devDependencies を、すべて公開の理由にしないと仮定した場合である。

### 方策 1　テスト専用の依存を宣言する（導入済み）

テストだけで使うファミリー内の `devDependencies` は、各リポジトリの `package.json` の `turbowarpPlus.testOnlyDependencies`（[#154](https://github.com/kubohiroya/turbowarp-plus-packages/pull/154)）か、[catalog.yaml](../catalog.yaml) の `overrides` にある各リポジトリの `testOnlyDependencies`（[#156](https://github.com/kubohiroya/turbowarp-plus-packages/pull/156)）に npm パッケージ名の配列で宣言する。両方の宣言が有効になる。

plus-editor-test-runtime をテストだけに使う 7 件は、すでに catalog.yaml に宣言してある。ここにまとめると、宣言のためだけに各リポジトリに未公開のコミットを作らずに済む。

`devDependencies` にない名前や、`dependencies`、`peerDependencies`、`optionalDependencies` にもある名前は[収集時の検査](../scripts/lib/dependencies.ts)でエラーになる。ビルドや公開する型定義に必要な依存はテスト専用にしない。

### 方策 2　依存更新後の成果物を比較する（導入済み）

vite-plugin、extension-manifest、sb3-toolchain などの更新は、ビルド結果を変えることがある。[#155](https://github.com/kubohiroya/turbowarp-plus-packages/pull/155) で準備・検証後に `npm pack` した内容を公開済みの版と比較するようにした。[#210](https://github.com/kubohiroya/turbowarp-plus-packages/pull/210) 以降は、同じ場合も依存の更新を main に残す。

[比較処理](../scripts/lib/release-equivalence.ts)は、`package.json` の `version`・`devDependencies`・`gitHead`、Markdown、`docs/` 以下を除外する。テキストでは自身の版と pnpm の格納先パスをそろえ、バイナリはバイト単位で比較する。通常の依存や peer・optional の範囲の変更、正規化後も残る `.d.ts` の差、成果物に埋め込まれた依存先の版の差は公開判断に影響する。

### 方策 3　data-editor を契約と実装に分ける

調査時の直接の依存元 34 件のうち、25 件は data-editor をテスト専用にでき、9 件は公開物で使う依存を contract と validation に移せると見込んだ。成果物の比較だけでは、利用者が公開された型を解決できない問題は残る。契約を独立させ、型定義が参照するパッケージを `dependencies` に明示する。

### 方策 4　テストを分ける

拡張機能のテストは、拡張機能の固定入力の定義（`FixedInputEditorOptions`）を data-editor の実装に通して動かしている（`createFixedInputEditor`、`EditorRegistry`、`createBlockEditorService`）。読み書き、検証、競合の扱い、ホストへの登録を確かめる、実装との結合テストである。

指定範囲が新しい版を含む場合、拡張機能のロックファイルが古い実装を指したままでもテストは通り得る。実装の変更による互換性の問題を公開前に見つけるため、テストを次の 2 つに分ける。

- **拡張機能の側の単体テスト。** contract と validation だけで書ける部分（`read`、`encode`、`validateCandidate` を直接呼ぶ）に寄せる。ホストへの登録は、契約の型に沿った小さな偽のホストで確かめる。偽のホストは contract のパッケージで用意する（テスト用の subpath）。
- **data-editor の側の結合テスト。** 拡張機能が公開した定義（`editor-schema` などの export）を data-editor の CI で読み込み、今の実装に通す。実装の変更が拡張機能を壊すことを、data-editor を公開する前に見つけられる。壊したときに直すのは data-editor の側であり、拡張機能を出し直す必要はない。

### 方策 5　実行時の依存（app-shell、camera-source、named-data、yaml-json）

実行時にも使う依存はテスト専用にできない。例えば `editor-schema` が data-editor の `/schema` を実行時に import する場合、指定範囲内の更新には通常、下限の変更は要らない。範囲を書き換えると、bundle のコードが同じでも公開する `package.json` に差が生じる。

## 分離案の進め方

方策 1・2 は導入済みである。以下は契約の分離とテストの移行に向けた提案である。

1. **境界を作る。** data-editor のリポジトリの中で、拡張機能の型をホストの型から切り出し、contract と validation にあたるファイルへ分ける。公開物には変化がない。
2. **contract と validation を作る。** 新しいパッケージとして公開し、data-editor はそれに依存して再 export する。data-editor の利用側には変化がない。
3. **依存元を移す。** 拡張機能の src と公開する型定義の参照を contract と validation に替える。利用側で型を解決できることを確認する。
4. **テストを移す。** 方策 4 に沿って結合テストを整える。data-editor の実装をテストだけで使うようになった依存元から、方策 1 の宣言を追加する。
5. **再 export をやめる。** 利用側の移行が完了した後、互換性を確認して再 export を終了する。

## 分離に向けて決めること

1. contract と validation のパッケージ名と置き場所。
   - 名前の案: `@kubohiroya/turbowarp-extension-data-editor-contract`、`@kubohiroya/turbowarp-extension-data-editor-validation`。
   - 置き場所: 新しいリポジトリにするか、data-editor のリポジトリから複数のパッケージを出すか。executor は 1 リポジトリ = 1 パッケージを前提にしているので、新しいリポジトリのほうが手間が少ない。
2. contract と validation の初版を 0.1.0 から始めるか、data-editor の版にそろえるか（当初案は 0.11 系）。
