# 複数レプリカ対応(イベントバス + AutoMigrate 直列化)Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** どの Pod で発行したイベントも全 Pod の SSE 購読者に届き、同時起動しても AutoMigrate が競合しないようにして、複数レプリカで動かせるようにする。

**Architecture:** 既存の `events.Broker`(プロセス内配信)はそのまま残し、`app.Publisher` の実装を新しい `events.Relay` に替える。Relay は `app.Event` を JSON にしてメッセージ基盤へ送り、基盤から受けたものを Broker へ流す。メッセージ基盤は `events.MessageBus`(送る/購読するの 2 メソッド)で抽象化し、NATS 実装は `infra/eventbus` に閉じ込める。

**Tech Stack:** Go / `github.com/nats-io/nats.go` v1.56.0 / testcontainers-go v0.45.0(`modules/nats` を追加)/ Postgres advisory lock

**Spec:** `docs/superpowers/specs/2026-12-05-multi-replica-event-bus-design.md`

## Global Constraints

- NATS の型・名前を `app` / `http` / `events` / 設定名に出さない。NATS を知るのは `server/internal/infra/eventbus` と `compose.yml` だけ(`main.go` は `eventbus.Open` を呼ぶだけ)。
- 設定は `EVENT_BUS_URL`。既定値 `nats://localhost:4222`。URL のスキームで実装を選び、未対応スキームは起動エラー。認証は URL に含める。
- core NATS のみ(JetStream は使わない)。
- `app` の各 Service と `http` の SSE ハンドラ(`events_handler.go`)は変更しない。
- `app.Publisher.Publish` は呼び出し元をブロックしない契約を守る。送信失敗はログだけ。
- コード・コメント・コミットメッセージは日本語。コミットに issue/PR 番号を書かない。
- テストは標準 `testing`。並行処理を触るので `go test -race` も流す。

## Review Focus

1. **基盤の接続断のあいだに流れたイベント** — 断と再接続のたびに、その Pod の SSE 購読が全部閉じられ、web が再接続して取り直すこと(Task 2 の `TestRelay_InterruptClosesLocalSubscriptions`、Task 3 で NATS の断/再接続ハンドラから interrupt が呼ばれる配線)。
2. **形式の壊れたメッセージや未知の type が届く**(将来の版の Pod が混在するローリングアップデート)— ログして捨て、購読は生き続けること(Task 1 `TestDecode_UnknownType`、Task 2 `TestRelay_IgnoresBrokenMessage`)。
3. **自 Pod の発行が二重配信されない** — Relay.Publish はローカルへ直接配らず、基盤経由で 1 回だけ届くこと(Task 2 `TestRelay_PublishGoesThroughBusOnly`)。
4. **2 Pod 間で `MembershipRevoked` が本人だけに届き、その購読が閉じる**(Task 3 `TestNATS_CrossInstanceDelivery`)。
5. **空の DB に複数 Pod が同時に起動する** — AutoMigrate がエラーにならないこと(Task 4 `TestOpen_ConcurrentMigrate`)。

---

## File Structure

- Create `server/internal/events/codec.go` — `app.Event` ⇔ JSON
- Create `server/internal/events/relay.go` — `MessageBus` interface と `Relay`(`app.Publisher` 実装)
- Modify `server/internal/events/broker.go` — `DisconnectAll()` を追加
- Create `server/internal/infra/eventbus/eventbus.go` — `Open(url)`(スキームで実装を選ぶ)と `Conn` interface
- Create `server/internal/infra/eventbus/nats.go` — NATS 実装
- Modify `server/internal/infra/db/db.go` — advisory lock で AutoMigrate を直列化
- Modify `server/internal/config/config.go` — `EventBusURL`
- Modify `server/cmd/mindstock/main.go` — 配線
- Modify `compose.yml` / `mise.toml` — ローカル NATS
- Modify `.claude/rules/server-architecture.md` — 層図・イベント発行の節

---

### Task 1: イベントの JSON 変換(codec)

**Files:**
- Create: `server/internal/events/codec.go`
- Test: `server/internal/events/codec_test.go`(package `events` の内部テスト)

**Interfaces:**
- Produces: `func encode(e app.Event) ([]byte, error)` / `func decode(b []byte) (app.Event, error)`(非公開。Task 2 の Relay が使う)
- 形式: `{"type":"stock.changed","household":"<uuid>","product":"<uuid>"}`。type は `stock.changed` / `product.changed` / `household.changed` / `membership.revoked`(SSE のイベント名と同じ文字列)。`product` は Stock/ProductChanged のみ、`resident` は MembershipRevoked のみ(`omitempty`)。

- [ ] **Step 1: 失敗するテストを書く**

`TestCodec_RoundTrip`: 4 種類それぞれ(ID は `uuid.New()`)を `encode` → `decode` し、元の値と `==` で一致すること(テーブル駆動)。
`TestDecode_UnknownType`: `{"type":"foo.bar","household":"<uuid>"}` で `decode` がエラーを返すこと。
`TestDecode_Broken`: `[]byte("{")` と、`household` が UUID でない JSON でエラーを返すこと。
`TestEncode_UnknownEvent`: テスト内で定義した `app.Event` 実装を渡すとエラーを返すこと。

- [ ] **Step 2: 失敗を確認**

Run: `cd server && go test ./internal/events/ -run 'Codec|Decode|Encode'`
Expected: FAIL(`encode` / `decode` が未定義)

- [ ] **Step 3: `codec.go` を実装する**

非公開の `wireEvent` struct(`Type string` / `Household uuid.UUID` / `Product *uuid.UUID` / `Resident *uuid.UUID`、json タグ上記)を介して型 switch で変換する。

- [ ] **Step 4: 通ることを確認**

Run: `cd server && go test ./internal/events/`
Expected: PASS

- [ ] **Step 5: コミット**

```bash
git add server/internal/events/codec.go server/internal/events/codec_test.go
git commit -m "feat(events): イベントをメッセージ基盤で運ぶための JSON 変換を追加"
```

---

### Task 2: MessageBus 抽象と Relay

**Files:**
- Create: `server/internal/events/relay.go`
- Modify: `server/internal/events/broker.go`(`DisconnectAll` 追加)
- Test: `server/internal/events/relay_test.go`(package `events_test`)、`broker_test.go` に 1 件追加

**Interfaces:**
- Consumes: Task 1 の `encode` / `decode`
- Produces:

```go
// MessageBus は Pod 間でイベントを運ぶメッセージ基盤。実装は infra に置く。
type MessageBus interface {
	// Publish は topic へ payload を送る。呼び出し元を長くブロックしない。
	Publish(topic string, payload []byte) error
	// Subscribe は topic を購読する。onMessage は届いたメッセージごとに、
	// onInterrupt は取りこぼしがありえるとき(接続断・再接続)に呼ばれる。
	Subscribe(topic string, onMessage func(payload []byte), onInterrupt func()) (unsubscribe func() error, err error)
}

// Topic は世帯イベントを運ぶ topic 名。
const Topic = "mindstock.household-events"

func NewRelay(bus MessageBus, local *Broker) *Relay
func (r *Relay) Publish(e app.Event)      // app.Publisher。encode → bus.Publish。失敗は slog.Error のみ
func (r *Relay) Start() error             // bus.Subscribe(Topic, ...)。届いたものを decode → local.Publish。decode 失敗は slog.Warn して捨てる。onInterrupt → local.DisconnectAll()
func (r *Relay) Stop() error              // unsubscribe を呼ぶ。Start 前なら何もしない

// Broker に追加:
// DisconnectAll は今ある購読を全部閉じる。Shutdown と違い、以後の Subscribe は受け付ける。
func (b *Broker) DisconnectAll()
```

- [ ] **Step 1: 失敗するテストを書く**

`relay_test.go` にテスト用の `fakeBus`(`Publish` で記録し、Subscribe 済みなら同じ goroutine で `onMessage` を呼ぶ。`interrupt()` で `onInterrupt` を呼ぶ。`deliverRaw([]byte)` で任意のバイト列を流せる)を置く。

- `TestRelay_DeliversThroughBus`: `Start` 後に `Publish(app.StockChanged{...})` すると、同じ世帯の購読に届くこと。
- `TestRelay_PublishGoesThroughBusOnly`: `Start` していない Relay で `Publish` しても購読には何も届かず、fakeBus には 1 件記録されること。
- `TestRelay_IgnoresBrokenMessage`: `deliverRaw([]byte("{"))` の後でも購読は閉じず、続く正しいメッセージが届くこと。
- `TestRelay_InterruptClosesLocalSubscriptions`: `interrupt()` で既存購読の `Done()` が閉じ、その後の `Subscribe` + メッセージは届くこと。
- `TestRelay_PublishErrorDoesNotPanic`: `Publish` がエラーを返す bus でも `Relay.Publish` が戻ること。
- `broker_test.go`: `TestBroker_DisconnectAllKeepsAccepting` — `DisconnectAll` で既存購読が閉じ、その後の購読は閉じていないこと。

- [ ] **Step 2: 失敗を確認**

Run: `cd server && go test ./internal/events/`
Expected: FAIL(`NewRelay` / `DisconnectAll` が未定義)

- [ ] **Step 3: `relay.go` と `Broker.DisconnectAll` を実装する**

`DisconnectAll` は `Shutdown` と同じ要領で全購読の `done` を閉じて `subs` を空にするが `closed` は立てない。

- [ ] **Step 4: 通ることを確認**

Run: `cd server && go test -race ./internal/events/ ./internal/http/`
Expected: PASS(http のテストは `Broker` を直接使うので変更なしで通る)

- [ ] **Step 5: コミット**

```bash
git add server/internal/events/
git commit -m "feat(events): メッセージ基盤を経由して全 Pod に配る Relay を追加"
```

---

### Task 3: NATS 実装(infra/eventbus)

**Files:**
- Create: `server/internal/infra/eventbus/eventbus.go`、`server/internal/infra/eventbus/nats.go`
- Test: `server/internal/infra/eventbus/eventbus_test.go`
- Modify: `server/go.mod` / `server/go.sum`(`github.com/nats-io/nats.go v1.56.0`、`github.com/testcontainers/testcontainers-go/modules/nats v0.45.0`)

**Interfaces:**
- Consumes: なし(`events` を import しない。構造的に `events.MessageBus` を満たす)
- Produces:

```go
// Conn はメッセージ基盤への接続。events.MessageBus を満たす。
type Conn interface {
	Publish(topic string, payload []byte) error
	Subscribe(topic string, onMessage func([]byte), onInterrupt func()) (func() error, error)
	Close() error // 未送信分を送り切ってから閉じる
}

// Open は url のスキームで実装を選んで接続する。nats:// のみ対応。それ以外はエラー。
func Open(url string) (Conn, error)
```

- NATS 実装: `nats.Connect(url, nats.MaxReconnects(-1), nats.DisconnectErrHandler(...), nats.ReconnectHandler(...))`。断・再接続のどちらでも、登録済みの全 `onInterrupt` を呼ぶ(購読ごとの callback を mutex 付きスライスで保持)。`Close` は `Drain()`。`Subscribe` は `nc.Subscribe(topic, func(m *nats.Msg){ onMessage(m.Data) })`、unsubscribe は `sub.Unsubscribe`。

- [ ] **Step 1: 失敗するテストを書く**

testcontainers の NATS モジュールで 1 コンテナをパッケージ内で共有(`sync.Once`、`dbtest` と同じ要領)。イメージは compose.yml と同じタグにする(Task 5 で決める値。先にここで `nats:2.12-alpine` を使い、Task 5 で compose を揃える)。

- `TestOpen_UnsupportedScheme`: `Open("kafka://localhost:9092")` がエラー。
- `TestNATS_PublishSubscribe`: 2 本の `Open`(Pod 2 台相当)。A で Subscribe、B で Publish したペイロードが A に届く(1 秒タイムアウト)。
- `TestNATS_CrossInstanceDelivery`: 2 本の接続それぞれに `events.NewBroker()` + `events.NewRelay` を作って `Start`。Pod A の Broker に世帯 h の居住者 r1・r2 で購読、Pod B の Relay で `MembershipRevoked{h, r1}` を Publish → r1 にだけ届いて r1 の購読が閉じ、r2 には届かない。続けて B で `StockChanged{h}` → r2 に届く。

- [ ] **Step 2: 失敗を確認**

Run: `cd server && go test ./internal/infra/eventbus/`
Expected: FAIL(`Open` が未定義)

- [ ] **Step 3: `eventbus.go` / `nats.go` を実装する**

- [ ] **Step 4: 通ることを確認**

Run: `cd server && go test -race ./internal/infra/eventbus/`
Expected: PASS

- [ ] **Step 5: コミット**

```bash
git add server/internal/infra/eventbus/ server/go.mod server/go.sum
git commit -m "feat(infra): メッセージ基盤の NATS 実装を追加"
```

---

### Task 4: AutoMigrate を advisory lock で直列化

**Files:**
- Modify: `server/internal/infra/db/db.go:15-25`
- Test: `server/internal/infra/db/db_test.go`(新規)

**Interfaces:**
- Produces: `db.Open(dsn string) (*gorm.DB, error)` のシグネチャは変えない。

- [ ] **Step 1: 失敗するテストを書く**

`TestOpen_ConcurrentMigrate`: `dbtest` の共有コンテナではなく、このテスト専用に `tcpostgres.Run("postgres:18-alpine", ...)` で空の DB を起動し、8 goroutine で同時に `db.Open(dsn)` を呼んで全てエラーなしであること。

- [ ] **Step 2: 失敗を確認**

Run: `cd server && go test ./internal/infra/db/ -run TestOpen_ConcurrentMigrate -count=3`
Expected: FAIL(同時 CREATE TABLE による一意制約違反などのエラー)。再現しない場合はそのことを記録して進む(ロックの有無で挙動が変わるのは Step 4 で確認する)。

- [ ] **Step 3: 実装する**

`gdb.Connection(func(conn *gorm.DB) error { ... })` で 1 つの接続を確保し、`SELECT pg_advisory_lock(?)` → `AutoMigrate(...)` → `defer SELECT pg_advisory_unlock(?)`。キーは `const migrateLockKey int64 = 0x6d696e6473746f63`("mindstoc")。

- [ ] **Step 4: 通ることを確認**

Run: `cd server && go test -race ./internal/infra/db/ -count=3`
Expected: PASS

- [ ] **Step 5: コミット**

```bash
git add server/internal/infra/db/
git commit -m "fix(db): 複数 Pod の同時起動で AutoMigrate が競合しないよう advisory lock で直列化"
```

---

### Task 5: 設定・配線・ローカル環境・ルール文書

**Files:**
- Modify: `server/internal/config/config.go`、`server/internal/config/config_test.go`
- Modify: `server/cmd/mindstock/main.go`
- Modify: `compose.yml`、`mise.toml`(`tasks.up` の起動対象に `nats` を追加、コメントに `EVENT_BUS_URL` を追記)
- Modify: `.claude/rules/server-architecture.md`

**Interfaces:**
- Consumes: `events.NewRelay` / `Relay.Start` / `Relay.Stop`(Task 2)、`eventbus.Open` / `Conn.Close`(Task 3)
- Produces: `config.Config.EventBusURL string`

- [ ] **Step 1: 失敗するテストを書く**

`config_test.go` の `TestLoad_Defaults` に `cfg.EventBusURL == "nats://localhost:4222"`、`TestLoad_ReadsAllValues` に `EVENT_BUS_URL=nats://bus.example:4222` が読めることを追加。

- [ ] **Step 2: 失敗を確認**

Run: `cd server && go test ./internal/config/`
Expected: FAIL

- [ ] **Step 3: 実装する**

- config: `defaultEventBusURL = "nats://localhost:4222"`、`EventBusURL: valueOrDefault(getenv("EVENT_BUS_URL"), defaultEventBusURL)`。
- main.go: `bus, err := eventbus.Open(cfg.EventBusURL)`(失敗は `open event bus: %w`)→ `defer bus.Close()`。`broker := events.NewBroker()`、`relay := events.NewRelay(bus, broker)`、`relay.Start()`(失敗は起動エラー)。各 Service の Publisher には `relay` を渡す。SSE ハンドラには従来どおり `broker`。`srv.RegisterOnShutdown` は `relay.Stop()` してから `broker.Shutdown()`。
- compose.yml: `nats` サービス(`image: "nats:2.12-alpine"`、`container_name: "mindstock-nats"`、`ports: ["4222:4222"]`、`command: ["-m", "8222"]`、healthcheck は `wget -qO- http://localhost:8222/healthz`、`restart: "unless-stopped"`)。Task 3 のテストのイメージと揃える。
- server-architecture.md: 層図の `events` を「SSE ブローカー + Relay(app.Publisher の実装。MessageBus 経由で全 Pod に配る)」に、`infra` に `eventbus = メッセージ基盤(NATS)` を追加。「Repository と外部境界」に「メッセージ基盤は interface `events.MessageBus`、実装は `infra/eventbus`。基盤固有の名前を events 以上に出さない」を追記。

- [ ] **Step 4: 全体を確認**

Run: `cd server && go vet ./... && go test -race ./... && golangci-lint run ./...`
Expected: すべて PASS / 指摘なし

Run: `mise run up && mise run server`(別ターミナル)→ ログに `listening` が出て、`docker compose stop nats` でサーバのログに断が出ても落ちず、`docker compose start nats` で復帰すること。
Expected: 上記のとおり

- [ ] **Step 5: コミット**

```bash
git add server/internal/config/ server/cmd/mindstock/main.go compose.yml mise.toml .claude/rules/server-architecture.md
git commit -m "feat: イベントをメッセージ基盤経由で配り、ローカルにも NATS を用意する"
```
