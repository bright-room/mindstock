# mindstock

家庭の在庫管理 SaaS。Go(Gin + GORM)のサーバと React の SPA を、`api/openapi.yaml` の API 契約(REST + SSE)で繋ぐ。本番は SPA を埋め込んだ Go の単一バイナリ(1 イメージ)。

## コミュニケーション言語

**ユーザとのやり取りは全て日本語で行う。** 応答・説明・質問・PR/commit メッセージ・コードコメントを含め、ユーザ向けの文章は日本語で書く(英語で返さない)。

## 技術スタック

- Go / Gin / GORM(AutoMigrate。SQL マイグレーションは持たない)
- oapi-codegen(gin server、strict モード)/ openapi-typescript + openapi-fetch
- React / Vite / TypeScript / Tailwind CSS v4 / Radix UI / TanStack Query・Router
- oidc-client-ts(Authorization Code + PKCE)/ fetch ベースの SSE
- PostgreSQL / S3 互換ストレージ(Garage)/ Zitadel OIDC
- テスト: Go は `testing` + testcontainers-go、web は Vitest + Testing Library + Storybook

(バージョンは `server/go.mod` / `web/package.json` / `mise.toml` を参照。本ファイルには記載しない)

## ディレクトリ構成

- `api/openapi.yaml` — API 契約(正本)
- `server/` — Go サーバ。`cmd/mindstock`(起動)、`internal/{domain,app,infra,http,events,config}`、`web/`(ビルド済み SPA の embed 先)
- `web/` — React + Vite + TS。`src/{api,app,features,ui,theme,testing}`
- `docker/` / `compose.yml` — ローカル依存(Postgres / Zitadel / Garage)
- `docs/specs/` / `docs/knowledge/` — 仕様書 / 業務知識

## 主要コマンド

- 依存起動: `mise run up`(停止は `mise run down`)
- サーバ起動: `mise run server`(:8090)
- web dev server: `mise run web`(:8080)
- コード生成: `mise run gen`(OpenAPI から Go / TS を再生成)
- server: `cd server && go test ./... && golangci-lint run ./...`
- web: `cd web && npm test` / `npm run lint` / `npm run build` / `npm run storybook`
- イメージ: `docker build .`

## 絶対に守る原則

詳細は `.claude/rules/*.md` に置かれ、編集対象に応じて自動ロードされる。ここでは絶対に外せない 4 原則だけ:

1. **層責務と依存方向**: http → app ← infra / domain は横断・逆方向の依存禁止
2. **「nil かつエラー無し」を返さない**: 単一値の検索で見つからないときは `domain.ErrNotFound` で表現する。公開 API で nil を「不在」の意味で返したい場合は、事前にユーザ承認を得る
3. **リッチドメイン**: ビジネスロジックは domain に。app のサービスは薄い orchestration。集約は object graph(子を ID で持たない)
4. **`api/openapi.yaml` が正本**: API を変えるときは先にこれを直して `mise run gen` で再生成する。生成物(`*.gen.*`)を手で直さない
