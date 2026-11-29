# フェーズ 3: カタログ・商品・画像 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** カタログの名前検索と JAN 照会、商品の追加(カタログから採用・独自追加)、商品マスタの一覧と設定変更(単位・最低在庫)、商品画像のアップロード・取り外し・表示を Go サーバと React SPA に実装する。

**Architecture:** フェーズ 1・2 の構成(`http → app ← infra`、`domain` 横断、`api/openapi.yaml` を正本とした生成)をそのまま使う。商品は集約 `product.Product`。認可は世帯集約の既存メソッド(`RequireMember` / `RequireCanEditStock` / `RequireCanManageMaster`)で判定する。更新系は「商品行を `FOR UPDATE` でロック → ドメインメソッド → `Save`」に統一する。画像は「縮小・再エンコード・S3 への PUT」をトランザクションの外で済ませ、トランザクション内では画像キーの差し替えだけを行う。

**Tech Stack:** フェーズ 2 と同じ。新しい依存は Go の `github.com/aws/aws-sdk-go-v2`(`config` / `credentials` / `service/s3`)、`golang.org/x/image`(`draw` / `webp`)、テスト用の `github.com/testcontainers/testcontainers-go/modules/minio`。web は追加しない。

**Spec:** `docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md`(§7 の「3.」)。振る舞いの正本は `docs/specs/catalog.md`、`docs/specs/barcode.md`、`docs/specs/inventory.md` の UC-INV-1〜5。画面の文言は現行 `frontend/src/commonMain/composeResources/values/strings.xml` を流用する(該当キーは各タスクに記す)。

## ユーザ決定(2026-11-29)と私の判断

| 論点 | 決定 | 決定者 |
|---|---|---|
| 閲覧者(viewer)の書き込み | **不可**。商品の追加(採用・独自追加)は `RequireCanEditStock`(owner / member)。フェーズ 4 の補充・消費・訂正・手動希望にも同じ規則を当てる | ユーザ |
| アーカイブ / 復元 / アーカイブ済み一覧 | **フェーズ 4 に回す**。「現在数量が 0 のときだけ」は在庫(変動履歴)の規則で、フェーズ 3 では正しく実装できないため | ユーザ |
| テーブル形 | 更新型の `products` 1 表(`product_revisions` / `product_barcodes` / `product_catalog_links` は作らない)。フェーズ 2 の判断に合わせる | 判断 |
| JAN 重複 | `(household_id, jan)` の部分ユニークインデックス(`jan IS NOT NULL`)で保証し、`ON CONFLICT DO NOTHING` → `RowsAffected == 0` を `ErrConflict` にする(`InvitationRepository.Create` と同じ形)。事前の存在確認はしない | 判断 |
| 設定変更の API | 単位と最低在庫を 1 リクエストで送る `PUT /api/products/{pid}/settings`(現行は項目ごとに 2 回呼んでいた) | 判断 |
| 画像 URL | 商品のレスポンスに presigned GET URL(有効期限 1 時間)を埋め込む。専用の URL 取得 API は作らない。世帯スコープの API からしか返らないので、現行の「他世帯の商品 ID でも URL が取れる」穴は塞がる。再取得のたびに URL が変わり画像を取り直すが、512px の JPEG なので許容する | 判断 |
| 画像の前処理 | クライアントで `createImageBitmap`(EXIF の向きを反映)→ canvas で最大辺 512px の JPEG に縮小してから送る。失敗したら原ファイルをそのまま送る。サーバは常に「最大辺 512px・品質 85 の JPEG」に作り直す(正本はサーバ)。スマホ写真の横倒しと、iPhone の HEIC(Safari は自前でデコードできる)を救うため | 判断 |
| 画像のアップロードと取り外し | 設定ダイアログで選んだ時点で即送信する(「変更を保存」とは独立)。現行と同じ | 判断 |
| 外部商品 API | 移植しない(現行も未接続)。JAN 照会は自前カタログに無ければ 404 | 判断 |
| カタログ初期データ | 投入しない(現行どおり)。**結果として本番では検索は常に空、JAN 照会は常に 404 になり、採用はテストでしか通らない**。実機通しは独自追加だけ確認する | 判断 |
| 入力検証とメンバー確認の順序 | フェーズ 2 と同じく handler で値オブジェクトを作ってから service を呼ぶ(非メンバーが不正値を送ると 404 ではなく 400)。フェーズ 2 申し送りの当該項目はフェーズ 3 でも直さない | 判断 |
| 商品マスタ行の表示 | 在庫数はまだ無いので「単位: 個 · 最低在庫 2個」を出す。フェーズ 4 で `master_row_meta`(在庫数入り)に替える | 判断 |

## Global Constraints

- Kotlin 一式には触れない。新規コードは `api/` `server/` `web/` に置く。
- 依存方向: `internal/http → internal/app ← internal/infra/*`。`internal/domain` は標準ライブラリ + `github.com/google/uuid` のみ。
- 公開関数で「`nil` の `*T` + `nil` error」を返さない。不在は `domain.ErrNotFound` をラップして返す。「JAN 無し」「画像無し」「採用元無し」のような値の不在は、値型 + comma-ok のアクセサ(`func (b Barcode) JAN() (JAN, bool)`)で表し、`*JAN` を使わない。
- 公開シグネチャで生の `string` / `int` を引き回さない。
- 区分の判定は述語メソッドで行い、外側で `==` 比較しない。
- エラーは `{"code","message"}`。ステータスの写像は `server/internal/http/errors.go` の `classify` 1 か所だけ(新しい code は増やさない)。
- 非メンバー(世帯・商品が存在しない場合を含む)は 404、メンバーだが権限が無い場合は 403。`/api/products/{pid}` 系は「商品 → その世帯」を解決してから判定する。
- 値域(現行どおり):
  - 商品名・カタログ商品名: trim 後 1〜60 文字(rune 数)
  - 単位: trim 後 1〜10 文字(rune 数)
  - 最低在庫: 0 以上(int32)
  - JAN: ちょうど 13 桁の数字で EAN-13 チェックディジットが一致。先頭 12 桁を 0 起点で数え、偶数位置 ×1・奇数位置 ×3 の合計 `sum` について `(10 - sum % 10) % 10` が 13 桁目。受理例 `4901234567894`、拒否例 `4901234567890` / `490123456789` / `49012345678AB`
  - 検索語: trim 後 1〜60 文字。件数上限: 1〜100、既定 20
- 画像: リクエスト本文の上限 8 MiB(超過は 400)。デコード前に `image.DecodeConfig` で幅×高さが 40,000,000 ピクセルを超えるものは 400。受け付ける形式は JPEG / PNG / GIF / WebP。出力は最大辺 512px、JPEG 品質 85、透過は白背景で塗る。保存キーは出力 JPEG の sha256(16 進 64 文字)、`Content-Type: image/jpeg`。presigned GET の有効期限 1 時間。ストレージ上の実体は削除しない(現行どおり)。
- `STORAGE_*` の既定値は `backend/api/src/main/resources/application.yaml` と同じにする(`mise run server` が新しい環境変数なしで Garage に繋がるように)。
- マイグレーションは GORM `AutoMigrate`。生成コード(`api.gen.go` / `schema.gen.ts`)はコミットする。
- web のクエリキーは世帯 ID を含める(`["products", householdId]`)。世帯切替とフェーズ 5 の SSE 無効化のため。
- テストは Go 標準 `testing`(testify は使わない)、web は Vitest + Testing Library。
- コミットメッセージに issue / PR 番号を書かない。

## Review Focus

1. **スマホで撮った写真をそのまま選ぶ**(数 MB の JPEG、EXIF で回転、iPhone の HEIC)— 横倒しにならず、8 MiB 超でも送れる(クライアントで縮小するため)。縮小できない環境では原ファイルを送り、サーバが 400 を返したら「画像を読み込めませんでした」を出す。→ Task 9 の `prepareImage` テスト、Task 4 の上限テストで固定する。
2. **同じ JAN を 2 人が同時に追加する** — 片方は 409、500 にならない。アーカイブの無いフェーズ 3 でも、DB の一意制約で保証する。→ Task 3 の DB テストで固定する。
3. **検索語に `%` や `_` を含む**(`100%`)— 文字どおりに部分一致し、全件ヒットしない。→ Task 3 の DB テストで固定する。
4. **13 桁でない数字・チェックディジット違い・前後空白付きの数字を入力する** — 前後空白は trim して判定し、JAN として不正なら JAN 照会行は出さず、商品名として検索する。→ Task 7 の `parseJan` テストで固定する。
5. **商品マスタや商品追加画面を開いたまま世帯を切り替える** — 一覧は切替後の世帯のものになり、追加は切替後の世帯に入る。→ Task 8 のテストで固定する。

---

## ファイル構成

```
api/openapi.yaml                                       カタログ・商品のパスとスキーマを追加(Modify)
server/internal/domain/barcode/barcode.go              JAN・Barcode
server/internal/domain/catalog/catalog.go              ItemID・ItemName・Item・Query・SearchLimit
server/internal/domain/product/product.go              ID・Name・Unit・MinimumStock・Product
server/internal/domain/product/image.go                ImageKey・Image・ImageURL
server/internal/app/catalog/{repository,service}.go    検索・JAN 照会
server/internal/app/product/{repository,service}.go    追加・一覧・設定変更・画像
server/internal/app/product/producttest/fake.go        インメモリ Repository / ImageStorage
server/internal/infra/db/catalog.go                    catalog_items
server/internal/infra/db/product.go                    products
server/internal/infra/storage/{image,s3}.go            画像の加工と S3 実装
server/internal/config/config.go                       STORAGE_* を追加(Modify)
server/internal/http/{catalog,product}_handler.go
server/cmd/mindstock/main.go                           配線(Modify)
web/src/features/household/roles.ts                    canEditStock / canManageMaster(Modify)
web/src/features/catalog/jan.ts                        JAN の判定
web/src/features/catalog/units.ts                      よく使う単位
web/src/features/catalog/useProducts.ts                商品の取得・追加・更新の hooks
web/src/features/catalog/AddProductPage.tsx
web/src/features/catalog/UnitField.tsx
web/src/features/catalog/ProductMasterPage.tsx
web/src/features/catalog/ProductSettingsDialog.tsx
web/src/features/catalog/ImageField.tsx
web/src/features/catalog/prepareImage.ts               クライアント側の縮小
web/src/features/home/HomePlaceholder.tsx              入口ボタン(Modify)
web/src/features/settings/SettingsPage.tsx             「商品マスタを編集」(Modify)
web/src/app/router.tsx                                 /products, /products/new(Modify)
```

---

### Task 1: ドメイン — barcode と catalog

**Files:**
- Create: `server/internal/domain/barcode/barcode.go`, `server/internal/domain/barcode/barcode_test.go`
- Create: `server/internal/domain/catalog/catalog.go`, `server/internal/domain/catalog/catalog_test.go`

**Interfaces:**
- Produces(barcode):
  - `type JAN struct{ v string }`、`func NewJAN(raw string) (JAN, error)`(trim しない。不正は `domain.ErrValidation`)、`func (j JAN) String() string`
  - `type Barcode struct{ jan JAN; linked bool }`、`func Unlinked() Barcode`、`func LinkedTo(j JAN) Barcode`、`func (b Barcode) IsLinked() bool`、`func (b Barcode) JAN() (JAN, bool)`
- Produces(catalog):
  - `type ItemID uuid.UUID`、`NewItemID() ItemID`(v7)、`ParseItemID(s string) (ItemID, error)`、`String()`
  - `type ItemName struct{ v string }`、`NewItemName(raw string) (ItemName, error)`(trim 後 1〜60 rune)、`String()`
  - `type Item struct{ ID ItemID; JAN barcode.JAN; Name ItemName }`
  - `type Query struct{ v string }`、`NewQuery(raw string) (Query, error)`(trim 後 1〜60 rune)、`String()`
  - `type SearchLimit struct{ v int }`、`NewSearchLimit(n int) (SearchLimit, error)`(1〜100)、`DefaultSearchLimit() SearchLimit`(20)、`Int() int`

- [ ] **Step 1: テストを書く** — `TestNewJAN`(表駆動: `4901234567894` 受理、`4901234567890` / `490123456789` / `49012345678AB` / `" 4901234567894"` は `errors.Is(err, domain.ErrValidation)`)、`TestBarcode`(`Unlinked().JAN()` の ok が false・`IsLinked()` false、`LinkedTo(j).JAN()` が j と true)、`TestNewItemName`(前後空白は trim して受理、空白のみ・61 文字は拒否、60 文字の全角は受理)、`TestNewQuery`(同上)、`TestNewSearchLimit`(1 と 100 受理、0 と 101 拒否、`DefaultSearchLimit().Int() == 20`)
- [ ] **Step 2: 失敗を確認** — `cd server && go test ./internal/domain/barcode/... ./internal/domain/catalog/...` → コンパイルエラー
- [ ] **Step 3: 実装する** — 文字数は `utf8.RuneCountInString`。エラーは household の `NewName` と同じく `fmt.Errorf("%w: ...", domain.ErrValidation)`
- [ ] **Step 4: 通ることを確認** — 同コマンドで PASS
- [ ] **Step 5: コミット** — `feat(server): JAN とカタログ商品のドメインを追加`

### Task 2: ドメイン — product

**Files:**
- Create: `server/internal/domain/product/product.go`, `server/internal/domain/product/image.go`, `server/internal/domain/product/product_test.go`

**Interfaces:**
- Consumes: Task 1 の `barcode.Barcode` / `catalog.Item` / `catalog.ItemID`、既存の `household.ID`
- Produces:
  - `type ID uuid.UUID`、`NewID() ID`、`ParseID(s string) (ID, error)`、`String()`
  - `type Name struct{ v string }`、`NewName(raw string) (Name, error)`(trim 後 1〜60 rune)
  - `type Unit struct{ v string }`、`NewUnit(raw string) (Unit, error)`(trim 後 1〜10 rune)
  - `type MinimumStock struct{ v int32 }`、`NewMinimumStock(n int32) (MinimumStock, error)`(0 以上)、`Int32() int32`
  - `type ImageKey struct{ v string }`、`NewImageKey(raw string) (ImageKey, error)`(小文字 16 進 64 文字)、`String()`
  - `type Image struct{ key ImageKey; stored bool }`、`NoImage() Image`、`StoredAt(k ImageKey) Image`、`(i Image) Key() (ImageKey, bool)`
  - `type ImageURL struct{ v string }`、`NewImageURL(raw string) (ImageURL, error)`(空不可)、`String()`
  - `type Origin struct{ item catalog.ItemID; fromCatalog bool }`、`(o Origin) CatalogItemID() (catalog.ItemID, bool)`、`FromCatalog(id catalog.ItemID) Origin`、`Custom() Origin`(DB 復元用にも使う)
  - `type Product struct{ ID ID; HouseholdID household.ID; Name Name; Barcode barcode.Barcode; Origin Origin; Unit Unit; MinimumStock MinimumStock; Image Image }`
  - `func Adopt(hid household.ID, item catalog.Item, unit Unit, min MinimumStock) Product` — 名前は `item.Name` から(`NewName(item.Name.String())` は常に成功するので失敗時は panic でよい)、`Barcode = LinkedTo(item.JAN)`、`Origin = FromCatalog(item.ID)`、`Image = NoImage()`
  - `func AddCustom(hid household.ID, name Name, bc barcode.Barcode, unit Unit, min MinimumStock) Product` — `Origin = Custom()`
  - `func (p Product) ChangeSettings(unit Unit, min MinimumStock) Product`、`ChangeImage(k ImageKey) Product`、`RemoveImage() Product`(いずれも新しい値を返す)

- [ ] **Step 1: テストを書く** — `TestAdopt`(名前・JAN・採用元 ID がカタログ商品と一致、`Image.Key()` の ok が false、ID がゼロ値でない)、`TestAddCustom`(`Origin.CatalogItemID()` の ok が false、`Unlinked` を渡せば `Barcode.IsLinked()` false)、`TestChangeSettings`(元の値が変わらず、新しい値に単位・最低在庫が入る)、`TestChangeImageAndRemove`、`TestNewUnit`(「個」受理、空白のみ・11 文字拒否)、`TestNewMinimumStock`(0 受理、-1 拒否)、`TestNewImageKey`(64 文字の小文字 16 進は受理、63 文字・大文字・非 16 進は拒否)
- [ ] **Step 2: 失敗を確認** — `go test ./internal/domain/product/...` → コンパイルエラー
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — PASS
- [ ] **Step 5: コミット** — `feat(server): 商品のドメインを追加`

### Task 3: 永続化 — catalog_items と products

**Files:**
- Create: `server/internal/app/catalog/repository.go`、`server/internal/app/product/repository.go`(interface だけ。service は Task 5)
- Create: `server/internal/infra/db/catalog.go`, `server/internal/infra/db/catalog_test.go`
- Create: `server/internal/infra/db/product.go`, `server/internal/infra/db/product_test.go`
- Modify: `server/internal/infra/db/db.go`(AutoMigrate に `&catalogItemRow{}, &productRow{}` を追加)

**Interfaces:**
- Produces(`app/catalog`):
  ```go
  type Repository interface {
      // Search は名前に q を含む(大文字小文字を区別しない、% と _ は文字どおり)商品を name, id の昇順で最大 limit 件返す。0 件なら空スライス。
      Search(ctx context.Context, q dcatalog.Query, limit dcatalog.SearchLimit) ([]dcatalog.Item, error)
      // FindByJAN / FindByID は無ければ domain.ErrNotFound。
      FindByJAN(ctx context.Context, j barcode.JAN) (dcatalog.Item, error)
      FindByID(ctx context.Context, id dcatalog.ItemID) (dcatalog.Item, error)
  }
  ```
- Produces(`app/product`):
  ```go
  type Repository interface {
      FindByID(ctx context.Context, id dproduct.ID) (dproduct.Product, error)          // 無ければ ErrNotFound
      FindByIDForUpdate(ctx context.Context, id dproduct.ID) (dproduct.Product, error) // トランザクション内で呼ぶ
      ListByHousehold(ctx context.Context, hid dhousehold.ID) ([]dproduct.Product, error) // 作成順(id 昇順)。0 件なら空スライス
      Create(ctx context.Context, p dproduct.Product) error // 同じ世帯に同じ JAN があれば ErrConflict(トランザクションは壊さない)
      Save(ctx context.Context, p dproduct.Product) error   // 単位・最低在庫・画像キーを更新。無ければ ErrNotFound
  }
  ```
- Produces(`infra/db`): `NewCatalogRepository(db *gorm.DB) *CatalogRepository`、`NewProductRepository(db *gorm.DB) *ProductRepository`
- テーブル:
  - `catalog_items`: `id uuid PK`、`jan varchar(13) not null unique`、`name varchar(60) not null`、`created_at`
  - `products`: `id uuid PK`、`household_id uuid not null index`、`name varchar(60) not null`、`jan varchar(13) null`、`catalog_item_id uuid null`、`unit varchar(10) not null`、`minimum_stock integer not null`、`image_key varchar(64) null`、`created_at`、`updated_at`。部分ユニークインデックス `products_household_jan (household_id, jan) WHERE jan IS NOT NULL`(GORM タグ `uniqueIndex:products_household_jan,where:jan IS NOT NULL` を 2 列に付ける)。列の null は row 側だけで `*string` / `*uuid.UUID` を使い、`toDomain` で値型に写す

- [ ] **Step 1: テストを書く**(`dbtest.New(t)` を使い、カタログ行はテスト内で直接 `INSERT` する)
  - `TestCatalogSearch`: 「麦茶パック」「緑茶」「100%オレンジ」「1000ml水」を入れ、`麦茶` → 1 件、`茶` → 名前順で 2 件、`%` → 「100%オレンジ」だけ、`_` → 0 件、limit 1 → 1 件、該当なし → 空スライス(nil でない)
  - `TestCatalogFindByJAN` / `TestCatalogFindByID`: ヒット、無ければ `errors.Is(err, domain.ErrNotFound)`
  - `TestProductCreateAndFind`: 採用(JAN・採用元あり)と独自追加(JAN 無し)を作って `FindByID` で全項目が往復する
  - `TestProductCreateDuplicateJAN`: 同じ世帯・同じ JAN の 2 件目は `ErrConflict`、**同じトランザクション内で続けて別の商品を `Create` できる**(`db.Tx{}.InTx` 内で確認)。別の世帯なら同じ JAN でも作れる。JAN 無しは何件でも作れる
  - `TestProductListByHousehold`: 他の世帯の商品は含まず作成順、0 件は空スライス
  - `TestProductSave`: 単位・最低在庫・画像キーの更新と取り外しが往復する。存在しない ID は `ErrNotFound`
- [ ] **Step 2: 失敗を確認** — `go test ./internal/infra/db/...` → コンパイルエラー
- [ ] **Step 3: 実装する** — 検索は `name ILIKE ? ESCAPE '\'`、引数は `\` → `\\`、`%` → `\%`、`_` → `\_` に置換して `%…%` で包む。`Create` は `clause.OnConflict{DoNothing: true}` + `RowsAffected == 0` → `ErrConflict`(`InvitationRepository.Create` と同じ)。`FindByIDForUpdate` は `clause.Locking{Strength: "UPDATE"}`
- [ ] **Step 4: 通ることを確認** — `go test ./internal/infra/db/...` PASS(Docker が必要)
- [ ] **Step 5: コミット** — `feat(server): カタログと商品のテーブルと Repository を追加`

### Task 4: 画像ストレージ — 加工と S3

**Files:**
- Modify: `server/internal/config/config.go`, `server/internal/config/config_test.go`
- Create: `server/internal/infra/storage/image.go`, `server/internal/infra/storage/image_test.go`
- Create: `server/internal/infra/storage/s3.go`, `server/internal/infra/storage/s3_test.go`
- Modify: `server/internal/app/product/repository.go`(`ImageStorage` interface を追加)
- Modify: `server/go.mod` / `go.sum`

**Interfaces:**
- Produces(`config`): `Config.Storage StorageConfig{Endpoint, Region, Bucket, AccessKey, SecretKey string}`。既定値は `http://localhost:3900` / `garage` / `mindstock-images` / `GKdeadbeefdeadbeefdeadbeef` / `deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef`
- Produces(`app/product`):
  ```go
  type ImageStorage interface {
      // Store は原画像を加工して保存し、保存キーを返す。デコードできない・大きすぎる画像は domain.ErrValidation。
      Store(ctx context.Context, raw io.Reader) (dproduct.ImageKey, error)
      // URL は有効期限 1 時間の presigned GET URL を返す(通信しない)。
      URL(ctx context.Context, key dproduct.ImageKey) (dproduct.ImageURL, error)
  }
  ```
- Produces(`infra/storage`):
  - `const MaxUploadBytes = 8 << 20`、`maxPixels = 40_000_000`、`maxEdge = 512`、`jpegQuality = 85`
  - `func process(raw io.Reader) (jpeg []byte, key string, err error)`(非公開。`io.LimitReader(raw, MaxUploadBytes+1)` で読み、超えたら `ErrValidation`)
  - `func NewS3(ctx context.Context, cfg config.StorageConfig) (*S3, error)`(path-style、静的資格情報)、`*S3` が `ImageStorage` を満たす

- [ ] **Step 1: テストを書く**
  - `TestLoadStorageDefaults` / `TestLoadStorageOverrides`(`config_test.go`)
  - `image_test.go`(画像は `image.NewRGBA` からテスト内で生成してエンコードする):
    - `TestProcessShrinksLongEdge`: 1024×512 の PNG → 出力をデコードすると 512×256 の JPEG
    - `TestProcessKeepsSmall`: 300×200 → 300×200
    - `TestProcessFlattensAlpha`: 全面透明の PNG → 出力の画素が白
    - `TestProcessAcceptsFormats`: JPEG / PNG / GIF は受理(WebP はデコーダ登録を `image.RegisteredFormats` 相当で確認できないため、`_ "golang.org/x/image/webp"` の import を目視レビューの対象にする)
    - `TestProcessRejects`: 空、`"not an image"`、`MaxUploadBytes+1` バイト、`DecodeConfig` が 8000×8000 を返すヘッダ(実データは小さくてよい: 8000×8000 の 1 色 PNG を作る)はすべて `errors.Is(err, domain.ErrValidation)`
    - `TestProcessKeyIsSha256`: key が出力バイトの sha256 16 進と一致し、同じ入力なら同じ key
  - `s3_test.go`: `minio.Run(ctx, "minio/minio:RELEASE.2025-09-07T16-13-09Z")` でコンテナを起動し、バケットを作ってから `Store` → `URL` を `http.Get` して 200・`image/jpeg`・保存したバイトと一致。`testing.Short()` ならスキップ
- [ ] **Step 2: 失敗を確認** — `go test ./internal/config/... ./internal/infra/storage/...` → コンパイルエラー
- [ ] **Step 3: 実装する** — `image.DecodeConfig` で寸法を見てから `image.Decode`。縮小は `golang.org/x/image/draw.CatmullRom.Scale` で白塗りの `*image.RGBA` に描く。`Store` は `process` → `PutObject`(`ContentType: image/jpeg`)。`URL` は `s3.NewPresignClient(...).PresignGetObject(..., s3.WithPresignExpires(time.Hour))`
- [ ] **Step 4: 通ることを確認** — 同コマンドで PASS
- [ ] **Step 5: イメージサイズを確認** — リポジトリ直下で `docker build -t mindstock:phase3 . && docker image inspect mindstock:phase3 --format '{{.Size}}'` → 50MB(52,428,800 バイト)以下。超えたら報告して止まる
- [ ] **Step 6: コミット** — `feat(server): 商品画像の加工と S3 への保存を追加`

### Task 5: ユースケース — catalog と product

**Files:**
- Create: `server/internal/app/catalog/service.go`, `server/internal/app/catalog/service_test.go`
- Create: `server/internal/app/product/service.go`, `server/internal/app/product/service_test.go`
- Create: `server/internal/app/product/producttest/fake.go`(`Products`(Repository)・`Images`(ImageStorage)・`Catalog`(catalog.Repository)のインメモリ実装。ミューテックス付き。`Images.URL` は `https://images.test/<key>` を返す)

**Interfaces:**
- Consumes: Task 3 の Repository、Task 4 の `ImageStorage`、既存の `apphousehold.Repository`(`householdtest.Households` をテストで使う)、`app.TxRunner`
- Produces(`app/catalog`): `NewService(repo Repository) *Service`、`Search(ctx, q dcatalog.Query, limit dcatalog.SearchLimit) ([]dcatalog.Item, error)`、`LookupByJAN(ctx, j barcode.JAN) (dcatalog.Item, error)`(登録済みであればよく、世帯は問わない。現行どおり)
- Produces(`app/product`):
  ```go
  // View は画面に返す商品。画像があれば presigned URL を持つ。
  type View struct {
      Product  dproduct.Product
      imageURL dproduct.ImageURL
      hasImage bool
  }
  func (v View) ImageURL() (dproduct.ImageURL, bool)

  func NewService(products Repository, households apphousehold.Repository, catalog appcatalog.Repository, images ImageStorage, tx app.TxRunner) *Service
  func (s *Service) List(ctx, actor dresident.ID, hid dhousehold.ID) ([]View, error)                          // RequireMember
  func (s *Service) Adopt(ctx, actor dresident.ID, hid dhousehold.ID, item dcatalog.ItemID, unit dproduct.Unit, min dproduct.MinimumStock) (View, error) // RequireCanEditStock → カタログ解決(無ければ 404)→ Create
  func (s *Service) AddCustom(ctx, actor dresident.ID, hid dhousehold.ID, name dproduct.Name, bc barcode.Barcode, unit dproduct.Unit, min dproduct.MinimumStock) (View, error) // RequireCanEditStock
  func (s *Service) ChangeSettings(ctx, actor dresident.ID, pid dproduct.ID, unit dproduct.Unit, min dproduct.MinimumStock) (View, error) // RequireCanManageMaster
  func (s *Service) UploadImage(ctx, actor dresident.ID, pid dproduct.ID, raw io.Reader) (View, error)        // RequireCanManageMaster
  func (s *Service) RemoveImage(ctx, actor dresident.ID, pid dproduct.ID) (View, error)                        // RequireCanManageMaster
  ```
  - 認可の判定は「世帯を `FindByID` → 世帯集約の `RequireXxx(actor)`」。非メンバーは `RoleOf` が `ErrNotFound` を返すのでそのまま 404 になる
  - `ChangeSettings` / `RemoveImage`: トランザクション内で `FindByIDForUpdate` → 認可 → ドメインメソッド → `Save`
  - `UploadImage`: ① トランザクション外で `FindByID` → 認可(権限の無い人にストレージを使わせない)② `images.Store` ③ トランザクション内で `FindByIDForUpdate` → 認可を再確認 → `ChangeImage` → `Save`
  - URL の発行はトランザクションを抜けてから行う

- [ ] **Step 1: テストを書く**
  - catalog: `TestLookupByJAN`(ヒット / 無ければ `ErrNotFound`)、`TestSearch`(フェイクに素通しされる)
  - product(世帯は `householdtest.Households` に owner・member・viewer の 3 人で用意):
    - `TestAdopt`: member で成功し名前・JAN がカタログ由来。viewer は `ErrForbidden`、非メンバーは `ErrNotFound`、カタログに無い ID は `ErrNotFound`、同じ JAN の 2 回目は `ErrConflict`
    - `TestAddCustom`: member で成功、viewer は `ErrForbidden`
    - `TestList`: viewer も見られる。画像ありの商品は `ImageURL()` が `https://images.test/<key>`、無い商品は ok が false。非メンバーは `ErrNotFound`
    - `TestChangeSettings`: owner は成功、member は `ErrForbidden`、他世帯の人は `ErrNotFound`、存在しない商品は `ErrNotFound`
    - `TestUploadImage`: owner は成功しキーが入る。**member のときは `Images.Store` が呼ばれない**(フェイクの呼び出し回数で確認)。`Store` が `ErrValidation` を返したら商品は変わらない
    - `TestRemoveImage`: owner で画像が外れる
- [ ] **Step 2: 失敗を確認** — `go test ./internal/app/...` → コンパイルエラー
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — PASS
- [ ] **Step 5: コミット** — `feat(server): カタログ検索と商品の追加・設定変更・画像のユースケースを追加`

### Task 6: HTTP — OpenAPI・handler・配線

**Files:**
- Modify: `api/openapi.yaml`、再生成 `server/internal/http/api/api.gen.go` と `web/src/api/schema.gen.ts`(`mise run gen`)
- Create: `server/internal/http/catalog_handler.go`, `server/internal/http/product_handler.go`, `server/internal/http/product_handler_test.go`, `server/internal/http/catalog_handler_test.go`
- Modify: `server/internal/http/handler.go`(`Handler` に `catalog *appcatalog.Service`、`products *appproduct.Service` を追加し `NewHandler` の引数を増やす)、`server/internal/http/router.go`(画像アップロードの経路だけ `http.MaxBytesReader(storage.MaxUploadBytes + 64<<10)` を掛ける。超過は 400)、`server/cmd/mindstock/main.go`

**Interfaces:**
- Produces(API。すべて Bearer 必須・未登録は 403 `not_registered`):

  | operationId | メソッドとパス | 本文 | 成功 | 主な失敗 |
  |---|---|---|---|---|
  | `searchCatalog` | `GET /api/catalog/items?q=&limit=` | — | 200 `{items: CatalogItem[]}` | 400 |
  | `lookupCatalogByJan` | `GET /api/catalog/items/by-jan/{jan}` | — | 200 `CatalogItem` | 400 / 404 |
  | `listProducts` | `GET /api/households/{householdId}/products` | — | 200 `{products: Product[]}` | 404 |
  | `adoptProduct` | `POST /api/households/{householdId}/products/adoptions` | `{catalogItemId, unit, minimumStock}` | 201 `Product` | 400 / 403 / 404 / 409 |
  | `addCustomProduct` | `POST /api/households/{householdId}/products` | `{name, unit, minimumStock, jan?}` | 201 `Product` | 400 / 403 / 404 / 409 |
  | `changeProductSettings` | `PUT /api/products/{productId}/settings` | `{unit, minimumStock}` | 200 `Product` | 400 / 403 / 404 |
  | `uploadProductImage` | `PUT /api/products/{productId}/image` | `multipart/form-data`、フィールド `image`(binary) | 200 `Product` | 400 / 403 / 404 |
  | `removeProductImage` | `DELETE /api/products/{productId}/image` | — | 200 `Product` | 403 / 404 |

  - `CatalogItem`: `{id: uuid, jan: string, name: string}`(すべて required)
  - `Product`: `{id: uuid, householdId: uuid, name, unit, minimumStock: int32, jan?: string, imageUrl?: string}`(`jan` / `imageUrl` は値が無ければ省く)
  - `limit` は 1〜100・既定 20。`minimumStock` は `minimum: 0`
- strict handler の multipart 本文は生成コード上 `*multipart.Reader` になる想定。**実際の型は再生成後の `api.gen.go` を見て合わせる**。`image` パートが無ければ 400

- [ ] **Step 1: OpenAPI を書いて再生成** — `mise run gen`。`go build ./...` は Handler の未実装メソッドで失敗することを確認
- [ ] **Step 2: handler テストを書く**(フェーズ 2 の `household_handler_test.go` と同じく httptest + フェイクの service 依存。`producttest` のフェイクで service を組む)
  - `TestSearchCatalog`: `?q=茶` で 200、`q` 無し・空白のみ・61 文字は 400、`limit=0` は 400
  - `TestLookupCatalogByJan`: 200 / 不正 JAN 400 / 未登録 JAN 404
  - `TestAddCustomProduct`: 201 で `jan` を含む・含まない両方。viewer は 403、非メンバーは 404、重複 JAN は 409、`jan` が不正なら 400
  - `TestAdoptProduct`: 201、未知のカタログ ID は 404
  - `TestListProducts`: 画像ありは `imageUrl` を含み、無ければキー自体が無い。0 件は `{"products":[]}`
  - `TestChangeProductSettings`: owner 200、member 403、他世帯 404、単位 11 文字 400
  - `TestUploadProductImage`: owner が PNG を送ると 200 で `imageUrl` を含む。`image` パート無し 400、9 MiB 超 400、member 403
  - `TestRemoveProductImage`: 200 で `imageUrl` が無い
- [ ] **Step 3: 失敗を確認** — `go test ./internal/http/...` → コンパイルエラー
- [ ] **Step 4: handler と配線を実装する** — `main.go` で `storage.NewS3(ctx, cfg.Storage)` を作り、`appcatalog.NewService` / `appproduct.NewService` を `NewHandler` に渡す。View → `api.Product` の変換は `toAPIProduct(v appproduct.View) api.Product` 1 か所
- [ ] **Step 5: 通ることを確認** — `cd server && go vet ./... && go test ./...` PASS
- [ ] **Step 6: コミット** — `feat: カタログと商品の API を追加`

### Task 7: Web — 商品追加画面

**Files:**
- Modify: `web/src/features/household/roles.ts`(`canEditStock(role)` / `canManageMaster(role)` を追加)
- Create: `web/src/features/catalog/jan.ts`, `jan.test.ts`
- Create: `web/src/features/catalog/units.ts`(`COMMON_UNITS = ["個", "本", "袋", "パック", "箱", "ロール", "缶", "枚", "セット"]`)
- Create: `web/src/features/catalog/useProducts.ts`
- Create: `web/src/features/catalog/UnitField.tsx`
- Create: `web/src/features/catalog/AddProductPage.tsx`, `AddProductPage.test.tsx`
- Modify: `web/src/app/router.tsx`(`/products/new`)、`web/src/features/home/HomePlaceholder.tsx`

**Interfaces:**
- Consumes: Task 6 の API(`schema.gen.ts`)、既存の `useActiveHousehold` / `showNotice`
- Produces:
  - `parseJan(input: string): string | null` — trim 後が 13 桁の数字でチェックディジットが合えばその文字列、それ以外は null
  - `type Product = components["schemas"]["Product"]`
  - `useProducts(householdId: string): UseQueryResult<Product[]>`(キー `["products", householdId]`)
  - `useAddCustomProduct(householdId)` / `useAdoptProduct(householdId)`: 成功時に `["products", householdId]` を無効化
  - `useUpdateProductCache(householdId)`: 1 件の `Product` で一覧キャッシュの該当行を差し替える関数を返す(Task 8・9 で使う)
  - `UnitField({ value, onChange })`: `COMMON_UNITS` のチップ + 「その他(自由入力)」で TextField を出す
- 画面の流れ(現行 `AddProductUiState` と同じ 3 段階。状態はコンポーネント内の判別共用体):
  1. **検索**: TextField(placeholder「商品名 または JANコードで検索」、下に `add_product_search_hint`)。入力を 300ms デバウンス。`parseJan` が文字列を返すときは名前検索をせず、「JANコード「…」で商品を探す」行だけを出す。それ以外で空でなければ `searchCatalog`(limit 20)の結果行と、末尾に「「<入力>」を世帯に追加」行を出す
  2. **採用フォーム**(結果行 or JAN 照会ヒット): 見出し「世帯に採用する」、商品名は読み取り専用で「商品マスタに登録された商品名です。」、単位(既定「個」)、最低在庫(既定 1、`add_product_min_caption`)、ボタン「この世帯に採用する」
  3. **独自追加フォーム**(「…を世帯に追加」行 or JAN 照会 404): 見出し「世帯に追加する」、商品名(初期値は入力文字列。JAN 照会から来たときは空)と「商品名は自由に変更できます。」、JAN 照会から来たときは JAN を読み取り専用で表示、ボタン「この世帯に追加する」
  - どちらのフォームにも `add_product_image_note`(画像は追加後、商品マスタの編集から設定できます。)を出す。戻るボタンで検索に戻る
  - JAN 照会中は「JANコードから商品情報を取得中…」。404 以外の失敗は通知を出して検索に戻る
  - 追加成功で通知「「<商品名>」を追加しました」を出し、`onDone()`(ルータはホームへ戻す)。409 は通知「このJANコードの商品はすでに在庫にあります。」を出し、フォームを保つ。それ以外は既存の汎用エラー文言
- 入口: ホームに「商品を追加」ボタン(`canEditStock(active.myRole)` のときだけ)。`/products/new` は `canEditStock` でなければ `/` へ `Navigate`

- [ ] **Step 1: テストを書く**
  - `jan.test.ts`: `parseJan("4901234567894")` と `parseJan(" 4901234567894 ")` → `"4901234567894"`、`"4901234567890"` / `"490123456789"` / `"49012345678AB"` / `"4901 234567894"` → null
  - `AddProductPage.test.tsx`(フェーズ 2 のダイアログテストと同じく api をモック):
    - 「茶」を入力 → `searchCatalog` が `q=茶&limit=20` で呼ばれ、結果行と「「茶」を世帯に追加」行が出る
    - JAN を入力 → 名前検索は呼ばれず「JANコード「4901234567894」で商品を探す」が出る。押して 404 → 独自追加フォームに JAN が表示され、送信本文に `jan` が入る
    - 結果行を選ぶ → 採用フォーム → 単位「本」・最低在庫 2 で送信 → `adoptions` に `{catalogItemId, unit: "本", minimumStock: 2}` → `onDone` が呼ばれる
    - 409 → 「このJANコードの商品はすでに在庫にあります。」が通知され、フォームが残る
    - 商品名を空にすると送信ボタンが無効
- [ ] **Step 2: 失敗を確認** — `npm --prefix web test` → 失敗
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — `npm --prefix web run lint && npm --prefix web test` PASS
- [ ] **Step 5: コミット** — `feat(web): 商品追加画面を追加`

### Task 8: Web — 商品マスタと設定ダイアログ

**Files:**
- Create: `web/src/features/catalog/ProductMasterPage.tsx`, `ProductMasterPage.test.tsx`
- Create: `web/src/features/catalog/ProductSettingsDialog.tsx`, `ProductSettingsDialog.test.tsx`
- Modify: `web/src/features/catalog/useProducts.ts`(`useChangeProductSettings(householdId)`)
- Modify: `web/src/app/router.tsx`(`/products`)、`web/src/features/settings/SettingsPage.tsx`、`web/src/features/home/HomePlaceholder.tsx`

**Interfaces:**
- Consumes: Task 7 の `useProducts` / `useUpdateProductCache` / `UnitField` / `canManageMaster`
- Produces: `ProductSettingsDialog({ open, product, householdId, onClose })` — Task 9 が画像欄を足す
- 商品マスタ画面: 見出し「商品マスタ」、副題「<世帯名> · N品目」、説明「各商品の単位と最低在庫を設定できます。タップして編集。」、右上に「商品を追加」(→ `/products/new`)。行は商品名と「単位: <単位> · 最低在庫 <n><単位>」。0 件は「まだ商品がありません」+「「商品を追加」から大元のマスタを選んで採用しましょう。」。行を押すと設定ダイアログ
- 設定ダイアログ: 見出し「商品マスタの編集」、商品名(読み取り専用)+「商品名は変更できません。」、`UnitField`、最低在庫、ボタン「変更を保存」(値が変わっていないか不正なら無効)。成功で `useUpdateProductCache` に反映して閉じる。404 は通知して閉じ一覧を取り直す
- 入口: 設定画面の世帯セクションに「商品マスタを編集」(副題「画像・単位・最低在庫の設定」。現行の「／商品のアーカイブ」はフェーズ 4 で足す)を owner にだけ出す。ホームにも owner にだけ「商品マスタ」ボタン。`/products` は `canManageMaster` でなければ `/` へ

- [ ] **Step 1: テストを書く**
  - `ProductMasterPage.test.tsx`: 2 件の行と「わたしの家 · 2品目」、0 件の案内、行を押すとダイアログが開く。**アクティブ世帯を h1 → h2 に切り替えると `/api/households/h2/products` が呼ばれ h2 の商品だけが出る**
  - `ProductSettingsDialog.test.tsx`: 変更なしでは「変更を保存」が無効、単位「本」・最低在庫 3 で `PUT /api/products/{id}/settings` に `{unit: "本", minimumStock: 3}`、最低在庫 -1 で無効、404 で通知して `onClose`
- [ ] **Step 2: 失敗を確認** — `npm --prefix web test` → 失敗
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — lint と test が PASS
- [ ] **Step 5: コミット** — `feat(web): 商品マスタと設定ダイアログを追加`

### Task 9: Web — 商品画像

**Files:**
- Create: `web/src/features/catalog/prepareImage.ts`, `prepareImage.test.ts`
- Create: `web/src/features/catalog/ImageField.tsx`, `ImageField.test.tsx`
- Modify: `web/src/features/catalog/useProducts.ts`(`useUploadProductImage` / `useRemoveProductImage`)、`ProductSettingsDialog.tsx`(画像欄)、`ProductMasterPage.tsx`(行のサムネイル)

**Interfaces:**
- Consumes: Task 8 の `ProductSettingsDialog`、Task 7 の `useUpdateProductCache`
- Produces:
  - `prepareImage(file: File): Promise<Blob>` — `createImageBitmap(file, { imageOrientation: "from-image" })` → 長辺 512px 以下に縮めた canvas → `canvas.toBlob(..., "image/jpeg", 0.85)`。`createImageBitmap` が無い・失敗・`toBlob` が null のときは `file` をそのまま返す
  - アップロード: `FormData` に `image` として追加し、openapi-fetch の `PUT("/api/products/{productId}/image", { params, body, bodySerializer: (b) => b })` で送る(**再生成した型に合わせて書く**)
- 画像欄(設定ダイアログ内、見出し「画像」): 画像があればプレビュー + 「画像を変更」「削除」、無ければプレースホルダ + 「画像を追加」。説明「正方形がおすすめ。未設定ならアイコンを表示します。」。`<input type="file" accept="image/*">` で選んだら即アップロード、処理中はボタンを無効化。400 は「画像を読み込めませんでした」、それ以外は汎用エラーを通知。成功で一覧キャッシュを差し替える
- 商品マスタの行: `imageUrl` があれば 40px 角のサムネイル、無ければ商品名の頭文字

- [ ] **Step 1: テストを書く**
  - `prepareImage.test.ts`(jsdom には canvas が無いので `createImageBitmap` と `document.createElement("canvas")` をスタブする): 2000×1000 のビットマップなら canvas が 512×256 になり `toBlob` の型が `image/jpeg`・品質 0.85。300×200 なら 300×200。`createImageBitmap` が reject したら元の File を返す。`createImageBitmap` が未定義でも元の File を返す
  - `ImageField.test.tsx`: 画像なしで「画像を追加」、ファイルを選ぶと PUT が `FormData`(`image` を含む)で呼ばれ、成功後にプレビューが出る。400 で「画像を読み込めませんでした」。「削除」で DELETE が呼ばれる
- [ ] **Step 2: 失敗を確認** — `npm --prefix web test` → 失敗
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — lint と test が PASS
- [ ] **Step 5: コミット** — `feat(web): 商品画像の設定と表示を追加`

### Task 10: 仕上げ — 全体検証と申し送り

**Files:**
- Create: `docs/superpowers/plans/2026-11-29-go-react-phase3-followups.md`

- [ ] **Step 1: 全体検証** — すべて成功することを確認し、結果を申し送りに書く
  - `cd server && go vet ./... && go test ./...`
  - `npm --prefix web run lint && npm --prefix web test && npm --prefix web run build`
  - `docker build -t mindstock:phase3 .`(イメージサイズを記録)
- [ ] **Step 2: サーバのスモーク** — `mise run up` 済みなら `mise run server` を起動し、`/healthz` が ok、未認証の `GET /api/catalog/items?q=a` が 401。依存が無ければ未実施と書く
- [ ] **Step 3: 申し送りを書く** — フェーズ 2 申し送りと同じ構成で次を入れる
  - ブラウザ通し(未実施なら手順): 商品追加(独自追加、JAN 付き独自追加、重複 JAN で 409 の通知)→ 商品マスタ → 単位・最低在庫の変更 → 画像の追加・変更・削除(スマホ写真で向きを確認)→ member アカウントで商品マスタが出ず追加はできる → viewer アカウントで「商品を追加」が出ない
  - フェーズ 4 で対応: アーカイブ / 復元 / アーカイブ済み一覧(設定ダイアログに「この商品をアーカイブ」と `settings_archive_blocked` / `settings_archive_note`、設定画面の副題に「／商品のアーカイブ」)、商品マスタ行を `master_row_meta`(在庫数入り)に替える、`products` に状態列を追加、viewer 不可の規則を補充・消費・訂正・手動希望に当てる
  - 仕様として残した既知事項: カタログ初期データなし(検索は常に空・JAN 照会は常に 404)、外部商品 API なし、ストレージ上の画像は削除しない、画像 URL は再取得のたびに変わる、入力検証がメンバー確認より先(フェーズ 2 と同じ)
  - レビューで出て後回しにしたもの
- [ ] **Step 4: コミット** — `docs: フェーズ 3 の申し送りを追加`
