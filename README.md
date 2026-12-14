# mindstock

Household consumables inventory manager — keep your home's stock out of your head.

## ローカル開発(認証込み)

サーバは OIDC access_token (JWT) を Zitadel で検証する。**Zitadel のセットアップ(Project / API / PKCE アプリ)は `docker compose up` 時に自動で行われる**(画面操作不要)。

`compose.yml` のサービス:

| サービス | 役割 |
|---|---|
| `postgres`(:5432) | アプリ DB(`mindstock`)+ Zitadel DB。`docker/postgres-init.sh` が Zitadel 用 DB を作成 |
| `zitadel`(:8081) | OIDC IdP。Login UI は v1 を使用(v4 既定の v2 は別コンテナ要のため無効化)。初回 init で IAM 管理用サービスアカウントの PAT を `docker/machinekey/pat.txt` に発行 |
| `zitadel-init` | 上記 PAT で Management API を叩き、Project `mindstock` / API `mindstock-backend`(JWT)/ PKCE アプリ `mindstock-frontend`(**Dev Mode + Auth Token Type=JWT** + redirect URI)を**冪等に**作成し、生成された `AUTH_*` を repo ルートの **`.env.zitadel`** に書き出す |
| `garage`(:3900) | S3 互換オブジェクトストレージ(商品画像の保管先) |
| `garage-init` | garage の layout / bucket `mindstock-images` / 固定 dev アクセスキーを冪等にセットアップ(資格情報は `server/internal/config/config.go` の既定値と一致) |

必要なツール: Docker、[mise](https://mise.jdx.dev/)(`mise.toml` で Go と Node のバージョンを固定している)。

### 1. 起動 + 自動セットアップ(推奨: mise)

```sh
mise run up
```

`mise run up` は (1) `docker compose up -d --wait postgres zitadel garage` で依存を起動し、(2) `zitadel-init` / `garage-init` を foreground で完走させる。完走すると repo ルートに `.env.zitadel`(`AUTH_*`)が生成される。進捗は `docker compose logs -f zitadel-init`。

> `mise` を使わない場合は `docker compose up -d --wait postgres zitadel garage` の後に `docker compose run --rm zitadel-init` と `docker compose run --rm garage-init` を順に実行する(単に `docker compose up -d` するだけでは init の完走を待たない)。

生成される `.env.zitadel` の中身:

```sh
AUTH_ISSUER=http://localhost:8081
AUTH_JWKS_URL=http://localhost:8081/oauth/v2/keys
AUTH_PROJECT_ID=<自動採番>
AUTH_AUDIENCE=<自動採番: API mindstock-backend の clientId>
AUTH_CLIENT_ID=<自動採番: PKCE アプリの clientId>
AUTH_REDIRECT_URI=http://localhost:8080/auth/callback
AUTH_POST_LOGOUT_REDIRECT_URI=http://localhost:8080/
```

### 2. 環境変数の読み込み

`mise` 利用なら `mise.toml` の `_.file = ".env.zitadel"` で自動読み込みされる。使わない場合は各ターミナルで:

```sh
set -a; . ./.env.zitadel; set +a
```

サーバは `AUTH_ISSUER` / `AUTH_AUDIENCE` / `AUTH_JWKS_URL` / `AUTH_CLIENT_ID` / `AUTH_REDIRECT_URI` が未設定だと起動時に失敗する。SPA の PKCE ログイン設定(`AUTH_CLIENT_ID` など)はサーバが `/config.json` で配るので、web 側に環境変数は要らない。DB / ストレージは既定値が compose と一致するため通常未設定で可(変えたい場合のみ `DATABASE_URL` / `STORAGE_*`)。

### 3. サーバ + web 起動

```sh
mise run server    # ターミナル A(:8090)
mise run web       # ターミナル B(http://localhost:8080)
```

`mise` を使わない場合:

```sh
(cd server && go run ./cmd/mindstock)   # :8090(PORT の既定)
npm --prefix web run dev                # http://localhost:8080(/api と /config.json を :8090 へプロキシ)
```

ブラウザで http://localhost:8080 を開く → Zitadel ログイン(**`admin@localhost` / `Password1!`**)。

### 環境変数リファレンス

ローカル開発では基本的に `mise run up` が生成・注入するため手動設定は不要。

| 変数 | 用途 | 既定 / 供給元 | 手動設定 |
|---|---|---|---|
| `AUTH_ISSUER` / `AUTH_AUDIENCE` / `AUTH_JWKS_URL` | サーバの JWT 検証(必須) | `.env.zitadel`(`mise run up` が生成) | 不要 |
| `AUTH_CLIENT_ID` / `AUTH_REDIRECT_URI` / `AUTH_POST_LOGOUT_REDIRECT_URI` / `AUTH_PROJECT_ID` | `/config.json` 経由で SPA の PKCE ログインに渡す(`AUTH_CLIENT_ID` と `AUTH_REDIRECT_URI` は必須。`AUTH_PROJECT_ID` は Zitadel の aud スコープの組み立てに使う) | `.env.zitadel` | 不要 |
| `DATABASE_URL` | PostgreSQL の接続文字列 | `postgres://mindstock:mindstock@localhost:5432/mindstock?sslmode=disable`(compose と一致) | 任意上書きのみ |
| `STORAGE_ENDPOINT` / `STORAGE_REGION` / `STORAGE_BUCKET` / `STORAGE_ACCESS_KEY` / `STORAGE_SECRET_KEY` | S3 互換ストレージ(商品画像。garage) | 既定値が garage-init の固定 dev キーと一致 | 本番のみ上書き |
| `YAHOO_CLIENT_ID` | JAN がカタログに無いときに引く Yahoo!ショッピング 商品検索 API の Client ID([アプリ登録](https://e.developer.yahoo.co.jp/register)で発行) | 未設定なら外部照会をせずカタログだけを引く | 使う場合のみ(`YAHOO_CLIENT_ID=… mise run server`) |
| `PORT` | サーバの待受ポート | 既定 `8090`(`mise` も 8090 を注入) | 不要 |
| `ZITADEL_MASTERKEY` | Zitadel の masterkey | 既定 `MasterkeyNeedsToHave32Characters`(`compose.yml`) | 本番のみ上書き |

### 再セットアップ / 注意

- Zitadel の設定を作り直したいときは `docker compose down -v && mise run up`(DB ボリュームが消え、`.env.zitadel` も再生成される。生成された ID が変わるので env を読み直す)。
- **置き換え前の旧実装で作った `mindstock` DB が残っている環境**では、旧版の表と新しい GORM の AutoMigrate が合わず起動に失敗することがある。`docker compose down -v` で DB を作り直すか、`DATABASE_URL` で別の DB を指す。
- `.env.zitadel` と `docker/machinekey/` は生成物(gitignore 済み)。手で編集しない。
- 自動化前に手動でハマりやすかった 2 点(http redirect 用の **Dev Mode**、opaque ではなく **JWT アクセストークン**)は `zitadel-init` が自動設定するので、コンソールでの手作業は不要。

### トラブルシューティング

- **`AUTH_ISSUER is not set` などで起動が失敗する**: `AUTH_*` が未注入。`.env.zitadel` を `mise run up` で生成し、env を読み込む(`mise` 利用なら自動。直叩きなら `set -a; . ./.env.zitadel; set +a`)→ サーバを再起動する。`docker compose down -v && mise run up` で作り直した場合は生成 ID が変わるため env を読み直す。
- **ログイン後にコールバックで失敗する**: `/config.json` の `AUTH_*` がサーバに渡っていない。サーバを `.env.zitadel` 読込済みの状態で起動し直す。

## コード生成

API 契約は `api/openapi.yaml` が正本。変更したら `mise run gen` で Go と TypeScript の生成物を作り直してコミットする。

## テスト・ビルド

```sh
(cd server && go test ./... && golangci-lint run ./...)   # Go のテストは testcontainers で Postgres を起動するため Docker が要る
(cd web && npm test && npm run lint && npm run build)
docker build .                                            # web → server → distroless の 3 段ビルド
```
<!-- relaydesk sandbox check -->
