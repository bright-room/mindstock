# フェーズ 5(SSE によるリアルタイム反映)実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 世帯内の誰かが在庫・商品・世帯を変えたら、同じ世帯を開いている他のメンバーの画面が、リロードなしで更新されるようにする。

**Architecture:** 更新系のユースケースがコミットした後に、`app` の `Publisher` へイベントを渡す。インプロセスのブローカー(`server/internal/events`)が世帯ごとの購読者へ配り、`GET /api/households/{hid}/events` が `text/event-stream` で流す。web はアクティブ世帯の 1 本だけを購読し、イベントに応じて TanStack Query のクエリを無効化する。イベントは「何が変わったか」だけで、データ本体は含めない。

**Tech Stack:** Go(Gin、oapi-codegen)、React、TanStack Query、`@microsoft/fetch-event-source` 2.0.1

**Spec:** `docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md` §6.6

## Global Constraints

- replica 1 前提。LISTEN/NOTIFY などの分散化はしない(§6.6)。
- 接続維持のコメント行 `: ping` を 25 秒ごとに送る(§6.6)。
- イベント名は `stock.changed` / `product.changed` / `household.changed` / `membership.revoked` の 4 つだけ。data は `{ productId }` か `{}`(§6.6)。
- publish はコミット後だけ。トランザクションの中(`stock.record` の `after` フックなど)からは呼ばない。
- publish は更新のレスポンスを遅らせない。ブローカーの `Publish` はブロックしない。
- 自分の操作のイベントも抑止しない。mutation の `onSuccess` の無効化と重なるが害はない。
- 非メンバーは 404、権限不足は 403、未登録は 403 `not_registered`(既存のエラー変換に従う)。
- 無関係な整形をしない(web に Prettier 設定はない)。コメント・コミットメッセージは日本語。

## 計画で決めたこと(§6.6 が決めていない点)

| 論点 | 決定 |
|---|---|
| エンドポイントの実装 | strict モードの生成ハンドラは 1 イベントごとに flush できないので、gin の生ルートで書く。認証は既存の `d.Auth` と同じグループに置く。イベントの data のスキーマは `openapi.yaml` の components に置き、Go と TS の型を生成する(手書きの二重管理にしない) |
| `membership.revoked` の宛先 | 外された本人の購読だけに送り、その後サーバがその購読を閉じる。`RemoveMember` だけでなく `Leave` でも本人に送る(同じ人の別タブを閉じるため) |
| 居住者の改名 | 履歴やメンバー一覧に名前が出るので、本人が属する全世帯に `household.changed` を送る。web は `household.changed` で名前を含むクエリ(活動・変動履歴)も無効化する |
| 世帯作成・初回登録 | 本人しかいないのでイベントは送らない |
| 遅い購読者 | バッファ(16 件)が溢れたら、その購読を閉じる。web は再接続して世帯のクエリを全部無効化するので取りこぼさない |
| サーバ停止 | `srv.RegisterOnShutdown` でブローカーを閉じ、全ストリームを終わらせる。閉じないと `Shutdown` が 10 秒待って異常終了する |
| 購読と権限確認の順番 | 先に購読してから、メンバーかを確認する。間で外された場合の `membership.revoked` を取りこぼさないため |
| 非表示タブ | `openWhenHidden: true` で接続を保つ。既定(非表示で切って表示で繋ぎ直す)だと、表示のたびに全クエリを無効化して、サムネイルを取り直してしまう |
| フォーカス時の再取得 | `QueryClient` の既定で `refetchOnWindowFocus: false` にする。SSE で足りるため。4a の申し送り(サムネイル)と 4b の申し送り(お知らせシート)はこれで解消する |
| トークン | ライブラリはヘッダを最初の 1 回しか評価しないので、`fetch` オプションで毎回トークンを付ける。接続中のトークン失効では切らない(再接続のときに新しいトークンを使う) |
| 再接続 | ライブラリはサーバが正常にストリームを閉じると再接続しないので、`onclose` で投げて再接続させる。待ち時間は 1 秒から倍々で最大 30 秒。401 は `onUnauthorized` を呼んで止める。403・404 も止める |
| 注入 | 接続関数を `AppContext` に `events` として載せる。Storybook と Vitest は何もしない関数を渡し、本物のストリームを開かない |

### イベントの対応表(サーバ)

| サービス.メソッド | イベント |
|---|---|
| stock.Replenish / Consume / Correct / SetWanted | `StockChanged{Household, Product}` |
| stock.Archive / Unarchive | `ProductChanged{Household, Product}` |
| product.Adopt / AddCustom / ChangeSettings / UploadImage / RemoveImage | `ProductChanged{Household, Product}` |
| household.Rename / ChangeRole / IssueInvitation / RevokeInvitation / Join | `HouseholdChanged{Household}` |
| household.RemoveMember | `HouseholdChanged{Household}` と `MembershipRevoked{Household, Resident: target}` |
| household.Leave | `HouseholdChanged{Household}` と `MembershipRevoked{Household, Resident: actor}` |
| resident.Rename | 本人が属する各世帯に `HouseholdChanged{Household}` |
| household.Create / resident.Register / 読み取り系 | なし |

### 無効化の対応表(web)

既存の `onSuccess` の無効化から作る(買い物リストは `["stocks", hid]` から派生するので、専用のキーはない)。

| イベント | 無効化するキー |
|---|---|
| `stock.changed` | `["stocks", hid]`、`["movements", hid, productId]`、`["activity", hid]` |
| `product.changed` | `["stocks", hid]`、`["products", hid]`、`["movements", hid, productId]`、`["activity", hid]` |
| `household.changed` | `["households"]`、`["session"]`(本人の改名で別タブの表示名を更新するため)、`["invitations", hid]`、`["activity", hid]`、`["movements", hid]` |
| `membership.revoked` | `["households"]` を無効化し、お知らせ「この世帯のメンバーではなくなりました」を出す。一覧から消えると、`pickActive` が先頭の世帯(無ければ世帯選択)へ倒す |
| 再接続(2 回目以降の接続成功) | `queryKey[1] === hid` のクエリすべてと `["households"]` |

## Review Focus

1. **デプロイ時のサーバ停止**: SSE を開いたままでも、停止がすぐ終わる(10 秒待って exit 1 にならない)。→ Task 3 のテスト `TestEvents_ShutdownEndsStream`
2. **外されたメンバー**: 外された人のストリームは `membership.revoked` を受けた直後に閉じ、以降のイベントを受けない。→ Task 1 `TestBroker_RevokedClosesOnlyTarget`、Task 3 `TestEvents_RevokedThenClosed`
3. **遅いクライアント**: 読まないクライアントがいても、更新系のリクエストは止まらない。→ Task 1 `TestBroker_FullBufferClosesSubscription`
4. **トークン切れの再接続**: 401 で無限に再接続しない。→ Task 4 `stops on 401 and calls onUnauthorized`
5. **世帯の切り替え**: 古い世帯のストリームを閉じ、新しい世帯だけを購読する。→ Task 5 `reconnects when the active household changes`

---

### Task 1: イベント型とブローカー

**Files:**
- Create: `server/internal/app/events.go`
- Create: `server/internal/app/apptest/publisher.go`
- Create: `server/internal/events/broker.go`
- Test: `server/internal/events/broker_test.go`

**Interfaces:**
- Produces(`package app`):
  ```go
  type Event interface{ HouseholdID() dhousehold.ID }
  type StockChanged struct{ Household dhousehold.ID; Product dproduct.ID }
  type ProductChanged struct{ Household dhousehold.ID; Product dproduct.ID }
  type HouseholdChanged struct{ Household dhousehold.ID }
  type MembershipRevoked struct{ Household dhousehold.ID; Resident dresident.ID }
  type Publisher interface{ Publish(e Event) }
  ```
- Produces(`package apptest`): `type Recorder struct` に `Publish(app.Event)` と `Events() []app.Event`(ゴルーチン安全)。サービスのテストで使う。
- Produces(`package events`):
  ```go
  func NewBroker() *Broker
  func (b *Broker) Publish(e app.Event)                                   // ブロックしない
  func (b *Broker) Subscribe(hid dhousehold.ID, rid dresident.ID) *Subscription
  func (b *Broker) Shutdown()                                              // 全購読を閉じる。以後の Subscribe は閉じた購読を返す
  type Subscription struct{ /* 非公開 */ }
  func (s *Subscription) Events() <-chan app.Event
  func (s *Subscription) Done() <-chan struct{}                            // 閉じられたら close される
  func (s *Subscription) Close()                                           // 何度呼んでもよい
  ```

- [ ] **Step 1: 失敗するテストを書く**(`broker_test.go`)
  - `TestBroker_DeliversToSameHouseholdOnly`: 世帯 A と B を購読し、`StockChanged{Household: A}` を publish → A だけが受け取り、B の `Events()` は空。
  - `TestBroker_RevokedClosesOnlyTarget`: 世帯 A を居住者 r1・r2 で購読し、`MembershipRevoked{A, r1}` → r1 は受け取って `Done()` が閉じる。r2 は受け取らず開いたまま。その後の `StockChanged{A}` は r2 だけが受ける。
  - `TestBroker_FullBufferClosesSubscription`: 1 購読に読まずに 17 件 publish → publish は全部すぐ戻り(テストに 1 秒のタイムアウト)、購読の `Done()` が閉じている。
  - `TestBroker_ShutdownClosesAll`: 2 購読 → `Shutdown()` → 両方の `Done()` が閉じる。その後の `Subscribe` の `Done()` も閉じている。
  - `TestBroker_CloseUnsubscribes`: `Close()` した購読へ publish してもパニックせず、2 回目の `Close()` も安全。
- [ ] **Step 2: 失敗を確認する** — `cd server && go test ./internal/events/...` → コンパイルエラーで FAIL
- [ ] **Step 3: 実装する** — `sync.Mutex` で `map[dhousehold.ID]map[*Subscription]struct{}` を守る。各購読はバッファ 16 の `chan app.Event` と `done chan struct{}` と `sync.Once`。送信は `select { case ch <- e: default: 閉じる }`。`Events()` のチャネルは close しない(閉じたことは `Done()` で伝える)。`app/events.go` の各型は `HouseholdID()` を値レシーバで実装する。
- [ ] **Step 4: 通ることを確認する** — `cd server && go test -race ./internal/events/... ./internal/app/...` → PASS
- [ ] **Step 5: コミット** — `feat(server): SSE のイベント型と世帯ごとのブローカーを追加`

### Task 2: 更新系のサービスからコミット後に publish する

**Files:**
- Modify: `server/internal/app/stock/service.go`、`server/internal/app/product/service.go`、`server/internal/app/household/service.go`、`server/internal/app/resident/service.go`(各 `NewService` に `pub app.Publisher` を最後の引数で追加)
- Modify: 各サービスの既存テストと `householdtest` / `producttest` / `stocktest` などの組み立て箇所、`server/cmd/mindstock/main.go`(`events.NewBroker()` を作って渡す)
- Test: 各 `service_test.go`

**Interfaces:**
- Consumes: Task 1 の `app.Publisher`、`app.Event` の 4 型、`apptest.Recorder`
- Produces: `appresident.NewService(residents Repository, households apphousehold.Repository, tx app.TxRunner, pub app.Publisher)`(改名時に `ListByMember` で所属世帯を引くため、世帯の Repository を追加する)。他の `NewService` は既存の引数の末尾に `pub app.Publisher` を足すだけ。

- [ ] **Step 1: 失敗するテストを書く** — 上の「イベントの対応表」の行ごとに 1 つ。成功時は `Recorder.Events()` が表のとおり(順番も `HouseholdChanged` → `MembershipRevoked`)、失敗時(権限不足など)は空であることを確かめる。名前の例:
  - `TestReplenish_PublishesStockChanged`、`TestConsume_ForbiddenPublishesNothing`
  - `TestArchive_PublishesProductChanged`
  - `TestRemoveMember_PublishesChangedThenRevoked`(`MembershipRevoked.Resident == target`)
  - `TestLeave_PublishesRevokedForActor`
  - `TestRename_PublishesHouseholdChangedForEachHousehold`(resident。2 世帯に所属 → 2 件)
  - `TestCreate_PublishesNothing`(household)
- [ ] **Step 2: 失敗を確認する** — `cd server && go test ./internal/app/...` → FAIL
- [ ] **Step 3: 実装する** — 公開メソッドで `InTx` が nil を返した後に publish する。世帯 ID はトランザクション内で読んだ集約(`st.Product.HouseholdID`、`p.HouseholdID`、`h.ID`)から取り、クロージャの外の変数に入れておく。`record` / `changeStatus` / `update` の戻り値を、世帯 ID を返す形に変えてよい。サービスが別のサービスをトランザクションの中から呼んでいないこと(ネストした `InTx` で外側より先に publish しないこと)を grep で確認する。
- [ ] **Step 4: 通ることを確認する** — `cd server && go build ./... && go test ./...` → PASS(testcontainers の PG テストを含む)
- [ ] **Step 5: コミット** — `feat(server): 更新系のユースケースがコミット後にイベントを送る`

### Task 3: SSE エンドポイント

**Files:**
- Modify: `api/openapi.yaml`(components/schemas に `ProductEventData { productId: string(uuid) }`(必須)と `EmptyEventData {}` を追加。パスは追加しない)→ `mise run gen`
- Modify: `server/internal/app/household/service.go`(`RequireMember` を追加)
- Create: `server/internal/http/events_handler.go`
- Modify: `server/internal/http/router.go`(`RouterDeps.Events gin.HandlerFunc` を追加し、`d.Auth` のグループに `GET /api/households/:householdId/events` を登録)、`server/cmd/mindstock/main.go`
- Test: `server/internal/http/events_handler_test.go`

**Interfaces:**
- Consumes: Task 1 の `*events.Broker`、`Subscription`、Task 2 の配線
- Produces:
  ```go
  func (s *household.Service) RequireMember(ctx context.Context, actor dresident.ID, hid dhousehold.ID) error // 非メンバーは ErrNotFound
  func NewEventsHandler(households *apphousehold.Service, broker *events.Broker, ping time.Duration) gin.HandlerFunc
  ```
  - 生成型 `api.ProductEventData` / `api.EmptyEventData`(web は `components["schemas"]["ProductEventData"]`)

- [ ] **Step 1: 失敗するテストを書く** — `httptest.NewServer` に、`handler_test.go` と同じ `Authenticate(fakeVerifier{}, svc)` で認証したルータを立て、`bufio.Reader` でストリームを読む。ping は 50ms を渡す。
  - `TestEvents_StreamsStockChanged`: 接続 → `Content-Type: text/event-stream`、`Cache-Control: no-cache`、`X-Accel-Buffering: no` → `broker.Publish(StockChanged{...})` → `event: stock.changed\ndata: {"productId":"<id>"}\n\n` を読める。
  - `TestEvents_SendsPing`: 何も publish せずに `: ping\n\n` を読める。
  - `TestEvents_NonMemberIs404`: 他人の世帯 → 404、本文は `{code:"not_found",...}`。
  - `TestEvents_UnregisteredIs403`: 未登録 → 403 `not_registered`。
  - `TestEvents_RevokedThenClosed`: 外される本人として接続 → `MembershipRevoked` を publish → `event: membership.revoked\ndata: {}` を読んだ後、`io.EOF` になる。
  - `TestEvents_ShutdownEndsStream`: 接続中に `broker.Shutdown()` → 1 秒以内に `io.EOF`。
- [ ] **Step 2: 失敗を確認する** — `cd server && go test ./internal/http/ -run TestEvents` → FAIL
- [ ] **Step 3: 実装する** — 手順: `RequireRegistered` → パスの `householdId` を UUID として解釈(不正は `WriteError` で 400)→ **先に** `broker.Subscribe` して `defer Close()` → `RequireMember`(エラーは `WriteError`)→ ヘッダを書いて `Flush` → `select` で `Events()` / `Done()` / `ticker.C` / `c.Request.Context().Done()` を待つループ。イベントは `event: <名前>\ndata: <JSON>\n\n` を書いて `c.Writer.Flush()`。`main.go` は `srv.RegisterOnShutdown(broker.Shutdown)` と `NewEventsHandler(households, broker, 25*time.Second)`。
- [ ] **Step 4: 通ることを確認する** — `cd server && go vet ./... && go test -race ./...` → PASS
- [ ] **Step 5: コミット** — `feat(server): 世帯のイベントを SSE で流すエンドポイントを追加`

### Task 4: web の接続部分

**Files:**
- Modify: `web/package.json`(`@microsoft/fetch-event-source@^2.0.1` を dependencies に追加)
- Create: `web/src/app/householdEvents.ts`
- Modify: `web/src/app/AppProviders.tsx`(`AppContext` に `events: ConnectHouseholdEvents` を追加)、`web/src/main.tsx`、Storybook の decorator と Vitest のテスト用 Provider(`AppContextProvider` / `AppProviders` を組み立てている箇所すべて。`noopEvents` を渡す)
- Test: `web/src/app/householdEvents.test.ts`

**Interfaces:**
- Consumes: Task 3 の生成型 `components["schemas"]["ProductEventData"]`
- Produces:
  ```ts
  export type HouseholdEvent =
    | { type: "stock.changed"; productId: string }
    | { type: "product.changed"; productId: string }
    | { type: "household.changed" }
    | { type: "membership.revoked" };
  export type HouseholdEventHandlers = { onEvent: (e: HouseholdEvent) => void; onReconnect: () => void };
  export type ConnectHouseholdEvents = (householdId: string, handlers: HouseholdEventHandlers) => () => void; // 戻り値で切断
  export function createHouseholdEvents(getToken: () => Promise<string | null>, onUnauthorized: () => void, fetchImpl?: typeof fetch): ConnectHouseholdEvents;
  export const noopEvents: ConnectHouseholdEvents;
  export function nextRetryDelay(previous: number | null): number; // null→1000、以後倍、上限 30000
  ```

- [ ] **Step 1: 失敗するテストを書く** — `fetchImpl` に偽の fetch を渡し、`ReadableStream` で本文を返す。偽タイマーを使う。
  - `parses events and passes them to onEvent`: `event: stock.changed\ndata: {"productId":"p1"}\n\n` → `onEvent({type:"stock.changed", productId:"p1"})`。知らないイベント名は無視する。
  - `sends a fresh token on every attempt`: 1 回目と 2 回目で `getToken` の値を変え、それぞれの `Authorization` が `Bearer <その値>`。
  - `reconnects after the server closes and calls onReconnect`: 1 回目のストリームが終わる → 1000ms 後に 2 回目 → 2 回目の接続成功で `onReconnect` が 1 回だけ呼ばれる(1 回目の接続では呼ばない)。
  - `stops on 401 and calls onUnauthorized`: 401 → `onUnauthorized` 1 回、2 回目の fetch は起きない。
  - `stops on 404`: 404 → 再試行しない。
  - `disconnect aborts the request`: 戻り値の関数を呼ぶと fetch の `signal.aborted` が true になり、以後再接続しない。
  - `nextRetryDelay`: `null→1000`、`1000→2000`、`16000→30000`、`30000→30000`。
- [ ] **Step 2: 失敗を確認する** — `npm --prefix web test -- householdEvents` → FAIL
- [ ] **Step 3: 実装する** — `fetchEventSource(url, { openWhenHidden: true, fetch: トークンを付けて fetchImpl を呼ぶ関数, onopen, onmessage, onclose, onerror, signal })`。`onopen` は 401 で `onUnauthorized()` してから止める用のエラーを投げ、他の非 2xx も止める用のエラーを投げる。成功時は待ち時間をリセットし、2 回目以降なら `onReconnect()`。`onclose` は再試行用のエラーを投げる。`onerror` は止める用のエラーなら投げ直し(これで止まる)、それ以外は `nextRetryDelay` を返す。URL は `${window.location.origin}/api/households/${id}/events`。`main.tsx` は `createHouseholdEvents(auth.getToken, <createApi に渡しているのと同じ処理>)`。
- [ ] **Step 4: 通ることを確認する** — `npm --prefix web test && npm --prefix web run lint && npm --prefix web run build` → PASS
- [ ] **Step 5: コミット** — `feat(web): 世帯のイベントを受ける SSE 接続を追加`

### Task 5: イベントでクエリを無効化する

**Files:**
- Create: `web/src/app/useHouseholdEvents.ts`
- Modify: `web/src/app/AppShell.tsx`(アクティブ世帯があるときだけ `useHouseholdEvents(active.id)`)、`web/src/main.tsx`(`new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } })`)
- Test: `web/src/app/useHouseholdEvents.test.tsx`

**Interfaces:**
- Consumes: Task 4 の `ConnectHouseholdEvents`(`useApp().events`)、`showNotice`(`web/src/app/notice.ts`)
- Produces: `export function useHouseholdEvents(householdId: string): void`

- [ ] **Step 1: 失敗するテストを書く** — 偽の `events`(渡されたハンドラを取っておき、テストから呼べるもの)と、`invalidateQueries` を spy した `QueryClient` で `renderHook`。
  - `stock.changed invalidates stocks, movements and activity`: 上の「無効化の対応表」どおりのキーで呼ばれる。`product.changed`、`household.changed` も同様に 1 テストずつ。
  - `membership.revoked invalidates households and shows a notice`: `["households"]` の無効化と、`showNotice` に「この世帯のメンバーではなくなりました」。
  - `onReconnect invalidates every query of the household`: `["stocks","h1"]`、`["products","h1","archived"]`、`["households"]` は無効化され、`["stocks","h2"]` はされない。
  - `reconnects when the active household changes`: `householdId` を h1→h2 に変えると、h1 の切断関数が呼ばれ、h2 で接続し直す。アンマウントで h2 も切断される。
- [ ] **Step 2: 失敗を確認する** — `npm --prefix web test -- useHouseholdEvents` → FAIL
- [ ] **Step 3: 実装する** — `useEffect(() => events(householdId, handlers), [events, householdId, queryClient])`。
- [ ] **Step 4: 通ることを確認する** — `npm --prefix web test && npm --prefix web run lint && npm --prefix web run build` → PASS(`AppShell` の既存テストと Story が、本物の接続を開かずに通ること)
- [ ] **Step 5: コミット** — `feat(web): 世帯のイベントで画面のデータを取り直す`

### Task 6: 実機確認と申し送り

**Files:**
- Create: `docs/superpowers/plans/2026-11-29-go-react-phase5-followups.md`
- Modify: `docs/superpowers/plans/2026-11-29-go-react-phase4a-followups.md` と `...phase4b-followups.md` の「フェーズ 5 で対応する」に、対応済みと書き足す

- [ ] **Step 1: 全体の確認** — `cd server && go vet ./... && go test -race ./...`、`npm --prefix web test && npm --prefix web run lint && npm --prefix web run build` → すべて PASS
- [ ] **Step 2: 手元で通す** — `mise run up`、`DATABASE_URL=...mindstock_go mise run server`、`mise run web`。同じアカウントで 2 つのタブを開き、片方で補充すると、もう片方の在庫ホームと履歴が数秒以内に変わることを確かめる。`curl -N -H "Authorization: Bearer <token>" localhost:8090/api/households/<hid>/events` で `: ping` が 25 秒ごとに届くこと、サーバを Ctrl-C で止めるとすぐ終了することも確かめる。トークンを取れずに確かめられなかった項目は、申し送りに未確認と書く。
- [ ] **Step 3: 申し送りを書く** — 計画で決めたこと(表)のうち実装と違ったもの、未確認の項目、後回しにしたもの(複数 replica での分散化は §6.6 どおり拡張点として残す)。
- [ ] **Step 4: コミット** — `docs: フェーズ 5 の申し送りを追加`
