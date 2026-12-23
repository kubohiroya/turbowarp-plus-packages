# 公式拡張の版固定と配布の確認

作品は作成時に選んだ版付き URL と SHA-256 を保持します。新しい版を公開しても既存の作品は更新されません。紙芝居や講座で版を変更するときは、[対象と版を指定して固定する手順](../docs/release-executor.md)に従います。

## 配布する情報

- `extensions-v1.json` には導入できる現行版、各ビルドの URL と SHA-256、失効した SHA-256 の一覧 `revoked`、公式拡張の ID とパッケージの一覧 `official` を掲載します。
- `extension-releases-v1.json` に今回の Pages 実行番号、パッケージごとの版、配布カタログ全体の SHA-256 を記録します。旧版の許可を列挙するファイルは生成しません。
- 失効したビルドは `trust/revocations.json` に `sha256` と理由 `reason` を記録します。対象のビルドと導入できなくなった依存先を配布一覧から除きます。旧版を含む同じ内容の再使用も拒否するため、取り消し記録は残します。

## 起動時の確認

[TurboWarp Plus の統一ルール](../docs/editor-extension-catalog.md#公式機能拡張の権限確認)に従い、公式の拡張で、その版が取り下げられていなければ確認画面を出しません。以下の照合はエディターが自動で行います。

Plus Editor が認める npm スコープは `@kubohiroya` です。Loader 0.19.6 以降は、`official` と `extensions` から拡張 ID とパッケージの組を読みます。

- **URL で版を固定した作品**：その URL から取得した内容の SHA-256 と照合します。ブラウザーに作品のキャッシュがあっても同じ条件です。
- **埋め込んだ作品**：取得元の記録がないため、jsDelivr が公開する各版のファイル一覧から同じ SHA-256 の版を探し、その版の固定 URL から取得した内容と照合します。ファイル一覧の値だけでは許可しません。
- **現行カタログにないファイル**：先頭のコメントの `// ID:` が拡張 ID と一致する場合に限ります。

失効済みのコードは拒否します。公式と確かめられないコードは自動許可しません。

## リリースの完了条件

1. `npm run editor:catalog` に続いて `npm run editor:distribution` で版付きの本体・派生ビルドと失効情報を確認します。Pages は `--publish` を指定します。
2. 公式拡張の安定版では、[リリース実行器](../docs/release-automation.ja.md) が公開先の実行番号、配布カタログ全体の SHA-256 と対象の版を確認します。配信遅れや旧版へのフォールバックがあれば `published` に留まり、下流の更新を保留します。成功した配信番号は `state.json` の `distributionRun` に記録します。
3. 回帰確認には `node --import tsx --test test/extension-distribution.test.ts test/extension-releases.test.ts test/bump-requests.test.ts test/pin-kamishibai.test.ts` を使います。

## 移行と切り戻し

先に対応する Loader を配布し、Plus Editor がその版を固定してから、配信側の旧履歴の生成を止めます。旧クライアントへの影響を確認し、移行直前の配信内容を退避してください。最初の Pages 更新後に配信検証を行ってからファミリーのリリースを再開します。

切り戻しは失効情報を維持し、旧クライアント向けの配信を復元してから Plus Editor の結線と依存版を戻します。作品の固定版と保存済みのリリースは変更しません。
