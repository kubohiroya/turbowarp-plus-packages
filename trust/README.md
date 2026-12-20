# 公式拡張の信頼履歴

[Issue #221](https://github.com/kubohiroya/turbowarp-plus-packages/issues/221) で、拡張一覧の更新に伴って既存作品が再び確認を求められる問題を扱います。

## 配布と照合

| ファイル | 役割 |
| --- | --- |
| `site/extensions-v1.json` | 新規導入用。選択した版とビルド、依存、表示情報、リソース宣言を掲載します。 |
| `trust/restored.json` | 過去の公式配信から復元した初期データ。Git で管理します。 |
| `trust/revocations.json` | 明示的に信頼を取り消す SHA-256 と理由を Git で管理します。 |
| `site/extension-trust-v1.json` | Plus Editor とパッケージ化の照合専用。前回の履歴に、配布する全拡張の本体と `variants` を加え、取り消しを反映します。 |

照合対象は公式 npm の版固定 URL とコードの SHA-256 です。作品への埋め込みはコードの一致で判定します。作品の配布元、拡張 ID、バージョン名だけで許可しません。同一コードは他の作品でも確認が省略されます。履歴の `extensionId` が拡張の元の ID、`run` が根拠となる配信回です。読み取り側の ID 重複禁止と別ビルド数の上限に合わせ、URL ごとに独立した行を作ります。`id` はこのファイル内の行識別子です。

## 復元の根拠と範囲

- SHA-256 掲載を始めた [#69](https://github.com/kubohiroya/turbowarp-plus-packages/pull/69) 以降、2026-12-19 14:36 UTC までの main の Pages 成功ログ182回を調査しました。
- [11月20日](https://github.com/kubohiroya/turbowarp-plus-packages/actions/runs/44659092955) から [12月19日](https://github.com/kubohiroya/turbowarp-plus-packages/actions/runs/50499505345) まで、取得できた125回の `dashboard-data` の `dashboard.json` を使いました。11月1〜19日の57回は入力が残っていません。この期間にしか配信されなかったコードの網羅性は保証できません。
- 各回の収集対象・npm 版に対して、[カタログ生成処理](../scripts/lib/extension-catalog.ts) の安定版選択、ヘッダー識別、ビルド宣言と重複排除を適用し、版固定の JS を取得して SHA-256 を計算しました。ログの `left out` を除外し、`carried over` は前の回の記録を使用しました。125回すべてで出力件数が一致し、Pages 成果物も残った4回では URL・ID・SHA-256 が全件一致しました。
- 入力が失効した57回については依存判定ログの `the catalog has` で明記された7組を再照合しました。同じ回の除外対象を除き、上記125回と重複しない [Camera Source 0.23.0](https://github.com/kubohiroya/turbowarp-plus-packages/actions/runs/42542105434)、[同 0.23.1](https://github.com/kubohiroya/turbowarp-plus-packages/actions/runs/43139742441)、[Named Functions 0.4.0](https://github.com/kubohiroya/turbowarp-plus-packages/actions/runs/42604638220) を追加しました。
- 復元結果は46パッケージ、47個の拡張 ID、347組のパッケージと版、865 URL、697種類の SHA-256 です。旧名称の JSQR を含みます。同じ URL は照合できた代表の回を記録しました。各回の記録は `https://github.com/kubohiroya/turbowarp-plus-packages/actions/runs/<run>` で確認できます。
- 欠落分を追加するときは当時の配信 JSON または配信入力とログを入手し、版固定の成果物と照合して根拠の回を記録してください。npm の公開日や作品内の自己申告からの推定、ローカル試作のハッシュは登録しません。

## 更新・取り消し

1. Pages は main の前回成功時の履歴を Actions 成果物から読みます。期限切れの場合は公開中の履歴と成功回の ID を照合します。移行前のソースからの初回だけ公開中の配布一覧を取り込みます。履歴を復元できないときは配信を停止し、最後の成功回とバックアップを確認します。空の履歴で再開しません。
2. 新版の配信、掲載保留、依存関係による除外、取得失敗時のキャッシュ消失でも過去の記録を残します。異なるコードが同一 URL を名乗る場合は生成を停止します。
3. 取り消す場合は `trust/revocations.json` に `{"sha256":"対象コードの小文字16進64桁","reason":"理由と根拠の Issue"}` を追加して再配信します。同じ SHA-256 の別 URL も対象です。新規導入の一覧でも該当ビルドを除外し、本体を取り消した場合はそれに依存する項目の掲載も保留します。依存しているだけのコードの信頼履歴は残します。取り消し記録も引き継ぐため、後から設定を削除しても再許可されません。再読み込み後に確認画面が出ることを検証します。既に実行中のコードや出力済みの単一 HTML には遡及しません。

## 検証と切り戻し

- `node --import tsx --test test/extension-catalog.test.ts test/extension-trust.test.ts` と `npm run typecheck` を実行します。ローカルでは `npm run collect` → `npm run editor:catalog` → `npm run editor:trust` の順です。ローカルの履歴は公開時に取り込みません。
- 配信は履歴ファイルを先に公開し、取得と件数を確認してから Plus Editor の参照先を切り替えます。新規導入の一覧に旧版が混ざらず、過去の作品は確認なしで開け、変更済みコードと失効済みコードは確認対象になることを確認します。
- 切り戻す場合は直近の成功回の履歴と取り消し記録を退避します。取り消したコードが配布一覧にないことを確かめて Plus Editor の結線を戻します。該当コードが残っているときはその配布を先に保留します。履歴の配信を維持し、生成側の修正後も退避済みの記録を引き継ぎます。

## 安定版リリースの自動検出

[公式拡張の監視](../.github/workflows/extension-releases.yml) は、配信済みの公式拡張候補と npm の安定版 `latest` を5分間隔で比較します。GitHub Actions の混雑で検出が遅れる場合があります。新しい拡張は通常のカタログ収集で対象に加わります。個別の拡張リポジトリに通知用の権限やトークンを追加する必要はありません。

1. 変更があれば既存の `pages.yml` を main で起動します。配信中は重複起動を避けます。監視で得た npm の値は再収集の判断にだけ使い、信頼するコードは従来の公式カタログで選びます。
2. 配信ごとに `extension-releases-v1.json` に照合対象の版、配信番号、カタログと信頼履歴のダイジェストを記録します。CDN の一時障害で旧版を再利用したときは旧版を記録し、新版を次回も検出します。掲載保留、依存関係による除外、明示的な取り消しは維持します。
3. 配信成功後に公開中の3ファイルを取得し、配信番号、本体と各ビルドの URL・拡張 ID・SHA-256、失効、全体の一致を確認します。確認ジョブは再配信を直接起動しません。未反映の安定版が残った場合は次回の定期確認で再試行します。

短時間に複数版が連続公開された場合は、検出時点の安定版が対象です。講座などで特定の版を使うときは、教材公開前にその版の全埋め込みコードと公開履歴の一致を確認してください。公開情報の取得失敗や不一致が続くときは監視ログと Pages の最新成功回を調べ、必要に応じて既存の手動配信を実行します。

検証には `node --import tsx --test test/extension-releases.test.ts test/extension-trust.test.ts` を使います。切り戻す場合は「Check official extension releases」を無効化します。既存の定期・手動配信と配信済みの履歴・失効記録はそのまま維持できます。
