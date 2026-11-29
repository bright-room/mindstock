# フェーズ 6(Kotlin の削除と規約・仕様書の書き換え)実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Kotlin 一式と、それに依存する設定・CI・過去文書を消し、CLAUDE.md・`.claude/rules/*`・`docs/specs`・`docs/knowledge`・README を Go + React の実装に合わせて書き直す。

**Architecture:** コードの振る舞いは変えない。削除(Task 1・2)→ 規約(Task 3・4)→ 仕様書(Task 5〜9)の順に進める。規約と仕様書は、現行の Go / React のコードと `api/openapi.yaml` を正本として書く(Kotlin 版の記述を言い換えるのではない)。

**Tech Stack:** Go(Gin、GORM、oapi-codegen)、React(Vite、TanStack Query/Router、Radix UI、Tailwind v4、lucide-react、Storybook、Vitest)、GitHub Actions

**Spec:** `docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md` §6.2・§6.3〜6.9・§7 の 6

## Global Constraints

- 削除対象の Kotlin 一式: `domain/` `rpc/` `shared/` `backend/` `frontend/` `build-logic/` `kotlin-js-store/` `gradle/` `build.gradle.kts` `settings.gradle.kts` `gradle.properties` `gradlew` `gradlew.bat`(§6.2)。
- サーバ・web のコードの振る舞いは変えない。`server/` と `web/` は、この計画では触らない。
- 本番切替の準備(フェーズ 1 申し送りの「フェーズ 6(本番切替)までに対応する」6 項目)は含めない。続くフェーズ 7 で別に計画する(ユーザ決定)。
- Kotlin 時代の過去文書は削除する。履歴は Git に残る(ユーザ決定)。
- `docs/specs` と `docs/knowledge` は両方書き換える。specs は Go の型・REST エンドポイント・GORM テーブルに合わせる。knowledge は実装の名前(型名・ファイル名・エンドポイント)を出さず、業務の言葉だけで書く(ユーザ決定)。
- 文書はすべて日本語。コミットメッセージも日本語で、issue/PR 番号を書かない。
- 自分の変更に関係の無い整形をしない。

## 計画で決めたこと

| 論点 | 決定 |
|---|---|
| `.claude/hooks/format-kotlin.sh` | 削除し、`.claude/settings.json` の `hooks` も消す。Go / TS の自動整形フックは足さない(求められていない) |
| `docker/postgres-init.sh` の `mindstock_test` | Go のテストは testcontainers を使い、この DB を使わないので消す。`zitadel` の DB とユーザは残す |
| `docker/zitadel-init.sh` の名前(`mindstock-backend` / `mindstock-frontend`) | 変えない。Zitadel 上の既存の設定とずれるため |
| renovate | `github>bright-room/renovate-config:kotlin` を `:go` と `:typescript` に置き換える(どちらも上流に存在することを確認済み) |
| CI | `lint` / `test-backend` / `test-frontend` / `integration-test` の 4 ジョブを消す。`server` / `web` / `image` はそのまま。冒頭の concurrency コメントから setup-gradle の行を消す |
| `.gitleaksignore` | 触らない。消す文書のコミットは履歴に残るため |
| `docs/known-issues.md` | 2 件とも解決済みなので、移さずに消す |
| 残す docs | `docs/specs/` `docs/knowledge/` と、`docs/superpowers/` の `2026-11-29-go-react-*` の計画・設計書だけ |
| ローカル DB | `mindstock` DB に Kotlin 版の表が残っている環境向けに、README に「`docker compose down -v` で作り直すか `DATABASE_URL` で別 DB を指す」と書く。コードの既定値は変えない |
| rules のファイル構成 | Kotlin 版の 13 本を消し、下の 7 本を新設する(Task 3) |

## Review Focus

- **消し忘れ**: 削除後も `gradle` / `kotlin` / `Kotlin` / `.kt` / `Exposed` / `Ktor` / `kotlinx` / `Compose` / `RPC` の語が、残す文書や設定に残っていると、次の作業者が存在しない物を探す。各タスクの検証で `git grep` する。
- **規約が実コードと食い違う**: rules に書いた型名・パッケージ名・関数名・ファイル配置が実在しないと、規約そのものが誤った参照元になる。rules と specs に出す識別子は、書いた後に `git grep` で実在を確かめる。
- **仕様書の振る舞いが Go 版と違う**: Kotlin 版から意図して変えた振る舞い(下の一覧)が、specs に Kotlin 版のまま残る。
- **CI の壊れ**: ジョブを消した後の `ci.yml` が YAML として壊れている、または `needs:` が消したジョブを指している。actionlint で確かめる。
- **フロントのビルドが Kotlin の残骸に依存している**: `.dockerignore` から消した行が、実は Go / web のビルド入力を除外していた。`docker build .` で確かめる。

### Kotlin 版から意図して変えた振る舞い(specs に反映する)

各フェーズの申し送りの「ユーザ決定」「ユーザ確認済みの判断」「仕様として残した既知事項」が正本。主なもの:

- owner の付与・譲渡はできない(作成者 1 人固定)。失効した招待コードはプレビューで 409。招待一覧 API がある。再参加は no-op。非メンバーは 404、権限不足は 403(フェーズ 2)。
- viewer は商品追加・補充・消費・訂正・手動希望をすべてできない(フェーズ 3・4b)。
- アーカイブ・復元・アーカイブ済み一覧(フェーズ 4a)。訂正は上書き、訂正時刻はサーバ、アーカイブ済みも訂正可。履歴は新しい順でページング無し(フェーズ 4a)。
- 買い物サマリは `need` で数える。活動履歴は訂正後の数量で「 · 訂正済」を付ける(フェーズ 4b)。
- 派生値(正味数量・在庫状態・消費予測)はサーバで計算して返す。お知らせはクライアントで導出(§6.5)。
- RPC/WebSocket は廃止し REST + SSE(§6.5・6.6)。

---

### Task 1: Kotlin 一式と、それに依存する設定・CI を消す

**Files:**
- Delete: Global Constraints の Kotlin 一式、`.claude/hooks/format-kotlin.sh`
- Modify: `.claude/settings.json`、`mise.toml`、`.dockerignore`、`.gitignore`、`.editorconfig`、`renovate.json`、`docker/postgres-init.sh`、`.github/workflows/ci.yml`、`.github/CONTRIBUTING.md`(Kotlin / Gradle の記述があれば)

- [ ] **Step 1: 削除する**

`git rm -r` で Kotlin 一式とフックを消す。

- [ ] **Step 2: 設定を直す**

- `.claude/settings.json`: `hooks` を消す(`$schema` だけ残す)。
- `mise.toml`: `java` と `backend` / `frontend` タスクを消す。`[env]` のコメントから `mindstock_test` / `TestDatabase` / `application.yaml` の記述を消し、Go サーバの実際(`server/internal/config/config.go` の既定値と `STORAGE_*` の扱い)に合わせる。
- `.dockerignore`: `.gradle` `.kotlin` `build-logic` `gradle` `kotlin-js-store` `backend` `domain` `frontend` `rpc` `shared` `*.gradle.kts` `gradlew` `gradlew.bat` `gradle.properties` を消す。`**/build` は残す。
- `.gitignore`: `### gradle ###` と `### kotlin ###` の節を消す。`### KMP / Kotlin / local-dev ###` の見出しを `### local-dev ###` にする(中身は残す)。
- `.editorconfig`: `[{*.kt,*.kts}]` の節を消す。
- `renovate.json`: `:kotlin` を `github>bright-room/renovate-config:go` と `github>bright-room/renovate-config:typescript` に置き換える。
- `docker/postgres-init.sh`: `CREATE DATABASE mindstock_test;` を消す。
- `ci.yml`: 計画で決めたとおり 4 ジョブと gradle のコメントを消す。

- [ ] **Step 3: 検証する**

Run:
```bash
git grep -n -i -E 'gradle|kotlin|\.kts?\b|ktlint|spotless|mindstock_test' -- ':!docs' ':!.gitleaksignore'
```
Expected: 出力なし。

Run: `cd server && go vet ./... && go test ./... && golangci-lint run ./...`
Expected: すべて成功。

Run: `cd web && npm ci && npm run lint && npm test && npm run build`
Expected: すべて成功。

Run: `docker build .`
Expected: 成功。

Run: `actionlint`(無ければ `go run github.com/rhysd/actionlint/cmd/actionlint@latest`)
Expected: エラーなし。

- [ ] **Step 4: Commit**

```bash
git commit -m "chore: Kotlin 一式と Gradle 向けの設定・CI ジョブを削除する"
```

---

### Task 2: Kotlin 時代の過去文書を消す

**Files:**
- Delete: `docs/ref/`、`docs/2026-06-13-release-audit.md`、`docs/known-issues.md`、`docs/superpowers/fidelity/`、`docs/superpowers/ui-mock/`、`docs/superpowers/specs/` と `docs/superpowers/plans/` のうち `2026-11-29-go-react-` で始まらないもの(`docs/superpowers/specs/2026-05-31-mindstock-full-replace-design/` を含む)

- [ ] **Step 1: 削除する**

- [ ] **Step 2: 残した文書から消した文書へのリンクが無いことを確かめる**

Run:
```bash
git grep -n -E 'docs/ref|release-audit|known-issues|superpowers/(fidelity|ui-mock)|specs/2026-0[5-6]|plans/2026-0[5-6]' -- docs README.md CLAUDE.md .claude
```
Expected: 次の 2 行以外は出力なし。
- `2026-11-29-go-react-full-replace-design.md` の通知の行(旧 `2026-06-13-stock-alert-notifications-design.md` を指す): 参照先を `docs/specs/inventory.md` に変える(通知の規則は Task 8 で inventory.md に移す)。
- `2026-11-29-go-react-ui-design.md` の「`docs/ref` の clay 調への寄せ」(非ゴールの記述): `docs/ref` のパスを外し「旧 Kotlin 版モックの clay 調への寄せ」とする。

- [ ] **Step 3: Commit**

```bash
git commit -m "docs: Kotlin 時代の計画・設計書・モック・監査文書を削除する"
```

---

### Task 3: `.claude/rules/*` を Go / React 版に書き換える

**Files:**
- Delete: `.claude/rules/` の既存 13 本
- Create(frontmatter の `paths` も記す):

| ファイル | `paths` | 中身 |
|---|---|---|
| `server-architecture.md` | `server/**/*.go` | 層(`domain` / `app` / `infra` / `http` / `events`)と依存方向 `http → app ← infra`、domain は横断。サービスは薄い orchestration。トランザクションはサービスが張り、ネストは外側に参加する。publish はコミット後だけ。Repository の interface は `app` に、実装は `infra/db`、外部境界(S3・JWKS)は `infra/storage` / `infra/auth`。GORM モデルを `infra/db` に閉じ込める。DI は `cmd/mindstock/main.go` の手書きコンストラクタ注入 |
| `server-domain.md` | `server/internal/domain/**/*.go` | リッチドメイン(正味数量・在庫状態・予測・権限・招待の有効性は domain)。集約は object graph。値オブジェクト(ID・数量・名前・JAN は型付き、生成時に検証)、公開 API で生の `string` / `int` を引き回さない。区分の判定は型のメソッドで表し、外側で `==` 比較しない。不変更新はコンストラクタ関数で新しい値を作る。テーブルの写しにしない |
| `error-handling.md` | `server/**/*.go` | 単一値の検索は `(T, error)`、不在は `domain.ErrNotFound` 系。「nil の `*T` かつ nil エラー」を返さない。導入が要るなら事前にユーザ承認。ドメインエラー → HTTP の変換は `server/internal/http/errors.go` の 1 か所(404/403/400/409、未登録は 403 `not_registered`)、レスポンスは `{ code, message }`。非メンバー 404・権限不足 403 |
| `server-http-api.md` | `api/openapi.yaml`、`server/internal/http/**/*.go` | `api/openapi.yaml` が正本。`mise run gen` で Go(oapi-codegen strict)と TS(openapi-typescript)を再生成し、生成物をコミットする(CI が差分を検査する)。SSE だけは gin の生ルート。派生値はサーバで計算して返す |
| `web-architecture.md` | `web/src/**/*.{ts,tsx}` | `features/<ctx>/` に画面・hooks、`app/` にシェル・ルーティング・認証・SSE、`api/` に生成型と openapi-fetch クライアント。サーバ状態は TanStack Query、mutation 成功時に無効化、SSE のイベントで無効化。ドメインロジックを TS に複製しない。アプリ共通の通知は `app/notice.ts` の `showNotice`。依存は `AppContext` 経由で注入し、テスト・Story は差し替える |
| `web-ui.md` | `web/src/ui/**`、`web/src/theme/**`、`web/**/*.stories.tsx` | 部品は `web/src/ui/` の自前層(Radix UI + Tailwind v4 + lucide-react)。MUI は使わない。デザイントークンは `web/src/theme/index.css`。部品と画面は Storybook の Story を持ち、見た目の確認に使う。UI 設計書 `docs/superpowers/specs/2026-11-29-go-react-ui-design.md` に従う |
| `testing.md` | `server/**/*_test.go`、`web/**/*.test.{ts,tsx}` | 意味のあるテストだけ書く(Kotlin 版 `testing.md` の方針を引き継ぐ)。Go: DB・S3 は testcontainers(`infra/db/dbtest`)、サービスは fake と pg の両方。web: Vitest + Testing Library。push 前に `go vet` / `go test -race` / `golangci-lint run` と `npm run lint` / `npm test` を流す |

各ファイルは既存と同じ `## Rule` / `## Why` / `## How to apply` / `## 関連` の形にする。Kotlin 版の rules から、言語に依らない理由づけ(なぜリッチドメインか、なぜ nullable を避けるか等)は引き継ぐ。

- [ ] **Step 1: 各 rule の対象コードを読む**

上の表の「中身」を、実在するコードで裏づけてから書く(例: トランザクションのヘルパー名、`errors.go` の対応表、`AppContext` の型名)。表と実コードが食い違ったら、実コードに合わせて書き、食い違いを報告に残す。

- [ ] **Step 2: 13 本を消して 7 本を書く**

- [ ] **Step 3: 識別子の実在を確かめる**

rules に書いたバッククォートの識別子・パスを 1 つずつ `git grep` し、すべてヒットすることを確かめる。

Run: `git grep -n -i -E 'kotlin|\.kt\b|exposed|ktor|compose|@Rpc|kotlinx' -- .claude`
Expected: 出力なし。

- [ ] **Step 4: Commit**

```bash
git commit -m "docs: .claude/rules を Go と React の規約に書き換える"
```

---

### Task 4: CLAUDE.md・README・CONTRIBUTING を書き換える

**Files:**
- Modify: `CLAUDE.md`、`README.md`、`.github/CONTRIBUTING.md`(開発手順の記述があれば)

- [ ] **Step 1: CLAUDE.md を書き換える**

- 冒頭: Go(Gin + GORM)サーバと React SPA を OpenAPI で繋ぐ構成。
- 技術スタック: 設計書 §4「決定事項」の表にあるもの(バージョンは `server/go.mod` / `web/package.json` を参照と書く)。
- 構成: §6.2 のディレクトリ図を実在のものに合わせて短く。
- 主要コマンド: `mise run up` / `mise run server` / `mise run web` / `mise run gen`、`go test ./...`・`golangci-lint run ./...`(server)、`npm test`・`npm run lint`・`npm run build`・`npm run storybook`(web)、`docker build .`。
- 絶対に守る原則: 1 層責務と依存方向、2 nullable 戻り値の禁止(Go 版: 「nil, nil」を返さない・不在はエラー・導入には事前承認)、3 リッチドメイン、4 `api/openapi.yaml` が正本で生成物を手で直さない。`@Rpc` の原則は消す。
- 「コミュニケーション言語」節はそのまま残す。

- [ ] **Step 2: README を書き換える**

Zitadel の自動セットアップの説明は残し、起動手順・環境変数表・トラブルシュートを Go / web に合わせる(`application.yaml`・`DB_JDBC_URL`・`generateAuthConfig`・Flyway・P6-0 の節を消す)。環境変数は設計書 §6.8 の表と `server/internal/config/config.go` に合わせる。計画で決めたローカル DB の注意を足す。

- [ ] **Step 3: 検証する**

Run: `git grep -n -i -E 'gradle|kotlin|exposed|ktor|compose multiplatform|kotlinx|application\.yaml|flyway|wasm' -- CLAUDE.md README.md .github`
Expected: 出力なし。

書いたコマンドを実際に流して成功することを確かめる(`mise run gen` の後に `git status` が clean)。

- [ ] **Step 4: Commit**

```bash
git commit -m "docs: CLAUDE.md と README を Go と React の構成に書き換える"
```

---

### Task 5〜9: 仕様書と業務整理を書き換える

5 タスクとも同じ手順で、対象ファイルだけが違う。

| Task | specs | knowledge | 照合するコード |
|---|---|---|---|
| 5 | `resident.md`、`session.md` | `resident.md`、`session.md` | `domain/resident`、`app/resident`、`http/middleware.go`、`infra/auth`、`web/src/app/auth.ts` |
| 6 | `household.md` | `household.md` | `domain/household`、`app/household`、`http/household_handler.go`・`invitation_handler.go` |
| 7 | `catalog.md`、`barcode.md` | `catalog.md`、`barcode.md` | `domain/catalog`・`domain/barcode`、`app/catalog`、`http/catalog_handler.go` |
| 8 | `inventory.md` | `inventory.md` | `domain/product`・`domain/stock`、`app/product`・`app/stock`、`http/product_handler.go`・`stock_handler.go`、`infra/storage`、`events/` |
| 9 | `overview.md` | `README.md` | 設計書 §6、Task 3 の rules |

(パスは `server/internal/` 起点。エンドポイントとスキーマはすべて `api/openapi.yaml` で照合する。)

- [ ] **Step 1: specs を書き換える**

- 「ユースケース」は振る舞いを Go 版に合わせる。Review Focus の「意図して変えた振る舞い」と、各フェーズ申し送りの「ユーザ決定」「仕様として残した既知事項」を反映する。
- 「RPC インターフェース」節を「API」節に置き換え、`api/openapi.yaml` のメソッド・パス・主なリクエスト/レスポンス・エラー応答を表で書く。SSE を使う集約は、発行するイベントも書く。
- 「データモデル」は Go の集約・値オブジェクト・区分の型名で書く。「DB テーブル(Exposed 定義)」は `infra/db` の GORM モデルに合わせて書き直す。
- 「エラー・例外」は、ドメインエラーと HTTP ステータス・`code` の対応で書く。
- Task 8 だけ: 在庫アラート(お知らせ)の規則を UC として足す。クライアントで導出し、在庫切れ・残りわずか・消費予測 5 日以内を対象に先頭 6 件、既読管理なし(4b 申し送り「仕様として残した既知事項」と `web/src/features/notification/` で照合)。
- 「制約事項・要確認」は、Go 版で解消したものを消し、申し送りの未対応項目のうち仕様に関わるものを足す。
- Task 9 の `overview.md` は、技術スタック・構成・層・認証・リアルタイム反映を設計書 §4・§6 に合わせて書き直し、各 spec へのリンク表は残す。

- [ ] **Step 2: knowledge を書き換える**

型名・ファイル名・エンドポイント名・ライブラリ名を出さず、用語・業務イベント・業務ルール・設計判断を業務の言葉で書く。業務ルールは specs と一致させる。Task 9 の knowledge `README.md` は、ファイル対応表を残し、Kotlin への言及だけ直す。

- [ ] **Step 3: 検証する**

Run(対象ファイルだけ):
```bash
git grep -n -i -E 'kotlin|exposed|ktor|compose|kotlinx|rpc|websocket|\.kt\b|data class|sealed|gradle' -- <対象の specs と knowledge>
```
Expected: 出力なし。

specs に書いたバッククォートの識別子(型名・パス・`code`)を 1 つずつ `git grep` し、`server/` `web/` `api/` に実在することを確かめる。knowledge に `server/` の型名(`ProductID` 等)が出ていないことを確かめる。

- [ ] **Step 4: Commit**

```bash
git commit -m "docs: <ドメイン> の仕様書と業務整理を Go 版に合わせて書き換える"
```

---

### 最後に: ブランチ全体の確認

- [ ] Run: `git grep -n -i -E 'gradle|kotlin|exposed|ktor|kotlinx|@Rpc' -- ':!docs/superpowers' ':!.gitleaksignore'`
  Expected: 出力なし。
- [ ] Task 1 Step 3 の server / web / docker / actionlint をもう一度流し、すべて成功する。
- [ ] 申し送り `docs/superpowers/plans/2026-11-29-go-react-phase6-followups.md` を書く(rules・specs で実コードと食い違っていた点、確かめられなかった点、フェーズ 7 に回す項目の一覧)。
