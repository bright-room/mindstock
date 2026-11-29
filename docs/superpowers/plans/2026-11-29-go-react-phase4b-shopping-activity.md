# フェーズ 4b: 手動希望・買い物リスト・活動履歴・通知 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 手動希望(設定・解除、補充で自動解除)と、それを含む買い物リスト・世帯の活動履歴・在庫アラート(ベル)を Go サーバと React SPA に載せ、ナビに「買い物」「履歴」を足す。

**Architecture:** 4a の構成(`http → app ← infra`、`domain` 横断、`api/openapi.yaml` 正本)をそのまま使う。手動希望は `products.wanted` 列に持つが、ドメインの `Product` には入れず(P2 の決定「手動希望は Stock から分離した読みモデルの入力」)、専用の `WantedRepository` が単一列だけを読み書きする。買い物の要否(在庫不足 / 手動希望 / 不要)はサーバで判定して `Stock` に載せるので、web の買い物リスト・サマリ・アラート・詳細のトグルはすべて既存の `["stocks", hid]` から作る。活動履歴は新設 API で、4a の履歴行の組み立てを世帯単位に広げる。

**Tech Stack:** 4a と同じ。新しい依存は無い(アイコン・テーマは UI フェーズ)。

**Spec:** `docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md`(§7 の「4.」の後半)。振る舞いの正本は `docs/specs/inventory.md` の UC-INV-6(手順 7)・11・12・13 と、通知は `docs/superpowers/specs/2026-06-13-stock-alert-notifications-design.md`。画面の文言は現行 `frontend/src/commonMain/composeResources/values/strings.xml` を流用する(キーは各タスクに記す)。4a 申し送り `docs/superpowers/plans/2026-11-29-go-react-phase4a-followups.md` の「4b で対応する」6 項目をすべてここで扱い、「後続で対応する」には手を付けない。

## 決定事項

| 論点 | 決定 | 決定者 |
|---|---|---|
| 手動希望の保存先 | `products.wanted`(`boolean not null default false`)。書き込みは `WantedRepository.Set` の単一列 UPDATE だけ。`ProductRepository.Save` は列を列挙して更新しているので `wanted` を上書きしない。追記の履歴表(現行 `product_wanted_events`)は読む手段が無かったので作らない | 判断 |
| ドメインでの持ち方 | `Product` には入れない。`dstock.Wanted`(値型)を在庫一覧の組み立て時に `Stock` と並べて渡す | 判断(P2 踏襲) |
| 要否の判定 | `dstock.JudgeNeed(status Status, w Wanted) Need`。状態が `ok` 以外 → `shortage`、`ok` かつ希望 → `wanted`、それ以外 `none`(現行 `ShoppingNeed.judge` と同じ) | 仕様どおり |
| 手動希望の権限 | `RequireCanEditStock`(viewer 不可 → 403)。現行は検査なし | ユーザ(フェーズ 3) |
| 手動希望の API | `PUT /api/products/{productId}/wanted`、本文 `{ "wanted": boolean }`、`204`。商品行を `FOR UPDATE` でロックしてから書く(補充と直列化) | 判断 |
| アーカイブ済みへの手動希望 | `true` の設定は 409(`ErrConflict`)。`false` は通す(冪等) | 判断 |
| 補充での解除 | 補充と同じトランザクション・同じロックの中で `wanted=false` にする。消費・訂正は触らない | 仕様どおり |
| アーカイブでの解除 | アーカイブ時に `wanted=false` にする。復元で希望が蘇らないようにするため | 判断 |
| 買い物リストの API | 新設しない。`Stock` に `wanted: boolean` と `need: shortage|wanted|none` を足す(どちらも必須) | 判断 |
| 買い物の完了チェック | 現行どおりクライアントの一時的な印(API なし・保存しない・再マウントで消える) | 判断(現行踏襲) |
| 買い物リストからの補充 | 4a の `MoveSheet` を日付欄なし(`hideDate`)で開き、発生時刻は送信時の現在時刻 | 仕様どおり |
| サマリの件数 | **現行から変える**。現行は希望している商品をすべて数え、在庫不足でもある商品を二重に数えていた。4b は `need` で数える(切らし = `status=out`、そろそろ = `status=low`、自分で追加 = `need=wanted`)。合計は買い物リストの行数と一致する | 判断(ユーザ確認済み) |
| 活動履歴の API | 新設 `GET /api/households/{hid}/activity`。採用中の商品の補充・消費を新しい順(`occurred_at` 降順、同時刻は `id` 降順)。行は 4a の `Movement` に `product`(`id` / `name` / `unit`)を足した `ActivityEntry`。アーカイブ済みは含めない(仕様どおり)。ページングなし | 判断 |
| 活動の数量表示 | 実効数量(訂正後)を出し、訂正済みなら「 · 訂正済」を付ける。現行は元の数量 + 訂正済で、4a の商品詳細(実効数量)と食い違っていた | 判断(ユーザ確認済み) |
| 活動の日付の区切り | ブラウザのローカル日付(`occurredAt.ts` と同じ)。今日 / 昨日 / N日前(7 日未満)/ `YYYY-MM-DD`。時刻は `H:mm` | 判断 |
| 通知 | 現行どおりクライアントで導出。状態 `out` → 在庫切れ、`low` → 残りわずか、`ok` かつ `forecastDays <= 5` → もうすぐ切れそう。在庫一覧の順で先頭 6 件。既読管理なし | 仕様どおり |
| ベルの置き場所 | 狭幅は在庫ホームの見出し(件数 1 以上で赤い点)、840px 以上はサイドバーの「お知らせ」(点なし)。シートの開閉状態は `AppShell` が持ち、在庫ホームへは `onOpenNotifications` で渡す | 判断(現行踏襲) |
| viewer の表示 | 補充ボタン・リストから外す・「在庫から探して追加」・詳細の希望トグルを出さない。チェックは出す | 判断(現行は全員に表示) |
| ナビ | 在庫 / 買い物 / 履歴 / 設定。中央の追加 FAB は作らない(UI フェーズ)。ルートは `/shopping`、`/activity` で、どちらもシェル内 | 判断 |

## Global Constraints

- Kotlin 一式には触れない。新規コードは `api/` `server/` `web/` に置く。
- 依存方向: `internal/http → internal/app ← internal/infra/*`。`internal/domain` は標準ライブラリ + `github.com/google/uuid` のみ。
- 公開関数で「`nil` の `*T` + `nil` error」を返さない。不在は `domain.ErrNotFound` をラップして返す。
- 公開シグネチャで生の `bool` / `string` / `int` を引き回さない(手動希望は `dstock.Wanted`)。
- 区分の判定は述語メソッドで行い、外側で `==` 比較しない(`Need.IsShortage()` / `IsWanted()` / `IsNone()`、`Wanted.IsWanted()`)。
- エラーは `{"code","message"}`。写像は `server/internal/http/errors.go` の `classify` だけで、新しい code は増やさない。
- 非メンバー(商品・世帯が存在しない場合を含む)は 404、メンバーだが権限が無い場合は 403。
- マイグレーションは GORM `AutoMigrate`。生成コード(`api.gen.go` / `schema.gen.ts`)はコミットする。
- web のクエリキーと無効化(4a の表に追加・変更):
  - `["activity", householdId]` — 活動履歴(新設)
  - 補充・消費・訂正の成功時: `["stocks", hid]`・`["movements", hid, pid]`・`["activity", hid]` を無効化(`useInvalidateStock` を拡張)
  - 手動希望の成功時: `["stocks", hid]` を無効化
  - アーカイブ・復元の成功時: 4a のキーに加えて `["activity", hid]`
  - 設定変更の成功時: 4a の行差し替えに加えて `["activity", hid]` を無効化(行が単位を持つため)
- **無関係な整形をしない**(web に Prettier 設定が無い。触った行以外のインデント・引用符・改行を変えない)。
- テストは Go 標準 `testing`、web は Vitest + Testing Library。
- コミットメッセージに issue / PR 番号を書かない。

## Review Focus

1. **補充と「希望を立てる」が同時に走る** — どちらの順でも最終状態が一意(補充が後なら `wanted=false`、希望が後なら `true`)で、補充の解除が希望の書き込みに上書きされて消えない。→ Task 3 の実 DB 並行テストで固定する。
2. **viewer・非メンバーが `PUT wanted` を直接呼ぶ** — viewer は 403、非メンバーと存在しない商品は 404。→ Task 3 のサービステスト、Task 4 の HTTP テストで固定する。
3. **希望している商品が在庫不足にもなる / 消費する** — 買い物リストには自動側に 1 回だけ出る。サマリの合計は行数と一致する。消費しても希望は残る。→ Task 1・3・6 のテストで固定する。
4. **日付の境目の活動**(ローカル 0:30 の記録と 23:50 の記録)— 別の日の見出しに分かれ、「昨日」と「今日」が正しく付く。→ Task 7 のテストで固定する(`now` は引数で渡す)。
5. **他のメンバーがアーカイブした商品を、買い物リストから補充・希望する** — 409 → 「この商品はアーカイブされています」を出し、在庫を取り直す。→ Task 6 のテストで固定する。

---

## ファイル構成

```
api/openapi.yaml                                     Stock の wanted / need、wanted・activity のパス(Modify)
server/internal/domain/stock/need.go                 Wanted・Need・JudgeNeed
server/internal/app/stock/repository.go              WantedRepository(Modify)
server/internal/app/stock/service.go                 一覧に希望と要否・SetWanted・補充/アーカイブで解除・Activity(Modify)
server/internal/app/stock/stocktest/fake.go          インメモリ Wanted(Modify)
server/internal/infra/db/product.go                  wanted 列(Modify)
server/internal/infra/db/wanted.go                   WantedRepository
server/internal/http/stock_handler.go                SetWanted・ListActivity・Stock の写像(Modify)
server/cmd/mindstock/main.go                         配線(Modify)
web/src/app/AppShell.tsx                             ナビ 4 項目・お知らせ・シートの開閉(Modify)
web/src/app/router.tsx                               /shopping・/activity(Modify)
web/src/features/stock/useStocks.ts                  useSetWanted・無効化の拡張(Modify)
web/src/features/stock/MoveSheet.tsx                 hideDate(Modify)
web/src/features/stock/StockHomePage.tsx             サマリ・ベル(Modify)
web/src/features/stock/ProductDetailPage.tsx         希望トグル(Modify)
web/src/features/shopping/ShoppingPage.tsx
web/src/features/shopping/AddToListSheet.tsx
web/src/features/shopping/shopping.ts                自動/手動の分割・目安数
web/src/features/activity/ActivityPage.tsx
web/src/features/activity/useActivity.ts
web/src/features/activity/grouping.ts                日付の区切り
web/src/features/notification/alerts.ts              アラートの導出
web/src/features/notification/NotificationSheet.tsx
```

---

### Task 1: ドメイン — 手動希望と買い物の要否

**Files:**
- Create: `server/internal/domain/stock/need.go`
- Test: `server/internal/domain/stock/need_test.go`

**Interfaces:**
- Consumes: 4a の `dstock.Status`
- Produces:
  - `type Wanted struct{ v bool }`、`WantedOf(b bool) Wanted`、`IsWanted() bool`、`var NotWanted = Wanted{}`
  - `type Need string`、`NeedShortage = "shortage"` / `NeedWanted = "wanted"` / `NeedNone = "none"`、`String()`、`IsShortage()` / `IsWanted()` / `IsNone() bool`、`OnList() bool`(`none` 以外)
  - `func JudgeNeed(s Status, w Wanted) Need`

- [ ] **Step 1: テストを書く** — `TestJudgeNeed`(表駆動 `status, wanted → need`): `(out,false)→shortage`、`(out,true)→shortage`、`(low,true)→shortage`、`(ok,true)→wanted`、`(ok,false)→none`。`TestNeedOnList`: shortage / wanted が true、none が false
- [ ] **Step 2: 失敗を確認** — `cd server && go test ./internal/domain/stock/...` → コンパイルエラー
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — 同コマンドで PASS
- [ ] **Step 5: コミット** — `feat(server): 手動希望と買い物の要否のドメインを追加`

### Task 2: 永続化 — products.wanted と WantedRepository

**Files:**
- Modify: `server/internal/app/stock/repository.go`(interface 追加)
- Create: `server/internal/infra/db/wanted.go`, `server/internal/infra/db/wanted_test.go`
- Modify: `server/internal/infra/db/product.go`(`productRow` に `Wanted bool \`gorm:"not null;default:false"\``)
- Modify: `server/internal/app/stock/stocktest/fake.go`(インメモリ `Wanted`)

**Interfaces:**
- Consumes: Task 1 の `dstock.Wanted`
- Produces:
  - `type WantedRepository interface {`
    - `ListWanted(ctx context.Context, hid dhousehold.ID) (map[dproduct.ID]dstock.Wanted, error)` — 希望が立っている商品だけをキーに持つ(状態は問わない)
    - `Set(ctx context.Context, pid dproduct.ID, w dstock.Wanted) error` — `wanted` 列だけを更新。対象が無ければ `domain.ErrNotFound`
  - `}`
  - `db.NewWantedRepository(db *gorm.DB) *WantedRepository`
  - `stocktest.NewWanted() *stocktest.Wanted`(`var _ appstock.WantedRepository` で適合チェック)

- [ ] **Step 1: テストを書く**(`dbtest` の実 DB)
  - `TestWantedSetAndList`: 2 世帯に商品を作り、世帯 A の 1 商品を `true` → `ListWanted(A)` に 1 件、`ListWanted(B)` は空。`false` に戻すと空
  - `TestWantedSetNotFound`: 存在しない商品 → `errors.Is(err, domain.ErrNotFound)`
  - `TestProductSaveKeepsWanted`: `Set(true)` のあと `ProductRepository.Save`(単位変更)をしても `ListWanted` に残る
  - 既存の行がある DB でも AutoMigrate が通る(既定値 false)ことを `TestOpen` 系の既存テストで担保(追加不要なら追加しない)
- [ ] **Step 2: 失敗を確認** — `go test ./internal/infra/db/...` → コンパイルエラー
- [ ] **Step 3: 実装する** — `Set` は `Model(&productRow{}).Where("id = ?", ...).Update("wanted", ...)`。`RowsAffected == 0` で `ErrNotFound`(同値更新でも PostgreSQL は 1 を返す)
- [ ] **Step 4: 通ることを確認** — PASS
- [ ] **Step 5: コミット** — `feat(server): 商品の手動希望の列と永続化を追加`

### Task 3: ユースケース — 希望の設定・一覧への反映・解除・活動履歴

**Files:**
- Modify: `server/internal/app/stock/service.go`, `server/internal/app/stock/service_test.go`, `server/internal/app/stock/service_pg_test.go`
- Modify: `server/cmd/mindstock/main.go`(`NewService` の引数追加)

**Interfaces:**
- Consumes: Task 1・2、4a の `Service` 内部(`lockStock` / `record` / `changeStatus` / `History` の行組み立て)
- Produces:
  - `NewService(products, movements, wanted WantedRepository, households, residents, images, tx, now)` — `wanted` を `movements` の直後に追加
  - `StockView` に `Wanted dstock.Wanted` と `Need dstock.Need` を追加(`List` が `ListWanted` 1 回で埋める)
  - `func (s *Service) SetWanted(ctx context.Context, actor dresident.ID, pid dproduct.ID, w dstock.Wanted) error` — tx 内で `lockStock`(`RequireCanEditStock`)→ アーカイブ済みかつ `w.IsWanted()` なら `domain.ErrConflict` → `Set`
  - `Replenish`: `Append` の後、同じ tx で `Set(pid, NotWanted)`
  - `Archive`: `Save` の後、同じ tx で `Set(pid, NotWanted)`
  - `type ActivityRow struct { HistoryRow; Product dproduct.Product }`
  - `func (s *Service) Activity(ctx context.Context, actor dresident.ID, hid dhousehold.ID) ([]ActivityRow, error)` — `RequireMember`、採用中の商品 → `ListByProducts` → 全商品の `Entries()` → 実行者を `ListByIDs` 1 回 → 新しい順。行の組み立ては `History` と共通の非公開関数に切り出す(実行者が居ないときのエラーの包み方も共通)

- [ ] **Step 1: テストを書く**(fake)
  - `TestListWantedAndNeed`: 在庫 0 で希望あり → `Need.IsShortage()` かつ `Wanted.IsWanted()`、在庫十分で希望あり → `IsWanted()`、希望なし → `IsNone()`
  - `TestSetWanted`: member が `true` → 一覧で希望あり。viewer → `ErrForbidden`、非メンバー → `ErrNotFound`、存在しない商品 → `ErrNotFound`、アーカイブ済みに `true` → `ErrConflict`、`false` は成功
  - `TestReplenishClearsWanted`: 希望あり → 補充 → 希望なし。`TestConsumeKeepsWanted`: 消費しても残る。`TestArchiveClearsWanted`: アーカイブ → 復元で希望なし
  - `TestActivity`: 2 商品に補充・消費・訂正を混ぜ、アーカイブ済み商品の変動も置く → 訂正行・アーカイブ済みは含まれず、新しい順(同時刻は ID 降順)。訂正済みの行の `Effective` と `Corrected()`、`Product.Name` が入る。非メンバー → `ErrNotFound`。変動 0 件 → 空スライス(nil でない)
  - `service_pg_test.go` に `TestReplenishAndSetWantedConcurrent`: 同じ商品に補充と `SetWanted(true)` を 20 組ゴルーチンで同時に流し、すべてエラーなし・変動が 20 件。続けて「`SetWanted(true)` → 補充」の順で 1 組実行すると `ListWanted` が空、「補充 → `SetWanted(true)`」なら希望が残る(最後に書いた方が効く)
- [ ] **Step 2: 失敗を確認** — `go test ./internal/app/stock/...` → FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — `go vet ./... && go test ./...` PASS
- [ ] **Step 5: コミット** — `feat(server): 手動希望の設定と活動履歴のユースケースを追加`

### Task 4: API — Stock の拡張・手動希望・活動履歴

**Files:**
- Modify: `api/openapi.yaml`、`server/internal/http/api/api.gen.go`(生成)、`web/src/api/schema.gen.ts`(生成)
- Modify: `server/internal/http/stock_handler.go`, `server/internal/http/stock_handler_test.go`

**Interfaces:**
- Consumes: Task 3
- Produces(OpenAPI):
  - `ShoppingNeed`: `enum [shortage, wanted, none]`
  - `Stock` に必須 `wanted: boolean`、`need: ShoppingNeed`
  - `PUT /api/products/{productId}/wanted`(`operationId: setWanted`)本文 `WantedRequest { wanted: boolean }`(必須)→ `204` / 400 / 401 / 403 / 404 / 409 / 500
  - `GET /api/households/{householdId}/activity`(`operationId: listActivity`)→ `200 ActivityList { entries: ActivityEntry[] }` / 400 / 401 / 403 / 404 / 500
  - `ActivityEntry` = `Movement` の全フィールド(`allOf`)+ 必須 `product { id: uuid, name: string, unit: string }`
- Produces(Go): `SetWanted` / `ListActivity` ハンドラ。`toAPIStock` に `wanted` / `need`。`ActivityEntry` の写像は 4a の `toAPIMovement` を再利用する

- [ ] **Step 1: テストを書く**(`stock_handler_test.go`、4a と同じ fake 構成)
  - `GET /stocks` の行に `"wanted":true,"need":"wanted"` が入る
  - `PUT .../wanted` `{"wanted":true}` → 204。viewer → 403、他世帯の商品 → 404、本文なし・`wanted` 欠落 → 400
  - `GET .../activity` → 200 で `entries[0].product.name` と `effectiveQuantity`。0 件で `{"entries":[]}`(null でない)。非メンバー → 404
- [ ] **Step 2: 失敗を確認** — `go test ./internal/http/...` → FAIL
- [ ] **Step 3: 実装する** — 生成は `cd server && go generate ./internal/http/api` と `cd web && npm run gen:api`
- [ ] **Step 4: 通ることを確認** — `go vet ./... && go test ./...` PASS、`cd web && npm run lint && npm test` PASS(型の追加で既存の web テストのモックが壊れたら、モックに `wanted:false, need:"none"` を足すだけ直す)
- [ ] **Step 5: コミット** — `feat: 手動希望と活動履歴の API を追加`

### Task 5: Web — ナビ・ルート・hooks

**Files:**
- Modify: `web/src/app/AppShell.tsx`, `web/src/app/AppShell.test.tsx`, `web/src/app/router.tsx`, `web/src/app/router.test.tsx`
- Modify: `web/src/features/stock/useStocks.ts`
- Create: `web/src/features/activity/useActivity.ts`
- Create(仮置き): `web/src/features/shopping/ShoppingPage.tsx`, `web/src/features/activity/ActivityPage.tsx` — 見出しだけ(Task 6・7 で中身)

**Interfaces:**
- Consumes: Task 4 の型
- Produces:
  - `NAV_ITEMS`: `/`「在庫」、`/shopping`「買い物」(`nav_shop`)、`/activity`「履歴」(`nav_activity`)、`/settings`「設定」
  - `useSetWanted(householdId: string): UseMutationResult<void, Error, { productId: string; wanted: boolean }>` — 成功時 `["stocks", hid]` を無効化
  - `useInvalidateStock` が `["activity", hid]` も無効化する
  - `type ActivityEntry = components["schemas"]["ActivityEntry"]`、`useActivity(householdId: string): UseQueryResult<ActivityEntry[]>`(キー `["activity", householdId]`)
  - `ShoppingPage({ householdId, onOpenProduct })`、`ActivityPage({ householdId, onOpenProduct })`
  - アーカイブ・復元・設定変更の成功時に `["activity", hid]` を無効化(`web/src/features/catalog/useProducts.ts` を Modify)

- [ ] **Step 1: テストを書く**
  - `AppShell.test.tsx`: 狭幅・広幅ともナビに「在庫」「買い物」「履歴」「設定」がこの順で並び、「買い物」で `/shopping` に遷移し `aria-current="page"`
  - `router.test.tsx`: `/shopping` と `/activity` がシェル内で描画される(ナビがある)
- [ ] **Step 2: 失敗を確認** — `npx vitest run src/app` → FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — `npm run lint && npm test` PASS
- [ ] **Step 5: コミット** — `feat(web): ナビに買い物と履歴を追加`

### Task 6: Web — 買い物リスト

**Files:**
- Create: `web/src/features/shopping/shopping.ts`, `web/src/features/shopping/shopping.test.ts`
- Create: `web/src/features/shopping/AddToListSheet.tsx`, `web/src/features/shopping/AddToListSheet.test.tsx`
- Modify: `web/src/features/shopping/ShoppingPage.tsx`、Create: `web/src/features/shopping/ShoppingPage.test.tsx`
- Modify: `web/src/features/stock/MoveSheet.tsx`, `web/src/features/stock/MoveSheet.test.tsx`(`hideDate`)

**Interfaces:**
- Consumes: Task 5 の `useSetWanted`、4a の `useStocks` / `MoveSheet` / `showNotice`
- Produces:
  - `splitShopping(stocks: Stock[]): { auto: Stock[]; manual: Stock[] }` — `need` で分ける。順は在庫一覧の順
  - `shortageOf(stock: Stock): number` — `max(minimumStock − quantity, 0)`
  - `MoveSheet` に `hideDate?: boolean`(既定 false)。true のとき日付欄・チップを出さず、`occurredAt` は送信時の `new Date().toISOString()`
  - `AddToListSheet({ open, householdId, stocks, onClose })` — 候補は `need === "none"`

画面(上から): 見出し「買い物リスト」(`shop_title`)と副題(`shop_subtitle`)→ 「在庫から探して追加」/副文(`shop_add_from_stock_title` / `shop_add_from_stock_sub`、`canEditStock` のときだけ。押すと `AddToListSheet`)→ 読み込み中スピナー / 取得エラー「在庫を読み込めませんでした」+再試行(空状態を出さない)→ 行が 0 なら空状態(`shop_empty_title` / `shop_empty_sub`)→ 進捗「あと N 点で買い物完了」「done/total」(`shop_progress` / `shop_progress_count`)→ 「在庫が少ない」(`shop_section_auto`、手動行もあるときだけ)と自動行 → 「自分で追加」(`shop_section_manual`)と手動行。

行: チェックボックス(`aria-label` は商品名。押すと完了の印をトグル、印の付いた行は `opacity-50`。状態は `Record<productId, boolean>` の `useState`)→ 商品名(押すと `onOpenProduct`)→ 自動行は状態ラベル(4a の `statusLabel`)と「· 目安 N単位」(`shop_shortage`)、予測があれば「あと約N日」(`forecast_days_left_plain`)。手動行は「自分で追加」バッジ(`shop_manual_badge`)と「在庫 N単位」(`shop_stock_qty`)→ 手動行だけ「リストから外す」(`shop_remove`、テキストボタン)→「補充」(`action_replenish`、`MoveSheet` を `hideDate` で開く)。外す・補充は `canEditStock` のときだけ。外す成功で「買い物リストから外しました」(`toast_removed_from_list`)。409 は「この商品はアーカイブされています」を出して `["stocks", hid]` を無効化。

AddToListSheet: 見出し「在庫から追加」(`shop_add_sheet_title`)→ 検索(`shop_add_search_placeholder`、4a の `matchesQuery`)→ 行(商品名・「在庫 N単位」・「追加」`shop_add_action`。押すと `setWanted(true)`、成功で「買い物リストに追加しました」`toast_added_to_list`。シートは開いたまま、その行は「追加済み」`shop_add_added` で無効)→ 候補 0 は `shop_add_empty_all`、検索 0 件は `shop_add_empty_none` →「閉じる」(`shop_add_close`)。「追加済み」は在庫の再取得で行が候補から消えるまでの局所状態。

- [ ] **Step 1: テストを書く**
  - `shopping.test.ts`: `need` が shortage / wanted / none の 3 件から auto 1・manual 1。`shortageOf`: 最低 3・在庫 1 → 2、在庫 5 → 0、在庫 −1 → 4
  - `ShoppingPage.test.tsx`: 自動 1・手動 1 で両見出しと「あと 2 点で買い物完了」「0/2」。1 行チェックで「あと 1 点」「1/2」。手動 0 なら「在庫が少ない」見出しが出ない。行 0 で「買うものはありません」。「リストから外す」で `PUT .../wanted` body `{wanted:false}`。「補充」でシートが開き日付欄(`aria-label="日付"`)が無い。viewer では「在庫から探して追加」「リストから外す」「補充」が無くチェックはある。外すが 409 で「この商品はアーカイブされています」
  - `AddToListSheet.test.tsx`: 候補は `need:"none"` だけ。「追加」で `PUT` body `{wanted:true}`、行が「追加済み」になりシートは開いたまま。候補 0 で `shop_add_empty_all`、検索不一致で `shop_add_empty_none`
  - `MoveSheet.test.tsx`: `hideDate` で日付欄が無く、送信した `occurredAt` が送信時刻(`vi.useFakeTimers` で固定した now の ISO)
- [ ] **Step 2: 失敗を確認** — `npx vitest run src/features/shopping src/features/stock` → FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — `npm run lint && npm test` PASS
- [ ] **Step 5: コミット** — `feat(web): 買い物リストを追加`

### Task 7: Web — 活動履歴

**Files:**
- Create: `web/src/features/activity/grouping.ts`, `web/src/features/activity/grouping.test.ts`
- Modify: `web/src/features/activity/ActivityPage.tsx`、Create: `web/src/features/activity/ActivityPage.test.tsx`

**Interfaces:**
- Consumes: Task 5 の `useActivity`
- Produces:
  - `dayLabel(at: Date, now: Date): string` — ローカル日付の差 `diff` が `<= 0` で「今日」、1 で「昨日」、`< 7` で「N日前」、それ以外 `YYYY-MM-DD`(`activity_day_*`)
  - `groupByDay(entries: ActivityEntry[], now: Date): { label: string; entries: ActivityEntry[] }[]` — 入力順(新しい順)を保ち、連続する同じ見出しをまとめる
  - `timeOfDay(at: Date): string` — `H:mm`(時は 0 埋めしない)

画面: 見出し「履歴」(`activity_title`)と副題(`activity_subtitle`)→ 読み込み中 / 取得エラー(「履歴を読み込めませんでした」+再試行、空状態を出さない)→ 0 件は空状態(`activity_empty_title` / `activity_empty_sub`)→ 日ごとの見出しとカード。行: 商品名、「補充 3個 · 太郎」(`activity_row_summary`、動詞は `history_replenish` / `history_consume`、数量は `effectiveQuantity`、訂正済みなら「 · 訂正済」`history_corrected_badge` を付ける)、右に `H:mm`。行を押すと `onOpenProduct(product.id)`。

- [ ] **Step 1: テストを書く**(日付はすべて `new Date(y, m-1, d, h, min)` のローカル時刻で組み立てる)
  - `grouping.test.ts`: now = 11/29 12:00 で、11/29 0:30 →「今日」、11/28 23:50 →「昨日」、11/26 →「3日前」、11/22 →「7日前」ではなく `2026-11-22`。`groupByDay` が [今日 2 件, 昨日 1 件] にまとめる。`timeOfDay(9:05)` が `9:05`
  - `ActivityPage.test.tsx`: 見出し「今日」と行「補充 3個 · 太郎」と時刻。訂正済み行に「訂正済」と実効数量。0 件で「まだ記録がありません」。取得エラーで空状態が出ない。行を押すと `onOpenProduct`
- [ ] **Step 2: 失敗を確認** — FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — `npm run lint && npm test` PASS
- [ ] **Step 5: コミット** — `feat(web): 世帯の活動履歴を追加`

### Task 8: Web — 在庫ホームのサマリと商品詳細の希望トグル

**Files:**
- Modify: `web/src/features/stock/StockHomePage.tsx`, `web/src/features/stock/StockHomePage.test.tsx`
- Modify: `web/src/features/stock/ProductDetailPage.tsx`, `web/src/features/stock/ProductDetailPage.test.tsx`
- Modify: `web/src/app/router.tsx`(`IndexPage` から `onOpenShopping` を渡す)

**Interfaces:**
- Consumes: Task 5 の `useSetWanted`
- Produces: `StockHomePage` に `onOpenShopping: () => void` prop

- サマリ帯(検索中は出さない。押すと `onOpenShopping`): `out` / `low` / `need=wanted` の件数の合計が 1 以上なら「N点 買い物リストにあります」(`summary_need_title`)と、自分で追加が 1 以上なら「切らし A ・ そろそろ B ・ 自分で追加 C」(`summary_need_sub_want`)、0 なら `summary_need_sub`。合計 0 は 4a のまま
- 詳細: 補充/消費ボタンの下、履歴の上。`need=shortage` なら「在庫が少ないため、買い物リストに表示中です」(`detail_wanted_auto`、全員に表示)。それ以外は `canEditStock` のときだけ、希望ありなら「買い物リストから外す」(`detail_wanted_remove`)、なしなら「買い物リストに入れる」(`detail_wanted_add`)。成功で `toast_added_to_list` / `toast_removed_from_list`、409 は「この商品はアーカイブされています」

- [ ] **Step 1: テストを書く**
  - `StockHomePage.test.tsx`: out 1・low 0・希望で ok 1・希望で out 1 → 「3点 買い物リストにあります」「切らし 2 ・ そろそろ 0 ・ 自分で追加 1」(二重に数えない)。希望 0 で `summary_need_sub` の形。検索中はサマリが無い。サマリを押すと `onOpenShopping`
  - `ProductDetailPage.test.tsx`: `need:"shortage"` で案内文だけ。`need:"none"` で「買い物リストに入れる」→ `PUT` `{wanted:true}`。`need:"wanted"` で「買い物リストから外す」。viewer はボタン無し
- [ ] **Step 2: 失敗を確認** — FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — `npm run lint && npm test` PASS
- [ ] **Step 5: コミット** — `feat(web): サマリに自分で追加を含め、商品詳細に買い物リストの切り替えを追加`

### Task 9: Web — 通知(ベルとお知らせシート)

**Files:**
- Create: `web/src/features/notification/alerts.ts`, `web/src/features/notification/alerts.test.ts`
- Create: `web/src/features/notification/NotificationSheet.tsx`, `web/src/features/notification/NotificationSheet.test.tsx`
- Modify: `web/src/app/AppShell.tsx`(+test)、`web/src/features/stock/StockHomePage.tsx`(+test)、`web/src/app/router.tsx`

**Interfaces:**
- Consumes: 4a の `useStocks`、Task 8 の `StockHomePage`
- Produces:
  - `type StockAlert = { stock: Stock; reason: "out" | "low" | "soon" }`
  - `SOON_DAYS = 5`、`MAX_ALERTS = 6`
  - `stockAlerts(stocks: Stock[]): StockAlert[]` — 在庫一覧の順。`out` → out、`low` → low、`ok` かつ `forecastDays !== undefined && forecastDays <= 5` → soon。先頭 6 件
  - `NotificationSheet({ open, householdId, onClose, onOpenProduct })` — MUI `Drawer anchor="bottom"`
  - `AppShell` が `notificationsOpen` state を持ち、世帯 ID が変わったら閉じる。子へは React context `useOpenNotifications(): () => void` で開く関数を渡す(`AppShell.tsx` に置く)
  - `StockHomePage` は狭幅(`useMediaQuery("(min-width:840px)")` が false)のときだけ見出しに「お知らせ」ボタン(`aria-label="お知らせ"`)を出し、アラートが 1 件以上なら赤い点(`data-testid="notification-dot"`)を付ける
  - 広幅のサイドバーはナビの後に「お知らせ」(`sidebar_notifications`、点なし)

シート: 見出し「お知らせ」(`notif_title`)と副題(`notif_subtitle`、0 件でも出す。0 件の空状態文言は無い)→ 行(商品名と「在庫を切らしています」/「そろそろ補充どきです」/「あと約N日で切れそうです」`notif_alert_out` / `notif_alert_low` / `notif_alert_soon`)。押すとシートを閉じて `/stock/$productId` へ。在庫の取得に失敗している間はアラート 0 件(点なし)。

- [ ] **Step 1: テストを書く**
  - `alerts.test.ts`: out・low・ok(予測 5)・ok(予測 6)・ok(予測なし)→ 3 件で reason は out / low / soon。8 件の out → 6 件。low で予測 1 でも reason は low(状態が優先)
  - `NotificationSheet.test.tsx`: 3 種の文言が出る。行を押すと `onClose` と `onOpenProduct(productId)`
  - `StockHomePage.test.tsx`: 狭幅で「お知らせ」ボタンと点。アラート 0 で点なし。広幅でボタンなし
  - `AppShell.test.tsx`: 広幅でサイドバーの「お知らせ」を押すとシートが開く
- [ ] **Step 2: 失敗を確認** — FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — `npm run lint && npm test && npm run build` PASS、`cd server && go vet ./... && go test ./...` PASS、リポジトリ直下で `docker build .` 成功
- [ ] **Step 5: コミット** — `feat(web): 在庫アラートのお知らせを追加`

### 仕上げ(タスク外)

- 申し送り `docs/superpowers/plans/2026-11-29-go-react-phase4b-followups.md` を 4a と同じ形(マージ前に確認すること / UI フェーズで対応する / フェーズ 5 で対応する / 後続で対応する / 仕様として残した既知事項)で書く。ブラウザでの通し確認に次を含める: 詳細で「買い物リストに入れる」→ 買い物リストの手動側に出る → 買い物リストから補充すると消える、在庫を減らして自動側に移る、チェックで進捗が進む、活動履歴に日付ごとに出る、狭幅のベルの点とシート、広幅のサイドバーの「お知らせ」。
- 4a 申し送りの「4b で対応する」6 項目が片付いたことを、4b の申し送りに 1 行で記す。
- イメージサイズ(arm64 / amd64 の `docker image inspect` と gzip)を測り、申し送りに記す。
