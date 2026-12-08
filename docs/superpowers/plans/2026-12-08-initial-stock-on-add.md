# 商品追加時の初期在庫 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 採用・独自追加のフォームで初期在庫を入れ、商品作成と同じトランザクションで補充 1 件を記録する。

**Architecture:** openapi の 2 リクエストに任意の `initialQuantity` を足す。domain/stock に「初期在庫(なし or 数量)」の値オブジェクトを置き、app/product の `create` が商品の `Create` に続けて補充の変動を `Append` する(app/product に追記だけの interface を置く。app/stock → app/product の import があるため逆向きにしない)。web は `ProductForm` に欄を足す。

**Tech Stack:** Go(Gin + GORM, oapi-codegen strict server)、React + TanStack Query + openapi-fetch、Vitest。

**Spec:** `docs/superpowers/specs/2026-12-08-initial-stock-on-add-design.md`

## Global Constraints

- `initialQuantity`: int32、0〜999999、任意。省略と 0 は「初期在庫なし」で同じ扱い。範囲外は `400`。
- 初期在庫の補充は発生時刻=サーバの現在時刻、メモ=空、実行者=操作者。
- 初期在庫を記録したら `ProductChanged` に加えて `StockChanged` を発行する。
- `api/openapi.yaml` を先に直して `mise run gen`。`*.gen.*` を手で直さない。
- 「nil かつエラー無し」で不在を表さない(初期在庫なしは値オブジェクトで表す)。
- ユーザ向け文言・コメント・コミットメッセージは日本語。コミットに issue 番号を書かない。

## Review Focus

- 補充の記録が失敗したら商品も作られない(同一トランザクション) → Task 2 のテストで Append 失敗時に商品が残らないことを確かめる。
- `viewer` / 非メンバーが初期在庫付きで送っても、商品も変動も作られない → Task 2。
- `initialQuantity` が負・1,000,000 → `400`(商品は作られない) → Task 3。
- 初期在庫 0(省略)のとき変動を作らず `StockChanged` も出さない → Task 2。
- 画面で初期在庫欄が不正(空・負・小数)なら送信ボタンが無効 → Task 4。

---

### Task 1: domain — 初期在庫の値オブジェクト

**Files:**
- Modify: `server/internal/domain/stock/quantity.go`
- Test: `server/internal/domain/stock/quantity_test.go`(無ければ作る)

**Interfaces:**
- Produces:
  - `type InitialQuantity struct { /* 非公開 */ }`
  - `func NoInitialQuantity() InitialQuantity`
  - `func NewInitialQuantity(n int32) (InitialQuantity, error)` — 0 → なし、1〜`MaxQuantity` → あり、負・超過 → `domain.ErrValidation`
  - `func (i InitialQuantity) Replenishment(at time.Time, actor resident.ID) (Movement, bool)` — ありなら `NewReplenishment(q, at, actor, 空の Note)` と `true`、なしなら `Movement{}, false`

- [ ] **Step 1: 失敗するテストを書く** — `TestNewInitialQuantity`: 0 → `Replenishment` が `false`;5 → `true` かつ `Kind().IsReplenishment()`・`Quantity()` が 5・`OccurredAt()` が渡した時刻・`Actor()` が渡した ID・`Note()` が空;-1 と 1_000_000 → `errors.Is(err, domain.ErrValidation)`。`NoInitialQuantity().Replenishment(...)` が `false`。
- [ ] **Step 2: 失敗を確認** — `cd server && go test ./internal/domain/stock/ -run TestNewInitialQuantity` → FAIL(未定義)
- [ ] **Step 3: 実装** — 0 を先に判定し、それ以外は `NewQuantity` に委ねる。空の Note は既存の生成関数(`NewNote("")` 等、既存の書き方に合わせる)。
- [ ] **Step 4: 通過を確認** — 同コマンドで PASS
- [ ] **Step 5: Commit** — `feat: 商品追加時の初期在庫を表す値オブジェクトを足す`

### Task 2: app/product — 作成と同じトランザクションで初期在庫を記録

**Files:**
- Modify: `server/internal/app/product/service.go`, `server/internal/app/product/repository.go`
- Modify(呼び出し側): `server/cmd/mindstock/main.go:86`, `server/internal/http/handler_test.go:141`, `server/internal/app/product/service_pg_test.go:41`
- Test: `server/internal/app/product/service_test.go`

**Interfaces:**
- Consumes: Task 1 の `dstock.InitialQuantity`
- Produces:
  - `repository.go`: `type MovementAppender interface { Append(ctx context.Context, pid dproduct.ID, m dstock.Movement) (dstock.MovementID, error) }`(`db.NewMovementRepository` と `stocktest.Movements` が満たす)
  - `func NewService(products Repository, households apphousehold.Repository, catalog appcatalog.Repository, movements MovementAppender, images ImageStorage, tx app.TxRunner, now func() time.Time, pub app.Publisher) *Service`
  - `func (s *Service) Adopt(ctx, actor, hid, item dcatalog.ItemID, name, unit, minimum, initial dstock.InitialQuantity) (View, error)`
  - `func (s *Service) AddCustom(ctx, actor, hid, name, bc, unit, minimum, initial dstock.InitialQuantity) (View, error)`

- [ ] **Step 1: 失敗するテストを書く**(`newEnv` に `movements: stocktest.NewMovements()` と固定の `now` を足し、既存の Adopt/AddCustom 呼び出しには `dstock.NoInitialQuantity()` を渡す)
  - `TestAdopt_WithInitialQuantity`: member が初期在庫 3 で採用 → `movements.ListByProduct(pid)` が 1 件、補充・数量 3・発生時刻=`now`・実行者=member。イベントは `ProductChanged` と `StockChanged`(同じ household / product)。
  - `TestAddCustom_WithInitialQuantity`: 同様(数量 2)。
  - `TestAddCustom_NoInitialQuantity`: `NoInitialQuantity()` → 変動 0 件、イベントは `ProductChanged` のみ。
  - `TestAddCustom_InitialQuantityForbidden`: viewer → `ErrForbidden`、stranger → `ErrNotFound`。どちらも変動 0 件、イベントなし。
  - `TestAddCustom_AppendFails`: `Append` が常にエラーを返すテスト内の偽物を渡す → `AddCustom` がエラー、イベントなし。
- [ ] **Step 1b: PG テスト(原子性)** — `service_pg_test.go` に `TestAddCustomWithInitialQuantityIsAtomic`: 同じ失敗する偽物と `db.Tx{DB: gdb}` で `AddCustom` → エラー、かつ `db.NewProductRepository(gdb)` で世帯の商品一覧が 0 件。
- [ ] **Step 2: 失敗を確認** — `cd server && go test ./internal/app/product/...` → コンパイルエラー/FAIL
- [ ] **Step 3: 実装** — `create` の tx 内で `s.products.Create(ctx, p)` の後、`initial.Replenishment(s.now(), actor)` が `true` なら `s.movements.Append`。コミット後に `ProductChanged`、記録したときだけ続けて `StockChanged` を発行。`main.go` では既存の `db.NewMovementRepository(gdb)` を 1 つ作って product と stock の両サービスに渡し、`now` は `time.Now`。ビルドを通すため、この時点の `product_handler.go` は `dstock.NoInitialQuantity()` を渡す(Task 3 で置き換える)。
- [ ] **Step 4: 通過を確認** — `cd server && go build ./... && go test ./internal/app/...`(PG テストは既存の手順で DB を上げて実行: `mise run up` 後に `go test ./internal/app/product/ -run Atomic`)→ PASS
- [ ] **Step 5: Commit** — `feat: 商品の追加と同じトランザクションで初期在庫を補充として記録する`

### Task 3: API 契約と handler

**Files:**
- Modify: `api/openapi.yaml`(`AdoptProductRequest` / `AddCustomProductRequest`)→ `mise run gen`
- Modify: `server/internal/http/product_handler.go`
- Test: `server/internal/http/product_handler_test.go`
- Modify: `docs/specs/inventory.md`(UC-INV-1 / UC-INV-2 / API 表)

**Interfaces:**
- Consumes: Task 1・2
- Produces: openapi の両スキーマに
  ```yaml
  initialQuantity:
    type: integer
    format: int32
    minimum: 0
    maximum: 999999
    description: 初期在庫。1 以上なら商品の作成と同時に補充として記録する。省略と 0 は記録しない。
  ```
  (生成型は `InitialQuantity *int32` の想定)。handler の補助 `func initialQuantityOf(raw *int32) (dstock.InitialQuantity, error)` — nil → `NoInitialQuantity()`、それ以外 → `NewInitialQuantity(*raw)`。

- [ ] **Step 1: openapi を直して生成** — `mise run gen`。web の `schema.gen.ts` も更新される。
- [ ] **Step 2: 失敗するテストを書く** — 既存の handler テストの書き方で:
  - 独自追加に `initialQuantity: 4` → `201`、`movements` に補充 4 が 1 件。
  - 採用に `initialQuantity: 4` → `201`、同上。
  - `initialQuantity: -1` / `1000000` → `400`(`code: validation`)、商品一覧が空。
  - `initialQuantity` 省略 → `201`、変動 0 件(既存テストが通ること)。
- [ ] **Step 3: 失敗を確認** — `cd server && go test ./internal/http/ -run Product` → FAIL
- [ ] **Step 4: 実装** — `productSettings` の後で `initialQuantityOf(req.Body.InitialQuantity)` を検証し、サービスに渡す。`handler_test.go` の `NewService` に既存の `s.movements` を渡す。
- [ ] **Step 5: 通過を確認** — `cd server && go test ./...` → PASS
- [ ] **Step 6: spec 追記** — inventory.md: UC-INV-1 の手順 2・3、UC-INV-2 の手順 1・2 に初期在庫と `initialQuantity` を足す。サービスの手順に「初期在庫が 1 以上なら同じトランザクションで補充を追記し、`stock.changed` も発行する」。例外フローに「`initialQuantity` が 0〜999,999 でない → `400`」。API 表の両行のリクエストとエラーを更新。
- [ ] **Step 7: Commit** — `feat: 商品の採用・独自追加で初期在庫を受け付ける`

### Task 4: web — フォームに初期在庫欄

**Files:**
- Modify: `web/src/features/catalog/AddProductPage.tsx`
- Test: `web/src/features/catalog/AddProductPage.test.tsx`
- Story: `web/src/features/catalog/AddProductPage.stories.tsx`(既存 Story が欄込みで描ければ変更不要)

**Interfaces:**
- Consumes: Task 3 で生成された `initialQuantity?: number`
- Produces: `ProductForm` の props に `initialStock: string` / `onInitialStockChange: (value: string) => void`。検証は既存の `parseMinimumStock`(0〜999,999 の整数)を使う。

- [ ] **Step 1: 失敗するテストを書く**
  - 「初期在庫を入れて採用すると initialQuantity を送る」: 既存の採用テストの流れで `getByLabelText("初期在庫")` に 3 → body が `{ catalogItemId: "c1", name: "緑茶", unit: "本", minimumStock: 2, initialQuantity: 3 }`。
  - 「独自追加で初期在庫を入れると initialQuantity を送る」: 同様に `/api/households/{householdId}/products`。
  - 「初期在庫が 0 なら initialQuantity を送らない」: 既存の採用テストの期待 body がそのまま通る(欄の初期値は `"0"`)。
  - 「初期在庫が不正なら送信できない」: 欄を空にする、`-1` を入れる → 送信ボタンが disabled。
- [ ] **Step 2: 失敗を確認** — `cd web && npx vitest run src/features/catalog/AddProductPage.test.tsx` → FAIL
- [ ] **Step 3: 実装** — `ProductForm` の最低在庫の下に `TextField label="初期在庫" type="number" min={0} inputMode="numeric" hint="今ある数。0 なら記録しません"`。`valid` に `parseMinimumStock(props.initialStock) !== null` を足す。`AdoptForm` / `CustomForm` に `useState("0")` を持たせ、送信時に値が 1 以上のときだけ `initialQuantity` を body に入れる。
- [ ] **Step 4: 通過を確認** — `cd web && npx vitest run && npx tsc -b && npm run lint`(既存のスクリプト名に合わせる)→ PASS
- [ ] **Step 5: Commit** — `feat(web): 商品追加フォームに初期在庫欄を足す`
