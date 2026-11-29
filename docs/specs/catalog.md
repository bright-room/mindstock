# catalog(カタログ)機能仕様書

## 機能概要

catalog は、世帯が在庫管理したい商品を追加するときの入力補助として、JAN(13 桁バーコード)と商品名の対応辞書を提供する機能である。提供する操作は 2 つだけで、どちらも参照系。

1. **名前でカタログ商品を検索する** — 入力文字列を名前に含むカタログ商品を、最大 N 件返す。
2. **JAN でカタログ商品を照会する** — 1 件のカタログ商品を返す。無ければ `404`。

カタログは世帯に属さないグローバルな辞書で、`catalog_items` テーブルに世帯 ID 列が無い。カタログ商品を世帯の商品として登録する「採用」は inventory コンテキスト(`POST /api/households/{householdId}/products/adoptions`)の責務で、catalog は採用時に商品情報を解決される側に回る(関連コンテキスト参照: inventory。詳細は [inventory.md](inventory.md))。

**現行の実装には、カタログへ商品を入れる手段が一つも無い。** 初期データの投入も、外部の商品 API からの取り込みも、利用者による登録・編集もない。したがって `catalog_items` は常に空で、検索は常に空の一覧を、JAN の照会は常に `404` を返す(フェーズ 3 申し送り「仕様として残した既知事項」)。以前の実装にあった外部商品 API へのフォールバックと結果のキャッシュは、現行に存在しない。

関連コンテキスト参照: barcode(`JAN`)、resident(登録済みであることの確認)、inventory(採用・独自追加)。

## ユースケース

### UC-CAT-1: 名前でカタログ商品を検索する

- **アクター**: 登録済みの居住者(世帯への所属は問わない)
- **基本フロー**:
  1. 利用者が商品追加画面(`AddProductPage`)の検索欄に文字列を入力する。
  2. フロントエンドが入力を trim し、300ms 待って(デバウンス)から、空でなく JAN としても解釈できなければ `GET /api/catalog/items?q=…&limit=20` を呼ぶ(クエリキー `["catalog-search", 検索語]`。上限は画面で 20 固定)。
  3. `Handler.SearchCatalog` が `RequireRegistered` で登録済みを確かめ、`catalog.NewQuery` で検索語を、`catalog.NewSearchLimit` で件数上限を検証して `Service.Search` を呼ぶ。`limit` を省略すると 20 件になる。
  4. `CatalogRepository.Search` が `catalog_items` の `name` に対し、大文字小文字を区別しない部分一致(`ILIKE`)で検索し、`name`・`id` の昇順で最大 `limit` 件を返す。検索語の `\` `%` `_` は文字どおりに扱う(ワイルドカードにならない)。
  5. `200` と `CatalogItemList {items}` が返る。画面は結果を一覧にし、利用者が 1 件選ぶと採用フォームへ進む。
- **代替・例外フロー**:
  - 入力が trim 後に空 → 画面は API を呼ばず、候補を出さない。
  - 入力が 13 桁の有効な JAN(UC-CAT-2) → 画面は名前検索を呼ばない。
  - 該当なし → `200` で `items` が空配列(`null` にしない)。エラーにはならない。画面は検索語があるあいだ「『…』を世帯に追加」の行を出し、独自追加へ進める(関連コンテキスト参照: inventory)。
  - 検索語が trim 後 61 文字以上 → `domain.ErrValidation` → `400`(`code: validation`)。画面は長さを事前に検証せず、候補が表示されないだけになる。
  - `limit` が 1〜100 の範囲外、または整数でない → `400`。
  - 未登録の居住者 → `403`(`code: not_registered`)。トークンが無い・無効 → `401`。
  - **現行は常に該当なし**(カタログが空のため)。画面は独自追加の行だけを出す。

### UC-CAT-2: JAN でカタログ商品を照会する

- **アクター**: 登録済みの居住者(世帯への所属は問わない)
- **基本フロー**:
  1. 利用者が検索欄に 13 桁の数字を入力する。フロントエンドは trim 後の入力が EAN-13 として正しいとき(`parseJan`)、名前検索の代わりに「JANコード『…』で商品を探す」の行を出す。
  2. 利用者がその行を押すと、フロントエンドが `GET /api/catalog/items/by-jan/{jan}` を呼ぶ。画面は「JANコードから商品情報を取得中…」の表示になる。
  3. `Handler.LookupCatalogByJan` が登録済みを確かめ、`barcode.NewJAN` で検証して `Service.LookupByJAN` を呼ぶ。
  4. `CatalogRepository.FindByJAN` が `catalog_items` を JAN で引く。ヒットすれば `200` と `CatalogItem {id, jan, name}` が返り、画面は商品名を編集不可で示した採用フォームへ進む。
- **代替・例外フロー**:
  - カタログに無い → `domain.ErrNotFound` → `404`(`code: not_found`)。フロントエンドはこれをエラー扱いにせず、その JAN を読み取り専用で引き継いだ独自追加フォーム(商品名は空で編集可)へ進む。
  - JAN が 13 桁でない・数字でない・チェックディジット不正 → `domain.ErrValidation` → `400`。パスの JAN は trim しない(前後に空白があれば不正)。画面は `parseJan` で事前に弾くので、通常の操作では届かない。
  - `404` 以外の失敗 → 画面は「エラーが発生しました」と通知し、検索画面へ戻る。
  - 外部の商品 API へのフォールバックは**無い**。カタログに無ければ、ここで終わる。
  - **現行は常に `404`**(カタログが空のため)。実質、JAN を入力した利用者は必ず独自追加フォームへ進む。

### UC-CAT-3: カタログ商品を世帯の商品として採用する(関連コンテキスト)

- **アクター**: 対象世帯で在庫を編集できる居住者(`owner` / `member`。`viewer` は不可)
- **基本フロー**:
  1. 利用者が UC-CAT-1 / UC-CAT-2 で選んだカタログ商品に対し、単位と最低在庫を指定して確定する。
  2. フロントエンドが `POST /api/households/{householdId}/products/adoptions` に `{catalogItemId, unit, minimumStock}` を送る。
  3. 商品の `Service.Adopt` が在庫編集の権限を確かめ、`catalog.Repository.FindByID` でカタログ商品を引き、`product.Adopt` で名前と JAN をコピーした商品を作る。商品には由来としてカタログ商品 ID を記録する(`products.catalog_item_id`)。
- **代替・例外フロー**:
  - カタログ商品 ID が存在しない → `domain.ErrNotFound` → `404`。
  - 操作者が世帯のメンバーでない → `404`。メンバーだが `viewer` → `403`(`code: forbidden`)。
  - 同じ世帯に同一 JAN の商品が既にある(アーカイブ済みを含む) → `domain.ErrConflict` → `409`。
  - **現行はカタログが空なので、採用が成立する経路が無い**。商品は独自追加でだけ増える。
- 単位・最低在庫・商品状態などの詳細は [inventory.md](inventory.md) を参照。

## API

実装: `server/internal/http/catalog_handler.go`。定義: `api/openapi.yaml`。認証は Bearer JWT で、2 操作とも `RequireRegistered` を通る(未登録は `403 not_registered`)。世帯のメンバーであることは求めない。

| メソッド・パス | operationId | リクエスト | レスポンス | エラー |
|---|---|---|---|---|
| `GET /api/catalog/items` | `searchCatalog` | クエリ `q`(必須)、`limit`(任意、1〜100、既定 20) | `200` `CatalogItemList {items}` | `400 validation`(`q` が trim 後 1〜60 文字でない、`limit` が範囲外)/ `401 unauthorized` / `403 not_registered` / `500 internal` |
| `GET /api/catalog/items/by-jan/{jan}` | `lookupCatalogByJan` | パス `jan` | `200` `CatalogItem {id, jan, name}` | `400 validation`(JAN が不正)/ `401` / `403 not_registered` / `404 not_found`(カタログに無い)/ `500` |

- 書き込みの API は無い(カタログを作る・更新する・消す手段は提供していない)。
- カタログ商品を世帯の商品にする API は inventory 側の `adoptProduct`(`POST /api/households/{householdId}/products/adoptions`)。リクエストの `catalogItemId` で `CatalogItem.id` を指す。
- `CatalogItemList` の `items` は 0 件のとき空配列で返す。
- `q` の長さ・`limit` の範囲の検証は、登録済みの確認の後に行う。

## データモデル

### 集約: `catalog.Item`

`server/internal/domain/catalog/catalog.go`

```
Item
├── ID: catalog.ItemID(UUIDv7)
├── JAN: barcode.JAN
└── Name: catalog.ItemName
```

- 値型の struct。状態を変える操作を持たない(生成後に名前や JAN を変える手段が無い)。
- 世帯・単位・最低在庫・在庫数は持たない。
- `created_at` は集約に持たず、永続化の都合で `catalog_items.created_at` にだけ存在する。

**不変条件**:
- `JAN` は必須。カタログ商品は必ず JAN を持つ。
- `Name` は trim 後 1〜60 文字。
- `JAN` はカタログ全体で一意(DB の一意インデックスが保証する。ドメイン側の検査は無い)。

### 値オブジェクト

| 型 | 実体 | 不変条件・振る舞い | 違反時 |
|---|---|---|---|
| `catalog.ItemID` | `uuid.UUID` | `NewItemID()` が UUIDv7 を生成。`ParseItemID` で文字列から復元 | `ParseItemID` は不正な文字列で `domain.ErrValidation` |
| `catalog.ItemName` | `string` | 生成時に前後の空白を除く。除いた後 1〜60 文字(`utf8.RuneCountInString` で数える) | `domain.ErrValidation`(`catalog item name must be 1-60 characters`) |
| `catalog.Query` | `string` | 検索語。生成時に前後の空白を除く。除いた後 1〜60 文字(rune 数) | `domain.ErrValidation`(`search query must be 1-60 characters`) |
| `catalog.SearchLimit` | `int` | 1 以上 100 以下。`DefaultSearchLimit()` は 20 | `domain.ErrValidation`(`search limit must be 1-100`) |
| `barcode.JAN` | `string` | 13 桁・数字のみ・EAN-13 のチェックディジット一致。詳細は [barcode.md](barcode.md) | `domain.ErrValidation` |

`ItemName` と `Query` は構造体のフィールドが非公開で、`NewItemName` / `NewQuery` 経由でのみ作れる。

### DB テーブル(GORM モデル `catalogItemRow`、`infra/db/catalog.go`、`AutoMigrate`)

#### `catalog_items`

| カラム | 型 | 制約 |
|---|---|---|
| `id` | `uuid` | PRIMARY KEY |
| `jan` | `varchar(13)` | NOT NULL、一意インデックス |
| `name` | `varchar(60)` | NOT NULL |
| `created_at` | `timestamptz` | GORM が登録時に設定する |

- 世帯 ID の列は無い(グローバルな辞書)。`name` にインデックスは張っていない。
- アプリケーションはこのテーブルを読むだけで、書き込むコードは無い(行が入るのはテストの直接 INSERT だけ)。
- 商品側の `products.catalog_item_id`(NULL 可・外部キー制約なし)が採用元のカタログ商品を指す。書き込みは inventory が行う。

### 読み出し

`CatalogRepository.Search` は `name ILIKE '%検索語%' ESCAPE '\'` で絞り、`ORDER BY name, id`・`LIMIT limit` で返す(0 件なら空スライス)。`FindByJAN` / `FindByID` は 1 行を引き、無ければ `domain.ErrNotFound` をラップして返す。行から集約に復元するときも `barcode.NewJAN` / `catalog.NewItemName` を通すため、DB の値が不正なら `corrupt catalog item` エラー(`500`)になる。

### application 層インターフェース

`server/internal/app/catalog/repository.go`

| インターフェース・メソッド | 説明 |
|---|---|
| `Repository.Search(ctx, q, limit)` | 名前に `q` を含む商品を `name`, `id` の昇順で最大 `limit` 件返す。0 件なら空スライス |
| `Repository.FindByJAN(ctx, j)` | 無ければ `domain.ErrNotFound` |
| `Repository.FindByID(ctx, id)` | 無ければ `domain.ErrNotFound`。商品の `Service.Adopt` が使う |

`server/internal/app/catalog/service.go` の `Service` は `Search` と `LookupByJAN` を持ち、どちらも `Repository` へ素通しする。カタログは世帯に属さないので認可は要らず、トランザクションもイベントも使わない。

### フロントエンド

| 要素 | ファイル |
|---|---|
| 商品追加画面(検索・JAN 照会・採用・独自追加の 4 ステップ) | `web/src/features/catalog/AddProductPage.tsx` |
| JAN の判定(`parseJan`) | `web/src/features/catalog/jan.ts` |

## エラー・例外

### ドメインエラー

`server/internal/domain` のセンチネルエラー。`fmt.Errorf("%w: …")` でラップして返す。

| エラー | 発生条件 | 発生箇所 |
|---|---|---|
| `domain.ErrValidation` | 検索語が trim 後 1〜60 文字でない | `catalog.NewQuery` |
| `domain.ErrValidation` | 検索上限が 1〜100 でない | `catalog.NewSearchLimit` |
| `domain.ErrValidation` | JAN が 13 桁の数字でない / チェックディジット不正 | `barcode.NewJAN` |
| `domain.ErrValidation` | カタログ商品名が trim 後 1〜60 文字でない(DB の値の復元時) | `catalog.NewItemName` |
| `domain.ErrNotFound` | 指定 JAN のカタログ商品が無い | `CatalogRepository.FindByJAN` |
| `domain.ErrNotFound` | 指定 ID のカタログ商品が無い(採用で顕在化) | `CatalogRepository.FindByID` |
| `domain.ErrConflict` | 同一世帯に同一 JAN の商品が既にある(採用) | 商品の `Repository.Create`(inventory) |

catalog 専用のエラー型は無い。

### HTTP ステータスへの変換

`httpapi.WriteError`(`errors.go` の `classify`)がエラーを `{"code", "message"}` に変換する。catalog に関係するものは次のとおり。

| エラー | ステータス | `code` |
|---|---|---|
| `domain.ErrValidation`(`limit` の型不正を含む) | 400 | `validation` |
| 未登録セッション(`errNotRegistered`) | 403 | `not_registered` |
| `domain.ErrNotFound` | 404 | `not_found` |
| `domain.ErrConflict`(採用) | 409 | `conflict` |
| `domain.ErrUnauthenticated` | 401 | `unauthorized` |
| その他 | 500 | `internal` |

### フロントエンドでの扱い

- JAN 照会の `404` は、独自追加フォームへの切り替えとして扱う(エラー表示なし)。それ以外の失敗は「エラーが発生しました」と通知して検索画面へ戻る。
- 採用・独自追加の `409` は「このJANコードの商品はすでに在庫にあります。」と通知する。それ以外は「エラーが発生しました」。
- `401` は `createApi` の `onUnauthorized` がウェルカム画面へ遷移させる(関連コンテキスト参照: session)。

## 制約事項・要確認

### 仕様として確認できる制約

- **カタログの初期データは無い**。投入する経路も無いので、検索は常に空、JAN の照会は常に `404` になる(フェーズ 3 申し送り)。
- **外部の商品 API は使っていない**。以前の実装にあった「カタログに無い JAN を外部 API で照会し、取得できたものをキャッシュする」仕組みは、現行には無い。
- **カタログを更新する手段は無い**。商品名の訂正・削除も含め、利用者向けにも運用向けにも用意していない。
- 検索は名前の部分一致だけで、JAN による検索は名前検索とは別の照会(`by-jan`)になる。
- 検索結果の並びは `name`、`id` の昇順で決まる(以前の実装は並びが不定だった)。
- カタログの検索・照会は、登録済みであれば世帯に所属していなくても呼べる(未登録は `403 not_registered`)。
- カタログは `viewer` からも検索できる。商品を追加できないのは採用・独自追加の側(関連コンテキスト参照: inventory)。
- バーコードのカメラ読み取りは無い(関連コンテキスト参照: barcode)。

### 要確認

- **(要確認: カタログの供給方法)** 初期データを入れるのか、外部の商品 API を導入するのか、独自追加だけで運用するのかが決まっていない。決まるまで UC-CAT-1・UC-CAT-2・UC-CAT-3 は実質動かない。
- **(要確認: 検索性能)** `name` にインデックスが無く、検索は `%語%` の `ILIKE`。想定するカタログの件数と許容する応答時間はどこにも書かれていない。
- **(要確認: 検索語の長さの画面表示)** 61 文字以上の検索語は `400` になるが、画面は事前検証も通知もせず、候補が出ないだけになる。
