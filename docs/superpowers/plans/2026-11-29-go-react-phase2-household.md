# フェーズ 2: 世帯・オンボーディング・設定 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 世帯の作成・招待コードでの参加・一覧と切替・改名・退出・招待の発行/一覧/失効・役割変更・メンバー除外を Go サーバと React SPA に実装し、オンボーディング(表示名 → 世帯 → 確認)と設定画面(アカウント・世帯管理)までを動かす。

**Architecture:** フェーズ 1 の構成(`http → app ← infra`、`domain` 横断、`api/openapi.yaml` を正本とした生成)をそのまま使う。世帯は集約 `household.Household`(メンバーは `resident.Resident` ごと持つ object graph)で、認可と不変条件はすべてドメインメソッドに置く。更新系は「世帯行を `FOR UPDATE` でロック → ドメインメソッド → `Save` で集約ごと書き戻す」に統一する。

**Tech Stack:** フェーズ 1 と同じ(Go / Gin / GORM / oapi-codegen / testcontainers-go、React / MUI / Tailwind / TanStack Router・Query / openapi-fetch / Vitest)。新しい依存は追加しない。

**Spec:** `docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md`(§7 の「2.」のうち世帯・オンボーディング・設定)。振る舞いの正本は `docs/specs/household.md`、`docs/specs/session.md` UC-3/UC-4、`docs/specs/resident.md` UC2。画面の文言は現行 `frontend/src/commonMain/composeResources/values/strings.xml` を流用する。フェーズ 1 の申し送り `docs/superpowers/plans/2026-11-29-go-react-phase1-followups.md` の「フェーズ 2 で対応する」2 件を Task 1 で片付ける。

## ユーザ決定(2026-11-29)と私の判断

household.md の「要確認」のうち、API 契約が変わるものはユーザに確認した。

| 論点 | 決定 | 決定者 |
|---|---|---|
| オーナー(owner)の付与 | **禁止**。招待・役割変更で付与できるのは `member` / `viewer` だけ。owner を指定したら 400。オーナーは作成者 1 人に固定 | ユーザ |
| 失効済みコードのプレビュー | **プレビューで 409 を返す**(参加ボタンを有効にしない) | ユーザ |
| 発行済み招待の一覧 | **追加する**。オーナー向けに有効な招待の一覧 API を設け、招待シートで表示・コピー・失効できる | ユーザ |
| 既存メンバーが招待で再参加 | 何もしない(役割は変わらない)。200 で世帯を返す。現行の「役割が上書きされうる」挙動は採らない(オーナーが自分の閲覧者招待で降格し、オーナー不在になるため) | 判断 |
| 非メンバーと権限不足 | 非メンバー(世帯が存在しない場合を含む)は常に 404 `not_found`。メンバーだが権限が無い場合は常に 403 `forbidden`。現行の操作ごとの非対称は解消する | 判断 |
| オーナーの退出・降格・除外 | 常に 409 `conflict`(オーナーは 1 人に固定なので「最後のオーナー」と同義)。UI はオーナーに退出ボタンを出さない | 判断 |
| テーブル形 | 追記型ではなく更新型(フェーズ 1 の `residents` と設計書 §6.7 に合わせる。追記型は在庫の変動履歴だけ) | 判断 |
| 招待の再発行 | 旧コードは自動失効しない(現行どおり)。一覧から個別に失効する | 判断 |

## Global Constraints

- Kotlin 一式には触れない。新規コードは `api/` `server/` `web/` に置く。
- 依存方向: `internal/http → internal/app ← internal/infra/*`。`internal/domain` は標準ライブラリ + `github.com/google/uuid` のみ。
- 公開関数で「`nil` の `*T` + `nil` error」を返さない。不在は `domain.ErrNotFound` をラップして返す。
- 公開シグネチャで生の `string` / `int` を引き回さない(ID・世帯名・役割・招待コードは型付きの値)。
- 区分の判定は区分の述語メソッド(`Role.IsOwner()` など)で行い、外側で `==` 比較しない。
- エラーレスポンスは `{"code","message"}`。ステータスの写像はフェーズ 1 の `server/internal/http/errors.go` の `classify` 1 か所だけ(新しい code は増やさない)。
- 世帯名: trim 後 1〜30 文字(rune 数)。
- 招待コード: 6 文字、文字集合 `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`。サーバもクライアントも trim + 大文字化してから検証する。採番は `crypto/rand`。衝突時は再採番して最大 3 回、3 回とも衝突したら 500。
- 役割の API 表現: `owner` / `member` / `viewer`。付与可能(リクエストで受ける)のは `member` / `viewer` だけ。UI ラベルは オーナー / 編集できる / 閲覧のみ。
- 権限: owner = 在庫編集・マスタ管理・世帯管理、member = 在庫編集のみ、viewer = なし。
- アクティブ世帯 ID は `localStorage` のキー `mindstock.active_household.v1` に保存する。サーバには保存しない。
- マイグレーションは GORM `AutoMigrate`。生成コード(`api.gen.go` / `schema.gen.ts`)はコミットする。
- テストは Go 標準 `testing`(testify は使わない)、web は Vitest + Testing Library。
- コミットメッセージに issue / PR 番号を書かない。

## Review Focus

1. **登録は成功したが世帯作成が失敗した** — オンボーディングに戻さず(再送すると 409 になる)、エラーを出して「世帯が必要」画面へ進める。→ Task 9 のテストで固定する。
2. **localStorage のアクティブ世帯 ID が古い**(退出済み・除外済み・不正値)— 一覧の先頭にフォールバックして保存し直す。一覧が空なら「世帯が必要」画面へ。→ Task 8 の `pickActive` テストで固定する。
3. **招待コードの小文字・前後空白**(` k7m2pq `)— サーバもクライアントも正規化してから扱う。`I` `O` `0` `1` を含むコードは 400。→ Task 3 と Task 8 で固定する。
4. **同じ人の二重参加・既存メンバーの再参加** — 行は増えず、役割も変わらない。オーナーが自分の招待で参加してもオーナーのまま。→ Task 4 と Task 5 で固定する。
5. **除外されたメンバーが古いアクティブ世帯のまま操作する** — 404 を受けたら世帯一覧を取り直し、アクティブ世帯を選び直す(SSE はフェーズ 5)。→ Task 10 で固定する。

---

## ファイル構成

```
api/openapi.yaml                                      世帯・招待のパスとスキーマを追加(Modify)
server/internal/infra/db/db.go                        InTx のネスト対応・AutoMigrate 追加(Modify)
server/internal/infra/db/dbtest/dbtest.go             コンテナ共有 + TRUNCATE(Modify)
server/internal/domain/household/household.go         ID・Name・Role・Member・Household
server/internal/domain/household/invitation.go        Code・Invitation
server/internal/app/household/repository.go           Repository / InvitationRepository
server/internal/app/household/service.go              ユースケース
server/internal/app/household/householdtest/fake.go   インメモリ Repository(app と http のテストで共用)
server/internal/infra/db/household.go                 GORM モデル + Repository 実装
server/internal/infra/db/invitation.go                同上
server/internal/http/household_handler.go             世帯・メンバー・招待の handler
server/internal/http/handler.go                       Handler に households を追加(Modify)
server/cmd/mindstock/main.go                          配線(Modify)
web/src/api/schema.gen.ts                             再生成
web/src/features/household/activeHousehold.ts         一覧クエリ・アクティブ世帯の選択と保存
web/src/features/household/roles.ts                   役割ラベル
web/src/features/household/inviteCode.ts              コードの正規化と検証
web/src/features/household/NeedHouseholdPage.tsx
web/src/features/household/CreateHouseholdDialog.tsx
web/src/features/household/JoinCodeDialog.tsx
web/src/features/household/HouseholdSwitcherDialog.tsx
web/src/features/household/MemberDialog.tsx
web/src/features/household/InviteDialog.tsx
web/src/features/onboarding/OnboardingPage.tsx        4 ステップ化(OnboardingNamePage.tsx を置き換え)
web/src/features/settings/SettingsPage.tsx
web/src/features/settings/RenameDialog.tsx            表示名・世帯名で共用
web/src/features/session/useSession.ts                起動分岐に「世帯が必要」を追加(Modify)
web/src/features/home/HomePlaceholder.tsx             世帯名と設定への導線(Modify)
web/src/app/router.tsx                                /need-household・/settings を追加(Modify)
```

---

### Task 1: フェーズ 1 申し送りの解消(InTx のネスト・テスト DB の共有)

**Files:**
- Modify: `server/internal/infra/db/db.go`(`Tx.InTx`)
- Modify: `server/internal/app/tx.go`(コメントにネスト時の挙動を書く)
- Modify: `server/internal/infra/db/dbtest/dbtest.go`
- Test: `server/internal/infra/db/resident_test.go`(既存 `TestTx_Rollback` の隣に追加)

**Interfaces:**
- Produces:
  - `Tx.InTx` は ctx にトランザクションが載っていれば新しく開かず、それを使って `fn` を呼ぶ(外側の tx に参加する)。
  - `dbtest.New(t *testing.T) *gorm.DB` のシグネチャは変えない。テストバイナリごとにコンテナを 1 つだけ起動し(`sync.Once`)、`New` を呼ぶたびに全テーブルを `TRUNCATE ... RESTART IDENTITY CASCADE` してから返す。テーブル一覧は `Migrator().GetTables()` から取る。`t.Parallel()` との併用は不可とコメントで明記する。

- [ ] **Step 1: 失敗するテストを書く**
  - `TestTx_NestedJoinsOuter`: 外側 `InTx` で居住者 A を `Create` → 内側 `InTx` で居住者 B を `Create` して `errors.New("boom")` を返す → 外側はそのエラーを返す。終了後、A も B も `FindBySubject` が `ErrNotFound`。
  - `TestTx_NestedCommitsOnce`: 外側・内側とも成功 → A・B とも見つかる。
  - `TestDBTest_TruncatesBetweenCalls`: `dbtest.New` → 居住者を 1 件作成 → もう一度 `dbtest.New` → `residents` の件数が 0。
- [ ] **Step 2: 失敗を確認** — `cd server && go test ./internal/infra/db/ -run 'TestTx_Nested|TestDBTest'` → `TestTx_NestedJoinsOuter` が FAIL(内側が独立してコミットするため B が残る)。
- [ ] **Step 3: 実装** — `InTx` の先頭で `ctx.Value(txKey{})` を見て分岐する。`dbtest` はパッケージ変数に `*gorm.DB` と起動エラーを保持する。
- [ ] **Step 4: 成功を確認** — `go test ./internal/infra/db/...` → PASS。実行時間がフェーズ 1 時点より短くなっていることを確認する。
- [ ] **Step 5: コミット** — `git commit -m "fix(server): InTx のネストで外側の tx に参加し、テスト DB のコンテナを共有する"`

---

### Task 2: ドメイン — 世帯集約

**Files:**
- Create: `server/internal/domain/household/household.go`
- Test: `server/internal/domain/household/household_test.go`

**Interfaces:**
- Consumes: `resident.Resident` / `resident.ID`(フェーズ 1)、`domain.ErrValidation` / `ErrNotFound` / `ErrForbidden` / `ErrConflict`。
- Produces:
  ```go
  package household

  type ID uuid.UUID
  func NewID() ID                      // uuid.NewV7
  func ParseID(s string) (ID, error)   // 不正は ErrValidation
  func (id ID) String() string

  type Name struct{ v string }
  func NewName(raw string) (Name, error) // TrimSpace 後 1..30 rune。違反は ErrValidation
  func (n Name) String() string

  type Role string
  const (
      RoleOwner  Role = "owner"
      RoleMember Role = "member"
      RoleViewer Role = "viewer"
  )
  func ParseRole(s string) (Role, error)          // 3 種のみ(DB 復元用)。それ以外は ErrValidation
  func ParseGrantableRole(s string) (Role, error) // member / viewer のみ。owner・未知値は ErrValidation
  func (r Role) String() string
  func (r Role) IsOwner() bool
  func (r Role) CanEditStock() bool        // owner, member
  func (r Role) CanManageMaster() bool     // owner
  func (r Role) CanManageHousehold() bool  // owner

  type Member struct {
      Resident resident.Resident
      Role     Role
  }
  type Household struct {
      ID      ID
      Name    Name
      Members []Member // 先頭はオーナー、以降は参加順
  }
  func Create(name Name, owner resident.Resident) Household
  func (h Household) Owner() Member
  func (h Household) RoleOf(id resident.ID) (Role, error)         // 非メンバーは ErrNotFound
  func (h Household) RequireMember(actor resident.ID) error        // 非メンバーは ErrNotFound
  func (h Household) RequireCanEditStock(actor resident.ID) error  // 非メンバー ErrNotFound / 権限なし ErrForbidden
  func (h Household) RequireCanManageMaster(actor resident.ID) error
  func (h Household) RequireCanManageHousehold(actor resident.ID) error
  func (h Household) Rename(actor resident.ID, name Name) (Household, error)       // 世帯管理が必要
  func (h Household) Join(r resident.Resident, role Role) Household               // 既メンバーなら h をそのまま返す
  func (h Household) ChangeRole(actor, target resident.ID, role Role) (Household, error)
  func (h Household) RemoveMember(actor, target resident.ID) (Household, error)
  func (h Household) Leave(actor resident.ID) (Household, error)
  ```
  - `ChangeRole` / `RemoveMember`: 世帯管理が必要 → 対象が非メンバーなら ErrNotFound → 対象がオーナーなら ErrConflict → `role.IsOwner()` なら ErrValidation。
  - `Leave`: 非メンバーは ErrNotFound、オーナーは ErrConflict。権限は不要(閲覧者も退出できる)。
  - フェーズ 3・4 のサービスは `RequireMember` / `RequireCanEditStock` / `RequireCanManageMaster` を使う。

- [ ] **Step 1: 失敗するテストを書く**(役割は表駆動で)
  - `TestNewName`: `"  わが家  "` → `"わが家"`。全角 30 文字は OK、31 文字は ErrValidation。`"　"`(全角空白のみ)は ErrValidation。
  - `TestParseGrantableRole`: `member`・`viewer` は OK、`owner`・`admin`・`""` は ErrValidation。
  - `TestRolePermissions`: owner は 3 述語すべて true、member は `CanEditStock` だけ true、viewer はすべて false。
  - `TestCreate`: メンバーは作成者 1 人で役割は owner、`Owner()` が作成者。
  - `TestRequire_NonMemberIsNotFound_InsufficientIsForbidden`: 非メンバー → 4 つの `Require*` すべて ErrNotFound。viewer → `RequireMember` は nil、`RequireCanEditStock` は ErrForbidden。member → `RequireCanManageMaster` は ErrForbidden。
  - `TestRename`: owner は成功。member は ErrForbidden。非メンバーは ErrNotFound。
  - `TestJoin_ExistingMemberIsNoop`: viewer の B が `Join(B, RoleMember)` → B は viewer のまま、メンバー数は変わらない。オーナーが `Join(owner, RoleViewer)` → オーナーのまま。
  - `TestChangeRole`: owner が member を viewer にできる。対象がオーナー → ErrConflict。`role = RoleOwner` → ErrValidation。対象が非メンバー → ErrNotFound。操作者が member → ErrForbidden。
  - `TestRemoveMember`: owner が viewer を外せる。対象がオーナー自身 → ErrConflict。
  - `TestLeave`: viewer は退出でき、メンバーから消える。オーナー → ErrConflict。非メンバー → ErrNotFound。
  - 更新メソッドが元の `Household` の `Members` スライスを書き換えないこと(戻り値と元を比べる)。
- [ ] **Step 2: 失敗を確認** — `go test ./internal/domain/household/` → コンパイルエラーで FAIL。
- [ ] **Step 3: 実装する** — 不変更新のため、`Members` は変更のたびに新しいスライスを作る。
- [ ] **Step 4: 成功を確認** — `go test ./internal/domain/...` → PASS。
- [ ] **Step 5: コミット** — `git commit -m "feat(server): 世帯集約と役割・権限のドメインモデルを追加"`

---

### Task 3: ドメイン — 招待

**Files:**
- Create: `server/internal/domain/household/invitation.go`
- Test: `server/internal/domain/household/invitation_test.go`

**Interfaces:**
- Consumes: Task 2 の `Household` / `Role` / `ID`。
- Produces:
  ```go
  type Code struct{ v string }
  func NewCode(raw string) (Code, error) // TrimSpace + ToUpper 後、6 文字かつ文字集合内のみ。違反は ErrValidation
  func GenerateCode() Code               // crypto/rand.Int で文字集合から一様に 6 文字
  func (c Code) String() string

  type Invitation struct {
      Code        Code
      HouseholdID ID
      Role        Role // member / viewer のみ
      Revoked     bool
  }
  func (h Household) IssueInvitation(actor resident.ID, role Role) (Invitation, error) // 世帯管理が必要。role.IsOwner() は ErrValidation
  func (h Household) RevokeInvitation(actor resident.ID, inv Invitation) (Invitation, error) // 世帯管理が必要。inv.HouseholdID != h.ID は ErrNotFound。失効済みでもエラーにしない
  func (i Invitation) RequireUsable() error // Revoked なら ErrConflict
  ```

- [ ] **Step 1: 失敗するテストを書く**
  - `TestNewCode`: `" k7m2pq "` → `"K7M2PQ"`。`"K7M2P"`(5 文字)・`"K7M2PQR"`・`"K7M2P0"`・`"K7M2PI"`・`"K7M2PO"`・`"K7M2P1"` は ErrValidation。
  - `TestGenerateCode`: 1000 回生成してすべて `NewCode(c.String())` が通る。
  - `TestIssueInvitation`: owner が member 招待を発行 → `Revoked == false`、`HouseholdID == h.ID`。member が発行 → ErrForbidden。非メンバー → ErrNotFound。`RoleOwner` → ErrValidation。
  - `TestRevokeInvitation`: owner は失効できる。別世帯の招待 → ErrNotFound。失効済みを再度失効 → エラーなし。
  - `TestRequireUsable`: 失効済み → ErrConflict。
- [ ] **Step 2: 失敗を確認** — `go test ./internal/domain/household/` → FAIL。
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 成功を確認** — `go test ./internal/domain/...` → PASS。
- [ ] **Step 5: コミット** — `git commit -m "feat(server): 招待コードと招待のドメインモデルを追加"`

---

### Task 4: 永続化 — 世帯と招待の Repository

**Files:**
- Create: `server/internal/app/household/repository.go`
- Create: `server/internal/infra/db/household.go`
- Create: `server/internal/infra/db/invitation.go`
- Modify: `server/internal/infra/db/db.go`(AutoMigrate に 3 モデルを追加)
- Test: `server/internal/infra/db/household_test.go`、`server/internal/infra/db/invitation_test.go`

**Interfaces:**
- Consumes: Task 2・3 のドメイン型、Task 1 の `dbtest.New`。
- Produces:
  ```go
  package household // internal/app/household

  type Repository interface {
      FindByID(ctx context.Context, id dhousehold.ID) (dhousehold.Household, error)          // 無ければ ErrNotFound
      FindByIDForUpdate(ctx context.Context, id dhousehold.ID) (dhousehold.Household, error) // 世帯行を SELECT ... FOR UPDATE。tx 内で呼ぶ
      ListByMember(ctx context.Context, rid dresident.ID) ([]dhousehold.Household, error)    // 世帯の作成順。0 件は空スライス
      Create(ctx context.Context, h dhousehold.Household) error
      Save(ctx context.Context, h dhousehold.Household) error // 世帯名とメンバー集合(役割を含む)を h に一致させる
  }
  type InvitationRepository interface {
      Create(ctx context.Context, inv dhousehold.Invitation) error                   // コード重複は ErrConflict(tx を壊さないこと)
      FindByCode(ctx context.Context, c dhousehold.Code) (dhousehold.Invitation, error) // 無ければ ErrNotFound
      ListUsable(ctx context.Context, hid dhousehold.ID) ([]dhousehold.Invitation, error) // 未失効のみ、発行順
      Save(ctx context.Context, inv dhousehold.Invitation) error                      // Revoked を更新
  }
  ```
  - `infra/db`: `NewHouseholdRepository(db *gorm.DB) *HouseholdRepository`、`NewInvitationRepository(db *gorm.DB) *InvitationRepository`。
- テーブル(GORM モデルは `infra/db` に閉じる):
  - `households`: `id uuid PK`、`name varchar(30) not null`、`created_at`、`updated_at`
  - `household_members`: `household_id uuid`、`resident_id uuid`(複合 PK)、`role varchar(16) not null`、`created_at`。`resident_id` に索引。
  - `invitations`: `code varchar(6) PK`、`household_id uuid not null`(索引)、`role varchar(16) not null`、`revoked_at timestamptz null`、`created_at`
  - 外部キーは張らない(世帯・居住者の削除機能が無く、整合は app 層が保つ)。
- 実装上の決定:
  - 読み出しは `household_members` と `residents` を JOIN して、メンバーの表示名を一括で引く(世帯ごとの N+1 にしない)。並びは「オーナー → `created_at` 順」。
  - `Save` は「名前を UPDATE → h に無いメンバーを DELETE → 全メンバーを `ON CONFLICT (household_id, resident_id) DO UPDATE SET role` で UPSERT」。
  - 招待の `Create` は `ON CONFLICT DO NOTHING` + `RowsAffected == 0` で ErrConflict を返す(PostgreSQL は一意制約違反で tx を中断させるため、エラーを起こさずに判定する)。
  - DB から読んだ役割は `ParseRole`、招待の役割は `ParseGrantableRole` で復元し、壊れた値はエラーにする。

- [ ] **Step 1: 失敗するテストを書く**
  - `TestHouseholdRepository_CreateAndFind`: 作成 → `FindByID` でメンバーの表示名・役割まで一致する。
  - `TestHouseholdRepository_NotFound`: 存在しない ID → ErrNotFound。
  - `TestHouseholdRepository_ListByMember`: A が世帯 X・Y に所属、Z には非所属 → `[X, Y]`(作成順)。所属 0 件 → 空スライス(nil ではなく長さ 0、エラーなし)。
  - `TestHouseholdRepository_SaveMembers`: join・役割変更・除外を反映した `Save` 後に `FindByID` が一致する。同じ集約で `Save` を 2 回呼んでも行が増えない。
  - `TestHouseholdRepository_ForUpdateSerializes`: 2 つの goroutine がそれぞれ tx 内で `FindByIDForUpdate` → 別の居住者を `Join` → `Save` → 最終的に両方がメンバーにいる(ロックが無いと片方が消える)。
  - `TestInvitationRepository_DuplicateCodeKeepsTx`: tx 内で同じコードを 2 回 `Create` → 2 回目は ErrConflict。続けて同じ tx で別コードを `Create` できて、コミット後に両方(1 件目と 3 件目)が残る。
  - `TestInvitationRepository_ListUsable`: 3 件発行して 1 件失効 → 未失効の 2 件が発行順で返る。
- [ ] **Step 2: 失敗を確認** — `go test ./internal/infra/db/...` → FAIL。
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 成功を確認** — `go test ./internal/infra/db/...` → PASS。
- [ ] **Step 5: コミット** — `git commit -m "feat(server): 世帯と招待の永続化を追加"`

---

### Task 5: アプリケーション — 世帯サービス

**Files:**
- Create: `server/internal/app/household/service.go`
- Create: `server/internal/app/household/householdtest/fake.go`
- Test: `server/internal/app/household/service_test.go`

**Interfaces:**
- Consumes: Task 4 の `Repository` / `InvitationRepository`、`app.TxRunner`。
- Produces:
  ```go
  type InvitationPreview struct {
      HouseholdName dhousehold.Name
      Role          dhousehold.Role
  }
  func NewService(households Repository, invitations InvitationRepository, tx app.TxRunner) *Service
  func (s *Service) Create(ctx context.Context, actor dresident.Resident, name dhousehold.Name) (dhousehold.Household, error)
  func (s *Service) List(ctx context.Context, actor dresident.ID) ([]dhousehold.Household, error)
  func (s *Service) Rename(ctx context.Context, actor dresident.ID, hid dhousehold.ID, name dhousehold.Name) (dhousehold.Household, error)
  func (s *Service) Leave(ctx context.Context, actor dresident.ID, hid dhousehold.ID) error
  func (s *Service) ChangeRole(ctx context.Context, actor dresident.ID, hid dhousehold.ID, target dresident.ID, role dhousehold.Role) (dhousehold.Household, error)
  func (s *Service) RemoveMember(ctx context.Context, actor dresident.ID, hid dhousehold.ID, target dresident.ID) (dhousehold.Household, error)
  func (s *Service) IssueInvitation(ctx context.Context, actor dresident.ID, hid dhousehold.ID, role dhousehold.Role) (dhousehold.Invitation, error)
  func (s *Service) ListInvitations(ctx context.Context, actor dresident.ID, hid dhousehold.ID) ([]dhousehold.Invitation, error) // 世帯管理が必要
  func (s *Service) RevokeInvitation(ctx context.Context, actor dresident.ID, hid dhousehold.ID, code dhousehold.Code) error
  func (s *Service) PreviewInvitation(ctx context.Context, code dhousehold.Code) (InvitationPreview, error) // 失効済みは ErrConflict
  func (s *Service) Join(ctx context.Context, actor dresident.Resident, code dhousehold.Code) (dhousehold.Household, error)
  ```
  - `householdtest`: `NewHouseholds() *Households`(`Repository` を満たす)、`NewInvitations() *Invitations`(`InvitationRepository` を満たす。`CollideNext(n int)` で次の n 回の `Create` を ErrConflict にできる)。
- 実装上の決定:
  - 更新系はすべて `tx.InTx` の中で `FindByIDForUpdate` → ドメインメソッド → `Save`。読み取り系(`List` / `ListInvitations` / `PreviewInvitation`)は tx を張らない。
  - `IssueInvitation` は `Create` が ErrConflict なら `inv.Code = GenerateCode()` で再採番し、合計 3 回まで試す。3 回とも衝突したら ErrConflict ではない内部エラー(`fmt.Errorf("issue invitation: code collision after 3 attempts")`)を返し、500 にする。
  - `RevokeInvitation` は `FindByCode` → 世帯を引いて `RevokeInvitation` → `Save`。
  - `Join` は `FindByCode` → `RequireUsable` → `FindByIDForUpdate` → `Join` → `Save`。

- [ ] **Step 1: 失敗するテストを書く**(`householdtest` のフェイクと、フェーズ 1 の `passTxRunner` 相当を使う)
  - `TestCreate_ListedForOwner`: 作成した世帯が作成者の `List` に出て、他人の `List` には出ない。
  - `TestRename_NonMemberNotFound_MemberForbidden`
  - `TestLeave_OwnerConflict`: オーナーの退出は ErrConflict で、メンバー構成は変わらない。
  - `TestIssueInvitation_RetriesOnCollision`: `CollideNext(2)` → 成功し、保存された招待は 1 件。`CollideNext(3)` → エラーは ErrConflict でも ErrNotFound でもなく、保存は 0 件。
  - `TestPreviewInvitation`: 有効なら世帯名と役割を返す。失効済みは ErrConflict。存在しないコードは ErrNotFound。
  - `TestJoin`: 有効な viewer 招待で参加 → viewer として加わる。失効済み → ErrConflict でメンバーは増えない。既存メンバーの再参加 → 役割が変わらずエラーなし。
  - `TestRevokeInvitation_OtherHousehold`: 世帯 X のオーナーが、パスに X を指定して世帯 Y の招待を失効しようとする → ErrNotFound。
  - `TestListInvitations_MemberForbidden`
- [ ] **Step 2: 失敗を確認** — `go test ./internal/app/...` → FAIL。
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 成功を確認** — `go test ./internal/app/...` → PASS。
- [ ] **Step 5: コミット** — `git commit -m "feat(server): 世帯と招待のユースケースを追加"`

---

### Task 6: API — 世帯とメンバー

**Files:**
- Modify: `api/openapi.yaml`
- Regenerate: `server/internal/http/api/api.gen.go`(`go generate ./...`)
- Create: `server/internal/http/household_handler.go`
- Modify: `server/internal/http/handler.go`(`NewHandler` に `households *apphousehold.Service` を追加)
- Modify: `server/cmd/mindstock/main.go`(Repository とサービスを配線)
- Test: `server/internal/http/household_handler_test.go`(フェーズ 1 の `handler_test.go` の `do` / `decode` / `wantError` を使う。既存テストのヘルパ名は変えない)

**Interfaces:**
- Consumes: Task 5 の `Service`、フェーズ 1 の `RequireRegistered(ctx)`。
- Produces(OpenAPI。すべて登録必須で、未登録は 403 `not_registered`):

  | メソッド・パス | operationId | リクエスト | 成功 |
  |---|---|---|---|
  | `GET /api/households` | `listHouseholds` | — | 200 `HouseholdList` |
  | `POST /api/households` | `createHousehold` | `HouseholdNameRequest` | 201 `Household` |
  | `PATCH /api/households/{householdId}` | `renameHousehold` | `HouseholdNameRequest` | 200 `Household` |
  | `POST /api/households/{householdId}/leave` | `leaveHousehold` | — | 204 |
  | `PATCH /api/households/{householdId}/members/{residentId}` | `changeMemberRole` | `RoleRequest` | 200 `Household` |
  | `DELETE /api/households/{householdId}/members/{residentId}` | `removeMember` | — | 204 |

  スキーマ:
  ```yaml
  Role:          { type: string, enum: [owner, member, viewer] }
  GrantableRole: { type: string, enum: [member, viewer] }
  Member:        { required: [residentId, displayName, role], residentId: uuid, displayName: string, role: Role }
  Household:     { required: [id, name, myRole, members], id: uuid, name: string, myRole: Role, members: Member[] }
  HouseholdList: { required: [households], households: Household[] }
  HouseholdNameRequest: { required: [name], name: string }
  RoleRequest:   { required: [role], role: GrantableRole }
  ```
  - `myRole` はリクエストした居住者の役割で、サーバが計算する。`members` の並びは Repository の順(オーナー → 参加順)。
  - パスの `householdId` / `residentId` は `format: uuid`。不正な形式は 400。
  - 各操作の 409 の原因は 1 つだけにする: 退出 = オーナー、役割変更・除外 = 対象がオーナー。

- [ ] **Step 1: 失敗するテストを書く**
  - `TestListHouseholds_Empty`: 登録済みで所属 0 件 → 200 `{"households":[]}`(`null` ではない)。
  - `TestCreateHousehold`: 201、`myRole == "owner"`、`members` は自分 1 人。名前が 31 文字 → 400 `validation`。
  - `TestHouseholdEndpoints_Unregistered`: 未登録で `GET /api/households` → 403 `not_registered`。
  - `TestRenameHousehold_NonMember404_Member403`
  - `TestLeaveHousehold`: viewer → 204。オーナー → 409 `conflict`。
  - `TestChangeMemberRole`: `{"role":"owner"}` → 400。対象がオーナー → 409。正常 → 200 で対象の役割が更新されている。
  - `TestRemoveMember`: 正常 → 204、続く `GET /api/households` で消えている。
  - `TestHouseholdID_Malformed`: `PATCH /api/households/not-a-uuid` → 400。
- [ ] **Step 2: 失敗を確認** — `go test ./internal/http/...` → FAIL。
- [ ] **Step 3: 実装する** — OpenAPI を更新し `go generate ./...` を実行してから handler を書く。ドメイン型 → API 型の変換は `household_handler.go` に置く。
- [ ] **Step 4: 成功を確認** — `go test ./... && go vet ./...` → PASS。
- [ ] **Step 5: 起動を確認** — `mise run up` 後に `mise run server` → `curl -s -o /dev/null -w '%{http_code}' localhost:8090/api/households` が `401`。
- [ ] **Step 6: コミット** — `git commit -m "feat(server): 世帯とメンバー管理の API を追加"`

---

### Task 7: API — 招待

**Files:**
- Modify: `api/openapi.yaml` / `api.gen.go`
- Modify: `server/internal/http/household_handler.go`
- Test: `server/internal/http/household_handler_test.go`

**Interfaces:**
- Consumes: Task 5 の招待系メソッド、Task 6 の `Household` スキーマ。
- Produces:

  | メソッド・パス | operationId | リクエスト | 成功 |
  |---|---|---|---|
  | `GET /api/households/{householdId}/invitations` | `listInvitations` | — | 200 `InvitationList` |
  | `POST /api/households/{householdId}/invitations` | `issueInvitation` | `RoleRequest` | 201 `Invitation` |
  | `DELETE /api/households/{householdId}/invitations/{code}` | `revokeInvitation` | — | 204 |
  | `GET /api/invitations/{code}` | `previewInvitation` | — | 200 `InvitationPreview` |
  | `POST /api/invitations/{code}/join` | `joinHousehold` | — | 200 `Household` |

  ```yaml
  Invitation:        { required: [code, role], code: string, role: GrantableRole }
  InvitationList:    { required: [invitations], invitations: Invitation[] }
  InvitationPreview: { required: [householdName, role], householdName: string, role: GrantableRole }
  ```
  - パスの `code` は `type: string`(形式の検証は `NewCode` に任せる。小文字も受けて正規化する)。
  - 409 の原因: プレビューと参加 = 失効済み。

- [ ] **Step 1: 失敗するテストを書く**
  - `TestIssueAndListInvitations`: オーナーが発行 → 201 でコードは 6 文字。一覧に出る。member が一覧 → 403。
  - `TestIssueInvitation_OwnerRole400`
  - `TestRevokeInvitation`: 204 → 一覧から消える → そのコードのプレビューは 409。
  - `TestPreviewInvitation_Normalizes`: 発行されたコードを小文字にして前後に空白を足して(URL エンコード)プレビュー → 200。`IIIIII` → 400。存在しないコード → 404。
  - `TestJoinHousehold`: 別の登録済み居住者が参加 → 200 で `myRole` が招待の役割。同じ人がもう一度参加 → 200 でメンバー数は変わらない。
- [ ] **Step 2: 失敗を確認** — `go test ./internal/http/...` → FAIL。
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 成功を確認** — `go test ./... && go vet ./...` → PASS。`go generate ./... && git diff --exit-code` が差分なし。
- [ ] **Step 5: コミット** — `git commit -m "feat(server): 招待の発行・一覧・失効・プレビュー・参加の API を追加"`

---

### Task 8: web — 世帯一覧・アクティブ世帯・「世帯が必要」画面

**Files:**
- Regenerate: `web/src/api/schema.gen.ts`(`npm run gen:api`)
- Create: `web/src/features/household/activeHousehold.ts`
- Create: `web/src/features/household/roles.ts`
- Create: `web/src/features/household/inviteCode.ts`
- Create: `web/src/features/household/NeedHouseholdPage.tsx`
- Create: `web/src/features/household/CreateHouseholdDialog.tsx`
- Create: `web/src/features/household/JoinCodeDialog.tsx`
- Modify: `web/src/features/session/useSession.ts`、`web/src/app/router.tsx`、`web/src/features/home/HomePlaceholder.tsx`
- Test: `activeHousehold.test.ts`、`inviteCode.test.ts`、`JoinCodeDialog.test.tsx`、`web/src/features/session/startRoute.test.ts`(追記)、`web/src/app/router.test.tsx`(追記)

**Interfaces:**
- Consumes: Task 6・7 の API(`components["schemas"]["Household"]` などの生成型)。
- Produces:
  ```ts
  // activeHousehold.ts
  export const ACTIVE_HOUSEHOLD_KEY = "mindstock.active_household.v1";
  export type Household = components["schemas"]["Household"];
  export function pickActive(households: Household[], storedId: string | null): Household | null; // 一致 → それ / 不一致 → 先頭 / 空 → null
  export function useHouseholds(): UseQueryResult<Household[]>; // queryKey ["households"]、登録済みのときだけ有効
  export function useActiveHousehold(): {
    households: Household[];
    active: Household | null;
    setActive: (id: string) => void; // localStorage に保存し、購読者を再描画する(useSyncExternalStore)
  };
  // pickActive の結果が保存値と違えば、保存値を結果の id に書き直す

  // roles.ts
  export function roleLabel(role: Role): string;       // owner→"オーナー" / member→"編集できる" / viewer→"閲覧のみ"
  export function roleDescription(role: GrantableRole): string; // member→"在庫の補充・消費・商品の追加ができます。" / viewer→"在庫を見ることだけできます。記録は変更できません。"

  // inviteCode.ts
  export function normalizeCode(raw: string): string; // trim + toUpperCase
  export function isValidCode(normalized: string): boolean; // /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/

  // useSession.ts
  export type StartRoute = "/welcome" | "/onboarding" | "/need-household" | "/";
  // startRoute の入力に householdCount?: number を足す。登録済みかつ 0 なら "/need-household"
  // sessionView は households クエリの状態も受け取る(households の読み込み中は loading、失敗は error)
  ```
  - `CreateHouseholdDialog`: props `{ open, onClose, onCreated: (h: Household) => void }`。タイトル「世帯をつくる」、説明「在庫を共有する単位です。あなたがオーナーになります。あとから家族を招待できます。」、候補チップ「わたしの家」「実家」「別荘」「オフィス」(押すと入力欄に入る)、ボタン「この世帯をつくる」(送信中は「作成中…」)。trim 後 1〜30 文字以外は送信できない。
  - `JoinCodeDialog`: props `{ open, onClose, onJoined: (h: Household) => void }`。タイトル「招待コードで参加」、説明「家族や同居人から受け取った6桁のコードを入力してください。」。入力を `normalizeCode` して表示し、6 文字で正しければ `GET /api/invitations/{code}` でプレビュー → 「参加する世帯」+ 世帯名 +「権限：{roleLabel}」。プレビューが取れるまで「参加する」は disabled。エラー文言: 形式不正・400 →「コードが正しくありません」、404 →「招待コードが見つかりません」、409 →「この招待コードは無効です」。
  - `NeedHouseholdPage`: 見出し「まだ世帯がありません」、説明「在庫の管理をはじめるには、世帯をつくるか、招待コードで参加してください。」、ボタン「世帯をつくる」「招待コードで参加」。作成・参加の成功時は `setActive(h.id)` → `["households"]` を無効化 → `/` へ。
  - `HomePlaceholder`: アクティブ世帯の名前を見出しに出し、「設定」ボタンで `/settings` へ(シェルはフェーズ 4)。ログアウトは Task 10 で設定画面へ移す。

- [ ] **Step 1: 失敗するテストを書く**
  - `pickActive`: 保存 ID が一覧にある → その世帯。保存 ID が一覧に無い・`null`・不正文字列 → 先頭。一覧が空 → `null`。
  - `normalizeCode` / `isValidCode`: `" k7m2pq "` → `"K7M2PQ"` で有効。`"K7M2P0"`・`"K7M2P"` は無効。
  - `startRoute`: 登録済みで `householdCount: 0` → `"/need-household"`、`1` → `"/"`。
  - `JoinCodeDialog`: 小文字で入力するとプレビュー API が大文字コードで呼ばれる。409 で「この招待コードは無効です」が出て「参加する」は disabled のまま。
  - `router.test.tsx`: 登録済みで世帯 0 件 → `/need-household` に遷移し「まだ世帯がありません」が出る。世帯 1 件 → ホームに世帯名が出る。既存ケースの `GET` モックは全パスに同じ値を返しているので、パス(`/api/session` / `/api/households`)で分岐させる。
- [ ] **Step 2: 失敗を確認** — `cd web && npm run gen:api && npm test` → FAIL。
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 成功を確認** — `npm test && npm run lint && npm run build` → PASS。
- [ ] **Step 5: コミット** — `git commit -m "feat(web): 世帯一覧とアクティブ世帯、世帯の作成・参加画面を追加"`

---

### Task 9: web — オンボーディングを 4 ステップにする

**Files:**
- Create: `web/src/features/onboarding/OnboardingPage.tsx`(`OnboardingNamePage.tsx` を置き換えて削除)
- Modify: `web/src/app/router.tsx`
- Test: `web/src/features/onboarding/OnboardingPage.test.tsx`(`OnboardingNamePage.test.tsx` の 5 ケースを移して追記)

**Interfaces:**
- Consumes: Task 8 の `useActiveHousehold().setActive`、`POST /api/residents`、`POST /api/households`。
- Produces: `OnboardingPage({ onFinished: (to: "/" | "/need-household") => void })`。ステップと文言(現行の strings.xml のまま):
  1. ようこそ: 「ようこそ、mindstock へ」/「はじめに、かんたんな初期設定をします。表示名を決めれば準備完了。世帯はあとからでもつくれます。」/ 項目「表示名を決める(記録に残る名前)」「世帯をつくる(任意・あとでもOK)」/ ボタン「はじめる」
  2. 表示名: 「お名前を教えてください」/「補充や消費の記録に表示され、家族にも見えます。あとから変更できます。」/ 入力ラベル「表示名」/ ボタン「次へ」(trim 後 1〜100 文字で有効)
  3. 世帯(任意): 「世帯に名前をつけましょう」/「在庫を共有する単位です。まずはあなた1人から。あとで家族を招待できます。今は決めなくても大丈夫です。」/ 候補「わたしの家」「田中家」「自宅」/ ボタン「確認する」と「あとで設定する（スキップ）」
  4. 確認: 「この内容で始めます」/ 表示名・世帯(空なら「—」)/「あなたが世帯のオーナーになります。家族の招待は設定からいつでも。」/ ボタン「mindstock を始める」(送信中「作成中…」)と「修正する」(前のステップへ)
  - 進捗表示「{n} / 4」。ステップは画面内の状態で持ち、URL は `/onboarding` のまま。
  - 確定: 登録 → `["session"]` を無効化 → 世帯名が空なら `onFinished("/need-household")`。空でなければ世帯を作成 → `setActive` → `onFinished("/")`。世帯作成が失敗したら Snackbar「世帯を作成できませんでした」を出して `onFinished("/need-household")`。登録の 409 は現行どおり(「すでに登録されています」+ セッション再取得)。

- [ ] **Step 1: 失敗するテストを書く**
  - 移したケース(表示名の空白で disabled、409 の文言、409 でセッション再取得、409 以外では再取得しない)。
  - 世帯名ありで確定 → `POST /api/residents` → `POST /api/households` の順に呼ばれ、`onFinished("/")`。
  - スキップして確定 → `POST /api/households` は呼ばれず `onFinished("/need-household")`。
  - 登録は成功・世帯作成が 500 → 「世帯を作成できませんでした」が出て `onFinished("/need-household")`。`POST /api/residents` は 1 回だけ。
  - 世帯名が 31 文字なら「確認する」が disabled。
- [ ] **Step 2: 失敗を確認** — `npm test` → FAIL。
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 成功を確認** — `npm test && npm run lint` → PASS。
- [ ] **Step 5: コミット** — `git commit -m "feat(web): オンボーディングに世帯作成と確認のステップを追加"`

---

### Task 10: web — 設定画面(アカウント・世帯・切替・退出)

**Files:**
- Create: `web/src/features/settings/SettingsPage.tsx`
- Create: `web/src/features/settings/RenameDialog.tsx`
- Create: `web/src/features/household/HouseholdSwitcherDialog.tsx`
- Modify: `web/src/app/router.tsx`(`/settings`。表示条件は `/` と同じ: 登録済みかつ世帯 1 件以上)、`web/src/features/home/HomePlaceholder.tsx`(ログアウトを外す)
- Test: `web/src/features/settings/SettingsPage.test.tsx`、`HouseholdSwitcherDialog.test.tsx`

**Interfaces:**
- Consumes: Task 8 の `useActiveHousehold` / `roleLabel` / `CreateHouseholdDialog` / `JoinCodeDialog`、`PATCH /api/residents/me`、Task 6 の API。
- Produces:
  - `RenameDialog({ open, title, label, initial, maxLength, onClose, onSubmit: (value: string) => Promise<void> })`。trim 後 1〜maxLength 文字で保存可能。
  - `HouseholdSwitcherDialog({ open, onClose })`: タイトル「世帯を切り替え」、説明「参加している世帯から選んで切り替えられます。いくつでも持てます。」。各行に世帯名・「{n}人」・自分の役割。選ぶと `setActive` して閉じる。下に「新しい世帯をつくる(空の在庫から始めます)」「招待コードで参加(家族や同居人の世帯に加わる)」。
  - `SettingsPage` の構成:
    - アカウント: 表示名 +「表示名を変更」(RenameDialog、最大 100)。成功で `["session"]` を無効化。
    - 世帯(見出し「世帯」): アクティブ世帯名・「{n}人で共有」・「切り替え」。オーナーなら「世帯名を変更」(RenameDialog、最大 30)。メンバー一覧(Task 11 で操作を付ける。ここでは名前・役割・自分には「あなた」を表示)。オーナーでなければ「家族の招待はオーナー({オーナー名})が行えます。」。オーナーでなければ「この世帯から退出」→ 確認ダイアログ「この世帯から退出しますか? 在庫の共有が解除されます。」(「やめる」/「退出する」)。
    - 「ログアウト」: `auth.signOut()` → `["session"]` を削除 → `/welcome`。
  - 世帯スコープの操作が 404 を返したら `["households"]` を無効化する(除外済み・削除済みの世帯から抜け出すため)。`pickActive` が選び直し、0 件なら `/need-household` へ移る。
  - 退出成功: Snackbar「世帯から退出しました」→ `["households"]` を無効化(`pickActive` が次の世帯を選ぶ)。
  - 後回しにするもの(画面に出さない): 商品マスタ・アーカイブへの導線(フェーズ 3)、下部ナビ / サイドバー(フェーズ 4)、現行の「準備中」バッジ付きの通知・オフライン項目(機能が無いので出さない)。

- [ ] **Step 1: 失敗するテストを書く**
  - オーナーには「世帯名を変更」が出て「この世帯から退出」は出ない。viewer にはその逆で、招待の注記にオーナー名が入る。
  - 世帯名を変更 → `PATCH /api/households/{id}` が trim 済みの名前で呼ばれ、`["households"]` が無効化される。
  - 退出 → 確認 → `POST /api/households/{id}/leave` → `["households"]` が無効化される。
  - 改名が 404 → `["households"]` が無効化される。
  - 切替ダイアログで別世帯を選ぶ → `localStorage` の `mindstock.active_household.v1` がその ID になる。
  - ログアウト → `auth.signOut` が呼ばれ `/welcome` へ。
- [ ] **Step 2: 失敗を確認** — `npm test` → FAIL。
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 成功を確認** — `npm test && npm run lint && npm run build` → PASS。
- [ ] **Step 5: コミット** — `git commit -m "feat(web): 設定画面に表示名・世帯名の変更、世帯切替、退出、ログアウトを追加"`

---

### Task 11: web — メンバー管理と招待

**Files:**
- Create: `web/src/features/household/MemberDialog.tsx`
- Create: `web/src/features/household/InviteDialog.tsx`
- Modify: `web/src/features/settings/SettingsPage.tsx`(メンバー行を押すと MemberDialog、オーナーには「家族を招待」)
- Test: `MemberDialog.test.tsx`、`InviteDialog.test.tsx`

**Interfaces:**
- Consumes: Task 6・7 の API、Task 8 の `roleLabel` / `roleDescription`。
- Produces:
  - `MemberDialog({ open, household, member, onClose })`: タイトル「メンバー」。
    - 対象がオーナー: 注記「世帯のオーナーです。すべての在庫とメンバーを管理できます。」だけを出す。
    - 自分がオーナーでない: 役割を表示し、注記「権限の変更やメンバーの削除はオーナーのみ行えます。」。
    - 自分がオーナーで対象がオーナー以外: 「権限」に「編集できる」/「閲覧のみ」の 2 択(説明文つき)。選ぶと `PATCH .../members/{residentId}`。「世帯から外す」→ 確認「{名前} さんを世帯から外しますか? 共有はすぐに解除されます。」(「やめる」/「外す」)→ `DELETE .../members/{residentId}`。
    - 成功で `["households"]` を無効化。409 は「オーナーの権限は変更できません。」/「オーナーは外せません。」。404 は Task 10 と同じく `["households"]` を無効化。
  - `InviteDialog({ open, household, onClose })`: タイトル「家族を招待」、説明「「{世帯名}」に招待して、在庫を一緒に管理しましょう。コードを送るだけです。」。
    - 「参加したときの権限」: 編集できる / 閲覧のみ(既定は 編集できる)。
    - 有効な招待の一覧(`GET .../invitations`、queryKey `["invitations", householdId]`)。各行にコード・役割・「何度でも使えます」・「コードをコピー」(`navigator.clipboard.writeText`、成功で「コピーしました」)・「失効する」。
    - 0 件なら「まだ招待コードがありません」。発行ボタンは 0 件なら「招待コードを発行」、1 件以上なら「新しいコード」。
    - 発行・失効の成功で `["invitations", householdId]` を無効化。

- [ ] **Step 1: 失敗するテストを書く**
  - オーナーが member を「閲覧のみ」に変更 → `PATCH` が `{ role: "viewer" }` で呼ばれる。
  - 対象がオーナーなら役割の選択肢も「世帯から外す」も出ない。
  - 外す → 確認 →「外す」で `DELETE` が呼ばれる。「やめる」では呼ばれない。
  - 招待: 一覧 0 件で「まだ招待コードがありません」と「招待コードを発行」。閲覧のみを選んで発行 → `POST .../invitations` が `{ role: "viewer" }` で呼ばれ、一覧が再取得される。
  - 失効 → `DELETE .../invitations/{code}` が呼ばれ、一覧が再取得される。
- [ ] **Step 2: 失敗を確認** — `npm test` → FAIL。
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 成功を確認** — `npm test && npm run lint && npm run build` → PASS。
- [ ] **Step 5: コミット** — `git commit -m "feat(web): メンバーの権限変更・除外と、招待の発行・一覧・失効を追加"`

---

### Task 12: 実機確認と申し送り

**Files:**
- Create: `docs/superpowers/plans/2026-11-29-go-react-phase2-followups.md`
- Modify: `docs/superpowers/plans/2026-11-29-go-react-phase1-followups.md`(「フェーズ 2 で対応する」の 2 件に対応済みと書く)

- [ ] **Step 1: 全体の検証** — `cd server && go vet ./... && go test ./...`、`cd web && npm run lint && npm test && npm run build`、`docker build .` がすべて成功する。
- [ ] **Step 2: 実機で確認** — `mise run up`、`mise run server`、`mise run web` で `http://localhost:8080` を開き、次を確認する。フェーズ 1 で未実施だったサインイン通しもここで行う。
  1. サインイン → オンボーディング 4 ステップ → 世帯名ありで確定 → ホームに世帯名が出る。リロードしてもホームに留まる。
  2. 設定: 表示名の変更、世帯名の変更、招待コードの発行・一覧・コピー・失効、2 つ目の世帯の作成と切替。リロード後もアクティブ世帯が保たれる。
  3. 2 つ目の Zitadel アカウント(用意できない場合はこの項目を申し送りに書く): 招待コード(小文字で入力)で参加 → 1 つ目のアカウントで役割変更・除外 → 2 つ目のアカウントで操作すると「世帯が必要」画面へ移る。
  4. ログアウト → ウェルカム画面。
- [ ] **Step 3: 申し送りを書く** — 実機で確認できなかった項目と、レビューで後回しにした項目を `2026-11-29-go-react-phase2-followups.md` に書く。
- [ ] **Step 4: コミット** — `git commit -m "docs: フェーズ 2 の申し送りを追加"`
