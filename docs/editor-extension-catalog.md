# Editor用機能拡張カタログ

関連Issue: [#36](https://github.com/kubohiroya/turbowarp-plus-packages/issues/36)、
カテゴリ見出しの追加: [#38](https://github.com/kubohiroya/turbowarp-plus-packages/issues/38)、
一覧名・アイコンの統一: [#45](https://github.com/kubohiroya/turbowarp-plus-packages/issues/45)。
EditorのPlus一覧は、Pagesで配信する次のJSONをHTTPSで取得します。

`https://kubohiroya.github.io/turbowarp-plus-packages/extensions-v1.json`

`npm run collect` のあと `npm run editor:catalog` を実行すると、
`data/dashboard.json` と公開済みnpm成果物から `site/extensions-v1.json` を生成します。
Pages workflowおよび `build` / `build:no-thumbnails` に組み込み、ダッシュボードと
同じ `site/` を配信します。生成物はコミットしません。

一覧の生成後に `npm run editor:distribution` で失効済みの配布物を除き、版付き URL と SHA-256 を検査します。[版固定と配布の検証](../trust/README.md)を参照してください。

パッケージの依存更新は[手順書](release-executor.md)を参照してください。

## 公式機能拡張の権限確認

これは TurboWarp Plus 全体の統一ルールです。Plus Editor、Desktop、試験実行、単一 HTML の書き出し、講座の教材のすべてに適用します。

> **拡張がプラス公式のもので、そのバージョンが取り下げリストになければ、確認画面を出さない。**

- **プラス公式**：`extensions-v1.json` の `official` に ID とパッケージがあり、その npm パッケージで公開されたもの。導入対象の `extensions` から一時的に外れていても公式です。
- **取り下げリスト**：`extensions-v1.json` の `revoked`（元の記録は [`trust/revocations.json`](../trust/revocations.json)）。

次の違いでは確認画面を出しません。

- 版が古い、またはプレリリースである
- 参照の形が URL か、作品への埋め込みか、標準 TurboWarp と同じカスタム拡張か
- 本体か派生ビルドか、現在はファイルの置き場所が変わっているか
- サンドボックスの中で動かすか、外で動かすか

公式かどうかは、公開された内容との一致で判定します。拡張名や ID の自己申告だけでは公式としません。次の場合は公式と確かめられないため、確認画面が出ます。

- 公式の内容を別のコードで包んだり、一部を書き換えたりしたもの。**教材や作品に埋め込むときは、npm で公開されたファイルをそのまま使います。**
- npm で公開していない開発中の拡張
- `@latest` や GitHub Pages など、版を特定できない URL で参照しているもの
- 通信できず、公式の一覧や配布物を取得できないとき

公式以外の拡張を併用すると、その確認画面に公式拡張も並ぶことがあります。公式拡張に選択は求めません。

- カメラやマイクなどの利用時にブラウザーが求める許可は別に扱います。カタログ掲載によってこれらの利用を許可することはありません。

配布元の照合と失効時の扱いは[起動時の確認](../trust/README.md#起動時の確認)に従います。関連する作業は [Issue #234](https://github.com/kubohiroya/turbowarp-plus-packages/issues/234) を参照してください。

## JSON契約（v1）

```json
{
  "schemaVersion": 1,
  "revoked": [],
  "official": [{"id": "example", "package": "@owner/example"}],
  "generatedAt": "2026-10-28T00:00:00.000Z",
  "categories": [
    {"id": "data", "title": "Data & Documents", "titleJa": "データ・ドキュメント"}
  ],
  "extensions": [
    {
      "id": "example",
      "name": "Example",
      "version": "1.0.0",
      "package": "@owner/example",
      "repository": "https://github.com/owner/example",
      "docsURL": "https://owner.github.io/example/",
      "url": "https://cdn.jsdelivr.net/npm/@owner/example@1.0.0/dist/example.js",
      "sha256": "3f2ef438093c09c09eb402a8ecb13ffd706a839c2fbde11c5f2f3a9b3dc4f229",
      "category": "data",
      "description": "An example extension.",
      "descriptions": {"ja": "機能拡張の例です。"},
      "author": "Example Author",
      "authorURL": "https://author.example/",
      "license": "MPL-2.0",
      "banner": "https://cdn.jsdelivr.net/npm/@owner/example@1.0.0/assets/block-icon.svg",
      "unsandboxed": "required",
      "dependencies": []
    }
  ]
}
```

| フィールド | 意味 |
| --- | --- |
| `schemaVersion` | 数値の `1`。互換性のない変更は新しい版とURLに分けます。 |
| `generatedAt` | 元のdashboard収集日時（ISO 8601）。 |
| `categories` | `catalog.yaml` 由来のカテゴリ定義。`{id, title, titleJa?}` を収集結果の順序で保持します。説明文は含めません。 |
| `official` | 公式拡張の `{id, package}` の一覧。`extensions` から外したものも含みます。上の統一ルールの「プラス公式」の根拠です。 |
| `revoked` | 公開時に付与する失効済みの SHA-256 の配列です。該当するコードは旧版も含めて実行を拒否します。 |
| `extensions` | 読み込み可能な機能拡張の配列。配列順は依存順を保証しません。 |
| `id` / `name` | `id` は公開JS先頭の宣言コメント由来で、英数字かつ一意です。`name` は同コメント由来の表示名を、下記のファミリー表示規則で整えます。 |
| `version` / `package` | npm公開版の完全固定バージョンとパッケージ名。`package` はnpmのパッケージページへのリンクにも使用できます。 |
| `repository` | 対象リポジトリのHTTPS URL。 |
| `docsURL` | Pages APIで確認した公開ドキュメントのHTTPS URL。`pages.enabled` / `pages.live` がtrueでHTTP 200を確認できた場合だけ付与します。 |
| `url` | 完全固定npm版の読み込み用JSのHTTPS URL。 |
| `sha256` | `url` が返す JS のバイト列の SHA-256（小文字16進64桁）。公式配布物と読み込むコードの内容を照合するために使います。 |
| `variants` | 同じ版が提供する別ビルドの `{url, sha256}` の配列。 |
| `startup` | `url` のビルドが、起動時の設定なしではブロックを出さないときに付けます（`catalog.yaml` の `availability: setup`）。`startup.url` は、ブロックを有効にしたビルドです。`variants` のどれかを指し、`startupLink` のある拡張にだけ付けます（`startupLink.editorHold` に理由を書くと、付けません）。`startup.note` は、そのビルドでも使えない機能の説明 `{en, ja}` です。Editorは、追加の画面でこれを知らせ、`startup.url` があれば選べるようにします。旧Editorは無視します。 |
| `category` | `categories[].id` を参照するカテゴリID。新たに生成する全機能拡張に付与します。 |
| `description` / `descriptions` | 既定の説明とロケール別説明。宣言コメントを優先し、日本語がなければ同じnpm版の `README.ja.md` の要約を使用します。 |
| `author` / `license` | 製作者名とライセンス。製作者名は公開manifestの `author.name`（または文字列の名前）を優先し、なければ宣言コメントを使用します。 |
| `authorURL` | 公開manifestのオブジェクト形式 `author.url` に明示された製作者のHTTP/HTTPS URL。未指定なら省略します。 |
| `banner` | 下記の管理対象はファミリーサイト上の一覧用SVG。それ以外は宣言コメントのHTTPSバナーを使い、未指定なら同じnpm版の `assets/banner.svg`、`assets/banner.png`、`assets/block-icon.svg` の順で使用します。 |
| `unsandboxed` | `required` / `optional` / `not-needed` / `unknown`。宣言コメントの `true` / `false` は正規化し、未宣言や未知値は `unknown` にします。 |
| `dependencies` | 同カタログ内の機能拡張IDの配列。直接依存を列挙し、Editorが推移的にたどります。 |

説明・著者・ライセンス・バナーは取得元にない場合は省略します。
`docsURL` はPages設定・HTTPS・疎通を確認できなければ省略します。リポジトリ名からURLを
推測したり、Pages以外のhomepageやCDN JS URLで代用したりしません。元の `url` は
機能拡張の読み込み専用として維持します。UIは説明行のリンクに `docsURL`、GitHubアイコンに
`repository`、npmアイコンに `package` のnpmページを使い分けられます。
製作者リンクは同じ公開版manifestのオブジェクト形式 `author.url` だけを使用します。
`author.name` があれば製作者名にも使い、なければJSヘッダーの `Author`、`By` の順で
表示名を補います。ヘッダーのURL・文字列形式authorに埋め込まれたURL・GitHubプロフィール
の推測URLは使いません。HTTP/HTTPS以外・相対URL・資格情報付きURLは出力しません。
リンクがなければ製作者名だけを表示できます。
実行確認の省略とサンドボックスの設定は別に扱います。`unsandboxed` が `unknown` の場合、サンドボックス外での実行が必須とは推定しません。

`categories` と各機能拡張の `category` はv1への後方互換な追加です。
旧Editorは追加フィールドを無視して従来の一覧を表示できます。カテゴリ未対応の旧JSONも
引き続き利用できます。カテゴリ対応Editorは `categories` の配列順と見出しを使い、
日本語では `titleJa` があればそちらを表示します。空カテゴリをJSONに含めることは
ありますが、UIでは検索結果を含め表示対象の行があるカテゴリだけを表示します。
未分類の旧JSONには新しいカテゴリ情報を推測して付けません。

カテゴリIDは英数字で始まり、英数字・`_`・`-` のみを含められます。
生成処理はカテゴリIDの重複・不正ID・空見出し・指定された空の日本語見出し、
カテゴリ定義がある場合の未定義/欠落参照をエラーにします。
旧形式を組み立てるAPI呼出しはカテゴリ定義を省略できます。

### 表示分類とメタ機能拡張

`display` は任意です。従来の `extensions` と依存関係用の分類は変わりません。ダッシュボードと Plus Editor は `scripts/lib/extension-display.ts` から生成した以下の配列を共用します。

- `display.categories` の配列順と各分類の `extensions` の順が既定の表示順です。`title` と `titleJa` が表示名です。`palette` が真の分類だけに切替用パレットを用意します。`local` は Plus Editor 同梱の拡張で、配布物の取得先を持ちません。
- `display.meta` は ID、日英の名称と説明、版、作者、アイコン、主分類、直接収録する `members` を持ちます。メンバーには他のセットの ID も使えます。独自のブロックを提供するときは、その実行用拡張の ID を `runtime` に指定します。
- `display.packaging` は、HTML の書き出し先による違いを拡張の種類で示します。`standard` はカタログで配布する拡張で、標準の TurboWarp Packager が出力した HTML でも読み込めます。`plusOnly` は Plus Editor の実行環境に組み込む拡張です。標準の Packager では「Unknown extension」となり、作品全体が起動しません。表示分類とは別に `scripts/lib/extension-display.ts` の `plusOnly` で宣言します。すべての拡張は、どちらか一方に入ります。
- `standard` は、作品が拡張のコードか URL を標準の形（`extensionURLs`）で持つことが前提です。格納方式が「作品 JSON 内のデータ」なら満たします。ブロックごとの動作は保証しません。作品ごとの判定と実測の結果は[共通事項の案](project-capabilities-common.ja.md#4-配布-html-への経路)を参照してください。
- セットの選択時には実行用拡張とメンバーを展開し、各拡張の依存を加え、拡張 ID ごとに一度だけ読み込みます。セット ID は作品の拡張 ID に追加しません。配信対象から外れたメンバーがあれば、そのセットも除外します。

## 収録と依存の規則

### 安定版とプレリリース

通常配信用JSONは安定版を使います。npmの `latest` が安定版ならその指定を維持し、
rc等のプレリリースなら、その版より前の公開済み・非deprecatedな安定版から最新を選びます。
安定版がない場合は生成を停止します。ダッシュボード本体のnpm `latest` 表示は変更しません。

プレリリースを意図して試す場合だけ、起動時固定・既定OFFの
`TW_PLUS_EDITOR_CATALOG_PRERELEASE=1 npm run editor:catalog` を指定します。
読み取り箇所は `scripts/editor-catalog.ts` です。この場合はnpm `latest` の完全固定版を使います。
どちらのモードでも、公開manifestの依存条件・ID重複・欠落・循環の検査を維持します
（依存条件を満たさない機能拡張はカタログから外します）。
互換性がないrc版の組合せを許可するフラグではありません。

切戻しはフラグを外して再生成します。安定版選択自体を以前の動作へ戻す場合は、
この変更をrevertしてPagesを再配信します。

### ファミリーの一覧表示名

`@kubohiroya/turbowarp-*` の拡張だけ、一覧の表示名を `TurboWarp-*` 形式に揃えます。既存の `TurboWarp` 接頭辞を重ねず、単語間の空白と `/` をハイフンにします。大文字・小文字や製品固有の綴りは保持します。

| 公開JS内の名称 | 一覧の表示名 |
| --- | --- |
| Runtime Expression | TurboWarp-Runtime-Expression |
| WebUSB PaSoRi | TurboWarp-WebUSB-PaSoRi |
| ZXing | TurboWarp-ZXing |
| WebRTC Manual Pairing | TurboWarp-WebRTC-Manual-Pairing |
| TurboWarp YAML/JSON | TurboWarp-YAML-JSON |
| TurboWarp-A-Frame | TurboWarp-A-Frame |

既存の `Sesame`、`Pairing`、`ZXing`、`PaSoRi`、`A-Frame`、`UUID`、`AR`、`API` の表記は変更しません。他のownerや、この命名対象に属さないパッケージへ `TurboWarp` を付けることはありません。現時点で命名規則の例外はありません。将来、固有の製品名を保持すべき理由があれば、`EXTENSION_DISPLAY_NAME_EXCEPTIONS` に表示名と具体的な理由を記録します。理由が空の例外は生成エラーです。

これはカタログの表示名だけの整形です。拡張ID・npmパッケージ名・完全固定バージョン・JSの取得URL・依存関係・公開済みJSのバイト列は変更しません。

### 管理された一覧用アイコン

`scripts/lib/extension-branding.ts` の `CATALOG_ICON_REPOSITORIES` に列挙した拡張だけ、ファミリーサイトの `assets/extension-icons/<repository>.svg` を一覧画像として使用します。画像は各パッケージのブロックアイコンと同じSVGバイト列で管理します。対象外や他ownerのバナーは置き換えません。表示画像の更新はJSの固定版や読み込み許可を更新しません。

公開前の表示確認は、記録したカタログJSONから再現できます。

```sh
node --import tsx scripts/preview-editor-catalog.ts /absolute/path/catalog-before.json
```

このコマンドはネットワークを使わず、入力の生成日時・ID・npm版・JS URL・依存関係を保持して、名前と一覧画像だけを更新した `site/extensions-v1.json` を生成します。生成物はコミットしません。

`catalog.yaml` にあるパッケージのうち、収集結果に機能拡張宣言があり、npm公開済みで、
非推奨・アーカイブ・アプリ・ビルド用パッケージでないものを候補にします。
JSはnpmの完全固定版のファイル一覧から探し、`jsdelivr` / `unpkg` 指定を優先します。
`dist/` 直下のJS先頭に有効なIDと名称の宣言があるものだけを読み込み対象とします。
成果物のコードは実行しません。候補に有効なJSがない場合は生成を停止します。

依存は、同じ公開版の `package.json` の `dependencies`、`peerDependencies`、
`optionalDependencies` から取得します。このカタログの機能拡張への参照だけをIDへ
変換します。`devDependencies` と機能拡張でないライブラリは含めません。
optionalの機能拡張も一覧では自動選択の対象です。runtimeとpeerの両方に同じ名前が
あれば両方のレンジを検証し、IDは重複させません。

ID・パッケージ重複、公開manifestの名前/版不一致、既知だが収録されていない拡張への
依存、循環、HTTPSでないメタデータURL、取得失敗があればビルドを失敗させます。
途中までのカタログをPagesへ公開しません。

依存バージョン範囲外は例外です。依存先の選ばれた版が範囲外になる機能拡張は、
ビルドを止めずにカタログから外します。外した機能拡張に依存する機能拡張も、連鎖して外します。
外したものは、実行ログに理由とともに警告として出ます。

範囲外は、ファミリーの連鎖リリースの途中（上流が先に新しい版を出し、依存元がまだ出ていない）や、
安定版カタログがプレリリースの前の安定版を選んだときに起きます。1件のためにダッシュボード全体の
公開を止めないためです。依存を欠いたまま載せることはしません。Editorは作品の拡張を全件揃えて
読み込むので、満たせない依存を持つ項目は載せても使えないからです。
外した機能拡張は、依存先との範囲が揃った次のビルドで自動的に戻ります。

範囲が揃っていても、まだカタログに載せない機能拡張は `catalog.yaml` の `overrides` に
`editorCatalogHold: <理由>` を書いて保留します。保留したものも同じように外し、依存元も連鎖して外します。
ログの理由は `held: <理由>` です。保留はダッシュボードの一覧やnpmの公開には影響しません。
戻すときは `editorCatalogHold` を消します。理由が空の保留は `catalog.yaml` の読み込みエラーです。

## 取得に失敗したときのふるまい

関連Issue: [#72](https://github.com/kubohiroya/turbowarp-plus-packages/issues/72)。

`npm run editor:catalog` は1パッケージごとに公開成果物を取得します。CDNや
レジストリへの一時的な接続失敗は数回まで再試行して吸収し（接続不可・429・5xx のみ。
404 は「無い」という答えなので再試行しません）、同じパッケージのために並走している
リクエストは、片方が最終的に失敗した時点で中止します。

再試行しても読めなかったパッケージは、**前回公開したエントリをそのまま引き継ぎます**。
落ちた1件を単に除外することはできません。拡張間の依存を検証しているため、除外すると
それに依存する拡張の組み立てが失敗し、Editor側も作品の拡張を全件揃えて読み込むためです。

引き継ぎは猶予期間であって恒久的な代替ではありません。**連続3回**まで引き継ぎ、
それを超えたらビルドを失敗させます。そこまで続く失敗は一時的な事象ではなく、
人が直すべき問題だからです。一度も公開できていないパッケージには引き継ぐものが
無いため、その場で失敗します。取得に成功すれば連続失敗の記録は消えます。

引き継ぎの元は `data/extension-catalog-state.json` です。公開する
`extensions-v1.json` とは別のファイルで、こちらは配信しません。JSON契約には
引き継ぎの痕跡を残しません。Pages workflowがサムネイルと同じ要領でActionsキャッシュから
復元します。初回実行・キャッシュ失効・内容が解釈できない場合は引き継ぎ元が無いものとして
扱い、読めないパッケージがあればビルドを失敗させます。引き継いだパッケージは
実行ログに警告として出ます。

引き継いだエントリのうち、カテゴリと `docsURL` は `data/dashboard.json` から読み直します。
いずれも取得を伴わない手元の情報であり、古い写しを残す理由がないためです。
バージョン・URL・SHA-256・名前・説明・バナーは前回の値を保ちます。

## 検証と切戻し

```bash
npm run typecheck
node --import tsx --test test/extension-catalog.test.ts
npm run editor:catalog
```

公開後は上記HTTPS URLのHTTP応答とJSONの `schemaVersion`、IDの一意性、依存参照を
確認し、Editorからのクロスオリジン取得を確認します。ローカル生成だけでは新URLの
公開完了を確認できません。

カテゴリ追加の検証では、`catalog.yaml` と同じ順序・見出しが出力されること、全行の
カテゴリ参照が解決すること、カテゴリ追加前後で既存の収録拡張・URL・依存グラフが
変わらないことを確認します。

Editor側のPlusフラグをOFFにして再読み込みすると使用を停止できます。
生成処理の切戻しは、このIssueの生成スクリプト・npm scripts・Pages workflowの差分を
revertします。既存のダッシュボード表示・集計JSONは変更しません。

## リソース利用の宣言

公開した `package.json` の `turbowarpExtension.resourceDeclaration` を既存のmanifestパッケージ（0.6.0以降）で検証し、`extensions-v1.json` の各項目の `resourceDeclaration` へ保持します。宣言がない旧版には欄を足しません。明示的な空配列と未宣言を区別し、不正な版・種類・条件・通信内容は生成時に拒否します。取得失敗時の既存の控えを使う場合も、その控えの対象版と宣言を一緒に保持します。

ダッシュボードは生成済みカタログを読み、Editorの追加・有効化確認と同じ公開版の宣言を表示します。リポジトリHEADの宣言をnpm配布済みコードの宣言として混ぜません。宣言の対象パッケージ・版も表示します。アイコンにはラベルを付け、条件・用途・連携先・通信方向と内容を展開して読めます。未宣言の旧版を安全と判定したり、宣言から実行許可を付与したりはしません。

導入順は共通契約 → 各拡張の宣言 → カタログ/ダッシュボードとsecurity-dialog → Editorの依存固定です。公開を伴わない開発では、ローカルworkspace/成果物で接続し、存在しない公開tarballのintegrityやローカル絶対パスを製品lockfileへ書きません。公開済みの各拡張に宣言が届くまでは、その版は未申告と表示します。切り戻しは表示・運搬の変更を戻し、必要に応じて旧依存へ固定します。作品やブラウザ権限の移行はありません。

リソース欄は通常アイコンのみです。クリックやEnter/Spaceでラベル・説明を展開・縮約します。縮約時もアクセシブルな名称を維持し、対象版の補足は展開時に表示します。
