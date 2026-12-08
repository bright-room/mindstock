# 商品追加時に初期在庫を入れる — 設計

## 意図

商品を追加したあと初期在庫を入れるには、在庫一覧で検索し直して「補充」を開く必要がある。この 1 往復をなくし、追加フォームで初期在庫も一緒に入れられるようにする。

## ゴール / 非ゴール

- ゴール: 採用(`AdoptForm`)と独自追加(`CustomForm`)のフォームに「初期在庫」欄を足し、商品の作成と同時に在庫を記録する。
- 非ゴール: 補充シート(`MoveSheet`)の変更。初期在庫にメモや日付を付けること。
- アンチゴール: 商品だけができて在庫が入っていない、という半端な状態が残ること。

## 検討した案

1. **API で一緒に送る(採用)** — 作成リクエストに任意の `initialQuantity` を足す。サーバは商品の作成と補充の記録を同じトランザクションで行う。半端な状態が起きない。
2. 画面から 2 回呼ぶ — 作成のあとに `replenish` を呼ぶ。サーバの変更は不要だが、2 回目だけ失敗すると在庫のない商品が残る。
3. 追加後に商品詳細へ移る — 一番安く済むが、入力の手間は残る。

ユーザーが 1 を選んだ。

## 設計

### API(`api/openapi.yaml`)

- `AdoptProductRequest` と `AddCustomProductRequest` に、任意の `initialQuantity`(int32、0〜999999)を足す。省略と 0 は「初期在庫なし」として同じに扱う。
- レスポンスは変えない(`201 Product`)。

### サーバ

- handler: `initialQuantity` が 1 以上なら `stock.NewQuantity` で検証し、0 か省略なら「なし」として渡す。範囲外なら `400`。
- domain: 初期在庫の補充は `dstock.NewReplenishment(q, now, actor, 空のメモ)` で作る。新しい商品の正味数量は 0 なので、上限 999,999 の検査は `Quantity` の範囲で足りる。
- app: `product.Service.create` の同じトランザクションの中で、商品の `Create` に続けて変動を `Append` する。`app/stock` が `app/product` を import しているので、逆向きの import は作らない。`app/product` に変動の追記だけを持つ小さな interface を置き、既存の infra の movement repository で満たす。発生時刻はサーバの現在時刻。
- イベント: 初期在庫を記録したときは、`product.changed` に加えて `stock.changed` も発行する。

### web

- `AdoptForm` と `CustomForm` の共通フォーム(`ProductForm`)に「初期在庫」の数値欄を足す。初期値は 0、0 以上の整数でないと確定できない。最低在庫の欄と同じ検証にする。
- 送信時に `initialQuantity` を含める。成功時の無効化(`["stocks", householdId]`)は今のままで足りる。

### spec

- `docs/specs/inventory.md` の UC-INV-1 と UC-INV-2 に、初期在庫の流れと検証を追記する。

## 実装側で決めてよいこと

- 欄の並び順(最低在庫の隣を想定)とラベルの文言。
- `app/product` 側の interface 名とテストの組み立て方。
