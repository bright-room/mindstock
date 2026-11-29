# mindstock フルリプレイス設計(Kotlin → Go + React)

日付: 2026-11-29
状態: ドラフト(ユーザ承認待ち)

## 1. 目的と背景

mindstock は今後、自宅サーバーの k8s で運用する。自宅サーバーはリソースが限られている。現行の Kotlin Multiplatform 構成(JVM バックエンド + Kotlin/Wasm フロントエンド)には次の問題があり、言語と技術スタックを丸ごと置き換える。

- コンテナイメージが大きすぎる(JVM)
- ビルドが重く、時間もメモリも多く使う(Gradle / Kotlin/Wasm)
- 常駐メモリが多い(JVM)

あわせて保守しやすい構成にする。データ移行は考えない。新しいスキーマで空の DB から始める。

## 2. ゴール / 非ゴール / アンチゴール

**ゴール**
- 機能は現行とほぼ同等にする(§5)。
- イメージ・メモリ・ビルドを大幅に軽くする。目安は次のとおり。
  - イメージ: 50MB 以下
  - アイドル時の常駐メモリ: 100MB 以下
  - クリーンビルド: 数分以内、ノート PC で普通に回せる規模
- RPC を廃止し、通常の HTTP(JSON)にする。
- SSE で世帯内の変更をリアルタイムに他メンバーへ反映する(現行には無い改善)。

**非ゴール**
- 既存データの移行
- 現行の見た目(Material 3 / clay 忠実化)の踏襲。操作の流れが大きく変わらない範囲で、見た目は変えてよい(UI フェーズの設計は `docs/superpowers/specs/2026-11-29-go-react-ui-design.md` を参照)。
- インフラ(OIDC プロバイダ・S3 互換ストレージ・PostgreSQL・k8s マニフェスト)の構築と管理。これらは別リポジトリ(home-lab)の管理下にあり、mindstock は接続先として設定値を受け取るだけ。
- 新機能の追加(SSE によるリアルタイム反映を除く)

**アンチゴール**(動いても失敗とみなすもの)
- 軽量化のために使い勝手が明らかに悪くなる(操作手順が増える、画面遷移が変わって迷う)。
- フロントとバックの型が手書きで二重管理になり、ずれる。

## 3. 制約

- デプロイ先は自宅 k8s。単一の Deployment、replica 1 を前提にしてよい。
- 外部依存は既存のものをそのまま使う: OIDC プロバイダ(現在は Zitadel)、S3 互換ストレージ、PostgreSQL。
- 技術選定はユーザ決定(§4)に従う。

## 4. 技術選定

### 検討した案

| 案 | 内容 | 判断 |
|---|---|---|
| A. Go + React SPA | Go の単一バイナリに SPA を埋め込み、1 イメージにする | **採用** |
| B. TypeScript 統一(Hono + React) | 1 言語で型を直接共有できる。ただし Node/Bun ランタイムのぶんイメージとメモリが A より重い | 不採用 |
| C. Rust(axum)+ React SPA | 最も軽い。ただしビルドが重く(コンパイル時のメモリ消費も大きい)、保守コストが高い | 不採用 |

画面の作り方も比較した。

| 案 | 判断 |
|---|---|
| ① SPA(React)+ JSON API + SSE | **採用**(ユーザ決定) |
| ② サーバー描画(Go + templ + htmx)+ SSE | 不採用 |

### 決定事項

ユーザが決めたものと、私の判断で決めたもの([判断] と記す)を分けて示す。

| 領域 | 選定 | 決定者 |
|---|---|---|
| バックエンド言語 | Go | ユーザ(A 案) |
| HTTP フレームワーク | Gin | ユーザ |
| ORM | GORM | ユーザ |
| マイグレーション | GORM の AutoMigrate。SQL マイグレーションは持たない。変更履歴は Git で追う | ユーザ |
| フロントエンド | React + Vite + TypeScript の SPA | ユーザ(①) |
| UI 部品 | Radix UI + 自前の部品層(UI フェーズで MUI から変更) | ユーザ提案・合意 |
| CSS | Tailwind CSS v4(UI フェーズで MUI との併用をやめた) | ユーザ |
| 通信 | REST(JSON)+ SSE。RPC は廃止 | ユーザ |
| API 契約 | `api/openapi.yaml` を正本にする。Go 側は oapi-codegen(gin server、strict モード)、TS 側は openapi-typescript + openapi-fetch で生成 | [判断] |
| サーバ状態管理 | TanStack Query | [判断] |
| ルーティング | TanStack Router | [判断] |
| OIDC クライアント | oidc-client-ts(Authorization Code + PKCE) | [判断] |
| JWT 検証 | JWKS を取得・キャッシュして Bearer トークンを検証(例: `github.com/lestrrat-go/jwx`) | [判断] |
| SSE クライアント | fetch ベースの SSE(`@microsoft/fetch-event-source`)。Authorization ヘッダを付けるため、ブラウザ標準の EventSource は使わない | [判断] |
| S3 クライアント | aws-sdk-go-v2(path-style、presigned GET URL) | [判断] |
| テスト | Go は `testing` + testcontainers-go(PostgreSQL)。web は Vitest + Testing Library | [判断] |
| ランタイムイメージ | マルチステージビルド。最終段は `gcr.io/distroless/static`、CGO 無効 | [判断] |

Radix UI と Tailwind の役割分担 [判断](UI フェーズで MUI から変更。詳細は `docs/superpowers/specs/2026-11-29-go-react-ui-design.md`):
- 部品(Dialog / Sheet / Toast / TextField / Button など)の振る舞いは Radix UI、見た目は Tailwind で書いた `web/src/ui/` の自前部品が受け持つ。
- レイアウトと余白は Tailwind で組む。
- 色・角丸・文字は `web/src/theme/index.css` の `@theme` トークンに一元化する。

## 5. 機能スコープ(現行との同等性)

**機能の正本は `docs/specs/*.md`(現行仕様書)とする。** 振る舞い(ユースケース、不変条件、エラー条件、算出規則)はそこに従う。Kotlin 固有の記述(RPC、Exposed、Ktor、例外クラス名)は置き換えの対象で、従う必要はない。

| ドメイン | 仕様書 | 移植するユースケース |
|---|---|---|
| 居住者 | `resident.md` | 初回登録(表示名)、表示名変更、whoami |
| 世帯 | `household.md` | 作成、招待コードで参加(プレビュー付き)、一覧/切替、改名、退出、招待の発行/失効、役割変更、メンバー除外 |
| カタログ | `catalog.md` / `barcode.md` | 名前検索、JAN 照会(自前カタログのみ。外部 API は現行どおり未接続)、採用 |
| 在庫 | `inventory.md` | UC-INV-1〜15 すべて(採用/独自追加、単位・最低在庫の変更、画像のアップロード/削除/表示、補充、消費、訂正、在庫一覧、変動履歴、活動履歴、買い物リスト、手動希望、アーカイブ/復元、消費予測) |
| セッション | `session.md` | サインイン、コールバック、起動時の登録状態判定、再認証、ログアウト |
| 通知 | `docs/superpowers/specs/2026-06-13-stock-alert-notifications-design.md` | ベルからの在庫アラート一覧(在庫切れ・残りわずか・もうすぐ切れそう) |
| UI | 現行 frontend の画面構成 | ウェルカム、オンボーディング、在庫ホーム、商品詳細、補充/消費シート、買い物リスト、活動、商品追加、商品マスタ/アーカイブ、設定(世帯管理・招待・メンバー)、世帯切替、レスポンシブ(狭幅は下部ナビ、840dp 以上は左サイドバー) |

**変えてよいもの**
- 見た目全般(UI フェーズの設計書に従う)
- API の形(RPC のメソッド単位ではなく、リソース単位の REST に再設計する)
- DB スキーマ(一から設計する)

**変えないもの**
- 画面の構成
- 主要な操作の流れ(例: 在庫一覧 → 商品詳細 → 補充シートでステッパー入力 → 確定)
- ドメイン規則(正味数量・在庫状態・消費予測の算出、役割と権限、招待の有効性)

## 6. アーキテクチャ

### 6.1 全体像

```
ブラウザ(React SPA)
  ├─ OIDC(PKCE)でトークン取得 ──▶ OIDC プロバイダ(外部)
  ├─ REST /api/*        (Bearer JWT)
  ├─ SSE  /api/households/{id}/events (Bearer JWT)
  └─ 画像 GET           ──▶ S3 presigned URL(外部)

mindstock(Go 単一バイナリ / 1 コンテナ)
  ├─ /            埋め込み SPA(index.html にフォールバック)
  ├─ /config.json 実行時設定(OIDC issuer / client_id など)
  ├─ /api/*       Gin handler(oapi-codegen 生成インターフェースを実装)
  ├─ /healthz     liveness / readiness
  └─ GORM ──▶ PostgreSQL(外部)
```

1 つのイメージを環境を問わず使い回せるよう、SPA には設定値をビルド時に埋め込まず、起動時に `/config.json` から取得する [判断]。

### 6.2 リポジトリ構成 [判断]

同じリポジトリでブランチを切って置き換える。Kotlin 一式(Gradle、`domain/` `rpc/` `shared/` `backend/` `frontend/` `build-logic/` `kotlin-js-store/`)は、新実装が同等になった時点でまとめて削除する。

```
api/openapi.yaml          API 契約(正本)
server/
  cmd/mindstock/main.go   起動(設定読込、DI、HTTP サーバ)
  internal/
    domain/               集約・値オブジェクト・ドメインエラー(外部依存なし)
    app/                  ユースケース(サービス)と Repository インターフェース
    infra/
      db/                 GORM モデルと Repository 実装、AutoMigrate
      storage/            S3 実装
      auth/               JWKS 検証
    http/                 Gin ルータ、生成コード、handler、SSE、エラー変換、SPA 配信
    events/               SSE ブローカー(世帯単位の pub/sub)
  web/                    ビルド済み SPA の embed 先(go:embed)
web/                      React + Vite + TS ソース
  src/api/                openapi-typescript の生成物 + openapi-fetch クライアント
  src/features/<ctx>/     画面・hooks(inventory, shopping, activity, catalog, household, settings, onboarding, notification)
  src/app/                shell(下部ナビ / サイドバー)、ルーティング、認証
  src/theme/              Tailwind のデザイントークン(index.css)
Dockerfile                web build → go build → distroless
compose.yml               ローカル開発用(既存のものを流用)
```

### 6.3 層と依存方向(現行の原則を Go に移植する)

- 依存の向きは `http → app ← infra`。`domain` はどの層からも参照してよく、逆向きの依存は禁止する。
- **リッチドメイン**: ビジネスロジック(正味数量、在庫状態、消費予測、役割と権限の判定、招待の有効性)は `domain` に置く。`app` のサービスは薄い orchestration に留める。GORM のモデルは `infra/db` に閉じ込め、`domain` の型とは分ける。
- **値オブジェクト**: ID・数量・名前・JAN などは型付きの値(`type ProductID uuid.UUID` や、生成時に検証する struct)にし、公開 API で生の `string` / `int` を引き回さない。
- **nullable 禁止の移植**: 単一値を返す検索は `(T, error)` にし、「見つからない」はドメインエラー(`domain.ErrNotFound` 系)で表す。公開 API で「nil の `*T`、エラーも nil」という返し方はしない。
- **エラー変換**: ドメインエラーを HTTP ステータスに写す変換を `http` に 1 か所だけ置く(NotFound→404、Forbidden→403、Validation→400、Conflict→409、未登録→403 + `code: "not_registered"`)。エラーのレスポンスは `{ code, message }` で統一する。
- **トランザクション**: 1 リクエスト = 1 ユースケース = 1 トランザクションを基本にし、`app` のサービスがトランザクションを張る(`db.Transaction` を包むヘルパー経由)[判断]。

### 6.4 認証・登録ガード

- Gin ミドルウェアで Bearer JWT を検証する(issuer、audience、有効期限、JWKS 署名)。
- `sub` から居住者を解決する。未登録の場合、`POST /api/residents`(初回登録)と `GET /api/session`(whoami)以外は `403 not_registered` を返す。
- 世帯スコープの操作では、そのたびに `app` 層で「その世帯のメンバーか」と「必要な役割を持っているか」を判定する。現行の認可規則は `household.md` と `inventory.md` の「認可」節に従う。
- SPA の起動フローは次のとおり。
  1. 未認証ならウェルカム画面を出す。
  2. サインインし、OIDC コールバックを処理する。
  3. `GET /api/session` を呼ぶ。未登録ならオンボーディング(表示名の登録、世帯の作成/参加)へ進み、登録済みなら在庫ホームへ進む。
- アクティブな世帯の ID は `localStorage` に保存する(現行と同じ)。
- ログアウトは現行どおりローカルのトークン破棄だけにする。IdP の end_session は呼ばない [判断]。再サインイン時に IdP のログイン画面が出ないことが問題になった場合に限り、後から追加する。

### 6.5 API 設計の方針

- リソース単位の REST にする。例:
  - `GET /api/households`
  - `POST /api/households`
  - `GET /api/households/{hid}/stocks`
  - `POST /api/products/{pid}/replenishments`
  - `POST /api/products/{pid}/consumptions`
  - `POST /api/movements/{mid}/corrections`
  - `PUT /api/products/{pid}/wanted`
  - `GET /api/households/{hid}/shopping-list`
  - `GET /api/households/{hid}/activity`
  - `POST /api/invitations/{code}/join`
- 具体的なパス、リクエスト/レスポンスのスキーマ、ページングの有無は builder が `docs/specs/*.md` のユースケースから設計する。
- **派生値はサーバで計算して返す** [判断]: 現行は正味数量・在庫状態・消費予測をクライアント側(`:domain` 共有)で計算していた。新構成ではこれらを Go の `domain` で計算して、レスポンスに含める。ロジックを一か所に保ち、TS 側にドメインロジックを複製しないため。在庫アラート(通知)も、サーバが返す状態・予測を使ってクライアントで絞り込むだけにする。
- 画像のアップロードは `multipart/form-data` で受け、サーバ経由で S3 に保存する。表示用には presigned GET URL を API が返す。

### 6.6 SSE(リアルタイム反映)

- エンドポイントは `GET /api/households/{hid}/events`。メンバーシップを検証したうえで `text/event-stream` を返す。
- 流すイベントは「何が変わったか」の通知だけで、データ本体は含めない。

| event | data | クライアントが無効化するクエリ |
|---|---|---|
| `stock.changed` | `{ productId }` | 在庫一覧、該当商品の詳細と履歴、買い物リスト、活動 |
| `product.changed` | `{ productId }` | 在庫一覧、商品マスタ/アーカイブ、該当商品の詳細 |
| `household.changed` | `{}` | 世帯一覧、メンバー、招待 |
| `membership.revoked` | `{}` | (自分が除外された)アクティブ世帯を外して、世帯選択へ戻す |

- サーバは、更新系のユースケースが成功してコミットした後に、インプロセスのブローカー(世帯 ID ごとのチャネル)へ publish する。replica 1 前提のため、PostgreSQL の LISTEN/NOTIFY などの分散化はしない [判断]。複数 replica にする場合の拡張点としてだけ記しておく。
- 接続維持のため 25 秒ごとにコメント行(`: ping`)を送る。クライアントは切断されたら自動で再接続し、再接続時には該当世帯のクエリをすべて無効化して取りこぼしを防ぐ。
- 自分が行った操作は、mutation 成功時に TanStack Query 側でも無効化する。SSE が遅れても自分の画面はすぐ更新される。

### 6.7 DB

- GORM モデルを `infra/db` に定義し、起動時に `AutoMigrate` を実行する。
- テーブル構成は builder が `docs/specs/*.md` のデータモデル節を参考に一から設計する。在庫は変動履歴(補充・消費・訂正)を追記していく方式とし、数量は履歴から導出する。これは現行のドメイン規則に合わせるため。
- カタログ(JAN と商品名の辞書)の初期データの扱いは現行に合わせる。

### 6.8 設定(環境変数)

| 変数 | 用途 |
|---|---|
| `DATABASE_URL` | PostgreSQL の接続文字列 |
| `AUTH_ISSUER` / `AUTH_AUDIENCE` / `AUTH_JWKS_URL` | JWT 検証 |
| `AUTH_CLIENT_ID` / `AUTH_REDIRECT_URI` / `AUTH_POST_LOGOUT_REDIRECT_URI` / `AUTH_PROJECT_ID` | `/config.json` 経由で SPA に渡す(`AUTH_PROJECT_ID` は Zitadel の aud スコープの組み立てに使う) |
| `STORAGE_ENDPOINT` / `STORAGE_REGION` / `STORAGE_BUCKET` / `STORAGE_ACCESS_KEY` / `STORAGE_SECRET_KEY` | S3 互換ストレージ |
| `PORT` | 待受ポート(既定 8090) |

環境変数名は、`mise run up` が生成する `.env.zitadel` をそのまま使えるよう現行の `AUTH_*` を引き継ぐ(フェーズ 1 で `OIDC_*` から変更)。

**IdP 側の前提**: SPA クライアントには Authorization Code(PKCE)に加えて refresh token の grant が必要で、scope に `offline_access` を含める。トークンは oidc-client-ts が `localStorage` に保存する(現行は sessionStorage でタブを閉じると消えていた。リロードや翌日の再訪でサインインを保つための変更)。

### 6.9 ビルドと開発

- Dockerfile は 3 段にする: `node` で `web` をビルド → `golang` で `server` をビルド(`go:embed` で SPA を取り込む)→ `distroless/static`。
- ローカル開発: `vite dev`(:8080。`/api` と `/config.json` を Go の :8090 にプロキシ)と `go run ./server/cmd/mindstock` を並行して動かす。外部依存は既存の `compose.yml` で起動する。
- コード生成: `go generate`(oapi-codegen)と `npm run gen:api`(openapi-typescript)。生成物はコミットする [判断]。
- CI(`.github/workflows/ci.yml`)を Gradle から次の構成に置き換える。
  - `go vet` / `go test` / `golangci-lint`
  - web の `tsc` / `eslint` / `vitest` / `build`
  - Docker build
  - `security.yml`(osv-scanner など)は Go / npm 向けに調整する。

## 7. 進め方の大枠 [判断]

フェーズごとに PR を分け、main 上で Kotlin と Go/React を一時的に共存させる。ディレクトリが重ならないので共存できる。

1. 土台: Go サーバの骨格、OpenAPI と生成の配線、認証ミドルウェア、SPA の embed 配信、Dockerfile、CI
2. 居住者・セッション・世帯(オンボーディング、設定、招待)
3. カタログと商品(追加、マスタ、アーカイブ、画像)
4. 在庫(一覧、詳細、補充/消費/訂正、履歴)、買い物リスト、活動、通知
5. SSE
6. Kotlin 一式の削除、CLAUDE.md・`.claude/rules/*`・`docs/specs` の更新(Kotlin 固有の規約を Go/React 版に書き換える)

フェーズの切り方と順序の細部は builder に任せる。

## 8. builder に任せること

- OpenAPI の具体的なパスとスキーマの設計、GORM のテーブル設計
- Go パッケージの細かい分割、DI の方法(手書きのコンストラクタ注入を想定)
- React のコンポーネント分割、デザイントークンの具体値(UI フェーズで決定済み)
- テストの粒度(ドメインは単体テスト、Repository と handler は testcontainers で結合テスト)
- lint・フォーマッタの設定
