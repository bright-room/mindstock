# フェーズ 4a: 在庫の背骨・シェル・アーカイブ 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在庫(変動履歴から導出する数量・在庫状態・消費予測)、補充・消費・訂正、商品の変動履歴、アーカイブと復元を Go サーバに実装し、React SPA にシェル(狭幅は下部ナビ、840px 以上は左サイドバー)・在庫ホーム・商品詳細・補充/消費シート・訂正・アーカイブ済み一覧を載せる。

**Architecture:** フェーズ 1〜3 の構成(`http → app ← infra`、`domain` 横断、`api/openapi.yaml` を正本とした生成)をそのまま使う。新しい集約 `stock.Stock` は「商品 + その商品の変動すべて」で、数量・状態・予測・不変条件(アーカイブ済みへの補充禁止、在庫不足、訂正対象の妥当性、アーカイブ可否)をすべて持つ。更新系は「商品行を `FOR UPDATE` でロック → 変動を読む → `Stock` のメソッド → 追記/保存」に統一し、同じ商品への書き込みを直列化する。派生値はサーバで計算してレスポンスに入れ、web は表示と絞り込みだけを行う。

**Tech Stack:** フェーズ 3 と同じ。新しい依存は無い。

**Spec:** `docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md`(§7 の「4.」の前半)。振る舞いの正本は `docs/specs/inventory.md` の UC-INV-6〜10・14・15 と「正味数量の算出規則」「消費ペースの算出規則」。画面の文言は現行 `frontend/src/commonMain/composeResources/values/strings.xml` を流用する(キーは各タスクに記す)。フェーズ 3 申し送り `docs/superpowers/plans/2026-11-29-go-react-phase3-followups.md` の「フェーズ 4 で対応する」4 項目のうち、手動希望以外の 3 項目をここで扱う。

## フェーズ 4 の分割

フェーズ 4 は 1 PR では大きすぎる(15 タスク超)ため、縦に 2 つに切る。

| | 範囲 | PR |
|---|---|---|
| **4a(本計画)** | 在庫の背骨(サーバ全部 + 在庫ホーム・詳細・補充/消費・訂正)、シェル、アーカイブ/復元/アーカイブ済み一覧、商品マスタ行の在庫数 | 本計画 |
| 4b(4a のマージ後に計画) | 手動希望(`PUT /api/products/{pid}/wanted`、補充で解除、viewer 不可)と買い物リスト、世帯の活動履歴、通知(ベル・お知らせシート)、ナビへの「買い物」「履歴」追加、サマリの「自分で追加」 | 別 PR |

## 決定事項

| 論点 | 決定 | 決定者 |
|---|---|---|
| 補充・消費・訂正の権限 | `RequireCanEditStock`(owner / member)。viewer 不可 | ユーザ(フェーズ 3) |
| アーカイブ・復元の権限 | `RequireCanManageMaster`(owner のみ)。アーカイブ済み一覧は `RequireMember` | 仕様どおり |
| 訂正の意味(仕様の要確認 3) | **現行どおり上書き方式**。対象の実効数量を、その対象への最新の訂正の数量に置き換える。訂正自体は ±0 | 判断(現行踏襲) |
| 「最新の訂正」 | 同じ対象への訂正のうち **ID(追記順)が最大** のもの。訂正の発生時刻はサーバの現在時刻なので発生時刻の最大と実質同じで、同時刻の曖昧さが無い | 判断 |
| 訂正の発生時刻(仕様 4) | 現行どおりサーバの現在時刻。バックデート不可 | 判断(現行踏襲) |
| アーカイブ済み商品の訂正 | 現行どおり可能(ガードしない)。補充・消費は 409 | 判断(現行踏襲) |
| 数量が負のときのアーカイブ(仕様 10) | 現行どおり不可(ちょうど 0 のときだけ可) | 判断(現行踏襲) |
| 変動 ID | `bigserial`(int64)。API では整数(`format: int64`)。`MovementID` は 1 以上 | 判断 |
| 時刻 | `occurred_at` は `timestamptz`。消費ペースの「日付」は JST(`time.FixedZone("JST", 9*60*60)`)で数える。distroless に tzdata が無いので `LoadLocation` は使わない | 判断 |
| 現在時刻 | ドメインは現在時刻を読まない(`asOf time.Time` を引数で受ける)。`app/stock.Service` が `now func() time.Time` を受け取り、`main.go` で `time.Now` を渡す。テストは固定値 | 判断 |
| 補充・消費の発生時刻の入力 | クライアントが「選んだ日付 + 現在の時刻」を ISO 8601 で送る(現行 `occurredAtOf` と同じ)。サーバに未来日の制約は無い(仕様どおり)。画面は未来日を選ばせない | 判断(現行踏襲) |
| 商品の状態 | `products.status`(`varchar(16) not null default 'active'`、値は `active` / `archived`)。既存行が残る開発 DB でも AutoMigrate が通るよう既定値を付ける | 判断 |
| 変動の表 | 追記のみの `stock_movements`(下記 Task 3)。数量は持たず毎回畳み込む | 仕様どおり |
| 履歴の並び | 商品の変動履歴は **新しい順**(`occurred_at` 降順、同時刻は `id` 降順)で返す。現行は API が追記順で画面が並べ替えていた。4b の活動履歴も同じ順にして、仕様 8 の食い違いを解消する | 判断 |
| 履歴の行 | 補充・消費だけを 1 行ずつ返す。訂正は独立の行にせず、対象の行に「訂正後の数量・理由」として畳み込む。実効数量・訂正済みかどうか・実行者の表示名はサーバが計算する | 判断 |
| 実行者の表示名 | 居住者の現在の表示名。世帯を抜けた人でも名前は出す(`residents` から引く)。見つからなければ 500(データ破損)。`ListByIDs` の `ErrNotFound` は在庫サービスで `%w` を使わずに包み直し、404 にしない | 判断 |
| 在庫一覧の API | 新設 `GET /api/households/{hid}/stocks`(採用中の商品のみ、作成順)。商品 + `quantity` / `status` / `forecastDays`(予測不可なら省略)。ページングなし(仕様どおり) | 判断 |
| 既存 `GET /api/households/{hid}/products` | クエリ `status`(`active` / `archived`、既定 `active`)を追加する。アーカイブ済み一覧はこれを `status=archived` で使う。**商品マスタは在庫数を出すため `/stocks` に切り替える**。その結果 web で採用中の商品一覧を取る箇所が無くなるので、`useProducts` はアーカイブ済み専用の `useArchivedProducts` に置き換える | 判断 |
| 商品の更新後のキャッシュ | 設定変更・画像の追加/削除は、返ってきた `Product` で `["stocks", hid]` の該当行の `product` を差し替える(無効化しない)。フェーズ 3 で `["products", hid]` に対して行っていたのと同じ方式で、再取得中にダイアログが消える問題を起こさないため | 判断 |
| 外部キー | 既存の表と同じく DB の外部キー制約は張らない(GORM の関連フィールドを持たない) | 判断(既存踏襲) |
| 書き込み系のレスポンス | 補充・消費・訂正・アーカイブ・復元はすべて `204`。web は成功時にクエリを無効化する | 判断 |
| 消費予測の四捨五入 | `math.Round`(.5 は切り上げ。現行 `roundToInt` と正の数で一致) | 判断 |
| 在庫状態の境界 | `quantity <= 0` → `out`、`quantity <= minimumStock` → `low`、それ以外 `ok`(最低在庫 0 で数量 0 は `out`、数量 = 最低在庫は `low`) | 仕様どおり |
| ルート | `/` 在庫ホーム、`/stock/$productId` 商品詳細、`/settings` 設定、`/products` 商品マスタ、`/products/new` 商品追加、`/products/archived` アーカイブ済み一覧。シェル(ナビ)を出すのは `/` と `/settings` だけで、他は戻るボタン付きの全画面ページ | 判断 |
| 商品詳細の出し方 | 現行はオーバーレイだったが、ページ(ルート)にする。戻る操作とリロードで状態が保たれるため。操作の流れ(一覧 → 詳細 → 補充シート → 確定)は変わらない | 判断 |
| サムネイルの取り直し | フェーズ 3 申し送りの「タブに戻るたびにサムネイルを全部取り直す」は、在庫ホームで目立つようになる。**フェーズ 5 に回す**(SSE を入れた時点でフォーカス時の再取得を切る)。それまでフォーカス時の再取得が他メンバーの変更を拾う唯一の手段なので、今は切らない | 判断 |
| サマリ帯 | 4a は「切らし N ・ そろそろ M」(在庫状態だけ)。手動希望を足した `summary_need_sub_want` は 4b | 判断 |
| 買い物の「完了チェック」 | 4b(買い物リストと一緒) | 判断 |

## Global Constraints

- Kotlin 一式には触れない。新規コードは `api/` `server/` `web/` に置く。
- 依存方向: `internal/http → internal/app ← internal/infra/*`。`internal/domain` は標準ライブラリ + `github.com/google/uuid` のみ。
- 公開関数で「`nil` の `*T` + `nil` error」を返さない。不在は `domain.ErrNotFound` をラップして返す。値の不在は値型 + comma-ok(`func (s Stock) Forecast(asOf time.Time) (ForecastDays, bool)`)で表す。
- 公開シグネチャで生の `string` / `int` を引き回さない(数量は `stock.Quantity`、変動 ID は `stock.MovementID` など)。
- 区分の判定は述語メソッドで行い、外側で `==` 比較しない(`Kind.IsConsumption()`、`Status.IsOut()`、`product.Status.IsArchived()`)。
- エラーは `{"code","message"}`。写像は `server/internal/http/errors.go` の `classify` 1 か所だけで、新しい code は増やさない。アーカイブ済みへの補充・消費、在庫不足、訂正後の負数量、在庫ありのアーカイブはすべて `domain.ErrConflict`(409)。
- 非メンバー(世帯・商品・変動が存在しない場合を含む)は 404、メンバーだが権限が無い場合は 403。`/api/products/{pid}` 系は商品 → 世帯、`/api/movements/{mid}` 系は変動 → 商品 → 世帯を解決してから判定する。
- 値域(現行どおり):
  - 数量 `Quantity`: 1 以上(int32)
  - 正味数量 `NetQuantity`: 制約なし(int32、0 と負を許容)
  - メモ `Note`: trim 後 0〜255 文字(rune 数)
  - 訂正理由 `Reason`: trim 後 1〜255 文字(rune 数)
  - 消費ペースの窓: 60 日
- マイグレーションは GORM `AutoMigrate`。生成コード(`api.gen.go` / `schema.gen.ts`)はコミットする。
- web のクエリキーは世帯 ID を含める。キーと無効化の対応は次に固定する(フェーズ 5 の SSE がこのまま使う)。
  - `["stocks", householdId]` — 在庫一覧(在庫ホーム・商品詳細・商品マスタ)
  - `["movements", householdId, productId]` — 商品の変動履歴
  - `["products", householdId, "archived"]` — アーカイブ済み一覧(採用中の `["products", householdId]` は使わなくなる)
  - 補充・消費・訂正の成功時: `["stocks", hid]` と `["movements", hid, pid]` を無効化
  - アーカイブ・復元の成功時: `["stocks", hid]` と `["products", hid]`(前方一致で archived も含む)を無効化
  - 商品の追加・採用の成功時: `["stocks", hid]` を無効化
  - 設定変更・画像の成功時: `["stocks", hid]` の該当行を差し替える(上の決定事項)
- テストは Go 標準 `testing`(testify は使わない)、web は Vitest + Testing Library。
- コミットメッセージに issue / PR 番号を書かない。

## Review Focus

1. **2 人が同時に同じ商品を消費する(在庫 1 で各 1 個)/ 補充とアーカイブが同時に走る** — 片方だけ成功し、もう片方は 409。数量が負にならず、アーカイブ済み商品に補充が残らない。→ Task 4 の実 DB 並行テストで固定する。
2. **日付の境目をまたぐバックデート**(JST 0:30 に「昨日」で消費、UTC ではまだ同じ日)— 消費ペースの観測開始日は JST の日付で数える。→ Task 2 の予測テストで固定する。
3. **同じ記録を 2 回訂正する / 訂正を訂正する / 訂正で数量が負になる** — 2 回目の訂正が効く(最新の訂正だけが効く)、訂正への訂正は 404、負になる訂正は 409。→ Task 1・2 のテスト、Task 5 の HTTP テストで固定する。
4. **viewer が補充・消費・訂正・アーカイブの API を直接呼ぶ** — 403(画面にボタンが無くても)。→ Task 4 のサービステスト、Task 5 の HTTP テストで固定する。
5. **詳細画面やシートを開いている間に、他のメンバーが消費・アーカイブした** — 確定すると 409 → 「在庫が足りません」「この商品はアーカイブされています」の通知を出し、在庫と履歴を取り直す。シートは閉じる。→ Task 9 のテストで固定する。

---

## ファイル構成

```
api/openapi.yaml                                     在庫・変動・アーカイブのパスとスキーマ(Modify)
server/internal/domain/stock/quantity.go             Quantity・NetQuantity
server/internal/domain/stock/movement.go             MovementID・Kind・Note・Reason・Movement
server/internal/domain/stock/movements.go            Movements(正味数量・履歴行・消費ペース)
server/internal/domain/stock/stock.go                Stock・Status・ForecastDays・不変条件
server/internal/domain/product/product.go            Status と Archive / Unarchive(Modify)
server/internal/app/stock/{repository,service}.go    在庫一覧・履歴・補充・消費・訂正・アーカイブ・復元
server/internal/app/stock/stocktest/fake.go          インメモリ MovementRepository
server/internal/app/product/{repository,service}.go  一覧の状態指定(Modify)
server/internal/app/resident/repository.go           ListByIDs(Modify)
server/internal/infra/db/stock.go                    stock_movements
server/internal/infra/db/product.go                  status 列(Modify)
server/internal/infra/db/resident.go                 ListByIDs(Modify)
server/internal/http/stock_handler.go
server/cmd/mindstock/main.go                         配線(Modify)
web/src/app/router.tsx                               シェルのレイアウトルートと新ルート(Modify)
web/src/app/AppShell.tsx                             下部ナビ / 左サイドバー
web/src/features/home/HomePlaceholder.tsx            削除
web/src/features/stock/useStocks.ts                  在庫・履歴・書き込みの hooks
web/src/features/stock/StockHomePage.tsx
web/src/features/stock/StockCard.tsx                 リスト行 / グリッドのカード
web/src/features/stock/stockLabels.ts                状態ラベル・相対時刻・予測文言
web/src/features/stock/ProductDetailPage.tsx
web/src/features/stock/MoveSheet.tsx                 補充 / 消費のシート
web/src/features/stock/occurredAt.ts                 日付 + 現在時刻
web/src/features/stock/CorrectDialog.tsx
web/src/features/catalog/ProductMasterPage.tsx       /stocks に切替・在庫数の行(Modify)
web/src/features/catalog/ProductSettingsDialog.tsx   アーカイブ(Modify)
web/src/features/catalog/useProducts.ts              状態指定・アーカイブ/復元・無効化(Modify)
web/src/features/catalog/ArchivedPage.tsx
web/src/features/settings/SettingsPage.tsx           副題・アーカイブ済み一覧の入口・戻るボタン削除(Modify)
```

---

### Task 1: ドメイン — 数量と変動

**Files:**
- Create: `server/internal/domain/stock/quantity.go`, `server/internal/domain/stock/movement.go`, `server/internal/domain/stock/movements.go`
- Test: `server/internal/domain/stock/movement_test.go`, `server/internal/domain/stock/movements_test.go`

**Interfaces:**
- Consumes: 既存の `resident.ID`
- Produces:
  - `type Quantity struct{ v int32 }`、`NewQuantity(n int32) (Quantity, error)`(1 以上)、`Int32() int32`
  - `type NetQuantity struct{ v int32 }`、`NetQuantityOf(n int32) NetQuantity`、`Int32() int32`、`IsPositive() bool`、`IsZero() bool`、`AtLeast(q Quantity) bool`
  - `type MovementID struct{ v int64 }`、`NewMovementID(n int64) (MovementID, error)`(1 以上)、`ParseMovementID(s string) (MovementID, error)`、`Int64() int64`
  - `type Kind string`、`KindReplenishment = "replenishment"` / `KindConsumption = "consumption"` / `KindCorrection = "correction"`、`ParseKind(s string) (Kind, error)`、`String()`、`IsReplenishment()` / `IsConsumption()` / `IsCorrection()` / `IsBase() bool`(補充か消費)
  - `type Note struct{ v string }`、`NewNote(raw string) (Note, error)`(trim 後 0〜255 rune)、`String()`
  - `type Reason struct{ v string }`、`NewReason(raw string) (Reason, error)`(trim 後 1〜255 rune)、`String()`
  - `type Movement struct` — フィールドは非公開。アクセサ `ID() (MovementID, bool)`(未永続化なら false)、`Kind() Kind`、`Quantity() Quantity`、`OccurredAt() time.Time`、`Actor() resident.ID`、`Note() Note`、`Correction() (MovementID, Reason, bool)`(訂正のときだけ対象と理由)
  - 生成: `NewReplenishment(q Quantity, at time.Time, actor resident.ID, note Note) Movement`、`NewConsumption(...)` 同形、`NewCorrection(target MovementID, q Quantity, at time.Time, actor resident.ID, reason Reason) Movement`(いずれも未永続化)
  - 復元: `RestoreMovement(id MovementID, kind Kind, q Quantity, at time.Time, actor resident.ID, note Note, target MovementID, reason Reason) (Movement, error)` — 訂正で target / reason がゼロ値、補充・消費で target がゼロ値でない、のいずれかは error(データ破損)。補充・消費の reason は無視する
  - `type Movements struct{ list []Movement }`、`MovementsOf(list []Movement) Movements`(追記順 = ID 昇順で渡す前提)、`Add(m Movement) Movements`、`List() []Movement`、`HasBase(id MovementID) bool`、`NetQuantity() NetQuantity`、`Entries() []Entry`、`ConsumptionRatePerDay(asOf time.Time) float64`
  - `type Entry struct` — `Base() Movement`、`Corrected() (Quantity, Reason, bool)`(最新の訂正)、`EffectiveQuantity() Quantity`
  - `const ForecastWindowDays = 60`、`var JST = time.FixedZone("JST", 9*60*60)`

- [ ] **Step 1: テストを書く**
  - `TestNewQuantity`: 1 受理、0 と -1 は `errors.Is(err, domain.ErrValidation)`
  - `TestNewNote` / `TestNewReason`: Note は空文字・空白のみ(trim 後 "")を受理し 255 文字の全角受理・256 文字拒否。Reason は空白のみ拒否、`"  数え間違い "` は `"数え間違い"`
  - `TestRestoreMovement`: 訂正で reason がゼロ値 → error、消費で target あり → error、正しい訂正の `Correction()` が `(target, reason, true)`
  - `TestNetQuantity`(表駆動、ID は 1 から順に振る): 補充 5 → 5 / 補充 5・消費 2 → 3 / 補充 5・消費 2・(2 を 3 に訂正) → 2 / 同じ対象への訂正 2 件(3 → 1)は ID が大きい方(1)が効いて 4 / 補充 5 を 1 に訂正・消費 2 → -1 / 空 → 0
  - `TestEntries`: 補充・消費・訂正の 3 件から 2 行。訂正された行は `Corrected()` が `(3, 理由, true)`、`EffectiveQuantity()` が 3。訂正行そのものは含まれない
  - `TestHasBase`: 補充・消費の ID は true、訂正の ID と存在しない ID は false
  - `TestConsumptionRatePerDay`(asOf = `2026-11-29T12:00:00+09:00`):
    - 変動なし → 0、補充のみ → 0
    - 10 日前に補充 10・5 日前に消費 4 → 観測 10 日で `0.4`
    - 補充と消費が同日(今日)→ 観測日数は 1 で消費量そのもの
    - 100 日前に補充 30・90 日前に消費 10・10 日前に消費 6 → 窓内 6 で `6/60 = 0.1`
    - 100 日前に補充・90 日前に消費 10 だけ(窓内 0)→ 全体平均 `10/100 = 0.1`
    - JST の日付で数える: 補充 10 と消費 4 を `2026-11-27T15:30:00Z`(JST 11/28 0:30)に置くと、asOf `2026-11-29T12:00:00+09:00` との日数は 1 でペースは `4`(UTC の日付で数えると日数 2・ペース `2` になる)
    - 訂正後の実効数量で数える(消費 4 を 2 に訂正 → 消費 2 として計算)
- [ ] **Step 2: 失敗を確認** — `cd server && go test ./internal/domain/stock/...` → コンパイルエラー
- [ ] **Step 3: 実装する** — 日付は `t.In(JST)` の年月日から `time.Date(y, m, d, 0, 0, 0, 0, time.UTC)` を作って差を 24 時間で割る。窓の開始日は asOf の JST 日付 − 60 日で、発生日(JST)がそれ以上のものを窓内とする
- [ ] **Step 4: 通ることを確認** — 同コマンドで PASS
- [ ] **Step 5: コミット** — `feat(server): 在庫の数量と変動のドメインを追加`

### Task 2: ドメイン — 在庫集約と商品の状態

**Files:**
- Create: `server/internal/domain/stock/stock.go`
- Modify: `server/internal/domain/product/product.go`
- Test: `server/internal/domain/stock/stock_test.go`, `server/internal/domain/product/product_test.go`

**Interfaces:**
- Consumes: Task 1 の全型、既存の `product.Product`
- Produces(product):
  - `type Status string`、`StatusActive = "active"` / `StatusArchived = "archived"`、`ParseStatus(s string) (Status, error)`、`String()`、`IsArchived() bool`
  - `Product` に `Status Status` を足す。`Adopt` / `AddCustom` は `StatusActive`
  - `func (p Product) Archive() Product` / `Unarchive() Product`(状態だけ変える。在庫の条件は見ない — 呼ぶのは `stock.Stock` だけ)
- Produces(stock):
  - `type Status string`、`StatusOut = "out"` / `StatusLow = "low"` / `StatusOK = "ok"`、`String()`、`IsOut()` / `IsLow()` / `IsOK() bool`
  - `type ForecastDays struct{ v int32 }`、`Int32() int32`
  - `type Stock struct{ Product product.Product; Movements Movements }`
  - `func (s Stock) Quantity() NetQuantity`、`Status() Status`、`Forecast(asOf time.Time) (ForecastDays, bool)`
  - `func (s Stock) Replenish(q Quantity, at time.Time, actor resident.ID, note Note) (Stock, Movement, error)` — アーカイブ済みなら `domain.ErrConflict`
  - `func (s Stock) Consume(q Quantity, at time.Time, actor resident.ID, note Note) (Stock, Movement, error)` — アーカイブ済み、または `!Quantity().AtLeast(q)` なら `domain.ErrConflict`
  - `func (s Stock) Correct(target MovementID, q Quantity, at time.Time, actor resident.ID, reason Reason) (Stock, Movement, error)` — `!HasBase(target)` なら `domain.ErrNotFound`、訂正後の `Quantity()` が負なら `domain.ErrConflict`。アーカイブ済みでも可
  - `func (s Stock) Archive() (Stock, error)` — `!Quantity().IsZero()` なら `domain.ErrConflict`
  - `func (s Stock) Unarchive() Stock`
  - 返す `Movement` は追記すべき 1 件(未永続化)

- [ ] **Step 1: テストを書く**
  - `TestStatus`(表駆動 `quantity, minimum → status`): `(0,0)→out`、`(-1,2)→out`、`(2,2)→low`、`(1,0)→ok`、`(3,2)→ok`
  - `TestForecast`(asOf 固定): 数量 0 → ok=false、消費実績なし → ok=false、10 日前に補充 10・消費 4(残 6、ペース 0.4)→ 15 日、`2.5` 日相当は 3 日(四捨五入)
  - `TestReplenish`: 戻りの `Stock.Quantity()` が増え、返る `Movement` は `Kind().IsReplenishment()`。アーカイブ済み → `ErrConflict`
  - `TestConsume`: 在庫 3 で 3 消費 → 0、4 消費 → `ErrConflict`、アーカイブ済み → `ErrConflict`
  - `TestCorrect`: 消費の訂正で数量が変わる、訂正の ID を対象にすると `ErrNotFound`、存在しない ID → `ErrNotFound`、補充 5・消費 3 のとき補充を 2 に訂正 → `ErrConflict`、アーカイブ済みでも成功
  - `TestArchive`: 数量 0 で成功し `Product.Status.IsArchived()`、数量 1 と -1 は `ErrConflict`。`Unarchive` で戻る
  - product 側: `TestAdopt` / `TestAddCustom` に `Status.IsArchived()` が false を追加、`TestParseStatus`(`active` / `archived` 受理、`ARCHIVED` 拒否)
- [ ] **Step 2: 失敗を確認** — `go test ./internal/domain/...` → コンパイルエラー
- [ ] **Step 3: 実装する** — 予測は `rate := Movements.ConsumptionRatePerDay(asOf)`、`Quantity()` が正かつ `rate > 0` のときだけ `int32(math.Round(float64(q) / rate))`
- [ ] **Step 4: 通ることを確認** — PASS
- [ ] **Step 5: コミット** — `feat(server): 在庫集約と商品のアーカイブ状態を追加`

### Task 3: 永続化 — stock_movements と products.status

**Files:**
- Create: `server/internal/app/stock/repository.go`(interface だけ。service は Task 4)
- Create: `server/internal/infra/db/stock.go`, `server/internal/infra/db/stock_test.go`
- Modify: `server/internal/app/product/repository.go`, `server/internal/infra/db/product.go`, `server/internal/infra/db/product_test.go`
- Modify: `server/internal/app/resident/repository.go`, `server/internal/infra/db/resident.go`, `server/internal/infra/db/resident_test.go`
- Modify: `server/internal/infra/db/db.go`(AutoMigrate に `movementRow` を追加)
- Modify: `server/internal/app/product/producttest/fake.go`、および `resident.Repository` を実装しているテスト用 fake(`server/internal/app/resident/service_test.go`、`server/internal/http/handler_test.go` 内。`grep -rn 'FindBySubject(' server/internal` で探す)— interface 変更に追従

**Interfaces:**
- Produces(`app/stock.MovementRepository`):
  - `ListByProduct(ctx, pid product.ID) (stock.Movements, error)` — ID 昇順。0 件なら空
  - `ListByProducts(ctx, pids []product.ID) (map[product.ID]stock.Movements, error)` — 1 クエリ(`product_id IN ?`)、ID 昇順。変動の無い商品はキーが無くてよい
  - `ProductOf(ctx, mid stock.MovementID) (product.ID, error)` — 無ければ `domain.ErrNotFound`
  - `Append(ctx, pid product.ID, m stock.Movement) (stock.MovementID, error)`
- Produces(`app/product.Repository` の変更):
  - `ListByHousehold(ctx, hid household.ID, status product.Status) ([]product.Product, error)`(作成順)
  - `Save` が `status` 列も更新する
- Produces(`app/resident.Repository` の追加):
  - `ListByIDs(ctx, ids []resident.ID) ([]resident.Resident, error)` — 重複 ID は 1 件にまとめる。1 件でも見つからなければ `domain.ErrNotFound`。空なら空

`stock_movements`(`movementRow`):

| 列 | 型 | 備考 |
|---|---|---|
| `id` | bigserial | PK |
| `product_id` | uuid not null | `(product_id, id)` にインデックス |
| `kind` | varchar(16) not null | `replenishment` / `consumption` / `correction` |
| `quantity` | integer not null | |
| `occurred_at` | timestamptz not null | |
| `actor_resident_id` | uuid not null | |
| `note` | varchar(255) not null default '' | |
| `target_movement_id` | bigint null | 訂正のみ |
| `reason` | varchar(255) null | 訂正のみ |
| `created_at` | timestamptz | |

- [ ] **Step 1: テストを書く**(`dbtest` で実 PostgreSQL)
  - `TestMovementRepository_AppendAndList`: 補充 → 消費 → 訂正を追記し、`ListByProduct` が ID 昇順で 3 件、訂正の `Correction()` が対象と理由を返す。`occurred_at` を JST の時刻で入れても同じ瞬間で読める
  - `TestMovementRepository_ListByProducts`: 2 商品の変動が商品ごとに分かれる。変動の無い商品を含めてもエラーにならない
  - `TestMovementRepository_ProductOf`: 追記した ID から商品 ID、存在しない ID は `domain.ErrNotFound`
  - `TestProductRepository_Status`: アーカイブして `Save` → `ListByHousehold(hid, StatusActive)` に出ず `StatusArchived` に出る。`FindByID` の `Status.IsArchived()` が true
  - `TestResidentRepository_ListByIDs`: 2 人取れる、同じ ID 2 つで 1 件、存在しない ID を混ぜると `domain.ErrNotFound`
- [ ] **Step 2: 失敗を確認** — `go test ./internal/infra/db/...` → コンパイルエラー
- [ ] **Step 3: 実装する** — 復元は `stock.RestoreMovement` を使い、エラーは `fmt.Errorf("corrupt movement %d: %w", ...)`。`products.status` は `gorm:"type:varchar(16);not null;default:active"`
- [ ] **Step 4: 通ることを確認** — `go test ./internal/infra/db/... ./internal/app/...` PASS(既存の商品テストを含む)
- [ ] **Step 5: コミット** — `feat(server): 在庫変動の表と商品の状態列を追加`

### Task 4: ユースケース — 在庫サービス

**Files:**
- Create: `server/internal/app/stock/service.go`, `server/internal/app/stock/stocktest/fake.go`
- Modify: `server/internal/app/product/service.go`(`List` に状態を足す)
- Test: `server/internal/app/stock/service_test.go`(fake)、`server/internal/app/stock/service_pg_test.go`(実 DB の並行テスト)

**Interfaces:**
- Consumes: Task 1〜3、既存の `product.ImageStorage`、`apphousehold.Repository`、`app.TxRunner`
- Produces:
  - `func NewService(products appproduct.Repository, movements MovementRepository, households apphousehold.Repository, residents appresident.Repository, images appproduct.ImageStorage, tx app.TxRunner, now func() time.Time) *Service`
  - `type StockView struct{ Stock stock.Stock; Product appproduct.View; Quantity stock.NetQuantity; Status stock.Status }`、`func (v StockView) Forecast() (stock.ForecastDays, bool)`(`now()` で評価した値を持たせる)
  - `type HistoryRow struct{ ID stock.MovementID; Kind stock.Kind; Quantity stock.Quantity; Effective stock.Quantity; OccurredAt time.Time; Actor resident.Resident; Note stock.Note }`、`func (r HistoryRow) Corrected() (stock.Quantity, stock.Reason, bool)`
  - `List(ctx, actor resident.ID, hid household.ID) ([]StockView, error)` — `RequireMember`。採用中の商品のみ
  - `History(ctx, actor resident.ID, pid product.ID) ([]HistoryRow, error)` — `RequireMember`。新しい順(発生時刻降順、同時刻は ID 降順)
  - `Replenish(ctx, actor resident.ID, pid product.ID, q stock.Quantity, at time.Time, note stock.Note) error`
  - `Consume(ctx, actor resident.ID, pid product.ID, q stock.Quantity, at time.Time, note stock.Note) error`
  - `Correct(ctx, actor resident.ID, target stock.MovementID, q stock.Quantity, reason stock.Reason) error` — 発生時刻は `now()`
  - `Archive(ctx, actor resident.ID, pid product.ID) error` / `Unarchive(...)` — `RequireCanManageMaster`
  - `appproduct.Service.List(ctx, actor, hid, status product.Status) ([]View, error)`
  - `appproduct.View` を作る処理(画像 URL を添える)を在庫サービスでも使えるよう、`appproduct` に `func NewView(ctx context.Context, images ImageStorage, p product.Product) (View, error)` を公開して既存の `view` をそれに置き換える

書き込みはすべて 1 トランザクションで「`FindByIDForUpdate`(商品)→ 世帯の認可 → `ListByProduct` → `Stock` のメソッド → `Append` / `Save`」。`Correct` だけは先頭で `ProductOf(target)` を引いてから同じ流れに入る。

- [ ] **Step 1: テストを書く**(fake、`now` は固定)
  - `TestReplenish`: member が補充すると `History` に 1 行、`List` の数量が増える。viewer → `ErrForbidden`、非メンバー → `ErrNotFound`、アーカイブ済み → `ErrConflict`
  - `TestConsume`: 在庫不足 → `ErrConflict`、viewer → `ErrForbidden`
  - `TestCorrect`: 消費を訂正すると `History` のその行の `Corrected()` が ok・`Effective` が訂正値。他の世帯の変動 ID → `ErrNotFound`、存在しない ID → `ErrNotFound`、viewer → `ErrForbidden`。2 回訂正すると 2 回目が効く
  - `TestArchive`: owner・数量 0 で成功し `List` から消える、member → `ErrForbidden`、数量 1 → `ErrConflict`。`Unarchive` で `List` に戻る
  - `TestList`: 状態・予測が入る(10 日前に補充 10・5 日前に消費 4 → 数量 6・`ok`・予測 15 日)。世帯を抜けた居住者の変動でも `History` の `Actor` に表示名が入る。居住者が見つからない(fake から消す)と `History` のエラーが `errors.Is(err, domain.ErrNotFound)` にならない
  - `TestHistoryOrder`: 3 日前の消費を後から追記(バックデート)すると、今日の補充より後ろ(古い側)に並ぶ
  - `service_pg_test.go` `TestConcurrentConsume`(`dbtest.New(t)` の実 DB に、`db.Tx{DB: gdb}` と実リポジトリを組む): 在庫 1 の商品に 2 つの goroutine から同時に 1 消費 → 成功 1・`ErrConflict` 1、最終数量 0
  - `TestConcurrentArchiveAndReplenish`: 在庫 0 の商品に archive と replenish を同時に → どちらの順でも「アーカイブ済みで補充が残る」状態にならない(archive 成功なら replenish は `ErrConflict`、replenish が先なら archive が `ErrConflict`)
- [ ] **Step 2: 失敗を確認** — `go test ./internal/app/stock/...` → コンパイルエラー
- [ ] **Step 3: 実装する** — 実行者の表示名は `residents.ListByIDs` で 1 回にまとめて引く。`List` の変動は `ListByProducts` で 1 回
- [ ] **Step 4: 通ることを確認** — `go test ./internal/app/... ./internal/infra/...` PASS
- [ ] **Step 5: コミット** — `feat(server): 在庫のユースケースを追加`

### Task 5: API — OpenAPI・handler・配線

**Files:**
- Modify: `api/openapi.yaml`、生成物 `server/internal/http/api/api.gen.go`(`go generate`)、`web/src/api/schema.gen.ts`(`npm run gen:api`)
- Create: `server/internal/http/stock_handler.go`, `server/internal/http/stock_handler_test.go`
- Modify: `server/internal/http/product_handler.go`(`listProducts` に status)、`server/internal/http/handler.go`(依存の追加)、`server/cmd/mindstock/main.go`

**Interfaces:**
- Consumes: Task 4 の `stock.Service`
- Produces(OpenAPI):

| メソッド・パス | operationId | 入力 | 成功 |
|---|---|---|---|
| `GET /api/households/{householdId}/stocks` | `listStocks` | — | 200 `StockList` |
| `GET /api/households/{householdId}/products?status=active\|archived` | `listProducts`(既存) | `status` 省略時 `active` | 200 `ProductList` |
| `GET /api/products/{productId}/movements` | `listMovements` | — | 200 `MovementList` |
| `POST /api/products/{productId}/replenishments` | `replenish` | `MoveRequest` | 204 |
| `POST /api/products/{productId}/consumptions` | `consume` | `MoveRequest` | 204 |
| `POST /api/movements/{movementId}/corrections` | `correct` | `CorrectionRequest` | 204 |
| `POST /api/products/{productId}/archive` | `archiveProduct` | — | 204 |
| `POST /api/products/{productId}/unarchive` | `unarchiveProduct` | — | 204 |

  - `MovementId` パラメータ: `integer`, `format: int64`, `minimum: 1`
  - `Product` に `status`(`ProductStatus` enum `active` / `archived`、required)を追加
  - `Stock`: `{ product: Product, quantity: int32, status: StockStatus(enum out/low/ok), forecastDays?: int32 }`(required は forecastDays 以外)
  - `StockList`: `{ stocks: Stock[] }`
  - `Movement`: `{ id: int64, kind: MovementKind(enum replenishment/consumption), quantity: int32, effectiveQuantity: int32, occurredAt: date-time, actor: { residentId: uuid, displayName: string }, note: string, correction?: { quantity: int32, reason: string } }`
  - `MovementList`: `{ movements: Movement[] }`
  - `MoveRequest`: `{ quantity: int32 (minimum 1), occurredAt: date-time, note?: string }`(note 省略は空文字)
  - `CorrectionRequest`: `{ quantity: int32 (minimum 1), reason: string }`
  - 各操作の 400 / 401 / 403 / 404 / 409 / 500 は既存の `components/responses` を参照する(一覧系に 409 は不要)

- [ ] **Step 1: テストを書く**(既存 `product_handler_test.go` と同じく fake を組んだ router で)
  - `TestListStocks`: 200 で `quantity` / `status` / `forecastDays` が入る。予測不可の商品は `forecastDays` キーが無い
  - `TestListProductsArchived`: `?status=archived` でアーカイブ済みだけ、`?status=foo` → 400
  - `TestReplenishAndConsume`: 204、`quantity: 0` → 400、`note` が 256 文字 → 400、`occurredAt` 欠落 → 400、在庫不足 → 409、viewer → 403
  - `TestCorrect`: 204 のあと `GET movements` の該当行に `correction` と `effectiveQuantity`。`movementId` が `abc` / `0` → 400、存在しない → 404、`reason` が空白のみ → 400、負になる訂正 → 409
  - `TestArchiveAndUnarchive`: owner 204、member 403、在庫あり 409
  - `TestListMovements`: 新しい順、`actor.displayName` が入る、訂正行そのものは返らない
- [ ] **Step 2: 失敗を確認** — `go test ./internal/http/...` → コンパイルエラー
- [ ] **Step 3: 実装する** — `openapi.yaml` を編集 → `cd server && go generate ./...` → handler を実装(`occurredAt` が無いと生成型ではゼロ時刻になるので、handler で `IsZero()` を見て `domain.ErrValidation` にする) → `main.go` で `stock.NewService(..., time.Now)` を配線 → `cd web && npm run gen:api`
- [ ] **Step 4: 通ることを確認** — `cd server && go vet ./... && go test ./...`、`cd web && npm run lint && npm test && npm run build` PASS(`Product.status` が必須になるので、web のテスト用の商品データに `status: "active"` を足す)
- [ ] **Step 5: コミット** — `feat(server): 在庫・変動・アーカイブの API を追加`

### Task 6: Web — シェル(下部ナビ / 左サイドバー)

**Files:**
- Create: `web/src/app/AppShell.tsx`, `web/src/app/AppShell.test.tsx`
- Modify: `web/src/app/router.tsx`, `web/src/app/router.test.tsx`
- Modify: `web/src/features/settings/SettingsPage.tsx`, `web/src/features/settings/SettingsPage.test.tsx`(戻るボタンを外す)
- Delete: `web/src/features/home/HomePlaceholder.tsx`

**Interfaces:**
- Produces:
  - `AppShell({ children }: { children: ReactNode })` — 幅 840px 以上(`useMediaQuery("(min-width:840px)")`)で左サイドバー、未満で下部ナビ。項目は `在庫`(`/`)・`設定`(`/settings`)。文言 `nav_stock` / `nav_profile`。現在地の項目を選択状態にする。サイドバーの上部にアクティブ世帯名を出し、押すと既存の `HouseholdSwitcherDialog` を開く
  - router: パスの無いレイアウトルート `shell`(`id: "shell"`)を足し、その子に `/`(在庫ホーム、Task 7 までは世帯名だけ出す仮置き)と `/settings` を置く。レイアウトの component は `SessionGate route="/"` → `AppShell` → `Outlet` の順に包み、セッションの読み込み中や未認証・未登録のときにナビを出さない。子ページ側の `SessionGate` は外す
  - 4b で `買い物`・`履歴` を足すので、ナビ項目は配列 1 か所で定義する

- [ ] **Step 1: テストを書く**
  - `AppShell.test.tsx`: `window.matchMedia` を 839px 相当にすると下部ナビ(`role="navigation"` 内に「在庫」「設定」)、840px 相当で左サイドバー。現在地の項目に `aria-current="page"`。「設定」を押すと `/settings` に移る
  - `router.test.tsx`: 登録済み・世帯ありで `/` を開くとナビが出る。未認証(ウェルカムへ移る)・未登録(オンボーディングへ移る)・読み込み中ではナビが出ない。`/products/new` ではナビが出ない(全画面ページ)。既存の「設定から商品マスタへ」などのテストは、戻るボタンではなくナビで戻る形に直す
- [ ] **Step 2: 失敗を確認** — `cd web && npx vitest run src/app` → FAIL
- [ ] **Step 3: 実装する** — 下部ナビは MUI `BottomNavigation`、サイドバーは `Drawer variant="permanent"`。レイアウトは Tailwind で、狭幅は本文の下にナビぶんの余白を取る
- [ ] **Step 4: 通ることを確認** — `npm run lint && npm test` PASS
- [ ] **Step 5: コミット** — `feat(web): 下部ナビと左サイドバーのシェルを追加`

### Task 7: Web — 在庫ホーム

**Files:**
- Create: `web/src/features/stock/useStocks.ts`, `web/src/features/stock/stockLabels.ts`, `web/src/features/stock/StockCard.tsx`, `web/src/features/stock/StockHomePage.tsx`
- Test: `web/src/features/stock/stockLabels.test.ts`, `web/src/features/stock/StockHomePage.test.tsx`
- Modify: `web/src/app/router.tsx`(`/` を `StockHomePage` に)

**Interfaces:**
- Consumes: Task 5 の `Stock` / `StockList`、Task 6 の `AppShell`
- Produces:
  - `type Stock = components["schemas"]["Stock"]`
  - `useStocks(householdId: string): UseQueryResult<Stock[]>`(キー `["stocks", householdId]`)
  - `statusLabel(status: StockStatus): string` — `ok`→「十分」、`low`→「そろそろ」、`out`→「切らし中」(`status_ok` / `status_low` / `status_out`)
  - `forecastLabel(days: number): string` — 「あと約N日」(`forecast_days_left_plain`)
  - `matchesQuery(stock: Stock, query: string): boolean` — 前後空白を除いた query が空なら true、それ以外は商品名に大文字小文字を区別せず部分一致
  - `soonestForecast(stocks: Stock[]): Stock | undefined` — `forecastDays` を持つもののうち最小(同値は先の要素)。無ければ undefined
  - `StockHomePage({ householdId, onOpenProduct, onAddProduct })`

画面(上から): 見出し「在庫」(`stock_title`)と世帯名・「商品を追加」ボタン(`stock_add_product`、`canEditStock` のときだけ)→ 検索欄(`stock_search_placeholder`)→ サマリ帯(切らし・そろそろが 1 件以上なら「切らし N ・ そろそろ M」(`summary_need_sub` の形)、0 件なら「在庫はぜんぶ足りています」/「いまのところ補充は不要です」(`summary_ok_title` / `summary_ok_sub`))→ 予測バナー(`soonestForecast` があれば「{name} はあと約 {d} 日で切れる予測です」(`forecast_banner`))→ 件数とリスト/グリッド切替(`stock_count_all` 「すべて · N点」、検索中は `stock_search_count`、`stock_view_list` / `stock_view_grid`)→ カード一覧。カードはサムネイル(無ければ頭文字)・商品名・数量と単位(`qty_with_unit`)・状態チップ・予測(「· あと約N日」`forecast_days_left`)。0 件は `stock_empty`、検索 0 件は `stock_search_empty`。表示形式の選択は `localStorage`(`mindstock.stock_view.v1`)に保存する。読み込み中はスピナー、取得エラーは「在庫を読み込めませんでした」と再試行ボタン(空状態を出さない)。

- [ ] **Step 1: テストを書く**
  - `stockLabels.test.ts`: `matchesQuery`(`" トイレ "` が「トイレットペーパー」に一致、`"ABC"` が「abc洗剤」に一致、空白のみは常に true)、`soonestForecast`(予測なしだけ → undefined、`[5, 3, 3]` → 1 つ目の 3)
  - `StockHomePage.test.tsx`(API をモック): 2 商品が表示され状態チップと「あと約15日」が出る。検索で絞り込まれ「1件 見つかりました」。グリッドに切り替えてリロード相当(再マウント)でもグリッド。viewer では「商品を追加」が無い。取得エラーで「在庫を読み込めませんでした」が出て「在庫がまだありません」は出ない。サマリが「切らし 1 ・ そろそろ 0」。カードを押すと `onOpenProduct(productId)`
  - 世帯切替: `householdId` を差し替えると別世帯の在庫を取得する(キーに世帯 ID)
- [ ] **Step 2: 失敗を確認** — `npx vitest run src/features/stock` → FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — `npm run lint && npm test` PASS
- [ ] **Step 5: コミット** — `feat(web): 在庫ホームを追加`

### Task 8: Web — 商品詳細と変動履歴

**Files:**
- Create: `web/src/features/stock/ProductDetailPage.tsx`, `web/src/features/stock/ProductDetailPage.test.tsx`
- Modify: `web/src/features/stock/useStocks.ts`(`useMovements`)、`web/src/features/stock/stockLabels.ts`(`relativeTime`)、`web/src/app/router.tsx`(`/stock/$productId`)

**Interfaces:**
- Consumes: Task 7 の `useStocks`、既存の `ProductSettingsDialog`
- Produces:
  - `type Movement = components["schemas"]["Movement"]`
  - `useMovements(householdId: string, productId: string): UseQueryResult<Movement[]>`(キー `["movements", householdId, productId]`)
  - `relativeTime(at: Date, now: Date): string` — 1 時間未満「たった今」、24 時間未満「N時間前」、7 日未満「N日前」、それ以上「M/D」(`history_time_*`)
  - `ProductDetailPage({ householdId, productId, onBack })` — 商品は `useStocks` の一覧から探す(専用 API は作らない)。一覧に無ければ(アーカイブ・別世帯)「商品が見つかりませんでした」と戻るボタン

画面: 戻る(`action_back`)・商品名・設定の歯車(`canManageMaster` のとき `ProductSettingsDialog` を開く)→ サムネイル・数量と単位・状態チップ・「最低在庫 N単位」(`detail_min_stock`)・予測 → 「補充」「消費」ボタン(`action_replenish` / `action_consume`、`canEditStock` のときだけ。押すと Task 9 の `MoveSheet`)→ 履歴(`detail_history`、0 件は `detail_history_empty`)。履歴行: 補充/消費(`history_replenish` / `history_consume`)・実効数量(訂正済みなら元の数量を打ち消し線で併記し「訂正済」バッジ `history_corrected_badge`)・実行者名・相対時刻・メモ・訂正理由(「訂正理由: …」`history_reason_label`)・「訂正」ボタン(`action_correct`、`canEditStock` のとき。Task 9 の `CorrectDialog`)。

- [ ] **Step 1: テストを書く**
  - `relativeTime`: 59 分前「たった今」、2 時間前「2時間前」、3 日前「3日前」、10 日前「11/19」(now = 2026-11-29)
  - `ProductDetailPage.test.tsx`: 数量・状態・「最低在庫 2個」・履歴 2 行が出る。訂正済みの行に「訂正済」と理由。viewer では「補充」「消費」「訂正」が無い。member では歯車が無く owner では有る。一覧に無い商品 ID で「商品が見つかりませんでした」
- [ ] **Step 2: 失敗を確認** — FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — `npm run lint && npm test` PASS
- [ ] **Step 5: コミット** — `feat(web): 商品詳細と変動履歴を追加`

### Task 9: Web — 補充・消費シートと訂正

**Files:**
- Create: `web/src/features/stock/occurredAt.ts`, `web/src/features/stock/MoveSheet.tsx`, `web/src/features/stock/CorrectDialog.tsx`
- Test: `web/src/features/stock/occurredAt.test.ts`, `web/src/features/stock/MoveSheet.test.tsx`, `web/src/features/stock/CorrectDialog.test.tsx`
- Modify: `web/src/features/stock/useStocks.ts`(`useReplenish` / `useConsume` / `useCorrect`)、`web/src/features/stock/ProductDetailPage.tsx`(配線)

**Interfaces:**
- Consumes: Task 5 の `MoveRequest` / `CorrectionRequest`、Task 8 の画面
- Produces:
  - `occurredAtOf(date: { y: number; m: number; d: number }, now: Date): string` — その日付(ブラウザのローカル日付)に `now` の時・分・秒を合わせた瞬間を ISO 8601(`toISOString()`)で返す
  - `useReplenish(householdId, productId)` / `useConsume(householdId, productId)`: `UseMutationResult<void, Error, MoveRequest>`、`useCorrect(householdId, productId)`: `UseMutationResult<void, Error, { movementId: number } & CorrectionRequest>`。成功時の無効化は Global Constraints のとおり
  - `MoveSheet({ open, mode: "replenish" | "consume", stock, householdId, onClose })` — MUI `Drawer anchor="bottom"`
  - `CorrectDialog({ open, movement, unit, householdId, productId, onClose })`

MoveSheet: 見出し(`move_title_replenish` / `move_title_consume`)と「{name}(現在 N単位)」(`move_current_qty`)→ ステッパー(−/+、初期値 1、最小 1)→ 消費で確定後の数量が負になるなら「マイナス在庫」(`move_after_negative`)の警告(送信は止めない)→ 「いつの出来事？」(`move_when_label`)と「今日」「昨日」「おととい」のチップ + 日付入力(`type="date"`、`max` は今日)→ メモ(`move_note_placeholder` / `move_note_consume_placeholder`)→ 確定ボタン「N単位 補充/消費」(`move_submit`)。成功で閉じて「補充しました」/「消費しました」(`toast_replenished` / `toast_consumed`)を `showNotice`。409 は消費なら「在庫が足りません」、補充なら「この商品はアーカイブされています」を出し、在庫と履歴を無効化して閉じる。その他のエラーは「保存できませんでした」で閉じない。

CorrectDialog: 見出し「数量を訂正」(`correct_title`)→ ステッパー(初期値は実効数量)→ 理由(`correct_reason_placeholder`、空白のみなら確定不可)→「訂正を記録する」(`correct_submit`)。成功で「訂正を記録しました」(`toast_corrected`)。409 は「訂正すると在庫がマイナスになります」で閉じない、404 は「この記録は見つかりませんでした」で閉じて無効化。

- [ ] **Step 1: テストを書く**
  - `occurredAt.test.ts`(`TZ=Asia/Tokyo` 前提で `vi.setSystemTime` は使わず引数で渡す): `occurredAtOf({y:2026,m:11,d:28}, new Date("2026-11-29T00:30:00+09:00"))` が `"2026-11-27T15:30:00.000Z"`
  - `MoveSheet.test.tsx`: + を 2 回押して「3個 補充」で送信すると `POST .../replenishments` の body が `{quantity:3, occurredAt, note:""}`。「昨日」を選ぶと occurredAt の日付が 1 日前。在庫 1 で 2 消費にすると「マイナス在庫」が出るが送信できる。409 で「在庫が足りません」の通知が出てシートが閉じ、`["stocks", hid]` が無効化される
  - `CorrectDialog.test.tsx`: 理由が空白のみで確定ボタンが無効。送信 body が `{quantity, reason}`、パスに movementId。409 で通知が出て閉じない
- [ ] **Step 2: 失敗を確認** — FAIL
- [ ] **Step 3: 実装する** — vitest の設定に `TZ` が無ければ `occurredAt.test.ts` 内で日付の期待値をローカル時刻から組み立てる(実装者が環境に合わせて選んでよいが、JST の深夜 0:30 のケースは必ず入れる)
- [ ] **Step 4: 通ることを確認** — `npm run lint && npm test` PASS
- [ ] **Step 5: コミット** — `feat(web): 補充・消費シートと訂正を追加`

### Task 10: Web — アーカイブ・復元・商品マスタの在庫数

**Files:**
- Create: `web/src/features/catalog/ArchivedPage.tsx`, `web/src/features/catalog/ArchivedPage.test.tsx`
- Modify: `web/src/features/catalog/useProducts.ts`、`web/src/features/catalog/ProductSettingsDialog.tsx`(+test)、`web/src/features/catalog/ProductMasterPage.tsx`(+test)、`web/src/features/catalog/ImageField.tsx`(無効化キー)、`web/src/features/settings/SettingsPage.tsx`(+test)、`web/src/app/router.tsx`(`/products/archived`)

**Interfaces:**
- Consumes: Task 5 の API、Task 7 の `useStocks`
- Produces:
  - `useProducts` を `useArchivedProducts(householdId: string): UseQueryResult<Product[]>`(キー `["products", hid, "archived"]`、`?status=archived`)に置き換える
  - `useUpdateProductCache(householdId)` は `["stocks", hid]` の該当 `Stock` の `product` を差し替える形に変える(`useChangeProductSettings` の成功時もこれを使う)
  - `useAddCustomProduct` / `useAdoptProduct` の成功時の無効化を `["stocks", hid]` に変える。`ProductSettingsDialog` が 404 のときに無効化しているキーも `["stocks", hid]` に変える
  - `useArchiveProduct(householdId)` / `useUnarchiveProduct(householdId)`: `UseMutationResult<void, Error, string /* productId */>`
  - `ProductSettingsDialog` に `quantity: number` prop を追加
  - `ArchivedPage({ householdId, onBack })`

- 商品マスタ: 一覧を `useStocks` に替え、行の副文を「単位: {unit} · 在庫 {qty}{unit}」(`master_row_meta`)にする。ダイアログには `stock.product` と `stock.quantity` を渡す
- 設定ダイアログ: 下部に「この商品をアーカイブ」(`settings_archive`)。数量が 0 でなければボタンを無効にし「在庫が N単位 残っています。アーカイブは在庫が 0単位 のときだけできます。先に使い切ってください。」(`settings_archive_blocked`)、0 なら「在庫一覧・買い物リストから外れますが…」(`settings_archive_note`)。確認ダイアログは出さない(現行どおり)。成功で「アーカイブしました」(`toast_archived`)を出して閉じる。409 は「在庫が残っているためアーカイブできません」を出し、在庫を無効化
- アーカイブ済み一覧: 見出し「アーカイブした商品」と「{世帯名} · N件」(`archived_title` / `archived_subtitle`)、ヒント(owner は `archived_hint_owner`、それ以外は `archived_hint_viewer`)、行は「単位: {unit} · 最低 {min}{unit}」(`archived_row_meta`)と「在庫に戻す」(`archived_restore`、owner のときだけ)。0 件は `archived_empty_title` / `archived_empty_sub`。復元成功で「在庫に戻しました」(`toast_unarchived`)
- 設定画面: 商品マスタ行の副題を「画像・単位・最低在庫の設定／商品のアーカイブ」(`settings_master_entry_sub`)に。全員に「アーカイブした商品」/「使うのをやめた商品の確認・復元」(`profile_archived_entry` / `profile_archived_entry_sub`)の入口を足し、`/products/archived` へ

- [ ] **Step 1: テストを書く**
  - `ProductSettingsDialog.test.tsx`: `quantity=2` でアーカイブボタンが無効・「在庫が 2個 残っています」、`quantity=0` で押すと `POST .../archive` が呼ばれ閉じる。409 で通知
  - `ProductMasterPage.test.tsx`: 行に「単位: 個 · 在庫 3個」(既存テストを `/stocks` のモックに置き換える)。ダイアログを開いて画像をアップロードすると、ダイアログが開いたまま新しい画像が表示され、行のサムネイルも替わる(`/stocks` は再取得されない)
  - `ArchivedPage.test.tsx`: `?status=archived` を取得して行が出る。owner は「在庫に戻す」で `POST .../unarchive`、member・viewer はボタンが無く viewer 用ヒント。0 件で空状態。取得エラーで空状態を出さない
  - `SettingsPage.test.tsx`: viewer にも「アーカイブした商品」が出て、押すと `/products/archived` へ
- [ ] **Step 2: 失敗を確認** — FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確認** — `npm run lint && npm test && npm run build` PASS、`cd server && go vet ./... && go test ./...` PASS、リポジトリ直下で `docker build .` 成功
- [ ] **Step 5: コミット** — `feat(web): 商品のアーカイブと復元、商品マスタの在庫数を追加`

### 仕上げ(タスク外)

- 申し送り `docs/superpowers/plans/2026-11-29-go-react-phase4a-followups.md` を、フェーズ 3 と同じ形(マージ前に確認すること / 4b で対応する / 後続で対応する / 仕様として残した既知事項)で書く。ブラウザでの通し確認の手順に次を含める: 補充 → 消費 → 訂正 → 履歴の表示、在庫 0 でアーカイブ → アーカイブ済み一覧から復元、狭幅と 840px 以上でのナビの切り替え、「昨日」での補充が履歴で昨日の日付になること。
- イメージサイズ(arm64 / amd64 の `docker image inspect` と gzip)を測り、申し送りに記す。
