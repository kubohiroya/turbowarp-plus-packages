# 公式サイトの Plus Editor 用デモ

[Issue #237](https://github.com/kubohiroya/turbowarp-plus-packages/issues/237) で、拡張の実行確認が表示された38件のデモを版固定しました。配布元の SB3 と各拡張の npm パッケージは変更しません。

このうち次の7件は固定を外し、配布元の SB3 を使います。これらの拡張は、起動時のフラグ（`BINARY_DATA_MVP` など）を立てないとブロックを登録しません。元作品は拡張の JS を「読み込む間だけフラグを立てる」包みに入れて同梱しています。公式の npm 配布物に置き換えるとこの包みが外れ、ブロックが未定義になります。各拡張は、この包み付きのビルド（`dist/*.startup-flags.js`）を同じ版の `variants` として公開し、公式カタログにハッシュを載せています。そのため、元作品はカタログに載った版である限り、Plus Editor で権限確認なしに開けます。拡張の新版を出したら、元作品もその版の包み付きビルドで作り直します。

- binary-data、document-data、named-data、structured-data
- realtime-motion-capture、webrtc-qrcode-pairing、time-space-sync

起動時のフラグが必要な拡張は版固定の対象にしません。新たに加える場合は、拡張側で包み付きのビルドを `variants` として公開します。

## 配布方法

[固定記録](lock.json)のキーは `https://kubohiroya.github.io/` からの相対パスです。登録されたデモは、このサイトの `site/demos/` 以下の同じパスから配布します。各項目には元作品の `sourceSHA256`、配布用 SB3 の `sha256`、拡張 ID ごとの固定版を記録します。サイトの収集処理は配布用 SB3 のハッシュを照合します。カタログの更新やサイトの定期ビルドで固定版は変更されません。

配布用 SB3 の `turboWarpPlus.extensions` に、公式の版付き npm 配布 URL と JS の SHA-256 を記録します。実行モードは Plus Editor の公式拡張の既定と同じ `unsandboxed` です。作品に含まれる拡張間の依存順はカタログに従います。TurboWarp 公式ギャラリーの Temporary Variables への参照は元のままです。初回の読み込みにはネットワーク接続が必要です。[公式の権限確認方針](../docs/editor-extension-catalog.md#公式機能拡張の権限確認)とブラウザーの機器使用許可は引き続き適用されます。

## デモ1件の更新

1. 元の SB3 を確認し、[公開カタログ](https://kubohiroya.github.io/turbowarp-plus-packages/extensions-v1.json) を保存します。既存の固定版を再現するときは、その版を掲載した時点のカタログを使います。
2. 公式配布物の SHA-256 とカタログの一致、対象のブロックと実行モードの互換性を確認し、リポジトリのルートから Python 3 で対象と版を指定します。複数の公式拡張があれば、すべての `ID=版` を列挙します。

```sh
python3 demos/pin.py turbowarp-text-lines/samples/lines-to-list.sb3 \
  /tmp/lines-to-list.sb3 /tmp/extensions-v1.json kubohiroyatextlines=0.8.3
```

3. 開いたときの画面を整えます。各スプライトとステージのスクリプトを、エディターの「きれいにする」と同じ位置に並べ、ステージのコードタブを自由配置で選んだ状態にします。画面の状態は Plus Editor が読む `tw-plus/workspace.json` に保存します。座標は、ローカルでビルドした TurboWarp 系エディター（`editor.html` を含むフォルダ）で各ターゲットに「きれいにする」を実行して取得します。

```sh
python3 demos/initial-view.py --prepare /tmp/demos-loadable
node demos/clean-up-positions.mjs ../scratch-gui/build /tmp/demos-loadable > /tmp/positions.json
python3 demos/initial-view.py /tmp/positions.json
```

   `--prepare` は全件の読み込み用コピーを作ります。1件だけ更新するときは、そのコピーだけを残したフォルダを渡します。`initial-view.py` は座標を反映し、`lock.json` の `sha256` を更新します。

4. 固定記録と生成した SB3 を一緒に変更します。元作品と素材、ブロック、拡張以外の設定が一致することを確認し、`node --import tsx --test test/demos.test.ts test/render-demos.test.ts` を実行します。
5. 新規ブラウザーでデモから作品を開き、権限確認なしで読み込まれ、使用する拡張が登録され、ステージの自由配置が選ばれていることを確認します。

切り戻す場合は、対象の固定記録と SB3 を同じコミットから復元します。元の配布元へのリンクに戻す場合は、対象の固定記録とこのサイトの配布用 SB3 を一緒に削除します。
