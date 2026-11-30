---
paths:
  - "api/openapi.yaml"
  - "server/internal/http/**/*.go"
---

# Server HTTP API

REST API の契約(`api/openapi.yaml`)と、`server/internal/http` の handler の書き方。

## Rule

### 契約が正本

- API の正本は `api/openapi.yaml`。エンドポイント・リクエスト・レスポンスを変えるときは、まずここを書き換える。
- 書き換えたら `mise run gen` で生成コードを作り直し、生成物をコミットする。
  - Go: `server/internal/http/api/generate.go` の `go:generate` が oapi-codegen(gin-server + strict-server、設定は `oapi-codegen.yaml`)で `api.gen.go` を作る。
  - TS: `npm run gen:api`(openapi-typescript)が `web/src/api/schema.gen.ts` を作る。
- 生成物を手で書き換えない。CI は両方を再生成して `git diff --exit-code` で差分を検査する。
- エラーのレスポンスは `Error` スキーマ(`{ code, message }`)に揃える(変換は `error-handling.md`)。

### handler

- `Handler`(`http/handler.go`)が生成された `api.StrictServerInterface` を実装する。コンテキストごとに `<ctx>_handler.go` に分ける。
- handler は薄く保つ: リクエストを値オブジェクトに変換する → Service を呼ぶ → レスポンス型(`toAPIStock` 等)に詰める。業務判定を書かない。
- エラーは `return nil, err` で返すだけ。ステータスへの変換は `NewHandler` が strict handler に渡した `WriteError` に任せる。
- 登録必須の操作は先頭で `RequireRegistered(ctx)` を呼び、得た居住者の ID を `actor` として Service に渡す。呼ばずに済むのは `GetSession` と `RegisterResident` だけ。既定で拒否される仕組みは無いので、新しい handler で呼び忘れない。
- パスの UUID は生成型から ID 型に変換する(`dhousehold.ID(req.HouseholdId)`)。本文の文字列・数値は `NewXxx` で値オブジェクトにし、検証エラーをそのまま返す。
- 一覧のレスポンスは `make([]api.Stock, 0, len(vs))` のように長さ 0 の非 nil スライスで作る(nil は JSON で `null` になる)。

### 派生値はサーバで計算して返す

- 正味数量・在庫状態・消費予測・買い物の要否(`need`)・不足数(`shortage`)は domain で計算し、レスポンスに含める。web に計算させない。
- 新しい派生値が要るときも、domain に足して API で返す。

### 生ルート

- `/api/*` は生成コード経由で登録する。例外は SSE(`GET /api/households/{householdId}/events`)だけで、1 イベントごとに flush するため `events_handler.go` の `NewEventsHandler` を gin の生ルートで登録する。SSE の `data` のスキーマ(`ProductEventData` 等)は `api/openapi.yaml` に置く。
- `/healthz`・`/config.json`・SPA 配信は `/api` の外にあり、`router.go` で gin に直接登録する。
- SSE は購読してからメンバーかを確かめる(間で外されたときの `membership.revoked` を取りこぼさないため)。

## Why

- 契約を 1 つに決めて Go と TS の型を両方生成すると、サーバと web の食い違いがコンパイルエラーで見つかる。生成物をコミットして CI で差分を見れば、再生成し忘れも防げる。
- 派生値をサーバで計算すると、ロジックが domain の 1 か所に保たれ、TS に同じ規則を書き写さずに済む。
- handler にロジックを置かないことで、HTTP の都合と業務の規則が混ざらない。

## How to apply

✅ `openapi.yaml` を編集 → `mise run gen` → handler を実装 → 生成物ごとコミット
❌ `api.gen.go` / `schema.gen.ts` を手で直す / handler で在庫状態を計算する / 新しい `/api` ルートを生成コードを通さずに足す。

## 関連

- spec: [docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md](../../docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md) §6.4〜6.6
- 業務仕様: [docs/specs/](../../docs/specs/)
- rule: [error-handling](error-handling.md) / [server-architecture](server-architecture.md) / [web-architecture](web-architecture.md)
