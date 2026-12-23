# プラとモコの統合用語索引

[統合索引](https://kubohiroya.github.io/turbowarp-plus-packages/glossary.html) では、用語・読み・別名から検索し、講座を選んで説明箇所に移動できます。「複数講座に登場」を選ぶと、各講座の定義を比較できます。講座名による絞り込み後も比較先は残し、選んだ講座を縦線で示します。

## 初版の照合（14講座）

全14講座の571項目で、Unicodeの正規化・大文字小文字の統一・空白、中黒、ハイフンの除去後に複数の項目が重なる見出しは83組でした。語義と別表記を確認した結果、統合後は426項目、うち複数講座で扱うものは95項目です。講座別の説明にはその講座固有の例や画面名を残しています。

| 確認対象 | 編集方針 |
| --- | --- |
| 初期化、main、ステージ、クローン | 状態とGit、ブランチと計算方式、実行領域とGit操作、スプライトの分身と複製操作を区別 |
| id と ID、frame とフレーム | プログラム中の表記を保持し、対象や計測単位を明記 |
| push・fetch・pull、PR、CI | 日本語と英語、略称のどちらでも同じ項目を検索可能にする |
| 機能拡張と拡張、帽子とハット | 画面上の呼称や会話中の略称を別名として保持 |
| 引数、テスト、認証、AIエージェント | 入力欄と値、自動テストと一般のテスト、本人確認と認可、サービス名と機能を区別 |
| HEAD、マージコミット、main、origin | 作業位置とコミット、親コミットとブランチを区別。名前の慣例を必須条件として扱わない |
| デバッガー、ブレークポイント、メッセージ、グローバル変数、クローン、PR | 講座間で長音と略称の読みを調整。PRは「ぷるりくえすと」でも検索可能 |
| 動的割当と dynamic | 同じ講座の用語と実験ラベル。両方の参照先を残し、講座数は1と数える |

## データと更新手順

- 各講座の正本は各リポジトリの story/glossary.yml または story/terms.tsv。公開索引から見出し、読み、定義、最初の説明箇所を抽出します。講座側のIDは変更しません。
- sources.json は公開内容のスナップショットです。各行は講座、用語ID、見出し、読み、定義、会話または機能ガイドへの相対リンクです。
- review.json の senses は講座とIDによる語義の指定、aliases は同じ語義への表記の対応、entries は確認済みの定義・読み・別名・固定リンク用のキーです。レビュー対象の項目が変わった場合は検査が停止します。
- 取得・編集時にリポジトリ直下で `npm run glossary:refresh` を実行し、差分を確認します。オフラインでは `npm run glossary:refresh -- /path/to/snapshots` で各講座のディレクトリに置いた glossary.html を読み込めます。
- 語義を確認し、既存のキーを維持して review.json を更新します。reviewed は該当する各行の先頭5列を sources.json 順に並べた配列を JSON.stringify し、UTF-8でSHA-256を計算した値です。確認前の自動更新は行いません。
- `npm run glossary:check` で照合を検査し、`node scripts/course-glossary.mjs --live` で公開索引の内容と全リンク先のIDを確認します。通常の `npm run render` は保存されたデータから site/glossary.html を再生成します。

## 単元別索引とカリキュラム

[単元・学習基準から探す](https://kubohiroya.github.io/turbowarp-plus-packages/glossary-lessons.html) はリファクタリングを加えた15講座を対象とします。597項目を432見出しにまとめ、うち102見出しが複数講座に登場します。388見出しが196単元に登場し、残りは機能ガイドから参照できます。パレット、ハットは既存の見出しに別名としてまとめました。

- glossary:refresh は occurrences.json に用語ごとの各単元最初の登場箇所、lesson-titles.json に講座と単元IDに対応する番号・題名も保存します。統合した別名が同じ単元にある場合は講座索引の先の項目を優先します。
- [対応表の参照版](https://github.com/kubohiroya/turbowarp-plus-curriculum/tree/6e49f25c123d978a92f2e9f2443123ec1604a83a) と公開する教育課程の版を揃えています。通常の196単元と観察実習2単元に34の基準項目への部分対応243件があります。単元の課題に関する対応であり、用語単位の認定や学習者の達成を示しません。
- 更新時は curriculum の対象コミットをクリーンな状態でチェックアウトし、テスト後にここで `node scripts/glossary-curriculum.mjs --import ../turbowarp-plus-curriculum` を実行します。curriculum.json の差分・根拠・参照版と上記件数を確認し、`npm run glossary:check` で結合とリンクを検査します。通常は `npm run render` で両ページを生成します。

- 更新時は .github/workflows/pages.yml のカリキュラムの ref も同じ版に合わせてください。学習経路の絞り込みは対応表の単元順を保持します。

## 学習経路と単元の補足

[Git応用編](https://kubohiroya.github.io/turbowarp-plus-packages/glossary-lessons.html?path=git-applied) と[配列の観察実習](https://kubohiroya.github.io/turbowarp-plus-packages/glossary-lessons.html?path=array-inspection)を含む10経路を選べます。GitHub Actions、GitHub Pages、YAML は入門講座の固定リンクを維持し、テンプレートを新しい見出しとして追加しました。[入門の応用課題26単元](https://kubohiroya.github.io/turbowarp-plus-packages/glossary-lessons.html?item=transfer) は教材と同じ課題文を表示します。

- 並列の第2〜15単元は台本の題名と course.tsv の各行を照合し、教育課程の対応表に移しました。
- 紙芝居の第7〜25単元はブロック台本と blocks/assessment-checks.json を照合し、処理の構成、読み手の操作、映像・音の表現のうち課題の中心となる分野を選びました。
- 入門の26単元は、練習用コピーでの応用課題とその記録を実施する場合に限り、J17-CSの分野に部分対応します。基本操作の確認だけで個別の到達目標を達成したとはみなしません。
- 入門の story/transfer-checks.json を正本とし、教育課程の transfer から課題・記録項目・根拠を取り込みます。supplement.json は照合用の単元ID一覧です。更新時は課題の追加・削除を確認し、対象と出典を照合します。旧「対応未設定」のブックマークは同じ26単元に案内します。


## アルゴリズムとデータ構造講座の追加

16講座の633用語を465見出し（うち複数講座103）に統合した。新講座の36語は全15単元の台本アンカーに対応する。
リスト・状態の初期化・キューは既存の固定キーを維持し、Gitの初期化と区別する。
幅優先探索（BFS）・深さ優先探索（DFS）などの表記でも検索できる。
421見出しが211単元の会話に結び付く。2件の旧観察実習は補助教材として別扱いとする。
