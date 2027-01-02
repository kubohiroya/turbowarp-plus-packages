# Plus Editor の同梱ブロックと同時負荷の試験

[Epic #442](https://github.com/kubohiroya/turbowarp-plus-packages/issues/442) と [#447](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447) の開発用試験です。分類と保存用 ID は[共通事項](../../docs/project-capabilities-common.ja.md)にまとめています。

## 準備

1. Workbench、Guide、Recorder、Chat の候補を組み込んだ Plus Editor を用意します。ビルド時に `TW_PLUS_PROJECT_CHAT_RELAY_ORIGIN=http://127.0.0.1:8964` を渡します。共同編集用の中継と同じホストは指定できません。
2. GUI、拡張ランタイム、Plus Packager を同じビルドから配信します。ホストは `127.0.0.1` に限定します。試験用のステージに個人情報を置かないでください。
3. Plus Editor Chat で依存をインストールして Worker をビルドします。ポート8964は試験が起動する専用 Worker のために空けておきます。ブラウザーには、Plus Editor 側でヘッドレスのタブ共有ができる Playwright Chromium と、Plus Packages 側で Chromium headless shell が必要です。

```sh
export SITE=http://127.0.0.1:8961/turbowarp-plus-editor/
export PLUS_EDITOR_DIR=/path/to/turbowarp-plus-editor
export PLUS_CHAT_DIR=/path/to/turbowarp-plus-editor-chat
node test/compat/host-blocks.mjs
node --import tsx test/compat/host-load.mjs
```

## 合格条件

- **組み込み5件**　ステージ配置、メッセージ照会、実行環境、区間録画、案内を使う作品を保存し、再読込します。案内役と案内先は別のスプライトです。拡張の配布コードを埋め込まず、Plus Packager の単一 HTML で起動できること、オフラインで外部要求が0件であること、コンパイラー両設定で結果が一致することを調べます。配布先では録画の準備が `UNAVAILABLE` となり、案内まで進みます。
- **同時負荷**　[公開版の検査](release.md)を通った12件の同じ配布物を2人分のブラウザー環境に読み込みます。保存した SB3 のハッシュを照合し、再読込後に双方が別窓で同意します。テスト用タブだけを無音で録画し、両方の窓で録画通知を確認します。
- **受信先が満杯のとき**　同時実行1、待ち行列0の受信先で録画開始の通知を保留します。100回の書き込みと1回の送信を3組実行し、計測300件、未配信通知300件、チャット履歴・表示各3件、録画完了を照合します。未配信数は通知に限ります。300件は計測回数で、履歴の保持件数とは区別します。
- **再実行**　計測通知の解除と退室で登録は4件から2件になります。全停止で旧窓口が無効になり、登録0件、録画は `idle` になります。緑の旗で再開し、計測・録画の通知を再登録して1回の書き込みが1回だけ届くこと、再停止で登録が残らないことを確認します。

同時負荷では試験コードが VM のブロック処理を呼び出し、受信先の処理時間を制御します。通信はローカルの暗号化必須 Worker を通ります。本番中継、OS の保存画面、実機入力は試験範囲に含めません。

## 切り戻し

中継先の指定を外して再ビルドすると作品用通信を無効にできます。同梱機能を切り戻す場合は、Plus Editor の登録処理と依存固定を同時に直前の構成に戻します。新しい ID を使った作品は保存してある原本を保持し、対応する Plus Editor で開きます。
