---
paths:
  - "server/**/*.go"
---

# Server Architecture

`server/` の層と依存方向、サービス・トランザクション・イベント発行・Repository の置き場所、DI の規約。

## Rule

### 層と依存方向

```
http(Gin handler・SSE・エラー変換・SPA 配信)
  │
  ▼
app(ユースケース = Service、Repository / 外部境界の interface、Event / Publisher / TxRunner)
  ▲
  │
infra(db = GORM、storage = S3、auth = JWKS、eventbus = メッセージ基盤、yahoo = 商品検索 API)      events(SSE ブローカー + Relay。Relay が app.Publisher の実装)

domain(集約・値オブジェクト・ドメインエラー)← どの層からも参照してよい
config(環境変数の読込)← main と infra が参照する
```

- 依存は `http → app ← infra`。`domain` は `domain` 自身と標準ライブラリ・`github.com/google/uuid` 以外を import しない。server 内のパッケージでは、`app` は `domain` と `app` だけを import する。
- `app` は `infra` / `http` / `events` を import しない。`domain` は他のどの層も import しない。
- `events` は `app` の `Event` / `Publisher` に依存し、`http` は SSE のために `events` の `Broker` を使う。
- Service に渡す `app.Publisher` は `events.Relay`。Relay はイベントをメッセージ基盤へ送り、基盤から届いたもの(自 Pod の発行分も含む)を手元の `Broker` へ配る。これで複数 Pod のどこで発行しても全 Pod の SSE 購読者に届く。

### Service(`app/<ctx>/service.go`)

- 薄い orchestration に留める。Repository で集約を読む → 権限を確かめる(世帯集約の `RequireMember` / `RequireCanEditStock` 等)→ 集約のメソッドを呼ぶ → 保存する → イベントを発行する。
- 判定・計算・状態遷移は集約に置く(`server-domain.md`)。Service に `if` でビジネス判定を書かない。
- 公開メソッドの引数・戻り値は値オブジェクトと集約で表し、生の `string` / `int` を引き回さない(詳細は `server-domain.md`)。区分の判定は区分の型の述語メソッドで書き、Service / handler / infra で区分の定数と `==` 比較しない。
- 第 1 引数は `ctx context.Context`、操作する居住者は `actor` で受ける(通常は `dresident.ID`。集約に居住者そのものを入れる `Create` / `Join` は `dresident.Resident`)。

### トランザクション

- 更新系のユースケースは Service が `app.TxRunner` の `InTx` でトランザクションを張る。1 リクエスト = 1 ユースケース = 1 トランザクション。
- 実装は `infra/db` の `db.Tx`。トランザクションを ctx に載せ、Repository は `conn(ctx, base)` で拾う。
- ctx にすでにトランザクションが載っていれば `InTx` は新しく開かず外側に参加する(コミット・ロールバックは外側が決める)。
- 同時更新が問題になる行は `FindByIDForUpdate` のようにトランザクション内でロックして読む。

### イベント発行

- `app.Publisher` の `Publish` は **`InTx` がエラーなく返った後(コミット後)だけ** 呼ぶ。トランザクションの中で発行しない。
- イベントの型は `app/events.go`(`StockChanged` / `ProductChanged` / `HouseholdChanged` / `MembershipRevoked`)。新しい種類を足すときは SSE のイベント名と web の無効化(`web-architecture.md`)も合わせて足す。

### Repository と外部境界

- interface は使う側の `app/<ctx>/repository.go` に置く(例: `product.Repository`、`stock.MovementRepository`)。
- DB の実装は `infra/db`(`NewProductRepository` 等)。GORM のモデル(`productRow` のような非公開の `xxxRow`)は `infra/db` に閉じ込め、`domain` の型と相互に変換する。`app` / `http` に GORM の型を出さない。
- 外部ストレージは interface を `app`(`product.ImageStorage`)、実装を `infra/storage`(`S3`)に置く。
- JAN から商品名を引く外部の情報源は interface を `app`(`catalog.ProductSource`)、実装を `infra/yahoo`(Yahoo!ショッピング 商品検索 API)に置く。使わないとき(`YAHOO_CLIENT_ID` 未設定)は `catalog.NoProductSource` を渡す。`main.go` で選ぶ。
- JWT 検証は `http` の認証ミドルウェアだけが使うため、interface `TokenVerifier` を `http/middleware.go` に、実装 `Verifier` を `infra/auth` に置く。
- メッセージ基盤は interface `events.MessageBus` を `events` に、実装を `infra/eventbus` に置く(`eventbus.Open` が `EVENT_BUS_URL` のスキームで実装を選ぶ。現在は `nats://` のみ)。基盤固有の型・名前(NATS 等)を `infra/eventbus` の外に出さない。基盤を替えるときは `infra/eventbus` に実装を足すだけにする。
- 不在は Repository 実装が `gorm.ErrRecordNotFound` を `domain.ErrNotFound` に、一意制約違反を `domain.ErrConflict` に包み直して返す(`error-handling.md`)。

### DI

- 配線は `server/cmd/mindstock/main.go` の手書きコンストラクタ注入だけで行う(`NewService(...)` に Repository・`db.Tx`・`Relay` を渡す)。DI コンテナやグローバル変数は使わない。
- 現在時刻は `now func() time.Time` のように注入し、テストで固定できるようにする。

## Why

- 関心の分離: ビジネスロジックは domain、手順は app、I/O は infra、HTTP の都合は http に置くと、どこを読めば何が分かるかが一定になる。
- 逆向きの依存を許すと、テストで差し替えられなくなり、層の独立性が崩れる。interface を使う側(app)に置くのはそのため。
- Service にロジックを書くと、ロジックが Service と domain に二重化し、domain がテーブルの写しになる。
- コミット前に発行すると、ロールバックした変更を他のクライアントが取りに来てしまう。

## How to apply

✅ 更新系 Service の形(`app/stock/service.go` の `record`)

```go
var hid dhousehold.ID
err := s.tx.InTx(ctx, func(ctx context.Context) error {
    st, err := s.lockStock(ctx, pid, func(h dhousehold.Household) error { return h.RequireCanEditStock(actor) })
    if err != nil {
        return err
    }
    hid = st.Product.HouseholdID
    // 集約のメソッドで変動を作り、Repository で追記する
    ...
})
if err != nil {
    return err
}
s.pub.Publish(app.StockChanged{Household: hid, Product: pid}) // コミット後
```

❌ `InTx` の中で `Publish` する / Service で `if role == dhousehold.RoleOwner` のように判定する / `app` から `infra/db` を import する。

## 関連

- spec: [docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md](../../docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md) §6.3・§6.6
- rule: [server-domain](server-domain.md) / [error-handling](error-handling.md) / [server-http-api](server-http-api.md)
