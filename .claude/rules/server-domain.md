---
paths:
  - "server/internal/domain/**/*.go"
---

# Server Domain

`server/internal/domain` はリッチドメインモデル指向。テーブル定義の写し(貧血モデル)にしない。集約は object graph を持ち、ビジネスロジックは集約・値オブジェクトのメソッドとして書く。

## Rule

### リッチドメイン

- ビジネスロジックは domain に置く: 正味数量(`Movements.NetQuantity`)、在庫状態(`Stock.Status`)、消費予測(`Stock.Forecast`)、不足数(`Stock.Shortage`)、買い物の要否(`JudgeNeed`)、役割と権限(`Role.CanEditStock` / `Household.RequireCanManageHousehold` 等)、招待の有効性(`Invitation.RequireUsable`)。
- 集約に「なぜ存在するか / 何ができるか」を言えるメソッドが無いなら貧血。メソッドを持たせるか概念ごと削る。
- 集約は object graph。子を ID で持たず子そのものを持つ(`stock.Stock` は `product.Product` と `Movements` を、`household.Household` は `[]Member`(`resident.Resident` を含む)を持つ)。別の集約を指すときだけ ID(`Product.HouseholdID`)。
- 作成日時などの永続化メタは集約に持たせない(`infra/db` の `xxxRow` の `CreatedAt` 等に留める)。
- 外部ライブラリは標準ライブラリと `github.com/google/uuid` だけ。それ以外が要りそうならユーザに確認する。

### 値オブジェクト

- ID・数量・名前・JAN などは型付きの値にする。集約の ID は `type ID uuid.UUID`(`NewID` で UUIDv7、`ParseID` で検証付き変換)。DB が採番する追記行の ID は検証付きの struct(`stock.MovementID`、`NewMovementID`)にし、未永続化の間は `(MovementID, bool)` で「まだ無い」を表す。数量・名前などは非公開フィールド 1 つの struct(`type Name struct{ v string }`)にし、`NewXxx(raw) (Xxx, error)` で生成時に検証する。検証失敗は `domain.ErrValidation` を `%w` で包む。
- 生の値は `String()` / `Int32()` のような取り出しメソッドで返す。フィールドを公開しない。
- **domain / app の公開メソッドの引数・戻り値は値オブジェクトと集約で表し、生の `string` / `int` を引き回さない**。例外は判定結果の `bool`(`IsArchived()` / `AtLeast(q)` 等。VO で包まない)、時刻の `time.Time`、`context.Context`、domain 内の計算途中・集計の数値(`Movements.ConsumptionRatePerDay` の `float64`。外に出すときは `ForecastDays` のような VO にしてから渡す)。
- 一覧は型付き要素のスライス・map で返してよい(`[]dproduct.Product`、`map[dproduct.ID]dstock.Wanted`)。要素とキーは VO・集約にし、`[]string` や `map[string]int` にしない。集合自体に振る舞いがある場合だけ専用の型にする(`stock.Movements`)。
- 「有無」を持つ値はゼロ値と種類を持つ値オブジェクト(`barcode.Barcode` の `Unlinked` / `LinkedTo`、`product.Origin` の `Custom` / `FromCatalog`)か、`(T, bool)` の comma-ok(`Stock.Forecast`、`Origin.CatalogItemID`)で表す。`*T` で有無を表さない。

### 区分(enum 相当)

- 区分は `type Status string` と定数で定義し、`ParseXxx` で DB 等からの文字列を検証して戻す。
- **区分の判定は区分の型の述語メソッドで表し、外側で `==` 比較しない**。`p.Status == product.StatusArchived` と書かず `p.Status.IsArchived()` と書く。判定の所在を区分に集めると、区分を増やしたときの影響が区分の中に閉じる。
- **区分の意味を表す述語は、呼び出し元が無くても消さない**(`Status.IsOK()` / `Need.IsNone()` 等)。参照ゼロでもデッドコード扱いしない。
- 述語が足りなければ、外側で比較する前に区分の型に足す。

### 不変更新と生成

- 新しい集約は名前の付いたコンストラクタ関数で作る(`household.Create`、`product.Adopt` / `product.AddCustom`、`resident.Register`)。採番(`NewID`)や乱数(`GenerateCode`)のように、引数だけでは作れない生成を担う。
- 更新メソッドは値レシーバで受け、コピーを書き換えて新しい値を返す(`func (p Product) Archive() Product`)。呼び出し元の値は変えない。
- スライスを持つ集約はコピーを書き換える前に `slices.Clone` する。元の値とスライスの中身を共有したまま書き換えない。
- 不変条件に反する操作は `(T, error)` でエラーを返す(`Stock.Consume` の在庫不足は `domain.ErrConflict`、権限不足は `domain.ErrForbidden`)。

### パッケージ

- 概念ごとにパッケージを分ける(`stock` / `product` / `household` / `resident` / `catalog` / `barcode`)。ドメインエラーは `domain/errors.go` に集める。

## Why

- 貧血モデルにすると判定が Service や handler に流れ出し、同じ規則が何か所にも書かれる。
- 値オブジェクトを公開 API に通すと、検証済みの値しか流れず、引数の取り違え(世帯 ID と商品 ID 等)が型で防げる。
- `==` 比較を外に散らすと、区分を増やしたときにすべての比較箇所を探すことになる。述語はその区分が表すべき意味そのものなので、今呼ばれていなくても残す。
- コピーを書き換えて返せば呼び出し元の値は壊れない。スライスは Go の値コピーでも中身を共有するので、Clone しないと元の集約まで書き換わる。

## How to apply

✅ `if !s.Quantity().AtLeast(q) { ... }` / `if s.Product.Status.IsArchived() { ... }` / `h.Members = append(slices.Clone(h.Members), m)`
❌ `if p.Status == product.StatusArchived` / 公開メソッドが `name string` や `qty int` を受ける / `h.Members[i].Role = role` を Clone せずに行う / 集約が `ProductID` だけを持ち、商品の中身を Service で引き直して判定する。

## 関連

- spec: [docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md](../../docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md) §6.3
- 業務仕様: [docs/specs/](../../docs/specs/)
- rule: [server-architecture](server-architecture.md) / [error-handling](error-handling.md) / [testing](testing.md)
