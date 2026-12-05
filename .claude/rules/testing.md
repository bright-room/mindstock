---
paths:
  - "server/**/*_test.go"
  - "web/**/*.test.{ts,tsx}"
---

# Testing

mindstock のテスト方針。**意味のあるテストだけを書く**。テストの無い型・関数があってよい。

## Rule

### 書くべきテスト

- **値オブジェクトの検証**: 異常系と境界(空文字・最大長超過・負数・JAN のチェックディジット不一致 → `domain.ErrValidation`)。
- **ビジネスロジック**:
  - 判定(`Stock.Status`、`JudgeNeed`、`Role.CanEditStock` 等)
  - 計算(`Movements.NetQuantity`、`ConsumptionRatePerDay`、`Stock.Forecast`)
  - 状態遷移の規則(在庫が 0 でないとアーカイブできない、失効した招待では参加できない 等)
  - 前提崩れのエラー(在庫不足 → `domain.ErrConflict`、権限不足 → `domain.ErrForbidden`、非メンバー → `domain.ErrNotFound`)
- **入力の正規化**: trim・大文字化などが効くこと。
- **層の境界の約束**: 不在が `ErrNotFound` に、一意制約違反が `ErrConflict` に包まれること(infra)、エラーが正しいステータスと `code` になること(http)、コミット後にだけイベントが出ること(app)。

### 書かないテスト

- struct が値を保持するだけかの検証、フィールドを返すだけのアクセサ。
- 言語やライブラリが保証する動き(ゼロ値、コピー、生成コードの中身)。
- ただ生成するだけの関数の戻り値(`NewID` が ID を返す 等)。

判断基準は **「この関数が壊れたら業務として困るか」**。困る(検証・判定・計算・遷移・前提崩れ)なら書き、困らない(保持・転送・自動生成)なら書かない。

### Go(`server/`)

- 標準の `testing` で書き、エラーは `errors.Is(err, domain.ErrConflict)` で確かめる。アサーションライブラリは入れていない。
- domain: 外部依存なしの単体テスト。
- app(Service): `app/<ctx>/<ctx>test`(`householdtest` / `producttest` / `stocktest`)のインメモリのフェイクと、イベントを記録する `apptest.Recorder` で組む。手順・権限・エラーの素通し・イベント発行を確かめる(業務規則そのものは domain のテストが担う)。
- 行ロックや同時実行など実 DB でしか確かめられない振る舞いは、実 Postgres で確かめる(`app/stock/service_pg_test.go`)。
- infra/db: `dbtest.New(t)`(`infra/db/dbtest`)が testcontainers で Postgres を起動し、呼ぶたびに全テーブルを空にする。同じ DB を使い回すので `t.Parallel()` と併用しない。
- infra/storage: `s3_test.go` が testcontainers で Garage を起動して S3 実装を確かめる。
- infra/eventbus: `eventbus_test.go` が testcontainers で NATS を起動し、2 つの接続(Pod 2 台相当)の間でイベントが届くことを確かめる。
- http: `net/http/httptest` とフェイクの Service 依存で、ステータス・`code`・レスポンス形を確かめる。ロジックの無い委譲だけの handler には個別のテストを書かない。
- テストの実行には Docker が要る(testcontainers)。

### web(`web/`)

- Vitest(jsdom)+ Testing Library(`@testing-library/react` / `@testing-library/user-event`)。テストはファイルの隣に `*.test.ts(x)` で置く。
- 画面は `AppContextProvider` に偽の `Api` を渡して描き、利用者の操作(クリック・入力)と表示で確かめる。実装の内部(state・hook の呼び出し回数)を確かめない。
- 純粋な補助関数(`grouping.ts`、`alerts.ts`、`shopping.ts` 等)は関数単位で確かめる。

### push の前に流す

- server(`server/` で): `go vet ./...` / `go test ./...`(SSE ブローカーやトランザクションなど並行処理を触ったときは `-race` も付ける) / `golangci-lint run`
- web(`web/` で): `npm run lint` / `npm test`。型検査は `npm run build`(`tsc -b`)で行われるので、型を触ったらこれも流す。
- API を変えたら `mise run gen` を流し、生成物の差分もコミットする。

## Why

- 意味のないテストは保守の手間だけを増やし、実装を変えるたびに機械的な追従を強いる。
- 言語が保証する部分のテストは二重の検証にしかならない。
- 「壊れて困るか」で絞ると、テストが業務規則の仕様書として読める。
- Service をフェイクで確かめると速く回せる一方、ロックや制約は実 DB でしか再現できないので、そこだけ実 Postgres を使う。

## How to apply

✅ `if _, _, err := st.Consume(qty, at, actor, Note{}); !errors.Is(err, domain.ErrConflict) { t.Fatalf(...) }`
❌ `NewName("牛乳")` の結果の `String()` が `"牛乳"` であることだけを確かめる / handler が Service を呼んだ回数だけを確かめる。

## 関連

- rule: [server-domain](server-domain.md) / [error-handling](error-handling.md) / [web-architecture](web-architecture.md) / [web-ui](web-ui.md)
