# 複数レプリカ対応(イベントバス + AutoMigrate 直列化)設計

## 目的と背景

k8s でレプリカを 1 にしないとリアルタイム通知(SSE)が届かず、可用性が無い。原因は `server/internal/events.Broker` がプロセス内 pub/sub で、Pod A で起きた変更が Pod B に SSE 接続している利用者へ届かないこと。クラスタに NATS を用意したので、それを経由して全 Pod の購読者へ配り、特殊な運用なしに複数レプリカで動かせるようにする。

## ゴール / 非ゴール / アンチゴール

- ゴール
  - どの Pod で発行したイベントも、全 Pod の該当世帯の SSE 購読者に届く。
  - 複数 Pod が同時に起動しても AutoMigrate が競合しない。
  - ローカル(`mise run up`)でも同じ経路(NATS)で動く。
- 非ゴール
  - イベントの永続化・再送(JetStream 等)。SSE は「取り直して」の合図であり、取りこぼしは再接続時の取り直しで埋める。
  - SQL マイグレーションへの移行。
- アンチゴール
  - NATS 固有の型・名前が `app` / `http` / `events` / 設定名に漏れること(キューサービスは今後替わりうる)。

## 方式(採用: A)

| 案 | 内容 | 判断 |
|---|---|---|
| **A** | ローカル配信(現 Broker)は残し、メッセージ基盤は Pod 間の中継だけに使う | **採用**。基盤を知るのは infra の 1 実装と main の配線だけ |
| B | SSE 接続ごとに基盤を直接購読 | 不採用。本人限定配信・切断処理を基盤の上で組み直すことになり、基盤の挙動が http まで漏れる |
| C | Postgres LISTEN/NOTIFY | 不採用。キューサービスを使い、差し替え可能にする前提に合わない |

## 設計

### イベントバス

- `events` パッケージに外部境界の interface を置く(使う側に置く規約どおり)。中身は「topic にバイト列を送る」「topic パターンを購読する」の 2 つだけ。`app.Event` は知らない。
- `events` が `app.Event` ⇔ JSON(型名 + 世帯 ID + 商品 ID / 居住者 ID)を変換する。
- 発行: `Broker.Publish` はエンコードしてバスへ送るだけ(呼び出し元をブロックしない契約は維持。送信失敗はログ)。
- 受信: 各 Pod は全世帯分を 1 本で購読し、デコードして今のローカル配信(本人限定の `MembershipRevoked`、バッファ溢れで切断)に流す。自 Pod の発行もバス経由で戻ってきたものを配る(経路を 1 本にする)。
- 基盤との接続が切れたら、その Pod の SSE 購読を全部閉じる。web は再接続時に取り直す(`onReconnect`)ので取りこぼしが埋まる。
- `http` の SSE ハンドラと `app` の各 Service は変更しない。

### 実装の選択と設定

- 設定は `EVENT_BUS_URL` の 1 つ。URL のスキームで実装を選ぶ(`nats://` → NATS 実装。それ以外は起動エラー)。認証は URL に含める。
- 既定値はローカル用 `nats://localhost:4222`(`DATABASE_URL` 等と同じ扱い)。
- NATS 実装は `server/internal/infra/` 配下に置く(core NATS。JetStream は使わない)。
- `compose.yml` に NATS を追加し、`mise run up` で起動する。

### AutoMigrate の直列化

- `db.Open` の AutoMigrate を Postgres の advisory lock(固定キー)で囲み、1 つの接続上で lock → migrate → unlock を行う。同時起動しても 1 Pod ずつ実行される。

### シャットダウン

- バス購読を止めてから Broker を閉じ、SSE ストリームを終わらせる(現行の `RegisterOnShutdown` の流れに乗せる)。

## テスト

- Broker: メモリ上の偽バスで、エンコード/デコード往復・本人限定配信・バス切断時に購読が閉じることを確かめる。
- NATS 実装: testcontainers で NATS を立て、送受信と、2 つの Broker(Pod 2 台相当)の間でイベントが届くことを確かめる。
- AutoMigrate: testcontainers の Postgres に対して並行に `Open` してエラーにならないことを確かめる。

## ビルダーに任せること

- interface・パッケージ・topic 名の具体名(NATS を想起させない名前にする)。
- 送信失敗・デコード失敗のログの粒度。
- `.claude/rules/server-architecture.md` の層図・イベント発行の節を新構成に合わせて更新する。
