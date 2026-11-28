# フェーズ 1: 土台 + 居住者・セッション 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Go(Gin + GORM)サーバと React SPA の土台を作り、OIDC サインイン → whoami → 表示名の初回登録 → (空の)ホーム、までを 1 つの distroless イメージで動かす。

**Architecture:** `api/openapi.yaml` を正本とし、oapi-codegen(gin strict server)と openapi-typescript で両側を生成する。Go は `http → app ← infra`、`domain` は横断。SPA は `go:embed` で同じバイナリから配信し、実行時設定は `/config.json` で渡す。

**Tech Stack:** Go 1.27 / Gin / GORM(postgres driver)/ oapi-codegen v2 / lestrrat-go/jwx v3 / google/uuid / testcontainers-go。React + Vite + TypeScript / MUI / Tailwind CSS v4 / TanStack Router / TanStack Query / openapi-fetch / oidc-client-ts / Vitest + Testing Library。

**Spec:** `docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md`(フェーズ 1 = §7 の「1. 土台」+「2.」のうち居住者・セッション部分)。振る舞いの正本は `docs/specs/resident.md` / `docs/specs/session.md`。

## Global Constraints

- Kotlin 一式には触れない(フェーズ 6 まで main 上で共存)。新規コードは `api/` `server/` `web/` `Dockerfile` に置く。
- 依存方向: `internal/http → internal/app ← internal/infra/*`。`internal/domain` は外部依存なし(標準ライブラリ + `github.com/google/uuid` のみ)。
- 公開関数で「`nil` の `*T` + `nil` error」を返さない。不在は `domain.ErrNotFound` をラップしたエラーで返す。
- ID・名前などは型付きの値で扱い、公開シグネチャで生の `string` を引き回さない。
- エラーレスポンスは常に `{"code": string, "message": string}`。code は `validation` / `unauthorized` / `not_registered` / `forbidden` / `not_found` / `conflict` / `internal`。
- マイグレーションは GORM `AutoMigrate`(起動時)。SQL マイグレーションは作らない。
- 環境変数は既存の名前を引き継ぐ(設計書 §6.8 の `OIDC_*` から変更する。理由: `docker compose` / `zitadel-init.sh` が生成する `.env.zitadel` をそのまま使うため): `AUTH_ISSUER` `AUTH_AUDIENCE` `AUTH_JWKS_URL` `AUTH_CLIENT_ID` `AUTH_PROJECT_ID` `AUTH_REDIRECT_URI` `AUTH_POST_LOGOUT_REDIRECT_URI`、`DATABASE_URL`(既定 `postgres://mindstock:mindstock@localhost:5432/mindstock?sslmode=disable`)、`PORT`(既定 `8090`)。`STORAGE_*` はフェーズ 3 で追加する。
- `AUTH_ISSUER` / `AUTH_AUDIENCE` / `AUTH_JWKS_URL` / `AUTH_CLIENT_ID` / `AUTH_REDIRECT_URI` が未設定なら、起動時に `"<NAME> is not set (did you run 'mise run up' to generate .env.zitadel?)"` を出して終了する。
- JWT: RS256 固定、issuer・audience 必須、leeway 30 秒、`sub` 空白・`exp` 欠落は 401。JWKS はキャッシュする(更新間隔 1 時間)。
- 表示名: trim 後 1〜100 文字(rune 数で数える)。
- OIDC scope: `openid profile offline_access`。`AUTH_PROJECT_ID` が空でなければ ` urn:zitadel:iam:org:project:id:<AUTH_PROJECT_ID>:aud` を末尾に足す。
- 開発時のポートは現行どおり: SPA dev server 8080(`/api` と `/config.json` を 8090 にプロキシ)、Go 8090。redirect URI は `http://localhost:8080/auth/callback`。
- 生成コード(`server/internal/http/api/api.gen.go`、`web/src/api/schema.gen.ts`)はコミットする。
- テストは Go 標準の `testing`(アサーションは標準のみ。testify は使わない)、web は Vitest。

## Review Focus

1. **DB 障害時に未登録扱いへ降格しない** — 居住者の検索が `ErrNotFound` 以外で失敗したら 500 を返し、オンボーディングに飛ばさない(session.md UC-3)。→ Task 7 のテストで固定する。
2. **登録済みユーザの二重登録** — 2 回目の `POST /api/residents` は 409 `conflict` を返し、2 件目の行を作らない。DB にも `auth_subject` の一意制約を置く。→ Task 4 と Task 7 で固定する。
3. **期限切れ・別 audience のトークン** — 401 を返し、SPA はウェルカム画面(再サインイン)へ戻す。→ Task 5、Task 10 で固定する。
4. **SPA の直リンク・リロード** — `/auth/callback` や `/onboarding` を直接開いても `index.html` が返る。一方 `/api/unknown` は SPA ではなく JSON の 404 を返す。→ Task 8 で固定する。
5. **表示名の前後空白・全角空白・101 文字** — trim されてから検証される。全角 100 文字は通り、101 文字は 400 になる。→ Task 2 で固定する。

---

## ファイル構成

```
mise.toml                                 go / node を追加、タスク追加(Modify)
api/openapi.yaml                          API 契約
server/go.mod
server/cmd/mindstock/main.go              起動・配線
server/internal/config/config.go          環境変数の読込
server/internal/domain/errors.go          ドメインエラー
server/internal/domain/resident/resident.go
server/internal/app/tx.go                 トランザクション境界
server/internal/app/resident/repository.go
server/internal/app/resident/service.go
server/internal/infra/db/db.go            接続 + AutoMigrate
server/internal/infra/db/resident.go      GORM モデル + Repository 実装
server/internal/infra/db/dbtest/dbtest.go testcontainers ヘルパー
server/internal/infra/auth/verifier.go    JWT 検証
server/internal/http/api/generate.go      //go:generate
server/internal/http/api/api.gen.go       生成物
server/internal/http/middleware.go        認証 + 居住者解決
server/internal/http/errors.go            ドメインエラー → HTTP
server/internal/http/handler.go           StrictServerInterface 実装
server/internal/http/router.go            ルータ・SPA 配信・config.json・healthz
server/web/embed.go                       go:embed(dist/)
web/                                      Vite プロジェクト
Dockerfile
.dockerignore
.github/workflows/ci.yml                  go / web ジョブ追加(Modify)
```

---

### Task 1: Go モジュールと設定の読込

**Files:**
- Modify: `mise.toml`(`[tools]` に `go = "1.27"`、`node = "26"` を追加。java は残す)
- Create: `server/go.mod`(module `github.com/bright-room/mindstock/server`)
- Create: `server/internal/config/config.go`
- Test: `server/internal/config/config_test.go`

**Interfaces:**
- Produces:
  ```go
  type Config struct {
      Port string
      DatabaseURL string
      Auth AuthConfig
  }
  type AuthConfig struct {
      Issuer, Audience, JWKSURL, ClientID, ProjectID, RedirectURI, PostLogoutRedirectURI string
  }
  func Load(getenv func(string) string) (Config, error)
  func (a AuthConfig) Scope() string
  ```

- [ ] **Step 1: 失敗するテストを書く**

  - `TestLoad_Defaults`: 必須の 5 変数だけを与える → `Port == "8090"`、`DatabaseURL == "postgres://mindstock:mindstock@localhost:5432/mindstock?sslmode=disable"`。
  - `TestLoad_MissingRequired`: `AUTH_ISSUER` 以外を与える → エラーの文字列が `"AUTH_ISSUER is not set (did you run 'mise run up' to generate .env.zitadel?)"` に一致する。
  - `TestScope`: `ProjectID == ""` → `"openid profile offline_access"`。`ProjectID == "123"` → `"openid profile offline_access urn:zitadel:iam:org:project:id:123:aud"`。

- [ ] **Step 2: 失敗を確認** — `cd server && go test ./internal/config/` → コンパイルエラーで FAIL。
- [ ] **Step 3: `Load` と `Scope` を実装する**(必須の判定は空文字で行う。`getenv` を注入してテスト可能にする)。
- [ ] **Step 4: 成功を確認** — `go test ./internal/config/` → PASS。
- [ ] **Step 5: コミット** — `git add mise.toml server/ && git commit -m "feat(server): Go モジュールと設定読込を追加"`

---

### Task 2: ドメイン(エラーと居住者)

**Files:**
- Create: `server/internal/domain/errors.go`
- Create: `server/internal/domain/resident/resident.go`
- Test: `server/internal/domain/resident/resident_test.go`

**Interfaces:**
- Produces:
  ```go
  // package domain
  var ErrNotFound, ErrValidation, ErrConflict, ErrForbidden error // errors.New の番兵
  // 詳細付きで包むときは fmt.Errorf("%w: ...", domain.ErrValidation)

  // package resident
  type ID uuid.UUID
  func NewID() ID                                   // uuid.NewV7
  func ParseID(s string) (ID, error)                // 不正なら ErrValidation
  func (id ID) String() string
  type DisplayName struct{ v string }
  func NewDisplayName(raw string) (DisplayName, error) // strings.TrimSpace 後に 1..100 rune。違反は ErrValidation
  func (n DisplayName) String() string
  type AuthSubject struct{ v string }
  func NewAuthSubject(raw string) (AuthSubject, error) // 空白のみは ErrValidation
  func (s AuthSubject) String() string
  type Resident struct {
      ID ID
      Subject AuthSubject
      DisplayName DisplayName
  }
  func Register(subject AuthSubject, name DisplayName) Resident // NewID で採番
  func (r Resident) Rename(name DisplayName) Resident
  ```

- [ ] **Step 1: 失敗するテストを書く**

  - `TestNewDisplayName_Trims`: `"  たろう  "` → `"たろう"`。`"　たろう　"`(全角空白)→ `"たろう"`。
  - `TestNewDisplayName_Length`: `""`・`"   "` → `errors.Is(err, domain.ErrValidation)`。`strings.Repeat("あ", 100)` は OK、`strings.Repeat("あ", 101)` は `ErrValidation`。
  - `TestNewAuthSubject_Blank`: `" "` → `ErrValidation`。
  - `TestRegister_AssignsID`: 2 回の `Register` で異なる ID になる。
  - `TestRename`: 返り値の `DisplayName` が新しい名前になり、ID は変わらない。

- [ ] **Step 2: 失敗を確認** — `go test ./internal/domain/...` → FAIL。
- [ ] **Step 3: 実装する**(`strings.TrimSpace` は全角空白 U+3000 も除去する。長さは `utf8.RuneCountInString` で数える)。
- [ ] **Step 4: 成功を確認** — `go test ./internal/domain/...` → PASS。
- [ ] **Step 5: コミット** — `git commit -m "feat(server): 居住者ドメインとドメインエラーを追加"`

---

### Task 3: OpenAPI 契約と Go 側の生成

**Files:**
- Create: `api/openapi.yaml`
- Create: `server/internal/http/api/generate.go`、`server/internal/http/api/oapi-codegen.yaml`
- Create: `server/internal/http/api/api.gen.go`(生成物)

**Interfaces:**
- Produces(OpenAPI 3.0.3。生成される型名は oapi-codegen の命名に従う):

  | operationId | メソッド・パス | リクエスト | レスポンス |
  |---|---|---|---|
  | `getSession` | `GET /api/session` | — | 200 `SessionStatus` |
  | `registerResident` | `POST /api/residents` | `DisplayNameRequest` | 201 `Resident` / 400 / 409 |
  | `renameMe` | `PATCH /api/residents/me` | `DisplayNameRequest` | 200 `Resident` / 400 / 403 |

  スキーマ:
  - `Resident { id: string(uuid), displayName: string }`
  - `SessionStatus { status: "registered" | "unregistered", resident?: Resident }`(oneOf は使わず、enum + 任意プロパティにする。TS 側の扱いを単純にするため)
  - `DisplayNameRequest { displayName: string }`
  - `Error { code: string(enum: Global Constraints のコード一覧), message: string }`

  全操作に `security: [bearerAuth: []]`。401 / 500 は共通レスポンス `Error` を参照する。
  生成設定: `package: api`、`generate: { gin-server: true, strict-server: true, models: true, embedded-spec: true }`。

- [ ] **Step 1: `api/openapi.yaml` を書く**
- [ ] **Step 2: 生成する** — `generate.go` に `//go:generate go tool oapi-codegen -config oapi-codegen.yaml ../../../../api/openapi.yaml` を置き、`go.mod` に `tool github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen` を追加する。`cd server && go generate ./... && go build ./...` → 成功する。
- [ ] **Step 3: コミット** — `git commit -m "feat(api): OpenAPI 契約(session/residents)と Go 生成を追加"`

---

### Task 4: DB 接続と居住者 Repository

**Files:**
- Create: `server/internal/infra/db/db.go`、`server/internal/infra/db/resident.go`、`server/internal/infra/db/dbtest/dbtest.go`
- Create: `server/internal/app/resident/repository.go`、`server/internal/app/tx.go`
- Test: `server/internal/infra/db/resident_test.go`

**Interfaces:**
- Consumes: Task 2 の `resident.*`、`domain.ErrNotFound`
- Produces:
  ```go
  // package app
  type TxRunner interface { InTx(ctx context.Context, fn func(ctx context.Context) error) error }

  // package resident(app)
  type Repository interface {
      FindBySubject(ctx context.Context, s resident.AuthSubject) (resident.Resident, error) // 不在は ErrNotFound
      FindByID(ctx context.Context, id resident.ID) (resident.Resident, error)
      Create(ctx context.Context, r resident.Resident) error          // subject 重複は ErrConflict
      Save(ctx context.Context, r resident.Resident) error            // 表示名を更新
  }

  // package db
  func Open(dsn string) (*gorm.DB, error)          // AutoMigrate を含む
  type Tx struct{ DB *gorm.DB }                     // app.TxRunner の実装。ctx に *gorm.DB を載せる
  func (t Tx) InTx(ctx context.Context, fn func(context.Context) error) error
  func conn(ctx context.Context, base *gorm.DB) *gorm.DB // ctx 内の tx を優先(パッケージ内部)
  type ResidentRepository struct{ DB *gorm.DB }
  func NewResidentRepository(db *gorm.DB) *ResidentRepository

  // package dbtest
  func New(t *testing.T) *gorm.DB  // postgres:18-alpine を testcontainers で起動し、Open 済みの DB を返す。t.Cleanup で破棄
  ```
- GORM モデル `residentRow`(テーブル名 `residents`): `ID uuid.UUID`(主キー)、`AuthSubject string`(`uniqueIndex`、not null)、`DisplayName string`(not null)、`CreatedAt` / `UpdatedAt`。domain との変換関数はこのファイルの中に閉じる。

- [ ] **Step 1: 失敗するテストを書く**(`dbtest.New(t)` を使う)

  - `TestResidentRepository_CreateAndFind`: `Create` → `FindBySubject` と `FindByID` で同じ値が返る。
  - `TestResidentRepository_NotFound`: 未登録の subject → `errors.Is(err, domain.ErrNotFound)`。
  - `TestResidentRepository_DuplicateSubject`: 同じ subject で 2 回 `Create` → 2 回目は `errors.Is(err, domain.ErrConflict)`。
  - `TestResidentRepository_Save`: `Rename` してから `Save` → `FindByID` で新しい名前が返る。
  - `TestTx_Rollback`: `InTx` の中で `Create` してからエラーを返す → 行が残っていない。

- [ ] **Step 2: 失敗を確認** — `go test ./internal/infra/db/...` → FAIL(Docker が必要)。
- [ ] **Step 3: 実装する**(一意制約違反は `errors.Is(err, gorm.ErrDuplicatedKey)` で判定する。そのために `gorm.Config{TranslateError: true}` を設定する)。
- [ ] **Step 4: 成功を確認** — `go test ./internal/infra/db/...` → PASS。
- [ ] **Step 5: コミット** — `git commit -m "feat(server): GORM 接続と居住者 Repository を追加"`

---

### Task 5: JWT 検証

**Files:**
- Create: `server/internal/infra/auth/verifier.go`
- Test: `server/internal/infra/auth/verifier_test.go`

**Interfaces:**
- Produces:
  ```go
  type Verifier struct{ /* jwk.Cache, issuer, audience */ }
  func NewVerifier(ctx context.Context, jwksURL, issuer, audience string) (*Verifier, error)
  func (v *Verifier) Verify(ctx context.Context, rawToken string) (resident.AuthSubject, error) // 失敗は ErrInvalidToken をラップ
  var ErrInvalidToken error
  ```

- [ ] **Step 1: 失敗するテストを書く**(テストで RSA 鍵を生成し、`httptest.Server` で JWKS を配信する)

  - `TestVerify_OK`: 正しい iss / aud / exp / sub → subject が返る。
  - `TestVerify_Rejects`(table): exp が 31 秒前 / 別 audience / 別 issuer / HS256 署名 / 未知の kid / `sub` が空白 / `exp` なし → いずれも `errors.Is(err, ErrInvalidToken)`。
  - `TestVerify_Leeway`: exp が 20 秒前 → OK。

- [ ] **Step 2: 失敗を確認** — `go test ./internal/infra/auth/` → FAIL。
- [ ] **Step 3: 実装する** — `jwk.NewCache` に `jwk.WithMinRefreshInterval(time.Hour)` を指定して登録する。`jwt.Parse(token, jwt.WithKeySet(set), jwt.WithIssuer, jwt.WithAudience, jwt.WithAcceptableSkew(30*time.Second), jwt.WithValidate(true))`。アルゴリズムは鍵側を RS256 に固定する。`exp` がない場合は明示的に弾く(jwx は `exp` なしを許容するため)。
- [ ] **Step 4: 成功を確認** — PASS。
- [ ] **Step 5: コミット** — `git commit -m "feat(server): JWKS による JWT 検証を追加"`

---

### Task 6: 居住者サービス

**Files:**
- Create: `server/internal/app/resident/service.go`
- Test: `server/internal/app/resident/service_test.go`(Repository はテスト内のインメモリ fake)

**Interfaces:**
- Consumes: Task 4 の `Repository`、`app.TxRunner`
- Produces:
  ```go
  type Service struct{ repo Repository; tx app.TxRunner }
  func NewService(repo Repository, tx app.TxRunner) *Service
  func (s *Service) Resolve(ctx context.Context, sub resident.AuthSubject) (resident.Resident, error) // 不在は ErrNotFound をそのまま返す
  func (s *Service) Register(ctx context.Context, sub resident.AuthSubject, name resident.DisplayName) (resident.Resident, error) // 既登録は ErrConflict
  func (s *Service) Rename(ctx context.Context, id resident.ID, name resident.DisplayName) (resident.Resident, error)
  ```

- [ ] **Step 1: 失敗するテストを書く**

  - `TestRegister_New`: 返り値の subject と name が一致し、fake に 1 件保存されている。
  - `TestRegister_AlreadyRegistered`: 同じ subject で 2 回 → `ErrConflict`、件数は 1 件のまま。
  - `TestRename_NotFound`: 存在しない ID → `ErrNotFound`。
  - `TestRename_OK`: 返り値と保存値が新しい名前になっている。

- [ ] **Step 2〜4: 失敗の確認 → 実装 → 成功の確認** — `go test ./internal/app/...`。`Register` と `Rename` は `tx.InTx` の中で「検索 → 保存」を行う。
- [ ] **Step 5: コミット** — `git commit -m "feat(server): 居住者サービスを追加"`

---

### Task 7: HTTP ハンドラ・認証ミドルウェア・エラー変換

**Files:**
- Create: `server/internal/http/middleware.go`、`server/internal/http/errors.go`、`server/internal/http/handler.go`
- Test: `server/internal/http/handler_test.go`(`httptest` + Gin。verifier と resident の Repository は fake)

**Interfaces:**
- Consumes: Task 3 の `api.StrictServerInterface` / `api.NewStrictHandler` / `api.RegisterHandlers`、Task 5 の `Verify`、Task 6 の `Service`
- Produces:
  ```go
  type TokenVerifier interface { Verify(ctx context.Context, raw string) (resident.AuthSubject, error) }
  type Session struct {
      Subject resident.AuthSubject
      Resident resident.Resident
      Registered bool
  }
  func Authenticate(v TokenVerifier, residents *appresident.Service) gin.HandlerFunc // 401 または Session を ctx に格納
  func SessionFrom(ctx context.Context) Session
  func RequireRegistered(ctx context.Context) (resident.Resident, error) // 未登録なら errNotRegistered
  func WriteError(c *gin.Context, err error)   // 変換表は下記
  type Handler struct{ residents *appresident.Service } // api.StrictServerInterface を実装
  ```
- エラー変換: `ErrValidation`→400 `validation` / `ErrNotFound`→404 `not_found` / `ErrConflict`→409 `conflict` / `ErrForbidden`→403 `forbidden` / `errNotRegistered`→403 `not_registered` / `ErrInvalidToken`→401 `unauthorized` / それ以外→500 `internal`(message は固定で `"internal error"` とし、内部エラーの詳細はログにだけ出す)。strict handler の `RequestErrorHandlerFunc` / `ResponseErrorHandlerFunc` もここへ流す。
- Bearer の抽出: `Authorization` のスキームは大文字小文字を区別せず、値は trim する。ヘッダがなければ 401。

- [ ] **Step 1: 失敗するテストを書く**

  - `TestGetSession_Unregistered` → 200 `{"status":"unregistered"}`。
  - `TestGetSession_Registered` → 200、`status == "registered"` で `resident.displayName` が一致する。
  - `TestNoToken` / `TestInvalidToken` → 401 `{"code":"unauthorized"}`。
  - `TestResolveDBFailure`: fake Repository の `FindBySubject` が `errors.New("db down")` を返す → 500 `internal`(未登録として 200 を返さないこと)。
  - `TestRegister_Created` → 201。続けて同じ subject で再度呼ぶ → 409 `conflict`。
  - `TestRegister_Invalid`: `displayName: "   "` → 400 `validation`。
  - `TestRename_Unregistered` → 403 `not_registered`。
  - `TestRename_OK` → 200 で新しい名前が返る。

- [ ] **Step 2〜4: 失敗の確認 → 実装 → 成功の確認** — `go test ./internal/http/...`
- [ ] **Step 5: コミット** — `git commit -m "feat(server): session/residents の HTTP ハンドラと認証ミドルウェアを追加"`

---

### Task 8: ルータ・SPA 配信・config.json・起動

**Files:**
- Create: `server/internal/http/router.go`、`server/web/embed.go`、`server/web/dist/.gitkeep`
- Create: `server/cmd/mindstock/main.go`
- Test: `server/internal/http/router_test.go`(`fstest.MapFS` で SPA を差し替える)

**Interfaces:**
- Produces:
  ```go
  type RouterDeps struct {
      Handler *Handler
      Auth gin.HandlerFunc
      SPA fs.FS                 // dist のルート
      PublicConfig PublicConfig
  }
  type PublicConfig struct {
      Issuer string `json:"issuer"`
      ClientID string `json:"clientId"`
      RedirectURI string `json:"redirectUri"`
      PostLogoutRedirectURI string `json:"postLogoutRedirectUri"`
      Scope string `json:"scope"`
  }
  func NewRouter(d RouterDeps) *gin.Engine
  // package web
  //go:embed all:dist
  var dist embed.FS
  func FS() fs.FS // fs.Sub(dist, "dist")
  ```
- ルーティング: `GET /healthz` → 200 `ok`(認証なし)/ `GET /config.json` → `PublicConfig`(認証なし)/ `/api/*` → Auth + 生成ハンドラ。未定義の `/api/*` は 404 `{"code":"not_found"}`。それ以外の GET は、静的ファイルがあればそれを返し、なければ `index.html` を返す(`NoRoute` で処理する)。

- [ ] **Step 1: 失敗するテストを書く**

  - `TestHealthz` → 200。
  - `TestConfigJSON` → 200、`scope` が `AuthConfig.Scope()` と一致する。
  - `TestSPAFallback`: `/auth/callback`・`/onboarding` → 200 で `index.html` の中身が返る。`/assets/app.js` → そのファイルが返る。
  - `TestUnknownAPI`: `/api/unknown` → 404 JSON `not_found`(HTML ではない)。

- [ ] **Step 2〜4: 失敗の確認 → 実装 → 成功の確認** — `go test ./internal/http/...`
- [ ] **Step 5: `main.go` を書く** — `config.Load(os.Getenv)` → `db.Open` → `auth.NewVerifier` → Service / Handler を組み立てる → `NewRouter` → `http.Server{Addr: ":" + cfg.Port}`。SIGTERM を受けたら `Shutdown` で 10 秒の猶予を持って止める。ログは `log/slog` の JSON 出力。
- [ ] **Step 6: 起動を確認** — `mise run up` 後に `cd server && go run ./cmd/mindstock` → `curl -s localhost:8090/healthz` が `ok`、`curl -s -o /dev/null -w '%{http_code}' localhost:8090/api/session` が `401`。
- [ ] **Step 7: コミット** — `git commit -m "feat(server): ルータ・SPA 埋め込み配信・config.json・起動処理を追加"`

---

### Task 9: web の土台(Vite・テーマ・API クライアント)

**Files:**
- Create: `web/package.json`、`web/vite.config.ts`、`web/tsconfig.json`、`web/index.html`、`web/eslint.config.js`
- Create: `web/src/main.tsx`、`web/src/theme/theme.ts`、`web/src/theme/index.css`
- Create: `web/src/api/schema.gen.ts`(生成物)、`web/src/api/client.ts`、`web/src/config.ts`
- Test: `web/src/api/client.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // config.ts
  export type PublicConfig = { issuer: string; clientId: string; redirectUri: string; postLogoutRedirectUri: string; scope: string }
  export async function loadConfig(): Promise<PublicConfig>   // fetch('/config.json')
  // client.ts
  export class ApiError extends Error { status: number; code: string }
  export function createApi(getToken: () => Promise<string | null>, onUnauthorized: () => void): Api
  // Api = openapi-fetch の createClient<paths> の戻り値。middleware で Bearer を付け、401 なら onUnauthorized を呼び、非 2xx は ApiError を throw する
  ```
- package.json scripts: `dev`(vite、port 8080)、`build`(`tsc -b && vite build --outDir ../server/web/dist --emptyOutDir`)、`test`(vitest run)、`lint`、`gen:api`(`openapi-typescript ../api/openapi.yaml -o src/api/schema.gen.ts`)。
- vite の proxy: `/api` と `/config.json` を `http://localhost:8090` に向ける。
- テーマ: MUI `createTheme` を `cssVariables: true` で作る。primary は現行の accent 橙 `#E8833A`、日本語フォントは `"Noto Sans JP", system-ui, sans-serif`。Tailwind v4 は `@import "tailwindcss";` とし、MUI の `StyledEngineProvider enableCssLayer` と `@layer theme, base, mui, components, utilities;` で層の順序を決める(MUI 公式の Tailwind v4 ガイドに従う)。

- [ ] **Step 1: 失敗するテストを書く**(`fetch` をモックする)

  - `attaches bearer token`: `getToken` が `"t"` を返す → リクエストの `Authorization` が `"Bearer t"`。
  - `calls onUnauthorized on 401`: 401 を返すと `onUnauthorized` が 1 回呼ばれ、`ApiError(status 401)` が throw される。
  - `maps error body`: 409 `{"code":"conflict","message":"x"}` → `ApiError.code === "conflict"`。

- [ ] **Step 2〜4: 失敗の確認 → 実装 → 成功の確認** — `cd web && npm run gen:api && npm test`
- [ ] **Step 5: ビルドを確認** — `npm run build` が成功し、`server/web/dist/index.html` が生成される。`server/web/dist/` は `.gitignore` に入れ、`.gitkeep` だけをコミットする。
- [ ] **Step 6: コミット** — `git commit -m "feat(web): Vite/React/MUI/Tailwind の土台と API クライアントを追加"`

---

### Task 10: 認証フローとオンボーディング(表示名)

**Files:**
- Create: `web/src/app/auth.ts`、`web/src/app/router.tsx`、`web/src/app/AppProviders.tsx`
- Create: `web/src/features/welcome/WelcomePage.tsx`
- Create: `web/src/features/onboarding/OnboardingNamePage.tsx`
- Create: `web/src/features/home/HomePlaceholder.tsx`
- Create: `web/src/features/session/useSession.ts`
- Test: `web/src/features/session/startRoute.test.ts`、`web/src/features/onboarding/OnboardingNamePage.test.tsx`

**Interfaces:**
- Consumes: Task 9 の `loadConfig` / `createApi` / `ApiError`
- Produces:
  ```ts
  // auth.ts — oidc-client-ts の UserManager を薄く包む
  export function createAuth(cfg: PublicConfig): {
    signIn(): Promise<void>; handleCallback(): Promise<void>; getToken(): Promise<string | null>; signOut(): Promise<void>
  }
  // signOut はローカルのユーザ情報を破棄するだけにする(removeUser)。end_session は呼ばない(設計書 §6.4)。
  // automaticSilentRenew: true(refresh_token で更新する)。userStore は localStorage。
  // useSession.ts
  export type StartRoute = '/welcome' | '/onboarding' | '/'
  export function startRoute(input: { authenticated: boolean; session?: { status: 'registered' | 'unregistered' } }): StartRoute
  export function useSession(): UseQueryResult<SessionStatus>   // queryKey ['session']
  ```
- ルート: `/welcome`(サインインボタン)/ `/auth/callback`(`handleCallback` を呼び、`/` へ置換遷移する)/ `/onboarding`(表示名の入力 → `POST /api/residents` → `['session']` を無効化 → `/`)/ `/`(未登録なら `/onboarding`、未認証なら `/welcome` へリダイレクトし、登録済みなら `HomePlaceholder` を表示する)。401 を受けたら `/welcome` へ遷移する。
- オンボーディングの残りのステップ(世帯の作成・参加)はフェーズ 2 で足す。ここでは表示名のステップだけを作る。
- 入力検証はクライアントでも行う(trim 後に 1〜100 文字。違反時は送信ボタンを無効化する)。サーバの 400 / 409 は MUI `Snackbar` で表示する。

- [ ] **Step 1: 失敗するテストを書く**

  - `startRoute`: 未認証 → `/welcome`。認証済み + unregistered → `/onboarding`。registered → `/`。
  - `OnboardingNamePage`: 空白だけの入力では送信ボタンが disabled。`"たろう"` を入力して送信すると、`POST /api/residents` が `{displayName:"たろう"}` で呼ばれる。409 が返ると Snackbar に文言が出る。

- [ ] **Step 2〜4: 失敗の確認 → 実装 → 成功の確認** — `npm test`
- [ ] **Step 5: 実機で確認** — `mise run up`、`go run ./server/cmd/mindstock`、`npm --prefix web run dev` の状態で `http://localhost:8080` を開く。ウェルカム → Zitadel でログイン → オンボーディング → 表示名を登録 → ホームのプレースホルダ、と進むことを確認する。リロードしてもホームに留まること、ログアウトでウェルカムへ戻ることも確認する。
- [ ] **Step 6: コミット** — `git commit -m "feat(web): OIDC サインインと表示名オンボーディングを追加"`

---

### Task 11: Dockerfile・mise タスク・CI

**Files:**
- Create: `Dockerfile`、`.dockerignore`
- Modify: `mise.toml`(タスク `server` = `cd server && go run ./cmd/mindstock`、`web` = `npm --prefix web run dev`、`gen` = `cd server && go generate ./... && npm --prefix ../web run gen:api`)
- Modify: `.github/workflows/ci.yml`(既存の Gradle ジョブは残し、`server` と `web` と `image` のジョブを追加する)

- Dockerfile の段構成:
  1. `node:26-alpine` で `npm ci && npm run build`(出力先は `/src/server/web/dist`)
  2. `golang:1.27-alpine` で `CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/mindstock ./cmd/mindstock`
  3. `gcr.io/distroless/static-debian12:nonroot`。`EXPOSE 8090`、`ENTRYPOINT ["/mindstock"]`
- CI ジョブ:
  - `server`: setup-go → `go vet ./...` → `golangci-lint` → `go test ./...`(testcontainers は ubuntu-latest の Docker で動く)→ 生成物の差分チェック(`go generate ./... && git diff --exit-code`)
  - `web`: setup-node → `npm ci` → `npm run gen:api && git diff --exit-code` → `npm run lint` → `npm test` → `npm run build`
  - `image`: `docker build .`
  - いずれもアクションは既存のジョブと同じく commit SHA で固定する。

- [ ] **Step 1: イメージをビルドしてサイズを確認** — `docker build -t mindstock:dev .` を実行し、`docker image inspect mindstock:dev --format '{{.Size}}'` が 52428800(50MB)未満であること。
- [ ] **Step 2: コンテナを起動して確認** — `.env.zitadel` と `DATABASE_URL`(host は `host.docker.internal`)を渡して `docker run` する。`curl localhost:8090/healthz` が `ok`、`curl localhost:8090/` が SPA の HTML を返すこと。`docker stats --no-stream` でアイドル時のメモリが 100MiB 未満であること。
- [ ] **Step 3: コミット** — `git commit -m "build: Dockerfile・mise タスク・CI に Go/web を追加"`

---

## 後続フェーズ(別の計画として作成)

設計書 §7 に沿って、フェーズ 1 のマージ後に次の計画を書く。

- フェーズ 2: 世帯(作成・参加・プレビュー・切替・改名・退出・招待・役割・除外)、オンボーディングの残りのステップ、設定画面
- フェーズ 3: カタログと商品(検索・JAN・採用・独自追加・マスタ・アーカイブ・画像。`STORAGE_*` もここで追加)
- フェーズ 4: 在庫・買い物リスト・活動・通知、シェル(下部ナビ / サイドバー)
- フェーズ 5: SSE
- フェーズ 6: Kotlin の削除とドキュメント・ルールの書き換え
