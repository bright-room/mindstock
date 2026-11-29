# resident(居住者)機能仕様書

## 機能概要

resident は mindstock の利用者(居住者)を表すコンテキスト。提供する機能は次の 3 つに集約される。

1. **初回登録** — 外部 IdP(Zitadel)で認証されたが mindstock に未登録の利用者が、表示名を入力して居住者として登録される
2. **表示名の変更** — 登録済みの居住者が自分の表示名を変更する
3. **認証主体からの居住者解決** — リクエストごとに JWT の `sub` から居住者を引き当て、そのリクエストのセッション状態(登録済み / 未登録)を決める

集約 `resident.Resident` は `ID` / `Subject` / `DisplayName` だけを持つ薄い構造で、状態遷移や計算といったドメインロジックはほとんど持たない(表示名を差し替える `Rename` のみ)。業務ルールは値オブジェクトの値域検証と、http 層のガード(登録済み / 未登録の分岐)に現れる。

居住者は他コンテキストから広く参照される。世帯(household)の集約は、メンバーとして `resident.Resident` を役割とともに保持する。在庫変動(stock)は記録者を `resident.ID` で持つ。逆に resident から他コンテキストへのドメイン上の依存はない(表示名変更の通知のため、app 層が所属世帯の一覧だけを参照する)。

## ユースケース

### UC1: 初回登録(表示名を登録して居住者になる)

**アクター**: 未登録セッションの利用者

**基本フロー**

1. 利用者が外部 IdP で認証を済ませ、取得したアクセストークン(JWT)を `Authorization: Bearer` に付けて `GET /api/session` を呼ぶ
2. サーバ(`httpapi.Authenticate`)が JWT を検証し、`sub` から `resident.AuthSubject` を組み立てる
3. サーバが `resident.Service.Resolve` で居住者を探すが `domain.ErrNotFound` になり、セッションを `Registered: false` として request context に載せる
4. `GET /api/session` が `{"status": "unregistered"}` を返し、フロントエンドがオンボーディング画面(`/onboarding`)へ遷移する
5. 利用者がオンボーディングの 4 ステップ(ようこそ → 表示名 → 世帯名 → 確認)を進め、表示名を入力して確定する。表示名の入力欄は trim 後 1〜100 文字でないと次へ進めない
6. フロントエンドが `POST /api/residents` に `{"displayName": …}` を送る(送信前に前後の空白を除く)
7. `Handler.RegisterResident` が `resident.NewDisplayName` で値を検証し、`resident.Service.Register(subject, name)` を呼ぶ。このエンドポイントは未登録セッションでも通る
8. `Service.Register` が 1 トランザクション内で `FindBySubject` により未登録を確かめ、`resident.Register` で `resident.ID`(UUIDv7)を採番した居住者を作って `Repository.Create` する
9. 採番済みの居住者が `201` と `Resident`(`id` / `displayName`)で返る
10. 続けて世帯名が入力されていれば `POST /api/households` で世帯作成へ、空なら「世帯なし」(`/need-household`)へ遷移する(関連コンテキスト参照: household)。画面の振り分けのため、`session` と `households` のクエリを取り直す

次のリクエストから、同じトークンでも `Resolve` が成功してセッションが登録済みになる。接続やトークンを取り直す手順は不要。

**代替・例外フロー**

- **5' / 7' 表示名が値域外**: フロントエンドは送信しない。サーバに届いた場合は `domain.ErrValidation` → `400`(`code: validation`)
- **7'' 既に登録済み**: `Service.Register` が `domain.ErrConflict` を返し `409`(`code: conflict`)。フロントエンドは「すでに登録されています」と通知し、`session` を取り直してホームへ振り分け直す
- **8' 同一 `sub` の同時登録**: 後から `Create` した側が一意制約違反になり、リポジトリが `domain.ErrConflict` に変換して `409` を返す
- **10' 世帯作成に失敗**: 居住者の登録は済んでいるので、「世帯を作成できませんでした」と通知して世帯なし状態へ進む
- **2' JWT 検証失敗 / `sub` 欠落 / `exp` 欠落 / Bearer 欠落**: `401`(`code: unauthorized`)
- **3' 居住者の検索が `ErrNotFound` 以外で失敗**: 未登録とはみなさず `500` を返す

### UC2: 表示名を変更する

**アクター**: 登録済みセッションの居住者(本人)

**基本フロー**

1. 利用者が設定画面の表示名変更ダイアログで新しい表示名を入力する
2. フロントエンドが `PATCH /api/residents/me` に `{"displayName": …}` を送る
3. `Handler.RenameMe` が `RequireRegistered` で操作者の居住者を取り出し、`resident.NewDisplayName` で検証して `resident.Service.Rename(id, name)` を呼ぶ
4. `Service.Rename` が 1 トランザクション内で `FindByID` → `Resident.Rename` → `Repository.Save`(表示名の UPDATE)を行い、本人が所属する世帯の一覧を取得する
5. コミット後、所属するすべての世帯に `app.HouseholdChanged` を publish する(SSE で `household.changed`。本人の別タブや他メンバーの画面のメンバー一覧が更新される)
6. 更新後の `Resident` が `200` で返る
7. フロントエンドが `session` と世帯一覧のクエリを取り直し、自分の表示名とメンバー一覧上の表示名を更新する

**代替・例外フロー**

- **3' セッションが未登録**: `403`(`code: not_registered`)
- **3'' 表示名が値域外**: `domain.ErrValidation` → `400`(`code: validation`)
- **4' 対象の居住者が存在しない**: `domain.ErrNotFound` → `404`
- **2' トークンが無効**: `401`

### UC3: リクエストごとに居住者を解決する

**アクター**: サーバ(`httpapi.Authenticate` ミドルウェア)。利用者の API 呼び出しが契機

**基本フロー**

1. `Authorization` ヘッダから Bearer トークンを取り出す(スキーム名は大文字小文字を区別しない)
2. `auth.Verifier.Verify` が RS256 / issuer / audience / 有効期限を検証する(許容する時刻ずれは 30 秒)
3. `sub` を取り出して `resident.NewAuthSubject` で `resident.AuthSubject` を作る
4. `resident.Service.Resolve(subject)` が `Repository.FindBySubject` で居住者を引く
5. 居住者が見つかれば `Session{Subject, Resident, Registered: true}`、`domain.ErrNotFound` なら `Session{Subject, Registered: false}` を request context に格納する(`httpapi.SessionFrom` で取り出す)

**代替・例外フロー**

- **1' トークンが取り出せない(ヘッダ無し・Bearer 以外のスキーム・値が空)**: `401`
- **2' 検証失敗**: `401`(`auth.ErrInvalidToken` は `domain.ErrUnauthenticated` をラップする)
- **3' `sub` が空白のみ**: `401`
- **4' `domain.ErrNotFound` 以外のエラー(DB 障害等)**: 握り潰さず `500`。未登録へ降格させない

セッションはリクエスト単位で、サーバ側に保持されない。居住者の登録・改名は次のリクエストから即座に反映される。

### UC4: 自分自身を照会する(`GET /api/session`)

**アクター**: 認証済みの利用者(未登録でも可)

**基本フロー**

1. フロントエンドが起動直後に、トークンがあれば `GET /api/session` を呼ぶ
2. `Handler.GetSession` が request context のセッションを見る(追加の DB 参照はしない。`Authenticate` が解決済み)
3. 登録済みなら `{"status": "registered", "resident": {"id", "displayName"}}`、未登録なら `{"status": "unregistered"}` を返す
4. フロントエンドが結果でホーム / オンボーディング / 世帯なしを分岐する(`/` / `/onboarding` / `/need-household`)

> UC4 は session コンテキストに属する。resident 側は `Authenticate` が解決した居住者を提供する立場。関連コンテキスト参照: session(認証)。

## API

実装: `server/internal/http`(`handler.go` / `middleware.go` / `errors.go`)。定義: `api/openapi.yaml`。認証はすべて Bearer JWT。

| メソッド・パス | operationId | リクエスト | レスポンス | エラー |
|---|---|---|---|---|
| `POST /api/residents` | `registerResident` | `DisplayNameRequest {displayName}` | `201` `Resident {id, displayName}` | `400 validation`(表示名の値域違反)/ `401 unauthorized` / `409 conflict`(登録済み)/ `500 internal` |
| `PATCH /api/residents/me` | `renameMe` | `DisplayNameRequest {displayName}` | `200` `Resident` | `400 validation` / `401 unauthorized` / `403 not_registered`(未登録)/ `404 not_found`(居住者が存在しない)/ `500 internal` |

- 認証主体も居住者 ID も引数には取らない。`sub` はトークンから、居住者 ID は `Authenticate` が解決したセッションから取る(他人になりすませない)
- `POST /api/residents` は登録済みかどうかを `Service.Register` の中で判定する。未登録を要求する別のガードは無い
- 居住者の読み取り専用エンドポイントは無い。自分の照会は `GET /api/session`(session コンテキスト)で、他人の表示名は世帯のメンバー一覧(household コンテキスト)経由で得る
- 居住者の変更は SSE の `household.changed` を所属する全世帯へ発行する(改名のみ。登録では発行しない。登録時点では世帯に属さない)

### 参考: 隣接コンテキストの関連エンドポイント

| メソッド・パス | operationId | 関連 |
|---|---|---|
| `GET /api/session` | `getSession` | `SessionStatus {status, resident?}` として居住者を返す。関連コンテキスト参照: session(認証) |

## データモデル

### 集約: `resident.Resident`

`server/internal/domain/resident/resident.go`

```
Resident
├── ID: resident.ID(UUIDv7)
├── Subject: resident.AuthSubject
└── DisplayName: resident.DisplayName
```

- 値型の struct。操作は `Register(subject, name)`(新規の居住者を作る関数)と `Rename(name)`(表示名を差し替えた新しい `Resident` を返す)
- 認証プロバイダの区別は持たない(IdP は Zitadel のみ。認証プロバイダ・認証アイデンティティ・プロフィールといった中間の型は設けない)
- 作成日時・更新日時は集約に持たない(DB の `created_at` / `updated_at` にのみ存在)

### 値オブジェクト

| 型 | 実体 | 不変条件 | 違反時 |
|---|---|---|---|
| `resident.ID` | `uuid.UUID` | なし。`NewID()` が UUIDv7 を生成。`ParseID` で文字列から復元 | `ParseID` は不正な文字列で `domain.ErrValidation` |
| `resident.DisplayName` | `string` | 生成時に前後の空白を除く。除いた後 1〜100 文字(`utf8.RuneCountInString` で数える) | `domain.ErrValidation`(`display name must be 1-100 characters`) |
| `resident.AuthSubject` | `string` | 前後の空白を除いた結果が空でない | `domain.ErrValidation`(`auth subject must not be blank`) |

`DisplayName` と `AuthSubject` は構造体のフィールドが非公開で、`NewDisplayName` / `NewAuthSubject` 経由でのみ作れる。したがって `NewDisplayName("  たろう  ")` は `"たろう"` になる。文字数は Unicode のコードポイント(rune)単位で数えるため、絵文字を含む名前も 100 文字として扱われる。

### DB テーブル(GORM モデル `residentRow` / `infra/db/resident.go`、`AutoMigrate`)

#### `residents`

| カラム | 型 | 制約 |
|---|---|---|
| `id` | `uuid` | PRIMARY KEY |
| `auth_subject` | `text` | NOT NULL, UNIQUE INDEX |
| `display_name` | `text` | NOT NULL |
| `created_at` | `timestamptz` | GORM が登録時に設定 |
| `updated_at` | `timestamptz` | GORM が更新時に設定 |

- UNIQUE `auth_subject` — 1 つの認証主体は高々 1 居住者。違反は `gorm.ErrDuplicatedKey`(`TranslateError: true`)として検出し、`domain.ErrConflict` に変換する
- 表示名は上書き(UPDATE)で保存する。履歴は残さない(履歴を読み出す経路が無かったため、追記のみの履歴にはしない)
- 文字数の上限は DB には持たせず、`DisplayName` の検証のみで守る

### 現在値の解決

`ResidentRepository.FindBySubject` / `FindByID` が `residents` を 1 行引いて `toDomain()` で `Resident` に復元する。復元時にも `NewAuthSubject` / `NewDisplayName` を通すため、DB の値が不正なら `corrupt resident` エラー(`500`)になる。

### application 層インターフェース

`server/internal/app/resident/repository.go`

| メソッド | 説明 |
|---|---|
| `FindBySubject(ctx, subject) (Resident, error)` | 認証主体で解決。未登録なら `domain.ErrNotFound` |
| `FindByID(ctx, id) (Resident, error)` | ID で解決。不在なら `domain.ErrNotFound` |
| `ListByIDs(ctx, ids) ([]Resident, error)` | 重複 ID を 1 件にまとめて返す。1 件でも不在なら `domain.ErrNotFound`。空なら空 |
| `Create(ctx, r) error` | 登録。`auth_subject` の重複は `domain.ErrConflict` |
| `Save(ctx, r) error` | 表示名を更新。対象が無ければ `domain.ErrNotFound` |

`server/internal/app/resident/service.go` の `Service`

| メソッド | 説明 |
|---|---|
| `Resolve(ctx, subject)` | `FindBySubject` へ素通し。未登録は `domain.ErrNotFound` のまま返す |
| `Register(ctx, subject, name)` | トランザクション内で未登録を確認し、`resident.Register` で作って `Create`。登録済みなら `domain.ErrConflict`、検索が `ErrNotFound` 以外で失敗したらそのエラー |
| `Rename(ctx, id, name)` | トランザクション内で `FindByID` → `Rename` → `Save` → 所属世帯の取得。コミット後に各世帯へ `app.HouseholdChanged` を publish |

`Service` は `app.TxRunner` と `app.Publisher` を依存に持ち、所属世帯の取得のために household の `Repository.ListByMember` を使う。

### 他コンテキストからの参照

| 参照元 | 用途 |
|---|---|
| household の集約・`HouseholdRepository` | メンバーとして `resident.Resident` を保持し、読み出し時に `residents` を JOIN して表示名を得る(関連コンテキスト参照: household) |
| stock の `Service` | 在庫変動の記録者として `resident.ID` を持ち、履歴・活動の表示名は `ListByIDs` で居住者から引く(関連コンテキスト参照: inventory) |
| household の `Repository.ListByMember` | 表示名変更の通知先(所属世帯)を引くため、居住者の `Service.Rename` が使う |
| `httpapi.Authenticate` | `resident.Service.Resolve` でセッション状態を決定(関連コンテキスト参照: session) |

## エラー・例外

### ドメインエラー

`server/internal/domain` のセンチネルエラー。`fmt.Errorf("%w: …")` でラップして返す。

| エラー | 発生条件 | 発生箇所 |
|---|---|---|
| `domain.ErrValidation` | 表示名が除去後 1〜100 文字の範囲外 | `resident.NewDisplayName` |
| `domain.ErrValidation` | 認証主体が空白のみ | `resident.NewAuthSubject` |
| `domain.ErrValidation` | 居住者 ID の文字列が UUID でない | `resident.ParseID` |
| `domain.ErrNotFound` | 認証主体 / ID に対応する居住者が無い | `ResidentRepository.FindBySubject` / `FindByID` / `ListByIDs` / `Save` |
| `domain.ErrConflict` | 登録済みの認証主体で `Register` した、または `auth_subject` が重複した | `Service.Register` / `ResidentRepository.Create` |

resident コンテキスト専用のエラー型は定義されていない。

### HTTP ステータスへの変換

`httpapi.WriteError`(`errors.go` の `classify`)がエラーをレスポンス `{"code", "message"}` に変換する。resident に関係するものは次のとおり。

| エラー | ステータス | `code` |
|---|---|---|
| `domain.ErrValidation`(リクエスト本文の不正な JSON を含む) | 400 | `validation` |
| 未登録セッションで登録必須の操作(`errNotRegistered`) | 403 | `not_registered` |
| `domain.ErrNotFound` | 404 | `not_found` |
| `domain.ErrConflict` | 409 | `conflict` |
| `domain.ErrUnauthenticated`(`auth.ErrInvalidToken` を含む) | 401 | `unauthorized` |
| その他 | 500 | `internal`(メッセージは `internal error` 固定。原因はログにだけ出す) |

### フロントエンドでの扱い

- オンボーディング(`web/src/features/onboarding/OnboardingPage.tsx`): 登録失敗時、`409` なら「すでに登録されています」、それ以外は「登録に失敗しました」と通知する。`409` では `session` を取り直す
- 設定画面の表示名変更(`web/src/features/settings/SettingsPage.tsx`): 成功後に `session` と世帯一覧を取り直す
- `401` は `createApi` の `onUnauthorized` がウェルカム画面へ遷移させる(関連コンテキスト参照: session)

## 制約事項・要確認

### 実装されていない機能

- **居住者の削除・退会**: API も Service も存在しない
- **認証主体の追加リンク・付け替え**: 1 居住者に 1 つの `auth_subject` のみ。登録時に 1 件挿入する経路しかない
- **表示名以外のプロフィール項目**: `Resident` は表示名のみ
- **表示名履歴の保持・参照**: 上書きで保存し、過去の表示名は残さない
- **他人の居住者情報の直接照会**: 居住者単体を返すエンドポイントは無い。世帯メンバーの表示名は household のメンバー一覧経由で取得する

### 後続で対応する(フェーズ 2 申し送り)

- **居住者の削除機能を入れる前に直す**: 世帯メンバー一覧の取得が居住者行との INNER JOIN で、居住者行の無いメンバーが落ちる。落ちたのが世帯主だと世帯主の取り違えが起きる。居住者の削除を実装する際に必ず直す

### 要確認

- **(要確認: 表示名の一意性)** 同名の居住者を許すかどうかは DB 制約・ドメイン検証のどちらにも現れていない。制約が無いという事実から「許す」と読んだ
- **(要確認: `rename` の対象が常に本人)** 世帯主が他メンバーの表示名を変更するといった要件は現状存在しない。必要になったら API の形を変える
- **(要確認: 登録直後の世帯作成)** オンボーディングは「居住者の登録」と「世帯の作成」を別の API 呼び出しで順に行うため、登録だけ成功して世帯作成が失敗することがある(その場合は世帯なし状態へ進み、後から作る)。2 つを 1 つの操作にまとめる要件があるかは不明
