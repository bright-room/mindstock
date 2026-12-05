# session(セッション・認証)機能仕様書

## 機能概要

mindstock の認証は外部 IdP(Zitadel)に完全に委譲されている。サーバはパスワードや資格情報を一切保持せず、IdP が発行したアクセストークン(JWT)を検証することだけを行う。フロントエンド(React の SPA)は OIDC の Authorization Code Flow + PKCE でトークンを取得し、すべての API 呼び出しに `Authorization: Bearer` で付ける。

本コンテキストが担うのは次の 4 点である。

1. **トークン検証**: リクエストごとに JWT の署名・発行者・受信者・有効期限を検証する(`auth.Verifier`)
2. **セッション組み立て**: 検証済みトークンの `sub` から認証主体を作り、対応する居住者を引き当てて「登録済み」「未登録」のどちらかのセッションをそのリクエストに紐づける(`httpapi.Authenticate` / `httpapi.Session`)
3. **認可ガード**: 居住者の登録が必要な操作で、未登録のセッションを `403 not_registered` で拒否し、ドメインエラーを HTTP ステータスと `code` に変換する(`httpapi.RequireRegistered` / `httpapi.WriteError`)
4. **登録状態の通知**: クライアント起動時に登録済み / 未登録を返し、ホームとオンボーディングの分岐材料を提供する(`GET /api/session`)

認証は REST のリクエスト単位で行う。サーバ側にセッションの保存はなく、各リクエストが Bearer トークンだけで自己完結する。リアルタイム反映の SSE(`GET /api/households/{householdId}/events`)も同じ検証を通るが、検証は接続時の 1 回だけである。

認証が不要なのは `GET /healthz`、`GET /config.json`、SPA の静的ファイルだけである。`/api` 配下で定義された経路はすべて `Authenticate` を通り、未定義の `/api/...` は認証を経ずに `404 not_found` になる。

gin は `405` を返さない。定義済みのパスへ別のメソッドで来た場合も `404 not_found` になる。`/api` 以外でも GET/HEAD 以外のリクエストは SPA に回らず JSON の `404 not_found` を返す。

## ユースケース

### UC-1: 初回サインイン(未認証 → 認可画面)

**アクター**: 利用者(有効なトークンを持たない)

**基本フロー**
1. 利用者がアプリを開く。SPA が起動し、サーバから `GET /config.json` で OIDC の設定(`issuer` / `clientId` / `redirectUri` / `postLogoutRedirectUri` / `scope`)を取得する。
2. 保管されたユーザ情報が無い(または期限切れでリフレッシュトークンも無い)ため、セッション問い合わせは「未認証」を返す。
3. ウェルカム画面(`/welcome`)が表示される。
4. 利用者が「サインイン」を押す。
5. `signIn()` が `signinRedirect()` を呼び、PKCE の検証子と state を生成・保管したうえで、IdP の認可エンドポイントへブラウザを遷移させる(`response_type=code`、S256)。

**代替・例外フロー**
- `GET /config.json` の取得に失敗した場合: 起動処理が例外で止まり、画面は描画されない(`loadConfig` は `ok` でない応答を例外にする)。

### UC-2: 認可コールバック(コード交換)

**アクター**: フロントエンド(利用者の IdP ログイン完了を契機に自動実行)

**基本フロー**
1. IdP が `/auth/callback?code=...&state=...` へリダイレクトする。
2. コールバック画面が `auth.handleCallback()`(`signinCallback()`)を 1 回だけ呼ぶ。React の StrictMode による二重実行でも認可コードを二度消費しない。
3. ライブラリが state の一致を確認し、保管した PKCE 検証子とともにトークンエンドポイントへコードを送って、アクセストークン・リフレッシュトークン・ID トークンを受け取る。
4. ユーザ情報(トークン一式)を `localStorage` に保存する。
5. React Query のキャッシュをすべて破棄し、`/` へ置き換え遷移する。ここから UC-3 に進む。

**代替・例外フロー**
- コールバックの処理が失敗した場合(IdP がエラーを返した、state 不一致、コード欠落、トークン交換の失敗など): コンソールにエラーを出し、「サインインを完了できませんでした」と「ウェルカム画面に戻る」リンクを出す。
- コールバック画面はセッション問い合わせをしない(トークンの更新が認可コードの処理と競合するのを避けるため)。

### UC-3: 起動時の登録状態の判定(起動分岐)

**アクター**: フロントエンドの起動処理 + サーバの認証ミドルウェア

**基本フロー**
1. `useSession` が `auth.getToken()` でトークンを取り出す(UC-5 の更新を含む)。`null` なら「未認証」とし、`/welcome` へ遷移する。
2. トークンがあれば `GET /api/session` を呼ぶ(`Authorization: Bearer <jwt>`)。
3. サーバの `Authenticate` がトークンを検証し、居住者を引き当て、`{"status": "registered", "resident": {...}}` または `{"status": "unregistered"}` を返す(詳細は「認証フロー」節)。
4. **登録済みの場合**: 世帯一覧(`GET /api/households`)を読み込む。1 件以上あれば在庫ホーム(`/`)へ。保管されたアクティブ世帯 ID(`localStorage` の `mindstock.active_household.v1`)が一覧にあればその世帯、無ければ先頭の世帯がアクティブになる。0 件なら世帯なし(`/need-household`)へ。
5. **未登録の場合**: オンボーディング(`/onboarding`)へ(UC-4 へ)。
6. 登録済みでアクティブ世帯があるときは、世帯のイベントストリーム(SSE)に接続する(`/welcome` と `/auth/callback` では接続しない)。

**代替・例外フロー**
- `GET /api/session` が `401` を返した場合: `createApi` の `onUnauthorized` が `session` のクエリを破棄して `/welcome` へ遷移させる。その間は「読み込み中」を出す。
- 通信失敗・`5xx` の場合: 「サーバーに接続できませんでした」と再試行ボタンを出す(未認証とは区別する)。直前に取得済みのデータがあれば、再取得が失敗してもそれに従い、画面を落とさない。
- `GET /api/households` が失敗した場合も、同じ規則で読み込み中または起動失敗の画面になる。

### UC-4: 居住者としての初回登録

**アクター**: 利用者(認証済み・未登録)

**基本フロー**
1. オンボーディング画面で表示名(と任意で世帯名)を入力する。
2. `POST /api/residents` を呼ぶ。このエンドポイントは未登録セッションでも通る。
3. サーバは未登録であることを確かめ、トークンの `sub` と表示名で居住者を登録する。
4. 作成された居住者(`201`)が返る。
5. 世帯名が入力されていれば `POST /api/households` で世帯を作り、アクティブにして `/` へ進む。空なら `/need-household` へ進む。
6. 遷移の前に `session` と `households` のクエリを取り直す。次のリクエストからセッションは登録済みとして解決される(接続の張り直しは不要)。

**代替・例外フロー**
- すでに登録済みのセッションから呼んだ場合: `409`(`code: conflict`)。画面は「すでに登録されています」を通知し、`session` を取り直してホームへ振り分け直す。
- 表示名が空・空白のみ、または 100 文字超の場合: フロントエンドは送信せず、サーバに届いた場合は `400`(`code: validation`)。前後の空白は除去されてから検証される。
- 世帯の作成に失敗した場合: 居住者の登録は済んでいるので、「世帯を作成できませんでした」と通知して `/need-household` へ進む。

> 居住者そのものの詳細仕様は resident コンテキストの担当。ここでは認証・セッションとの接点のみ記載する。

### UC-5: トークンの更新・失効と再サインイン

**アクター**: フロントエンドの認証処理 / 利用者

**基本フロー(更新)**
1. API 呼び出しや SSE 接続の直前に `getToken()` が呼ばれる。更新はここでだけ行う(OIDC クライアントの自動サイレント更新は無効にしている。自動更新と同時に走ると、リフレッシュトークンを二重に使うため)。
2. 保管されたユーザの期限まで 60 秒より長ければ、そのアクセストークンを返す。
3. 期限切れか期限の 60 秒前に入っていて、リフレッシュトークンがあれば、`signinSilent()` を 1 回だけ試す。同時に呼ばれた場合は進行中の更新を共有し、二重に更新しない。
4. 更新に成功すれば新しいアクセストークンを返す。リフレッシュトークンの有効な間は、翌日に再訪してもサインインを求めない。

**基本フロー(失効)**
1. サーバが `401`(`code: unauthorized`)を返す。
2. `createApi` の `onUnauthorized` が保管済みのユーザ情報を消し(`removeUser()`)、`session` のクエリを破棄して、`/welcome` へ置き換え遷移する。利用者は再度サインインする(UC-1 に合流)。

**代替・例外フロー**
- 期限切れでリフレッシュトークンが無い場合: `getToken()` は `null` を返し、未認証として `/welcome` へ遷移する。
- 更新が恒久的に失敗した場合(IdP の拒否 = `server_error` / `temporarily_unavailable` 以外のエラー応答、結果が得られない、応答の検証失敗など下の一時的な失敗に当たらないもの): 保管済みのユーザ情報を消して `null` を返し、未認証として `/welcome` へ遷移する。何度試しても同じ失敗になるため、ユーザ情報を残して再試行に閉じ込めない。ただし別のタブが先に更新して新しいユーザ情報を保存していれば、それを使う。
- 更新が一時的に失敗した場合(通信障害 = fetch の `TypeError`、タイムアウト、IdP の一時障害 `server_error` / `temporarily_unavailable`、OAuth のエラー本文が無い `429` / `5xx`、JSON でない応答 = ゲートウェイのエラーページ): ユーザ情報は残す。今のトークンがまだ失効していなければ(期限の 60 秒前に入っただけなら)、それを返して呼び出しを通す。失効は更新の失敗が分かった時点で読み直して確かめる。失効していれば `getToken()` は例外を投げ、その API 呼び出しはリクエストを送らずに失敗し、通常の取得エラーとして扱われる(TanStack Query の再試行と画面のエラー表示)。SSE は再接続を続ける。通信が戻れば、再サインインなしで使い続けられる。
- 未登録セッションから登録必須の操作を呼んだ場合は `403`(`code: not_registered`)で、再サインインにはならない(トークンは有効だから)。
- IdP 側でトークンが失効させられた(revocation)場合は検知しない。トークンの有効期限が切れるまで、サーバはそのトークンを受理し続ける。
- SSE の接続時に `401` を受けたときも同じく `onUnauthorized` で `/welcome` へ遷移する。接続の確立後にトークンの期限が切れても、既存の接続は切られない(検証は接続時の 1 回)。再接続のたびに `getToken()` で最新のトークンを付け直す。

### UC-6: ログアウト

**アクター**: 利用者

**基本フロー**
1. 設定画面で「ログアウト」を押す。
2. `auth.signOut()` が OIDC クライアントの `removeUser()` を呼び、ローカルのユーザ情報(トークン一式)を破棄する。
3. 別の利用者が同じタブでサインインしても前の利用者のデータが見えないよう、React Query のキャッシュをすべて破棄する。
4. `/welcome` へ置き換え遷移する。

**代替・例外フロー**
- `removeUser()` が失敗した場合(`localStorage` が使えないなど): 「ログアウトできませんでした」と通知し、画面は移らない。
- IdP のセッション終了エンドポイント(RP-initiated logout / `end_session`)は呼ばない(設計判断)。IdP 側のログインセッションは残るため、再度サインインすると IdP のログイン画面を飛ばして即座に再認証される場合がある。再サインイン時にこれが問題になった場合に限り、後から追加する。
- `/config.json` には `postLogoutRedirectUri` を載せているが、現状フロントエンドはこの値を使ったログアウトのリダイレクトを行わない。

## API

実装: `server/internal/http`(`handler.go` / `middleware.go` / `errors.go` / `router.go`)。定義: `api/openapi.yaml`。

### 認証付きの API

| メソッド・パス | operationId | リクエスト | レスポンス | エラー |
|---|---|---|---|---|
| `GET /api/session` | `getSession` | なし | `200` `SessionStatus {status: "registered" \| "unregistered", resident?: {id, displayName}}` | `401 unauthorized` / `500 internal` |
| `POST /api/residents` | `registerResident` | `DisplayNameRequest {displayName}` | `201` `Resident {id, displayName}` | `400 validation` / `401 unauthorized` / `409 conflict` / `500 internal` |
| `PATCH /api/residents/me` | `renameMe` | `DisplayNameRequest {displayName}` | `200` `Resident` | `400 validation` / `401 unauthorized` / `403 not_registered` / `404 not_found` / `500 internal` |

- `GET /api/session` は認証済みであれば未登録でも呼べる。追加の DB 参照はせず、`Authenticate` が解決したセッションをそのまま返す
- 居住者そのものの詳細仕様は resident コンテキストの担当。ここでは認証・セッションとの接点のみ記載する
- 上記以外の `/api` の経路はすべて登録済みのセッションを要求する(次表)

### 登録ガードの一覧(session の観点)

| 操作 | 未登録セッションでの挙動 |
|---|---|
| `GET /api/session`、`POST /api/residents` | 通過して処理本体を実行する |
| 上記以外のすべての `/api` の経路(SSE の `GET /api/households/{householdId}/events` を含む。この経路は 1 イベントごとに flush するため `api/openapi.yaml` には載せず、ルータに直接登録している) | `RequireRegistered` が `errNotRegistered` を返し、`403`(`code: not_registered`)で短絡する。処理本体は実行しない |

「登録済み必須」は各ハンドラの先頭で `RequireRegistered` を呼ぶことで宣言する。許可したいエンドポイントだけがこの呼び出しを省く。

### 認証不要の経路

| メソッド・パス | 内容 |
|---|---|
| `GET /healthz` | `ok` を返す。アクセスログには出さない |
| `GET /config.json` | SPA が起動時に取得する公開設定 `{issuer, clientId, redirectUri, postLogoutRedirectUri, scope}`。`Cache-Control: no-cache` |
| 静的ファイル・SPA | `/assets/*` 以外で該当ファイルが無ければ `index.html` を返す。`/assets/*` の欠落は `404`。`/api` 配下の未定義の経路と GET/HEAD 以外のリクエストは `404 not_found`(JSON。`405` は返さない) |

## 認証フロー

### 全体シーケンス(初回サインイン〜アプリ利用)

```
利用者    フロントエンド(ブラウザ)         Zitadel                サーバ
  |            |                              |                         |
  |-- 起動 --->|-- GET /config.json ------------------------------------>|
  |            |<-- issuer / clientId / redirectUri / scope --------------|
  |            |-- 保管ユーザの確認(なし)     |                         |
  |<-- ウェルカム画面 --                       |                         |
  |-- サインイン ->|                           |                         |
  |            |-- PKCE 検証子 / state を生成・保管                       |
  |            |------ GET /oauth/v2/authorize (code_challenge=S256) --->|
  |<-------------------- ログイン画面 ---------|                         |
  |-- 資格情報 -------------------------------->|                        |
  |            |<--- 302 /auth/callback?code=&state= --                  |
  |            |-- state 一致確認                                        |
  |            |------ POST /oauth/v2/token (code + code_verifier) ----->|
  |            |<----- access_token / refresh_token / id_token ----------|
  |            |-- ユーザ情報を localStorage に保存, "/" へ replace      |
  |            |                                                        |
  |            |-- GET /api/session (Authorization: Bearer <jwt>) ------>|
  |            |                              |<-- GET JWKS(キャッシュ) -|
  |            |                              |--- 公開鍵 -------------->|
  |            |                                     [JWT 検証]         |
  |            |                                     [Resolve(sub)]     |
  |            |<-- registered(resident) / unregistered ----------------|
  |<-- ホーム or オンボーディング --             |                        |
```

### トークンの発行(フロントエンド側)

OIDC クライアントライブラリが次を行う。

- **認可リクエスト**: `<issuer>` の認可エンドポイント
  - `response_type=code`
  - `client_id` = `AUTH_CLIENT_ID`(Zitadel の PKCE アプリ)
  - `redirect_uri` = `AUTH_REDIRECT_URI`(既定の開発値 `http://localhost:8080/auth/callback`)
  - `scope` = `openid profile offline_access`。`AUTH_PROJECT_ID` が設定されていれば末尾に `urn:zitadel:iam:org:project:id:<AUTH_PROJECT_ID>:aud` が付く
    - この Zitadel 固有のスコープにより、発行されるアクセストークンの `aud` にプロジェクトの API アプリが載る
  - `state`、`code_challenge`(PKCE 検証子の SHA-256)、`code_challenge_method=S256`
- **トークンリクエスト**: `<issuer>` のトークンエンドポイント
  - 認可コード交換: `grant_type=authorization_code`
  - 更新: `grant_type=refresh_token`(UC-5)
- **サイレント更新**: `automaticSilentRenew` は無効。更新は `getToken()` が必要なときにだけ行う(UC-5)
- **保管**: ユーザ情報(トークン一式)は `localStorage` に保存する(タブを閉じてもサインインを保ち、リロードや翌日の再訪で再サインインを求めないため。タブ寿命の `sessionStorage` は使わない)

### トークンの検証(サーバ側)

`httpapi.Authenticate` は認証付きの経路の前段に置かれたミドルウェアで、すべての認証付きリクエストに対して次を順に行う。

1. **トークン抽出**(`bearerToken`)
   - `Authorization: Bearer <token>` から取り出す(スキーム比較は大文字小文字を区別しない、値は前後の空白を除く)
   - ヘッダが無い・スキームが Bearer でない・値が空なら **401**
2. **JWT 検証**(`auth.Verifier.Verify`、`lestrrat-go/jwx`)
   - JWS の署名がちょうど 1 つ、ヘッダの `alg` が `RS256`、`kid` が存在することを自前で確認する(`alg: none` などを弾く)
   - 公開鍵は JWKS(`AUTH_JWKS_URL`)から `kid` で引く。JWKS はキャッシュし、最小の更新間隔は 1 時間
   - 未知の `kid` のときは、鍵のローテーション直後の可能性があるため、JWKS を 1 回だけ強制的に再取得して引き直す。強制再取得は最短 6 秒間隔(約 10 回/分)に制限する
   - `iss`(`AUTH_ISSUER`)と `aud`(`AUTH_AUDIENCE`)の一致、`exp` の存在と有効期限を検証する。許容する時刻ずれは 30 秒
   - 検証失敗は **401**(`auth.ErrInvalidToken`。`domain.ErrUnauthenticated` をラップしている)
3. **クレーム確認**
   - `sub` が無い、または空白のみ → **401**
4. **セッション組み立て**
   - `resident.NewAuthSubject(sub)` で認証主体を作る
   - `resident.Service.Resolve(subject)` を呼ぶ
     - 見つかれば `Session{Subject, Resident, Registered: true}`
     - `domain.ErrNotFound` なら `Session{Subject, Registered: false}`
     - **それ以外のエラーは吸収しない**。`500` を返す(未登録に降格させない)
   - request context に格納し、ハンドラは `httpapi.SessionFrom` / `RequireRegistered` で取り出す

**JWKS の初期取得**: サーバの起動時に `NewVerifier` が JWKS を登録して初回取得まで行い、取得に失敗したら起動を止める。

**認証設定の読み込み**(`config.Load`): 環境変数 `AUTH_ISSUER` / `AUTH_AUDIENCE` / `AUTH_JWKS_URL` / `AUTH_CLIENT_ID` / `AUTH_REDIRECT_URI` は必須で、**既定値は与えない**。未設定または空文字なら「`<名前> is not set (did you run 'mise run up' to generate .env.zitadel?)`」というメッセージで起動時に停止する。`AUTH_PROJECT_ID` と `AUTH_POST_LOGOUT_REDIRECT_URI` は任意で、`/config.json` を通じて SPA に渡す。

### セッションの検証(リクエスト単位)

セッションはリクエストごとに組み立て直す。リクエストのたびに JWT を検証するため、有効期限もそのつど `Verifier` が確認する。接続中のメッセージごとに期限を見直す仕組みは持たない。

ただし SSE は 1 回の接続が長く続くため、検証は接続時の 1 回だけで、接続中にトークンの期限が切れても切断しない。

### セッションの失効・破棄

| 契機 | サーバ側の動き | クライアント側の動き |
|---|---|---|
| トークンの有効期限切れ | 次のリクエストで `401` を返す | `getToken()` が更新を試み、失敗なら `onUnauthorized` で `/welcome` へ |
| 居住者の登録・改名 | (サーバに保持する状態はない) | 登録後は `session` を取り直す。改名は SSE の `household.changed` で別タブも更新される |
| ログアウト操作 | (サーバへの通知なし) | `removeUser()` でユーザ情報を破棄し、キャッシュを破棄して `/welcome` へ |
| タブを閉じる | — | ユーザ情報は `localStorage` に残るため、再訪時もサインインが保たれる |

### 永続化される認証情報

- **サーバ**: `residents` テーブルの `auth_subject` 列に `sub` を保存する(UNIQUE)。トークンそのものは保存しない。詳細は resident コンテキストの「DB テーブル」節。
- **フロントエンド**
  - `localStorage` — OIDC クライアントが管理するユーザ情報(アクセストークン / リフレッシュトークン / ID トークン / 失効時刻)
  - `localStorage` — アクティブ世帯 ID(`mindstock.active_household.v1`)。認証情報とは別の用途

## エラー・例外

### サーバ: `401` で拒否される条件

`server/internal/infra/auth/verifier_test.go` と `server/internal/http/handler_test.go` で検証されている条件を含む。

| 条件 | 応答 |
|---|---|
| `Authorization` ヘッダが無い | 401 |
| Bearer 以外のスキーム、値が空 | 401 |
| 署名が不正(別鍵で署名) | 401 |
| `alg` が RS256 でない(`none` を含む) / `kid` が無い / 署名が複数 | 401 |
| JWKS に無い `kid` | 401(再取得して引き直したうえで) |
| 発行者(`iss`)が不一致 | 401 |
| 受信者(`aud`)が不一致 | 401 |
| 有効期限切れ(許容 30 秒超過) | 401 |
| `exp` が欠落 | 401 |
| `sub` が欠落・空白のみ | 401 |
| 居住者の検索がインフラ障害で失敗 | 500。**未登録セッションを作らず、成功応答も返さない** |

応答の本文は `{"code": "unauthorized", "message": "invalid or missing token"}` で固定。原因はサーバのログ(INFO、トークンそのものは含めない)にだけ残る。

### サーバ: ドメインエラーの HTTP 変換(`httpapi.WriteError`)

| エラー | ステータス | `code` |
|---|---|---|
| `domain.ErrValidation` | 400 | `validation` |
| `domain.ErrUnauthenticated` | 401 | `unauthorized` |
| 未登録セッションで登録必須の操作(`errNotRegistered`) | 403 | `not_registered` |
| `domain.ErrForbidden` | 403 | `forbidden` |
| `domain.ErrNotFound` | 404 | `not_found` |
| `domain.ErrConflict` | 409 | `conflict` |
| その他 | 500 | `internal`(本文は `internal error` 固定。原因は ERROR ログに記録) |

判定は `errors.Is` による。新しいドメインエラーを追加したときは `classify` に分岐を足す必要がある。足さなければ `500` に落ちる。

### サーバ: 起動時エラー

- `AUTH_ISSUER` / `AUTH_AUDIENCE` / `AUTH_JWKS_URL` / `AUTH_CLIENT_ID` / `AUTH_REDIRECT_URI` のいずれかが未設定・空文字 → 案内メッセージ付きで起動失敗
- 起動時の JWKS の初回取得に失敗 → 起動失敗

### フロントエンド: エラーの扱い

- `createApi` が `200` 台以外の応答を `ApiError`(`status` / `code` / `message`)として投げる。`401` のときは先に `onUnauthorized` を呼ぶ
- 起動処理の失敗は、`401`(→ `/welcome`)と、それ以外(通信失敗・`5xx` → 「サーバーに接続できませんでした」)で分ける
- コールバック処理の失敗は専用のメッセージ(「サインインを完了できませんでした」)を出す

## 制約事項・要確認

### 明示的な非対象

- **IdP 側の即時失効(revocation)を検知しない**。トークンの有効期限が切れるまで、サーバはそのトークンを受理し続ける。
- **サーバは認証セッションを保持しない**。リクエストごとに Bearer トークンを検証するステートレスな方式で、Cookie もサーバサイドのセッションストアも使っていない。
- **IdP のログインセッションを終了しない**。ログアウトはローカルのトークン破棄にとどまる(設計判断。UC-6)。
- **SSE の接続中にトークンが失効しても切断しない**。検証は接続時の 1 回だけ。世帯から外されたことは `membership.revoked` で別に通知して接続を止める。切れたときはブラウザが自動で再接続し、そのたびに最新のトークンで検証し直される。

### 仕様として確認できる制約

- **アクセストークンの有効期限は IdP(Zitadel)の設定に任せる**。サーバは JWT の `exp` をそのまま使い、フロントエンドはライブラリに任せる。Zitadel は home-lab で別に管理しており、リポジトリ内(`docker/zitadel-init.sh` を含む)に有効期限の設定は無い。
- **ID トークンは保持するが使わない**。oidc-client-ts がユーザ情報の一部として保管するだけで、フロントエンド・サーバのどちらも検証やクレームの参照をしない。ログアウトは `removeUser` でローカルのユーザ情報を消すだけで、IdP のサインアウト(`id_token_hint`)にも使わない。
- **IdP 側の前提**: SPA 用のクライアントには、Authorization Code(PKCE)に加えてリフレッシュトークンの grant が必要で、scope に `offline_access` を含める。既存の Zitadel アプリは `docker/zitadel-init.sh` を再実行すると更新されるが、OIDC 設定が丸ごと置き換わるため、コンソールで手動変更した項目は元に戻る。
- **開発環境の設定値**: `docker/zitadel-init.sh` が生成する `.env.zitadel` は `AUTH_ISSUER=http://localhost:8081` / `AUTH_JWKS_URL=http://localhost:8081/oauth/v2/keys` / `AUTH_REDIRECT_URI=http://localhost:8080/auth/callback` を含む。`AUTH_AUDIENCE` は Zitadel の API アプリのクライアント ID、`AUTH_CLIENT_ID` は PKCE アプリのクライアント ID が入る。これらはローカル開発用で、本番の値は home-lab で別に管理する。
- **期限間近の更新に失敗して今のトークンを返したとき、サーバとの時計のずれや送信中の失効で `401` になりうる**: その場合は `onUnauthorized` でユーザ情報が消え、`/welcome` に戻る(例外を投げて再試行させる場合より重い)。期限の 60 秒前から更新を始めるので、起きるのは更新の失敗と時計のずれが重なったときだけで、そのときもサインインし直せば戻れるので、そのままにする。
- **更新失敗の分類は oidc-client-ts のエラーメッセージの文面に依存する**(`429` / `5xx` と JSON でない応答の判定)。分類できない失敗は恒久的とみなす。ライブラリを上げて文面が変わったときに気付けるよう、本物の `UserManager` に IdP の応答(HTML の `502`、本文の無い `503`、`429`、`temporarily_unavailable`、`invalid_grant`)を返させて分類を確かめるテストを置いている(`web/src/app/auth.test.ts`)。
- **複数のタブが同時に更新すると、同じリフレッシュトークンを二重に使うことがある**: タブ間の排他は持たない。拒否された側のタブは、別のタブが保存した新しいユーザ情報(リフレッシュトークンが違い、期限内のもの)があればそれを使い、ユーザ情報を消さない。無ければ消して `/welcome` に戻る。
