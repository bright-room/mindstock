# mindstock 全体仕様書(overview)

家庭の在庫管理 SaaS。世帯(household)単位で家庭内の消耗品・食料品などの在庫を管理し、補充・消費の記録、買い物リストの自動生成、JAN コードによる商品の照会・登録を提供する。

本書はシステム全体の構成と機能マップを示す。ドメイン別の詳細は各仕様書を参照:

| ドメイン | 仕様書 | 業務整理(koto 向け) |
|---|---|---|
| 居住者 | [resident.md](resident.md) | [../knowledge/resident.md](../knowledge/resident.md) |
| 世帯 | [household.md](household.md) | [../knowledge/household.md](../knowledge/household.md) |
| カタログ | [catalog.md](catalog.md) | [../knowledge/catalog.md](../knowledge/catalog.md) |
| 在庫 | [inventory.md](inventory.md) | [../knowledge/inventory.md](../knowledge/inventory.md) |
| バーコード | [barcode.md](barcode.md) | [../knowledge/barcode.md](../knowledge/barcode.md) |
| セッション・認証 | [session.md](session.md) | [../knowledge/session.md](../knowledge/session.md) |

## 技術スタック

- Go / Gin / GORM(PostgreSQL。起動時に `AutoMigrate` で表を作り、SQL マイグレーションは持たない)
- API 契約は `api/openapi.yaml` が正本。サーバは oapi-codegen(gin server、strict モード)、web は openapi-typescript + openapi-fetch で生成する
- React / Vite / TypeScript / Tailwind CSS v4 / Radix UI / TanStack Query・Router
- oidc-client-ts(Authorization Code + PKCE)/ Zitadel OIDC(認証)
- 通信は REST(JSON)+ SSE。fetch ベースの SSE クライアントを使う
- S3 互換ストレージ(Garage。商品画像の保存、presigned GET URL で表示)

バージョンは `server/go.mod` / `web/package.json` / `mise.toml` を参照。本番は SPA を埋め込んだ Go の単一バイナリ(1 イメージ、`/config.json` で実行時設定を SPA に渡す)。

## 構成

```
api/openapi.yaml        API 契約(正本)
server/
  cmd/mindstock         起動(設定読込・手書きの DI・HTTP サーバ)
  internal/
    domain/             集約・値オブジェクト・ドメインエラー(外部依存なし)
    app/                ユースケース(Service)と Repository / 外部境界の interface
    infra/              db(GORM)/ storage(S3)/ auth(JWKS 検証)
    http/               Gin handler・SSE・エラー変換・SPA 配信
    events/             SSE ブローカー(世帯単位の pub/sub)
    config/             環境変数の読込
  web/                  ビルド済み SPA の embed 先
web/
  src/api/              生成された型と API クライアント
  src/app/              シェル(下部ナビ)・ルーティング・認証
  src/features/         機能ごとの画面と hooks
  src/ui/               自前の UI 部品(Radix UI + Tailwind)
  src/theme/            デザイントークン
```

## アーキテクチャ(層構造と依存方向)

```
http(Gin handler・SSE・エラー変換)
  │
  ▼
app(Service、Repository / 外部境界の interface、イベント発行)
  ▲
  │
infra(db / storage / auth)      events(SSE ブローカー)

domain(集約・値オブジェクト・ドメインエラー)← どの層からも参照可能
```

- 依存は `http → app ← infra`。逆向きの依存は禁止する。
- ビジネスロジック(正味数量・在庫状態・消費予測・役割と権限・招待の有効性)は `domain` に置く(リッチドメイン)。Service は薄い orchestration で、更新系は 1 ユースケース = 1 トランザクション。
- 「不在」は `domain.ErrNotFound` などのドメインエラーで表し、「nil かつエラー無し」を返さない。ドメインエラーは `http` の 1 か所で HTTP ステータスと `{code, message}` に写す。
- 画面に出す派生値(正味数量・在庫状態・消費予測)はサーバで計算して返す。お知らせだけは、返された在庫一覧からクライアントで導出する。

規約の詳細は `.claude/rules/` を参照(`server-architecture.md` / `server-domain.md` / `error-handling.md` / `server-http-api.md` / `web-architecture.md` / `web-ui.md` / `testing.md`)。

## 認証

- SPA が OIDC(Authorization Code + PKCE)でトークンを取り、API には Bearer JWT を付ける。サーバは issuer・audience・有効期限・JWKS 署名を検証し、`sub` から居住者を解決する。
- 居住者として未登録のとき、初回登録と自己照会(`GET /api/session`)以外の API は `403`(`code: not_registered`)を返す。
- 世帯スコープの操作は、そのたびに Service が「その世帯のメンバーか」と「必要な役割を持つか」を確かめる(非メンバーは `404`、権限不足は `403`)。
- ログアウトはローカルのトークン破棄だけで、IdP の `end_session` は呼ばない。

詳細は [session.md](session.md) と [resident.md](resident.md)。

## リアルタイム反映(SSE)

`GET /api/households/{householdId}/events` で、アクティブ世帯 1 本だけ `text/event-stream` に接続する。流すのは「何が変わったか」の通知だけで、データ本体は含めない。

| イベント | 意味 |
|---|---|
| `stock.changed` | 在庫の変動(補充・消費・訂正・手動希望) |
| `product.changed` | 商品の採用・独自追加・設定変更・画像・アーカイブ・復元 |
| `household.changed` | 世帯名・メンバー・招待の変更、居住者の表示名変更(本人が属する全世帯へ) |
| `membership.revoked` | 世帯から除外された、または自分が退出した(本人の購読だけに届き、別タブの購読も閉じる) |

サーバは更新系のユースケースがコミットした後にだけ、プロセス内のブローカーへ発行する(replica 1 前提)。クライアントは受けたイベントに応じて TanStack Query のクエリを無効化する。詳細は [household.md](household.md)(UC10)と [inventory.md](inventory.md)。

## 機能マップ

各機能のユースケースは仕様書を参照。

| ドメイン | 機能 | 画面(`web/src/features/`) |
|---|---|---|
| resident | 初回登録(UC1)・表示名変更(UC2)・居住者の解決(UC3)・自己照会(UC4) | `onboarding` / `settings` / `session` |
| session | サインイン・コールバック・起動分岐・初回登録・トークン更新・ログアウト(UC-1〜6) | `welcome` / `onboarding` / `session` / `settings` |
| household | 作成・参加・一覧と切替・改名・退出・招待・役割変更・除外・リアルタイム受信(UC3〜10) | `household` / `settings` / `onboarding` |
| catalog | 名前検索・JAN 照会(UC-CAT-1・2)。カタログは初期データが無く、JAN 照会でカタログに無ければ Yahoo!ショッピング 商品検索 API を引いて保存する | `catalog` |
| barcode | JAN の検証・JAN による商品の紐づけ(UC-1・2) | `catalog` |
| inventory | 採用・独自追加・設定変更・画像・補充・消費・訂正・在庫一覧・履歴・活動・買い物リスト・手動希望・アーカイブ・消費予測・お知らせ(UC-INV-1〜16) | `stock` / `shopping` / `activity` / `catalog` / `notification` |

画面は、画面幅によらず下部ナビ(在庫・買い物・履歴・設定)で切り替える。世帯の切り替えとお知らせは、在庫ホームのヘッダから開く。

## 開発コマンド

- 依存起動: `mise run up`(停止は `mise run down`)
- サーバ起動: `mise run server`(:8090)
- web dev server: `mise run web`(:8080。`/api` と `/config.json` をサーバへ中継)
- コード生成: `mise run gen`
- テスト: `cd server && go test ./...` / `cd web && npm test`
- 統合テストは testcontainers-go で PostgreSQL を起動する(Docker が必要)
