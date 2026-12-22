# inventory(在庫)機能仕様書

## 機能概要

inventory は mindstock の中核機能で、世帯が「何をどれだけ持っているか」を管理する。提供する機能は次の 6 群である。

1. **商品の登録と管理** — カタログからの採用、カタログに無い品目の独自追加、商品名・単位・最低在庫・画像の変更、アーカイブと復元
2. **在庫の記録** — 補充・消費の記録と、過去の記録の訂正
3. **在庫の参照** — 世帯の在庫一覧、アーカイブ済み商品の一覧、商品ごとの変動履歴、世帯全体の活動履歴
4. **買い物リスト** — 在庫状態と手動希望から決まる買い足し候補の一覧と、手動希望の設定・解除
5. **消費予測** — 消費の記録から推定した「あと約何日で在庫が尽きるか」
6. **お知らせ** — 在庫切れ・残りわずか・もうすぐ切れそうな商品の一覧(クライアントで導出)

在庫数量は列として保持せず、追記のみの在庫変動(補充・消費・訂正)を畳み込んで導出する。訂正は記録を消さず、訂正の変動を追記して対象の数量を上書きする。一方、商品の設定(商品名・JAN・単位・最低在庫・画像・状態)と手動希望は `products` 行の現在値を上書きで持ち、変更の履歴は残さない。

派生値(正味数量・在庫状態・消費予測・買い物の要否)は、在庫一覧を組み立てるときにサーバの domain で計算し、`GET /api/households/{householdId}/stocks` のレスポンスに含めて返す。買い物リストとお知らせは専用の API を持たず、クライアントがこの在庫一覧から絞り込む。例外として、買い物リストに出す不足数の目安だけはクライアントが計算している(既知の逸脱。UC-INV-12)。

商品・在庫の変更は SSE(`stock.changed` / `product.changed`)で、同じ世帯を開いている他のメンバーの画面へリアルタイムに反映される。

認可は世帯集約に問い合わせる(関連コンテキスト参照: household)。閲覧はメンバー全員、商品の追加・補充・消費・訂正・手動希望は在庫を編集できる役割(`owner` / `member`)、商品の設定・画像・アーカイブ・復元はマスタを管理できる役割(`owner` のみ)に限る。非メンバー(世帯や商品が無い場合を含む)は `404`、メンバーだが権限が足りない場合は `403` になる。

在庫に関するバッチ処理(期限の通知など)は無い。

関連コンテキスト参照: catalog(採用元のカタログ商品)、barcode(JAN)、household(世帯と認可)、resident(変動の実行者の表示名)。

## ユースケース

### UC-INV-1: カタログから商品を採用する

- **アクター**: 対象世帯で在庫を編集できる居住者(`owner` / `member`)
- **基本フロー**:
  1. 利用者が商品追加画面(`AddProductPage`)でカタログ商品を名前検索または JAN 照会し、1 件を選ぶ(関連コンテキスト参照: catalog)。
  2. 利用者が商品名・単位・最低在庫を入力して確定する。商品名は編集できる入力欄で、初期値はカタログ商品名。画面は商品名が trim 後 1〜150 文字、単位が trim 後 1〜10 文字、最低在庫が 0 以上の整数でないと確定できない。単位は候補(`COMMON_UNITS`)から選ぶか自由に入力する。あわせて初期在庫(今ある数。初期値 0、0 以上の整数)を入力できる。
  3. フロントエンドが `POST /api/households/{householdId}/products/adoptions` に `{catalogItemId, name, unit, minimumStock, initialQuantity?}` を送る。`initialQuantity` は初期在庫が 1 以上のときだけ付ける。
  4. `Handler.AdoptProduct` が `RequireRegistered` で操作者を取り出し、`product.NewName` / `product.NewUnit` / `product.NewMinimumStock` / `stock.NewInitialQuantity` で入力を検証する(`initialQuantity` を省けば初期在庫なし。0 も初期在庫なし)。
  5. `product.Service.Adopt` がトランザクション内で世帯を共有ロックして読み(`FindByIDForShare`)、`Household.RequireCanEditStock` で認可し、`catalog.Repository.FindByID` でカタログ商品を引く。
  6. `product.Adopt` が商品を作る。名前は指定されたものを使い(直した名前は世帯の商品にだけ残り、カタログには書き戻さない)、JAN はカタログ商品からコピーし、由来としてカタログ商品 ID を持つ。状態は `active`、画像なし、手動希望なし。
  7. 同じトランザクション内で `ProductRepository.Create` が `products` に 1 行登録する。初期在庫が 1 以上なら、続けて同じトランザクション内で補充の変動を 1 件追記する(発生時刻はサーバの現在時刻、実行者は操作者、メモなし。活動履歴には通常の補充として出る)。追記に失敗すれば商品の登録も取り消す。コミット後に `product.changed` を発行し、初期在庫を記録したときは続けて `stock.changed` も発行する。
  8. `201` と `Product` が返る。画面は `["stocks", householdId]` と `["activity", householdId]` を無効化して在庫一覧と活動履歴を取り直す。
- **代替・例外フロー**:
  - カタログ商品 ID が存在しない → `domain.ErrNotFound` → `404`。
  - 操作者が世帯のメンバーでない、または世帯が無い → `404`。メンバーだが `viewer` → `403`(`code: forbidden`)。
  - 同じ世帯に同じ JAN の商品がある(アーカイブ済みを含む) → `domain.ErrConflict` → `409`。画面は「このJANコードの商品はすでに在庫にあります。」と通知する。相手がアーカイブ済みなら、通知の代わりに復元へ誘導する(UC-INV-17)。復元では新しい商品を作らないので、入力した初期在庫は記録しない。初期在庫が 1 以上だったときは「在庫に戻しました。初期在庫は記録していないので、補充から入れてください」と通知する。
  - 商品名が trim 後 1〜150 文字でない、単位が trim 後 1〜10 文字でない、最低在庫が負、初期在庫が 0〜999,999 でない → `domain.ErrValidation` → `400`。入力の検証はメンバー確認より先に行う(非メンバーが不正な値を送ると `400`)。
  - 未登録 → `403`(`code: not_registered`)。
  - 画面の「商品を追加」ボタンは在庫を編集できる役割にだけ出る。

### UC-INV-2: カタログに無い商品を独自に追加する

- **アクター**: 対象世帯で在庫を編集できる居住者(`owner` / `member`)
- **基本フロー**:
  1. 利用者が商品追加画面で名前・単位・最低在庫・初期在庫(初期値 0)を入力する。JAN 照会が `404` だった場合は、その JAN を読み取り専用で引き継ぐ。
  2. フロントエンドが `POST /api/households/{householdId}/products` に `{name, unit, minimumStock, jan?, initialQuantity?}` を送る。`initialQuantity` は初期在庫が 1 以上のときだけ付ける。
  3. `Handler.AddCustomProduct` が `product.NewName`、`jan` があれば `barcode.NewJAN`、単位と最低在庫を検証する。`jan` が無ければ `barcode.Unlinked()`。`initialQuantity` は UC-INV-1 と同じく `stock.NewInitialQuantity` で検証する。
  4. `product.Service.AddCustom` がトランザクション内で世帯を共有ロックして読み、`RequireCanEditStock` で認可し、`product.AddCustom` で商品を作る。由来は独自追加(カタログ商品 ID なし)。
  5. `ProductRepository.Create` が `products` に登録し、初期在庫が 1 以上なら同じトランザクションで補充を追記する(UC-INV-1 の手順 7 と同じ)。コミット後に `product.changed`(初期在庫を記録したときは `stock.changed` も)を発行する。`201` と `Product` が返る。
- **代替・例外フロー**:
  - 名前が trim 後 1〜150 文字でない、初期在庫が 0〜999,999 でない → `400`。
  - JAN が 13 桁か 8 桁の数字でない・チェックディジット不正 → `400`。JAN は trim しない(関連コンテキスト参照: barcode)。
  - 同じ世帯に同じ JAN の商品がある(アーカイブ済みを含む) → `409`。相手がアーカイブ済みなら復元へ誘導する(UC-INV-17)。
  - JAN を持たない商品は重複を判定しない。同じ名前の商品を何件でも追加できる。
  - 非メンバー → `404`。`viewer` → `403`。

### UC-INV-3: 商品の設定を変更する(商品名・JAN・単位・最低在庫)

- **アクター**: 対象世帯のオーナー(マスタを管理できる役割)
- **基本フロー**:
  1. 利用者が商品詳細の「商品の設定」(`ProductSettingsDialog`)で商品名・JAN・単位・最低在庫を変え、保存する。JAN の欄は `parseJan` で即時に確かめ、正しくなければ「JANコードが正しくありません」を出す。欄を空にすると JAN なしになる。画面は値が有効で、いずれかが変わったときだけ保存できる。
  2. フロントエンドが `PUT /api/products/{productId}/settings` に `{name, unit, minimumStock, jan?}` を送る(まとめて 1 回で送る)。JAN があるときだけ `jan` を加え、省くと JAN なしにする。
  3. ハンドラが `jan` があれば `barcode.NewJAN` で検証して `barcode.LinkedTo`、無ければ `barcode.Unlinked()` を組み立てる。
  4. `product.Service.ChangeSettings` がトランザクション内で `FindByIDForUpdate`(商品行をロック)→ 世帯を共有ロックして `RequireCanManageMaster` → `Product.ChangeSettings` → `ProductRepository.Save` を行う。コミット後に `product.changed` を発行する。
  5. `200` と更新後の `Product` が返る。画面(`useChangeProductSettings`)は返った商品で `["stocks", householdId]` の該当行を差し替えたうえで、在庫状態・要否をサーバで計算し直した値に揃えるため `["stocks", householdId]` と `["activity", householdId]` を無効化して取り直す。
- **代替・例外フロー**:
  - 商品が無い、または非メンバー → `404`。メンバーだが `owner` でない → `403`。
  - 商品名・単位・最低在庫・JAN の値域違反(商品名は trim 後 1〜150 文字) → `400`。JAN は trim しない(画面は trim して送る)。
  - 同じ世帯に同じ JAN の別の商品がある(アーカイブ済みを含む) → `domain.ErrConflict` → `409`。画面は入力を保ったまま「このJANコードの商品はすでに在庫にあります。」と通知する。自分と同じ JAN のままの保存は重複にならない。相手がアーカイブ済みなら復元へ誘導する(UC-INV-17)。
  - 商品名や JAN を変えても、由来のカタログ商品は変わらない。カタログから採用した商品の JAN を変えたり外したりしても、由来(採用元のカタログ商品)はそのまま残る。
  - 最低在庫を変えると、次の在庫一覧から在庫状態・買い物の要否・お知らせがその値で評価される。過去の変動は変わらない。
  - 商品の設定と商品マスタ(`/products`)は `owner` にだけ出る。

### UC-INV-4: 商品画像をアップロードする / 取り外す

- **アクター**: 対象世帯のオーナー(マスタを管理できる役割)
- **基本フロー(アップロード)**:
  1. 利用者が設定ダイアログの画像欄(`ImageField`)で画像を選ぶ。選んだ時点で送信する(設定の保存とは独立)。
  2. フロントエンド(`prepareImage`)が `createImageBitmap` で EXIF の向きを反映し、canvas で最大辺 512px・品質 0.85 の JPEG に縮小する。透明部分は白で塗る。縮小できなければ原ファイルをそのまま使う。8 MiB を超えるものは送らずに `400` 相当として扱う。
  3. フロントエンドが `PUT /api/products/{productId}/image` に multipart(フィールド `image`)で送る。
  4. ルータ(`limitImageUpload`)がこの経路の本文を 8 MiB + 64 KiB までに制限する。`imagePart` が `image` パートを探す。
  5. `product.Service.UploadImage` が商品を読み、保存の前に `RequireCanManageMaster` で認可する(権限の無い人にストレージを使わせない)。
  6. `ImageStorage.Store`(`infra/storage` の `S3`)が画像を加工して保存する。加工は 8 MiB 以下・各辺 4096px 以下・2 Mi 画素(2,097,152 画素)以下の JPEG / PNG / GIF / WebP をデコードし、白地に描いて最大辺 512px に縮小(縦横比を保ち、小さい画像は拡大しない)し、品質 85 の JPEG に作り直す。デコードと縮小はサーバのプロセスごとに同時 1 件までで、重なった分は前の処理が終わるのを待つ。保存キーは出力 JPEG の sha256(小文字 16 進 64 文字)で、S3 互換ストレージに `image/jpeg` として PUT する。
  7. トランザクション内で商品をロックして読み直し、世帯を共有ロックしてもう一度認可して、`Product.ChangeImage` → `Save` で `products.image_key` を更新する。コミット後に `product.changed` を発行する。
  8. `200` と、署名付き URL(`imageUrl`)を含む更新後の `Product` が返る。画面は在庫一覧のキャッシュの該当行を差し替える。
- **基本フロー(取り外し)**:
  1. 利用者が画像欄で取り外す。フロントエンドが `DELETE /api/products/{productId}/image` を呼ぶ。
  2. `product.Service.RemoveImage` が商品をロックし、認可のうえ `Product.RemoveImage` → `Save` で `image_key` を NULL にする。`product.changed` を発行し、`200` と `Product` を返す。
- **代替・例外フロー**:
  - 本文が上限を超える、`image` パートが無い、multipart が壊れている、画像としてデコードできない、辺が 4096px を超える、画素数が 2 Mi 画素を超える(いずれもデコードの前に断る) → `domain.ErrValidation` → `400`。画面は「画像を読み込めませんでした」と通知する。
  - 商品が無い・非メンバー → `404`。`owner` でない → `403`。
  - ストレージ障害、コミット後の URL 発行の失敗 → `500`。
  - 取り外し・差し替えのどちらでも、ストレージ上の画像の実体は消さない。

### UC-INV-5: 商品画像を表示する

- **アクター**: 対象世帯のメンバー(画面)
- **基本フロー**:
  1. 商品を返す API(商品一覧・在庫一覧・採用・独自追加・設定変更・画像の更新)は、画像があるとき `Product.imageUrl` に有効期限 1 時間の署名付き GET URL を入れて返す(`product.NewView` → `ImageStorage.URL`。通信はしない)。
  2. 画面(`Thumbnail`)はその URL で画像を表示する。画像が無ければ商品名の 1 文字目を出す。
- **代替・例外フロー**:
  - 画像が無ければ `imageUrl` を省く。
  - 画像の URL を単独で取る API は無い。世帯のメンバーにしか返らない API に埋め込むため、他の世帯の商品の画像 URL は取れない。
  - URL は取り直すたびに変わる。在庫一覧を取り直すたびに(SSE の通知のたびを含む)サムネイルを取り直す。
  - URL のホストはサーバのストレージ設定(`STORAGE_ENDPOINT`)になる。ブラウザから届くエンドポイントを設定する必要がある。

### UC-INV-6: 在庫を補充する

- **アクター**: 対象世帯で在庫を編集できる居住者(`owner` / `member`)
- **基本フロー**:
  1. 利用者が商品詳細(`ProductDetailPage`)の「補充」、または買い物リストの「補充」から補充シート(`MoveSheet`)を開き、数量・メモ・日付を指定する。日付は「今日」「昨日」「おととい」の選択肢か日付入力で選び、未来日は今日に丸める。
  2. フロントエンドが `POST /api/products/{productId}/replenishments` に `{quantity, occurredAt, note?}` を送る。`occurredAt` は「選んだ日付(ブラウザのローカル日付)+ 送信時の時・分・秒」を ISO 8601 にしたもの(`occurredAtOf`)。買い物リストからの補充は日付欄を出さず、送信時の現在時刻を送る。
  3. `Handler.Replenish` が `moveInput` で `stock.NewQuantity` / `stock.NewNote` を検証する(`note` を省けば空文字)。
  4. `stock.Service.Replenish` がトランザクション内で商品行をロックして読み(`FindByIDForUpdate`)、世帯を共有ロックして読み(`FindByIDForShare`)、`RequireCanEditStock` で認可し、変動を読んで在庫集約を組み立てる。
  5. `Stock.Replenish` が、商品がアーカイブ済みでないことを確かめて補充の変動を作る。実行者は操作者。
  6. `MovementRepository.Append` が `stock_movements` に 1 行追記し、同じトランザクションで `WantedRepository.Set` が手動希望を外す。コミット後に `stock.changed` を発行する。
  7. `204` が返る。画面は在庫一覧・その商品の履歴・活動履歴を取り直す。
- **代替・例外フロー**:
  - 商品がアーカイブ済み → `domain.ErrConflict` → `409`。画面は「この商品はアーカイブされています」と通知する。
  - 商品が無い・非メンバー → `404`。`viewer` → `403`(画面は補充ボタンを出さない)。
  - 数量が 1 未満または 999,999 超、メモが trim 後 256 文字以上、`occurredAt` が無い → `400`。
  - 補充すると正味数量が上限 999,999 を超える → `domain.ErrConflict` → `409`。画面は送信前に警告して確定させない。
  - 過去日を指定できる(さかのぼって記録できる)。サーバは未来日を拒まない。

### UC-INV-7: 在庫を消費する

- **アクター**: 対象世帯で在庫を編集できる居住者(`owner` / `member`)
- **基本フロー**:
  1. 利用者が商品詳細の「消費」から消費シートを開き、数量・メモ・日付を指定する。
  2. フロントエンドが `POST /api/products/{productId}/consumptions` に `{quantity, occurredAt, note?}` を送る。
  3. `stock.Service.Consume` が補充と同じく商品行をロックし、`RequireCanEditStock` で認可する。
  4. `Stock.Consume` が、アーカイブ済みでないこと、正味数量が指定数量以上であることを確かめて消費の変動を作る。
  5. 変動を 1 行追記し、コミット後に `stock.changed` を発行する。手動希望は外さない。`204` が返る。
- **代替・例外フロー**:
  - 正味数量を超える消費 → `domain.ErrConflict` → `409`(「在庫が足りません」)。画面は消費後の数量が負になる入力で警告を出し、送信ボタンを無効にする。
  - アーカイブ済み → `409`。
  - 商品が無い・非メンバー → `404`。`viewer` → `403`。
  - 数量・メモ・`occurredAt` の不正 → `400`。

### UC-INV-8: 在庫の記録を訂正する

- **アクター**: 対象世帯で在庫を編集できる居住者(`owner` / `member`)
- **基本フロー**:
  1. 利用者が商品詳細の履歴の行で「訂正」を押し、訂正ダイアログ(`CorrectDialog`)で正しい数量と理由を入力する。
  2. フロントエンドが `POST /api/movements/{movementId}/corrections` に `{quantity, reason}` を送る(商品 ID は送らない)。
  3. `Handler.Correct` が `stock.NewMovementID` / `NewQuantity` / `NewReason` を検証する。
  4. `stock.Service.Correct` が `MovementRepository.ProductOf` で変動の商品を引き、補充・消費と同じく商品行をロックして `RequireCanEditStock` で認可する。
  5. `Stock.Correct` が、対象がその商品の補充か消費であることを確かめ、訂正の変動を作る。発生時刻はサーバの現在時刻。訂正を足した後の正味数量が負、または上限 999,999 を超えて訂正前より増えるなら拒む。
  6. 訂正の変動を 1 行追記(`target_movement_id` と `reason` を持つ)し、コミット後に `stock.changed` を発行する。`204` が返る。
- **代替・例外フロー**:
  - 対象の変動が無い、または対象が訂正の変動 → `domain.ErrNotFound` → `404`(「この記録は見つかりませんでした」)。
  - 訂正すると正味数量が負になる(補充を少なく訂正した場合を含む) → `409`(「訂正すると在庫がマイナスか上限超えになります」)。
  - 訂正すると正味数量が上限 999,999 を超え、かつ訂正前より増える → `409`(「訂正すると在庫がマイナスか上限超えになります」)。
  - 理由が trim 後 1〜255 文字でない、数量が 1 未満または 999,999 超、変動 ID が 1 未満 → `400`。
  - 非メンバー → `404`。`viewer` → `403`(画面は訂正ボタンを出さない)。
  - アーカイブ済みの商品も訂正できる(意図して拒まない)。
  - 訂正は上書き方式。同じ記録を訂正し直すと、最後に追記した訂正だけが効く(正味数量の算出規則を参照)。
  - 訂正の発生時刻は利用者が指定できない(さかのぼれない)。

### UC-INV-9: 在庫一覧を見る

- **アクター**: 対象世帯のメンバー(`viewer` を含む)
- **基本フロー**:
  1. 在庫ホーム(`StockHomePage`)が `GET /api/households/{householdId}/stocks` を呼ぶ(クエリキー `["stocks", householdId]`)。
  2. `stock.Service.List` が `RequireMember` で認可し、採用中の商品を作成順に読み、その変動を `MovementRepository.ListByProducts` の 1 クエリでまとめて読み、手動希望の立っている商品を `WantedRepository.ListWanted` で読む。
  3. 商品ごとに在庫集約を組み、正味数量(`Stock.Quantity`)・在庫状態(`Stock.Status`)・消費予測(`Stock.Forecast`。評価時刻はサーバの現在時刻)・買い物の要否(`stock.JudgeNeed`)・不足数(`Stock.Shortage`)を計算する。画像があれば署名付き URL を添える。
  4. `200` と `StockList {stocks}` が返る。各行は `{product, quantity, status, wanted, need, shortage, forecastDays?}`。
  5. 画面は在庫一覧を表示する。名前による絞り込み(`matchesQuery`)、リスト / グリッドの切り替え(端末に保存)、サマリ帯、予測日数が最小の 1 件の案内(`soonestForecast`)はクライアントで行う。
- **代替・例外フロー**:
  - 非メンバー・世帯が無い → `404`。世帯 ID が UUID でない → `400`。
  - 該当なし → `stocks` が空配列(エラーにしない)。
  - 予測できない在庫は `forecastDays` を省く。
  - アーカイブ済みの商品は含めない。ページングは無い。
  - サマリ帯の件数は `status` と `need` で数える(在庫切れ = `status=out`、残りわずか = `status=low`、自分で追加 = `need=wanted`)。合計は買い物リストの行数と一致する。

### UC-INV-10: 商品の変動履歴を見る

- **アクター**: 対象世帯のメンバー(`viewer` を含む)
- **基本フロー**:
  1. 商品詳細が `GET /api/products/{productId}/movements` を呼ぶ(クエリキー `["movements", householdId, productId]`)。
  2. `stock.Service.History` が商品を読み、その世帯で `RequireMember` を確かめ、変動を読む。
  3. 補充・消費を 1 行ずつにし、訂正は対象の行に畳み込む(`Movements.Entries`)。実行者の表示名は `resident.Repository.ListByIDs` でまとめて引く(居住者の現在の表示名。世帯を抜けた人も出す)。
  4. 発生時刻の新しい順(同時刻は変動 ID の大きい順)に並べ、`200` と `MovementList {movements}` を返す。各行は `{id, kind, quantity, effectiveQuantity, occurredAt, actor {residentId, displayName}, note, correction? {quantity, reason}}`。
  5. 画面は実効数量・相対時刻(`relativeTime`)・実行者を出し、訂正された行に「訂正済」と訂正理由を出す。
- **代替・例外フロー**:
  - 商品が無い・非メンバー → `404`。
  - 変動が無い → `movements` が空配列。
  - 実行者の居住者が見つからない(データ破損) → `500`(`404` にしない)。
  - アーカイブ済みの商品の履歴も、商品 ID を指定すれば読める。ページングは無い。

### UC-INV-11: 世帯の活動履歴を見る

- **アクター**: 対象世帯のメンバー(`viewer` を含む)
- **基本フロー**:
  1. 履歴タブ(`ActivityPage`)が `GET /api/households/{householdId}/activity` を呼ぶ(クエリキー `["activity", householdId]`)。
  2. `stock.Service.Activity` が `RequireMember` で認可し、採用中の商品の変動を 1 クエリで読み、商品ごとに補充・消費の行(訂正を畳み込んだもの)を作る。
  3. 全商品の行をまとめ、UC-INV-10 と同じ順(発生時刻の新しい順、同時刻は変動 ID の大きい順)に並べる。
  4. `200` と `ActivityList {entries}` が返る。各行は変動の行に `product {id, name, unit}` を足したもの。
  5. 画面はブラウザのローカル日付で「今日」「昨日」「N日前」(7 日未満)「YYYY-MM-DD」に分け(`groupByDay`)、各行を「補充 / 消費 実効数量単位 · 実行者」と時刻(`H:mm`)で出す。訂正された行には「 · 訂正済」を付ける。
- **代替・例外フロー**:
  - 非メンバー → `404`。該当なし → `entries` が空配列。
  - アーカイブ済みの商品の変動は含めない。ページングは無い。
  - 実行者が見つからない → `500`。

### UC-INV-12: 買い物リストを見る

- **アクター**: 対象世帯のメンバー(`viewer` を含む)
- **基本フロー**:
  1. 買い物タブ(`ShoppingPage`)が在庫一覧(UC-INV-9 と同じ `GET /api/households/{householdId}/stocks`)を取る。買い物リスト専用の API は無い。
  2. `splitShopping` が `need` で分ける。`need=shortage` を「在庫が少ない」(自動)、`need=wanted` を「自分で追加」(手動)とし、並びは在庫一覧の順(作成順)。`need=none` は出さない。
  3. 自動の行には在庫状態のラベル、不足数の目安、予測日数を出す。不足数の目安はサーバが返す `shortage`(`max(最低在庫 − 数量, 0)`)をそのまま出す。手動の行には「自分で追加」と現在の数量を出す。
  4. 各行のチェックで買い物の進み具合(「あと N 点で買い物完了」「done/total」)を出す。
  5. 在庫を編集できる役割には、各行の「補充」(日付欄の無い補充シート。UC-INV-6)、手動の行の「リストから外す」(UC-INV-13)、「在庫から探して追加」(UC-INV-13)を出す。
- **代替・例外フロー**:
  - 自動と手動が両方 0 件 → 「買うものはありません」と出す。
  - チェックは保存しない(画面を開き直すと消える)。
  - 最低在庫が 0 で在庫切れの商品は、不足数の目安が 0 になる。

### UC-INV-13: 手動希望を設定・解除する

- **アクター**: 対象世帯で在庫を編集できる居住者(`owner` / `member`)
- **基本フロー**:
  1. 利用者が次のいずれかで操作する。
     - 商品詳細の「買い物リストに入れる」/「買い物リストから外す」(`need=shortage` の商品ではボタンの代わりに「在庫が少ないため、買い物リストに表示中です」と出す)
     - 買い物リストの「リストから外す」
     - 買い物リストの「在庫から探して追加」(`AddToListSheet`。`need=none` の商品を名前で絞り込んで選ぶ)
  2. フロントエンドが `PUT /api/products/{productId}/wanted` に `{wanted}` を送る。世帯 ID は送らない。
  3. `stock.Service.SetWanted` がトランザクション内で商品行をロックし(補充と直列化する)、世帯を共有ロックして `RequireCanEditStock` で認可する。
  4. `wanted=true` かつ商品がアーカイブ済みなら拒む。それ以外は `WantedRepository.Set` が `products.wanted` を上書きする。コミット後に `stock.changed` を発行し、`204` を返す。
  5. 画面は在庫一覧を取り直す。
- **代替・例外フロー**:
  - アーカイブ済みの商品に `wanted=true` → `domain.ErrConflict` → `409`(「この商品はアーカイブされています」)。`wanted=false` は通す。
  - `wanted` が無い → `400`。
  - 商品が無い・非メンバー → `404`。`viewer` → `403`(画面は操作を出さない)。
  - 手動希望は現在値だけを持ち、設定・解除の履歴は残さない。
  - 補充(UC-INV-6)・アーカイブ・復元(UC-INV-14)で外れる。消費・訂正では外れない。
  - 在庫状態が `ok` 以外の商品は、手動希望の有無にかかわらず `need=shortage` になる。

### UC-INV-14: 商品をアーカイブする / 復元する

- **アクター**: 対象世帯のオーナー(マスタを管理できる役割)。アーカイブ済み一覧はメンバー全員が見られる
- **基本フロー(アーカイブ)**:
  1. 利用者が商品の設定ダイアログの「この商品をアーカイブ」を押す。数量が 0 でなければボタンを無効にし、残数と「アーカイブは在庫が 0 のときだけできます」を出す。確認のダイアログは無い。
  2. フロントエンドが `POST /api/products/{productId}/archive` を呼ぶ。
  3. `stock.Service.Archive` がトランザクション内で商品行をロックし、世帯を共有ロックして `RequireCanManageMaster` で認可し、変動を読んで在庫集約を組む。
  4. `Stock.Archive` が、正味数量がちょうど 0 であることを確かめて状態を `archived` にする。`ProductRepository.Save` で状態を更新し、手動希望を外す。コミット後に `product.changed` を発行し、`204` を返す。
  5. 画面は在庫一覧・アーカイブ済み一覧・活動履歴を取り直し、商品詳細から戻る。
- **基本フロー(アーカイブ済み一覧と復元)**:
  1. 設定の「アーカイブした商品」(`ArchivedPage`)が `GET /api/households/{householdId}/products?status=archived` を呼ぶ(`RequireMember`。作成順)。
  2. `owner` が「在庫に戻す」を押すと、`POST /api/products/{productId}/unarchive` を呼ぶ。`stock.Service.Unarchive` が認可のうえ状態を `active` にし、手動希望を外す。数量の条件は無い。`product.changed` を発行し、`204` を返す。
  3. 商品の追加・設定で JAN がアーカイブ済みの商品と重なったときも、確認ダイアログ(`ArchivedJanDialog`)から同じ API で戻せる(UC-INV-17)。
- **代替・例外フロー**:
  - 正味数量が 0 でない(負を含む) → `domain.ErrConflict` → `409`(「在庫が残っているためアーカイブできません」)。
  - 商品が無い・非メンバー → `404`。`owner` でない → `403`。
  - `status` が `active` / `archived` 以外 → `400`。
  - アーカイブ済みの商品は在庫一覧・買い物リスト・活動履歴・お知らせに出ず、補充・消費もできない。変動は消えない。
  - 商品を削除する API は無い。

### UC-INV-15: 消費予測を表示する

- **アクター**: 画面(利用者の明示的な操作ではない)
- **基本フロー**:
  1. サーバが在庫一覧を組み立てるとき(UC-INV-9)、商品ごとに `Stock.Forecast(asOf)` を評価する。`asOf` はサーバの現在時刻。
  2. 正味数量を 1 日あたりの消費量(消費ペースの算出規則を参照)で割り、`math.Round` で整数に丸めた日数を `forecastDays` として返す。
  3. 画面は在庫の行・商品詳細・買い物リストの自動の行に「あと約N日」を出す。在庫ホームは予測日数が最小の 1 件を「〜はあと約 N 日で切れる予測です」と出す。お知らせは予測 5 日以内を対象にする(UC-INV-16)。
- **代替・例外フロー**:
  - 正味数量が 0 以下、または消費ペースが 0(消費の記録が無い) → 予測しない(`forecastDays` を省く)。
  - 予測が 0 日になることがある(数量が 1 日の消費量の半分未満のとき)。
  - 予測は保存しない。在庫一覧を取るたびに計算する。

### UC-INV-16: お知らせを見る

- **アクター**: 対象世帯のメンバー(`viewer` を含む)
- **基本フロー**:
  1. 画面がアクティブ世帯の在庫一覧(`["stocks", householdId]`)から、`stockAlerts` でお知らせを導出する。お知らせ専用の API は無い。
  2. 在庫一覧の順に、次の規則で各商品の理由を決める。
     - `status=out` → 在庫切れ(「在庫を切らしています」)
     - `status=low` → 残りわずか(「そろそろ補充どきです」)
     - `status=ok` かつ `forecastDays` が 5 以下(`SOON_DAYS`) → もうすぐ切れそう(「あと約N日で切れそうです」)
     - それ以外 → 対象外
  3. 対象の先頭 6 件(`MAX_ALERTS`)をお知らせにする。
  4. 在庫ホームの「お知らせ」ボタンに、お知らせが 1 件以上あるとき赤い点を出す(画面幅によらない)。
  5. お知らせシート(`NotificationSheet`)は商品名と理由を並べる。行を押すとシートを閉じて商品詳細へ移る。
- **代替・例外フロー**:
  - 対象が無い → 「お知らせはありません」と出す。
  - 既読の管理は無い。在庫一覧が変われば、お知らせもすぐ変わる。
  - 端末への通知(プッシュ通知)は無い。
  - 在庫一覧の取り直しに失敗したら、直前に取れたデータでお知らせを出し続けない。赤い点を消し、シートには「お知らせを読み込めませんでした」と再試行を出す。
  - アクティブ世帯が切り替わると、開いていたシートは閉じる。

### UC-INV-17: アーカイブ済みの商品と JAN が重なったら復元へ誘導する

- **アクター**: 商品を追加する居住者(`owner` / `member`)、商品の設定を変えるオーナー。戻せるのはオーナーだけ
- **基本フロー**:
  1. 採用(UC-INV-1)・独自追加(UC-INV-2)・商品の設定(UC-INV-3)が JAN の重複で `409` になる。
  2. 画面(`useJanConflict`)が `useFindArchivedByJan` でアーカイブ済み一覧(`GET /api/households/{householdId}/products?status=archived`、キー `["products", householdId, "archived"]`)を取り直し、同じ JAN の商品を探す。API は変えず、画面だけで判定する。
  3. 見つかれば、通知の代わりに確認ダイアログ(`ArchivedJanDialog`、「アーカイブした商品があります」)を開き、「同じJANコードの「〇〇」がアーカイブされています。」と出す。オーナーには「記録と設定はそのままに在庫へ戻せます。」と「在庫に戻す」ボタンを出す。
  4. オーナーが「在庫に戻す」を押すと、`POST /api/products/{productId}/unarchive`(UC-INV-14 と同じ)で復元し、「在庫に戻しました」と通知する。入力中の名前・単位・最低在庫は使わず、アーカイブ前の設定のまま戻す。
  5. 追加画面は、追加を終えたときと同じく閉じる。商品の設定は確認ダイアログだけを閉じ、編集中の商品の入力は残す(JAN を直すか、閉じるかは利用者が決める)。
- **代替・例外フロー**:
  - オーナー以外には「在庫に戻せるのはオーナーです。」と出し、閉じるだけにする(追加は `member` もできるが、復元は `owner` だけのため)。
  - 同じ JAN のアーカイブ済み商品が無い(使用中の商品と重なった)、または一覧の取得に失敗した → これまでどおり「このJANコードの商品はすでに在庫にあります。」と通知する。
  - 復元に失敗した → 「エラーが発生しました」と通知し、確認ダイアログを残す。

### UC-INV-18: 在庫ホームでバーコードを読み取って在庫を呼び出す

- **アクター**: 対象世帯のメンバー(`viewer` を含む)。補充・消費は `owner` / `member`
- **基本フロー**:
  1. 在庫ホーム(`StockHomePage`)のカメラボタンを押す。在庫一覧(UC-INV-9)の取得に成功するまで(読み込み中・失敗中)ボタンは押せない。
  2. 読み取りダイアログ(`ScanDialog`。詳細は [barcode.md](barcode.md) の UC-4)が JAN を読み取る。
  3. 画面が、読み込み済みの在庫一覧の各行の `product.jan` と読み取った JAN を突き合わせる。サーバへは問い合わせず、新しい API も無い。
  4. 一致すると結果シート(`ScanResultSheet`)が商品名と「残り N 単位」を出す。`owner` / `member` には「使った」「補充した」を出し、押すと既存の補充・消費シート(`MoveSheet`。UC-INV-6 / UC-INV-7)を開く。全員に「詳細を見る」を出し、商品詳細へ進む。
- **代替・例外フロー**:
  - 一致する商品が無い → `owner` / `member` は `/products/new?jan=<JAN>` へ進み、商品追加の照会(barcode の UC-1)が自動で走る。`viewer` は商品を追加できないので「この世帯に見つかりませんでした」と通知するだけ。
  - アーカイブ済みの商品は在庫一覧に含まれないため一致せず、商品追加へ進む。そこで JAN の重複(`409`)になれば、既存の復元への誘導(UC-INV-17)が働く。

## API

実装: `server/internal/http`(`product_handler.go` / `stock_handler.go` / `events_handler.go` / `errors.go`)。定義: `api/openapi.yaml`。認証はすべて Bearer JWT で、すべての操作が `RequireRegistered` を通る(未登録は `403 not_registered`)。操作者は常にセッションから取り、リクエストには現れない。

| メソッド・パス | operationId | リクエスト | レスポンス | エラー |
|---|---|---|---|---|
| `GET /api/households/{householdId}/products` | `listProducts` | クエリ `status`(`active` / `archived`、既定 `active`) | `200` `ProductList {products}`(作成順) | `400 validation`(`status` が不正・世帯 ID が不正)/ `401 unauthorized` / `403 not_registered` / `404 not_found`(世帯が無い・非メンバー)/ `500 internal` |
| `POST /api/households/{householdId}/products` | `addCustomProduct` | `AddCustomProductRequest {name, unit, minimumStock, jan?, initialQuantity?}` | `201` `Product` | `400`(名前・単位・最低在庫・JAN・初期在庫の値域違反)/ `401` / `403 not_registered`・`forbidden`(`viewer`)/ `404` / `409 conflict`(JAN の重複)/ `500` |
| `POST /api/households/{householdId}/products/adoptions` | `adoptProduct` | `AdoptProductRequest {catalogItemId, name, unit, minimumStock, initialQuantity?}` | `201` `Product` | `400`(名前・単位・最低在庫・初期在庫の値域違反)/ `401` / `403 not_registered`・`forbidden`(`viewer`)/ `404`(世帯・カタログ商品が無い、非メンバー)/ `409`(JAN の重複)/ `500` |
| `PUT /api/products/{productId}/settings` | `changeProductSettings` | `ProductSettingsRequest {name, unit, minimumStock, jan?}`(`jan` を省くと JAN なし) | `200` `Product` | `400` / `401` / `403 not_registered`・`forbidden`(`owner` でない)/ `404`(商品が無い・非メンバー)/ `409 conflict`(JAN の重複)/ `500` |
| `PUT /api/products/{productId}/image` | `uploadProductImage` | `multipart/form-data`(`image`) | `200` `Product` | `400`(本文の上限超過・`image` パートなし・デコード不能・寸法超過)/ `401` / `403 not_registered`・`forbidden` / `404` / `500`(ストレージ障害・URL 発行の失敗) |
| `DELETE /api/products/{productId}/image` | `removeProductImage` | なし | `200` `Product` | `400`(商品 ID が不正)/ `401` / `403 not_registered`・`forbidden` / `404` / `500` |
| `GET /api/households/{householdId}/stocks` | `listStocks` | なし | `200` `StockList {stocks}`(採用中のみ、作成順) | `400` / `401` / `403 not_registered` / `404` / `500` |
| `GET /api/products/{productId}/movements` | `listMovements` | なし | `200` `MovementList {movements}`(新しい順) | `400` / `401` / `403 not_registered` / `404` / `500`(実行者が見つからない) |
| `POST /api/products/{productId}/replenishments` | `replenish` | `MoveRequest {quantity, occurredAt, note?}` | `204` | `400`(数量が 1〜999,999 でない・メモ超過・`occurredAt` なし)/ `401` / `403 not_registered`・`forbidden`(`viewer`)/ `404` / `409`(アーカイブ済み・正味数量が上限超え)/ `500` |
| `POST /api/products/{productId}/consumptions` | `consume` | `MoveRequest {quantity, occurredAt, note?}` | `204` | `400` / `401` / `403 not_registered`・`forbidden` / `404` / `409`(アーカイブ済み・在庫不足)/ `500` |
| `POST /api/movements/{movementId}/corrections` | `correct` | `CorrectionRequest {quantity, reason}` | `204` | `400`(変動 ID が 1 未満・数量が 1〜999,999 でない・理由の値域違反)/ `401` / `403 not_registered`・`forbidden` / `404`(変動が無い・対象が訂正・非メンバー)/ `409`(訂正後に正味数量が負・上限超え)/ `500` |
| `PUT /api/products/{productId}/wanted` | `setWanted` | `WantedRequest {wanted}` | `204` | `400`(`wanted` なし)/ `401` / `403 not_registered`・`forbidden` / `404` / `409`(アーカイブ済みに `true`)/ `500` |
| `GET /api/households/{householdId}/activity` | `listActivity` | なし | `200` `ActivityList {entries}`(採用中の商品のみ、新しい順) | `400` / `401` / `403 not_registered` / `404` / `500`(実行者が見つからない) |
| `POST /api/products/{productId}/archive` | `archiveProduct` | なし | `204` | `400` / `401` / `403 not_registered`・`forbidden` / `404` / `409`(正味数量が 0 でない)/ `500` |
| `POST /api/products/{productId}/unarchive` | `unarchiveProduct` | なし | `204` | `400` / `401` / `403 not_registered`・`forbidden` / `404` / `500` |

主なスキーマ:

| スキーマ | 形 |
|---|---|
| `Product` | `{id, householdId, name, unit, minimumStock, jan?, imageUrl?, status}`。`jan` は JAN があるときだけ、`imageUrl` は画像があるときだけ(署名付き GET URL、有効期限 1 時間) |
| `ProductStatus` | `active`(採用中)/ `archived`(アーカイブ済み) |
| `Stock` | `{product, quantity, status, wanted, need, shortage, forecastDays?}`。`quantity` は正味数量(0 や負もありうる)、`shortage` は最低在庫に足りない数(足りていれば 0)、`forecastDays` は予測できるときだけ |
| `StockStatus` | `out`(在庫切れ)/ `low`(残りわずか)/ `ok`(十分) |
| `ShoppingNeed` | `shortage`(在庫不足)/ `wanted`(手動希望)/ `none`(不要) |
| `Movement` | `{id, kind, quantity, effectiveQuantity, occurredAt, actor {residentId, displayName}, note, correction? {quantity, reason}}`。`quantity` は記録時の数量、`effectiveQuantity` は訂正後の数量(訂正が無ければ `quantity` と同じ) |
| `MovementKind` | `replenishment` / `consumption`(訂正は行にならず `correction` に畳み込む) |
| `ActivityEntry` | `Movement` + `product {id, name, unit}` |
| `MoveRequest` | `{quantity, occurredAt, note?}`。`occurredAt` は必須(ISO 8601)。`note` を省けば空文字 |
| `CorrectionRequest` | `{quantity, reason}` |
| `WantedRequest` | `{wanted}`。欠落と `false` を区別する |

- パスパラメータの形式不正(UUID でない世帯 ID・商品 ID、整数でない変動 ID)は、生成コードの `ErrorHandler` が `domain.ErrValidation` として `400` にする。`listProducts` の `status` は生成コードが列挙値を検証しないため、handler が `product.ParseStatus` で検証する。
- 入力の検証(本文の値・JAN・変動 ID)はメンバー確認より先に行う。非メンバーが不正な値を送ると `404` ではなく `400` になる。
- 書き込みのうち補充・消費・訂正・手動希望・アーカイブ・復元は `204` で本文を返さない。採用・独自追加・設定変更・画像の更新は更新後の `Product` を返す。
- 一覧は 0 件のとき空配列で返す(`null` にしない)。

### SSE: `GET /api/households/{householdId}/events`

経路と購読の規則は household と共通(関連コンテキスト参照: household)。inventory が発行するイベントの data はどちらも `ProductEventData {productId}`。

| 契機(`Service` のメソッド) | 発行するイベント | 画面が取り直すもの(`useHouseholdEvents`) |
|---|---|---|
| `stock.Service` の `Replenish` / `Consume` / `Correct` / `SetWanted`、初期在庫付きの `product.Service` の `Adopt` / `AddCustom`(`product.changed` の後に発行) | `stock.changed` | 在庫一覧・その商品の履歴・活動履歴 |
| `product.Service` の `Adopt` / `AddCustom` / `ChangeSettings` / `UploadImage` / `RemoveImage`、`stock.Service` の `Archive` / `Unarchive` | `product.changed` | 在庫一覧・商品一覧(アーカイブ済み一覧)・その商品の履歴・活動履歴 |
| 読み取り系 | なし | — |

- どれもトランザクションのコミット後に、商品の属する世帯へ 1 件発行する。失敗した操作では発行しない。
- 通知は「どの商品が変わったか」だけを伝え、データ本体は含めない。

## データモデル

### 集約: `product.Product`

`server/internal/domain/product/product.go`

```
Product
├── ID: product.ID(UUIDv7)
├── HouseholdID: household.ID(所有する世帯。別の集約なので ID で持つ)
├── Name: product.Name
├── Barcode: barcode.Barcode(Unlinked / LinkedTo(JAN))
├── Origin: product.Origin(FromCatalog(catalog.ItemID) / Custom)
├── Unit: product.Unit
├── MinimumStock: product.MinimumStock
├── Image: product.Image(NoImage / StoredAt(ImageKey))
└── Status: product.Status
```

- 値型の struct。更新メソッドは元の値を変えず、新しい `Product` を返す。
- ファクトリ: `Adopt(hid, item, name, unit, min)`(JAN をカタログ商品からコピーし、名前は引数で受け取り、由来を `FromCatalog` にする)/ `AddCustom(hid, name, bc, unit, min)`(由来は `Custom`)。どちらも状態 `active`・画像なしで作る。
- 更新: `ChangeSettings(name, bc, unit, min)`(由来は変えない) / `ChangeImage(key)` / `RemoveImage()` / `Archive()` / `Unarchive()`。`Archive` は在庫の条件を見ない(条件は `stock.Stock.Archive` が確かめる)。
- 由来を変えるメソッドは無い。
- 手動希望は `Product` に持たない(`stock.Wanted` として在庫一覧の組み立て時に並べる)。

### 集約: `stock.Stock`

`server/internal/domain/stock/stock.go`

```
Stock
├── Product: product.Product(ID ではなく商品そのものを持つ)
└── Movements: stock.Movements(その商品の変動。追記順)
```

- 専用の識別子を持たず、商品で同定する。在庫の表も無い。
- 導出: `Quantity()` → `NetQuantity` / `Status()` → `Status` / `Shortage()` → `Shortage`(`max(最低在庫 − 正味数量, 0)`)/ `Forecast(asOf)` → `(ForecastDays, bool)`。
- 更新: `Replenish` / `Consume` / `Correct` は、新しい `Stock` と追記すべき未永続化の `Movement` 1 件を返す。`Archive` / `Unarchive` は商品の状態を変えた `Stock` を返す。

**不変条件**:
- `Replenish` / `Consume`: 商品がアーカイブ済みなら `domain.ErrConflict`。
- `Replenish`: 補充後の正味数量が上限 `MaxQuantity`(999,999)を超えるなら `domain.ErrConflict`。
- `Consume`: 正味数量が指定数量未満なら `domain.ErrConflict`。
- `Correct`: 対象がこの在庫の永続化済みの補充か消費でなければ `domain.ErrNotFound`。訂正を足した後の正味数量が負、または上限 `MaxQuantity` を超えて訂正前より増えるなら `domain.ErrConflict`。アーカイブ済みでも行える。
- `Archive`: 正味数量がちょうど 0 でなければ `domain.ErrConflict`。
- `Unarchive`: 条件なし。

### 在庫状態の判定

`Stock.Status()`:
- 正味数量が 0 以下 → `out`
- 正味数量が最低在庫以下 → `low`(最低在庫と等しい数量も `low`)
- それ以外 → `ok`

最低在庫が 0 のとき、数量 0 は `out`、数量 1 以上は `ok` になる(`low` にならない)。

### 買い物の要否の判定

`stock.JudgeNeed(status, wanted)`:
- 在庫状態が `ok` 以外 → `shortage`
- `ok` かつ手動希望あり → `wanted`
- それ以外 → `none`

`shortage` と `wanted` が同時に立つことはなく、`shortage` が優先する。`Need.OnList()` は `none` 以外で真。

### 値オブジェクト・区分

| 型 | 実体 | 不変条件・振る舞い | 違反時 |
|---|---|---|---|
| `product.ID` | `uuid.UUID` | `NewID()` が UUIDv7 を生成。`ParseID` で文字列から復元 | `ParseID` は `domain.ErrValidation` |
| `product.Name` | `string` | 生成時に前後の空白を除く。除いた後 1〜150 文字(rune 数) | `domain.ErrValidation`(`product name must be 1-150 characters`) |
| `product.Unit` | `string` | 生成時に前後の空白を除く。除いた後 1〜10 文字(rune 数)。値の集合は固定しない | `domain.ErrValidation`(`unit must be 1-10 characters`) |
| `product.MinimumStock` | `int32` | 0 以上 999,999 以下(`MaxMinimumStock`) | `domain.ErrValidation` |
| `product.Origin` | カタログ商品 ID + 有無 | `FromCatalog(id)` / `Custom()`。`CatalogItemID()` は採用のときだけ `ok` | — |
| `product.Status` | `string` | `StatusActive`(`active`)/ `StatusArchived`(`archived`)。述語 `IsArchived` | `ParseStatus` が `domain.ErrValidation` |
| `product.ImageKey` | `string` | 小文字 16 進 64 文字(出力 JPEG の sha256) | `domain.ErrValidation` |
| `product.Image` | `ImageKey` + 有無 | `NoImage()` / `StoredAt(key)`。`Key()` は保存済みのときだけ `ok` | — |
| `product.ImageURL` | `string` | 空でない | `domain.ErrValidation` |
| `barcode.Barcode` | `JAN` + 有無 | `Unlinked()` / `LinkedTo(jan)`。詳細は [barcode.md](barcode.md) | — |
| `stock.Quantity` | `int32` | 1 以上 999,999 以下(`MaxQuantity`。1 件の変動の数量) | `domain.ErrValidation` |
| `stock.NetQuantity` | `int32` | 0 や負もありうる。上限 `MaxQuantity` は `Stock.Replenish` / `Correct` が守る。述語 `IsPositive` / `IsZero` / `AtLeast(q)` / `ExceedsMax` | — |
| `stock.MovementID` | `int64` | 1 以上(DB の連番)。`ParseMovementID` で文字列から変換 | `domain.ErrValidation` |
| `stock.Kind` | `string` | `KindReplenishment` / `KindConsumption` / `KindCorrection`(`replenishment` / `consumption` / `correction`)。述語 `IsReplenishment` / `IsConsumption` / `IsCorrection` / `IsBase`(補充か消費) | `ParseKind` が `domain.ErrValidation` |
| `stock.Note` | `string` | 生成時に前後の空白を除く。除いた後 0〜255 文字(空文字を許す) | `domain.ErrValidation` |
| `stock.Reason` | `string` | 生成時に前後の空白を除く。除いた後 1〜255 文字(空は不可) | `domain.ErrValidation` |
| `stock.Status` | `string` | `StatusOut` / `StatusLow` / `StatusOK`(`out` / `low` / `ok`)。述語 `IsOut` / `IsLow` / `IsOK` | — |
| `stock.ForecastDays` | `int32` | 予測日数(0 以上。int32 の最大値で頭打ち) | — |
| `stock.Shortage` | `int32` | 最低在庫に足りない数(0 以上) | — |
| `stock.Wanted` | `bool` | `NotWanted` / `WantedOf(b)`。述語 `IsWanted` | — |
| `stock.Need` | `string` | `NeedShortage` / `NeedWanted` / `NeedNone`(`shortage` / `wanted` / `none`)。述語 `IsShortage` / `IsWanted` / `IsNone` / `OnList` | — |

`Name` / `Unit` / `MinimumStock` / `ImageKey` / `Quantity` / `MovementID` / `Note` / `Reason` は構造体のフィールドが非公開で、`NewXxx` 経由でのみ作れる。

### 在庫変動: `stock.Movement` と `stock.Movements`

`server/internal/domain/stock/movement.go`・`movements.go`

- `Movement` は変動 1 件。種類(`Kind`)・数量・発生時刻(`time.Time`)・実行者(`resident.ID`)・メモを持ち、訂正のときだけ対象(`MovementID`)と理由(`Reason`)を持つ。ID のゼロ値は未永続化を表し、`ID()` は永続化済みのときだけ `ok`。
- 生成: `NewReplenishment` / `NewConsumption` / `NewCorrection`。DB からの復元は `RestoreMovement` で、訂正なのに対象か理由が無い、補充・消費なのに対象がある、といった矛盾する行はデータ破損のエラーにする。
- `Movements` は 1 商品の変動を追記順(ID 昇順)に持つ。`HasBase(id)` / `Entries()` / `NetQuantity()` / `ConsumptionRatePerDay(asOf)`。
- `Entry` は補充・消費 1 件と、それへの最新の訂正をまとめた履歴の行。`Base()` / `Corrected()`(訂正があるときだけ訂正後の数量と理由、`ok`)/ `EffectiveQuantity()`。

### 正味数量の算出規則

`Movements.NetQuantity()`:
1. `Entries()` で補充・消費を追記順に 1 行ずつ並べる。
2. 訂正を追記順に見て、対象の行の訂正後の数量と理由を上書きする。したがって同じ対象への訂正が複数あれば、追記順で最後のもの(変動 ID が最大のもの)が効く。対象が見つからない訂正は無視する。訂正の発生時刻は見ない。
3. 各行の実効数量 = 訂正があれば訂正後の数量、無ければ記録時の数量。
4. 補充の実効数量を足し、消費の実効数量を引いた合計を正味数量とする(訂正そのものは ±0)。

訂正後の数量の符号は対象の種類に従う(補充への訂正は加算、消費への訂正は減算)。途中の和は `int64` で数え、結果を `int32` の範囲に丸める(上限 999,999 は `Replenish` / `Correct` が守るので、通常は丸めない)。

### 消費ペースの算出規則

`Movements.ConsumptionRatePerDay(asOf)`(1 日あたりの消費量、`float64`):
1. 日付はすべて JST(`stock.JST`、UTC+9 固定)の暦日で数える。
2. 補充・消費の行(訂正を畳み込んだもの)が 1 件も無ければ 0。
3. 今日 = `asOf` の JST の日付。窓の開始日 = 今日の 60 日前(`ForecastWindowDays = 60`)。
4. 観測開始日 = 補充・消費のうち発生日が最も古いもの(補充も含む)。
5. 消費の実効数量について、全期間の合計と、発生日が窓の開始日以降(開始日ちょうどを含む)の合計を求める。補充は数えない。
6. 全期間の合計が 0 なら 0。
7. 経過日数 = `max(観測開始日から今日までの日数, 1)`。
8. 窓内の合計が 0 より大きければ `窓内の合計 ÷ min(経過日数, 60)`。そうでなければ `全期間の合計 ÷ 経過日数`。

`Stock.Forecast(asOf)` は、正味数量が正で消費ペースが 0 より大きいときだけ `math.Round(正味数量 ÷ 消費ペース)` を `ForecastDays` として返す(.5 は切り上げ。消費ペースがごく小さく int32 を超えるときは int32 の最大値)。それ以外は `ok=false`(予測しない)。

### DB テーブル(GORM モデル `productRow` / `movementRow`、`infra/db/product.go`・`stock.go`、`AutoMigrate`)

外部キー制約は張らない。在庫そのものの表は無い。

#### `products`(更新型)

| カラム | 型 | 制約 |
|---|---|---|
| `id` | `uuid` | PRIMARY KEY |
| `household_id` | `uuid` | NOT NULL、INDEX。`jan` と合わせた部分ユニークインデックス `products_household_jan`(`jan IS NOT NULL`) |
| `name` | `varchar(150)` | NOT NULL(`AutoMigrate` が既存の列を広げる) |
| `jan` | `varchar(13)` | NULL 可。NULL なら JAN なし |
| `catalog_item_id` | `uuid` | NULL 可。採用元のカタログ商品(独自追加は NULL) |
| `unit` | `varchar(10)` | NOT NULL |
| `minimum_stock` | `integer` | NOT NULL |
| `status` | `varchar(16)` | NOT NULL、既定 `active`。`active` / `archived` |
| `image_key` | `varchar(64)` | NULL 可。NULL なら画像なし |
| `wanted` | `boolean` | NOT NULL、既定 `false`。手動希望の現在値 |
| `created_at` / `updated_at` | `timestamptz` | GORM が設定する |

- `Create` は `ON CONFLICT DO NOTHING` で登録し、影響行数 0 を世帯内の JAN 重複(`domain.ErrConflict`)とみなす。一意制約違反でトランザクションを中断させないため。事前の存在確認はしない。
- `Save` は `name` / `jan` / `unit` / `minimum_stock` / `image_key` / `status` だけを更新する(`wanted` を上書きしない)。世帯内の JAN 重複は一意制約違反(`gorm.ErrDuplicatedKey`)を `domain.ErrConflict` に包む。`Save` はユースケースの最後の書き込みなので、トランザクションが中断されても困らない。
- `WantedRepository.Set` は `wanted` 列だけを更新する。手動希望の履歴は残さない。
- 一覧(`ListByHousehold`)は世帯と状態で絞り、`id` 昇順(UUIDv7 なので作成順)で返す。

#### `stock_movements`(追記のみ)

| カラム | 型 | 制約 |
|---|---|---|
| `id` | `bigint` | PRIMARY KEY、自動採番。`MovementID` に対応 |
| `product_id` | `uuid` | NOT NULL。`(product_id, id)` に INDEX `movements_product_id` |
| `kind` | `varchar(16)` | NOT NULL。`replenishment` / `consumption` / `correction` |
| `quantity` | `integer` | NOT NULL。1 以上(domain の値オブジェクトで保証。DB 制約なし) |
| `occurred_at` | `timestamptz` | NOT NULL。発生時刻 |
| `actor_resident_id` | `uuid` | NOT NULL。実行者 |
| `note` | `varchar(255)` | NOT NULL、既定 `''`。補充・消費のメモ |
| `target_movement_id` | `bigint` | NULL 可。訂正の対象(訂正のときだけ) |
| `reason` | `varchar(255)` | NULL 可。訂正の理由(訂正のときだけ) |
| `created_at` | `timestamptz` | GORM が設定する |

- 更新・削除はしない。数量は持たず、読むたびに畳み込む。
- 読み出しは `product_id` で絞って `id` 昇順。在庫一覧と活動履歴は `product_id IN (...)` の 1 クエリでまとめて読む(N+1 にしない)。
- 行から復元するときも値オブジェクトの検証と `RestoreMovement` を通すため、不正な行は `corrupt movement` エラー(`500`)になる。商品行も同様に `corrupt product` エラーになる。

### 外部ストレージ

商品画像は S3 互換ストレージに保存する。インターフェースは `server/internal/app/product/repository.go` の `ImageStorage`、実装は `server/internal/infra/storage`(`S3`・加工は `image.go`)。

- 保存(`Store`): 原画像(8 MiB まで)→ デコード(JPEG / PNG / GIF / WebP、各辺 4096px・2 Mi 画素まで)→ 白地に描画 → 最大辺 512px へ縮小 → 品質 85 の JPEG → sha256 を保存キーとして `image/jpeg` で PUT。
- 参照(`URL`): 有効期限 1 時間の署名付き GET URL を作る(ストレージとは通信しない)。
- 削除: 無い。

### application 層インターフェース

`server/internal/app/product/repository.go`・`server/internal/app/stock/repository.go`

| インターフェース・メソッド | 説明 |
|---|---|
| `product.Repository.FindByID(ctx, id)` | 無ければ `domain.ErrNotFound` |
| `product.Repository.FindByIDForUpdate(ctx, id)` | 商品行を `FOR UPDATE` でロックして読む。トランザクション内で呼ぶ |
| `product.Repository.ListByHousehold(ctx, hid, status)` | 世帯の指定した状態の商品を作成順に返す。0 件なら空 |
| `product.Repository.Create(ctx, p)` | 世帯内の JAN 重複は `domain.ErrConflict`(トランザクションは壊さない) |
| `product.Repository.Save(ctx, p)` | 商品名・JAN・単位・最低在庫・画像キー・状態を更新。対象が無ければ `domain.ErrNotFound`、世帯内の JAN 重複は `domain.ErrConflict` |
| `product.ImageStorage.Store(ctx, raw)` / `URL(ctx, key)` | 画像の加工・保存と署名付き URL の発行 |
| `stock.MovementRepository.ListByProduct` / `ListByProducts` | 商品ごとの変動を ID 昇順で返す。変動の無い商品はキーが無い |
| `stock.MovementRepository.ProductOf(ctx, mid)` | 変動の商品 ID。無ければ `domain.ErrNotFound` |
| `stock.MovementRepository.Append(ctx, pid, m)` | 変動を追記し、採番された ID を返す |
| `stock.WantedRepository.ListWanted(ctx, hid)` | 世帯の商品のうち手動希望が立っているものだけをキーに持つ |
| `stock.WantedRepository.Set(ctx, pid, w)` | `wanted` 列だけを更新。商品が無ければ `domain.ErrNotFound` |

`server/internal/app/product/service.go` の `Service`

| メソッド | 認可 | 説明 |
|---|---|---|
| `List(ctx, actor, hid, status)` | `RequireMember` | 商品(画像 URL 付きの `View`)を作成順に返す |
| `Adopt` / `AddCustom` | `RequireCanEditStock` | 世帯を共有ロック → 認可 → 商品を作って `Create`。コミット後に `ProductChanged` |
| `ChangeSettings` / `RemoveImage` | `RequireCanManageMaster` | 商品をロック → 世帯を共有ロックして認可 → 更新 → `Save`。コミット後に `ProductChanged` |
| `UploadImage` | `RequireCanManageMaster` | 認可 → `ImageStorage.Store` → 商品をロックし、世帯を共有ロックして再認可 → `Save`。コミット後に `ProductChanged` |

`server/internal/app/stock/service.go` の `Service`(現在時刻 `now` を外から受け取る)

| メソッド | 認可 | 説明 |
|---|---|---|
| `List(ctx, actor, hid)` | `RequireMember` | 採用中の在庫を作成順に返す(`StockView`: 商品・数量・状態・手動希望・要否・予測) |
| `History(ctx, actor, pid)` | `RequireMember` | 補充・消費の行(`HistoryRow`)を新しい順に返す |
| `Activity(ctx, actor, hid)` | `RequireMember` | 採用中の商品の行(`ActivityRow`)を新しい順に返す |
| `Replenish` / `Consume` | `RequireCanEditStock` | 商品をロック → 世帯を共有ロックして認可 → 集約で変動を作る → 追記(補充は手動希望も外す)。コミット後に `StockChanged` |
| `Correct(ctx, actor, target, q, reason)` | `RequireCanEditStock` | `ProductOf` → 補充・消費と同じ流れ。発生時刻は `now()` |
| `SetWanted(ctx, actor, pid, w)` | `RequireCanEditStock` | 商品をロック → 世帯を共有ロックして認可 → アーカイブ済みへの `true` を拒む → `Set`。コミット後に `StockChanged` |
| `Archive` / `Unarchive` | `RequireCanManageMaster` | 商品をロック → 世帯を共有ロックして認可 → 集約で状態を変える → `Save` → 手動希望を外す。コミット後に `ProductChanged` |

### フロントエンド

| 要素 | ファイル |
|---|---|
| 在庫一覧・履歴の取得と補充・消費・訂正・手動希望の更新 | `web/src/features/stock/useStocks.ts`(`useStocks` / `useMovements` / `useReplenish` / `useConsume` / `useCorrect` / `useSetWanted`) |
| 在庫状態・予測の表示、絞り込み、最小予測 | `web/src/features/stock/stockLabels.ts`(`statusLabel` / `forecastLabel` / `relativeTime` / `matchesQuery` / `soonestForecast`) |
| 発生時刻の組み立て | `web/src/features/stock/occurredAt.ts`(`occurredAtOf`) |
| 在庫ホーム・商品詳細・補充/消費シート・訂正 | `StockHomePage` / `ProductDetailPage` / `MoveSheet` / `CorrectDialog`(`web/src/features/stock/`) |
| バーコードの読み取り | `ScanDialog` / `detector.ts`(`web/src/features/barcode/`)、`ScanResultSheet`(`web/src/features/stock/`) |
| 商品の追加・設定・画像・アーカイブ | `web/src/features/catalog/useProducts.ts`(`useAdoptProduct` / `useAddCustomProduct` / `useChangeProductSettings` / `useUploadProductImage` / `useRemoveProductImage` / `useArchiveProduct` / `useUnarchiveProduct` / `useArchivedProducts`)、`prepareImage.ts`、`productInput.ts` |
| 画面(商品) | `AddProductPage` / `ProductSettingsDialog` / `ImageField` / `ProductMasterPage` / `ArchivedPage`(`web/src/features/catalog/`) |
| 買い物リスト | `web/src/features/shopping/shopping.ts`(`splitShopping`)、`ShoppingPage` / `AddToListSheet` |
| 活動履歴 | `web/src/features/activity/useActivity.ts`、`grouping.ts`(`groupByDay` / `dayLabel`)、`ActivityPage` |
| お知らせ | `web/src/features/notification/alerts.ts`(`stockAlerts` / `SOON_DAYS` / `MAX_ALERTS`)、`NotificationSheet` |
| イベントの受信 | `web/src/app/useHouseholdEvents.ts` |

## エラー・例外

### ドメインエラー

`server/internal/domain` のセンチネルエラー。`fmt.Errorf("%w: …")` でラップして返す。

| エラー | 発生条件 | 発生箇所 |
|---|---|---|
| `domain.ErrValidation` | 商品名・単位・最低在庫・JAN・数量・メモ・理由・変動 ID の値域違反、商品状態の値が不正 | `product.NewName` / `NewUnit` / `NewMinimumStock` / `ParseStatus`、`barcode.NewJAN`、`stock.NewQuantity` / `NewNote` / `NewReason` / `NewMovementID` |
| `domain.ErrValidation` | 本文・`occurredAt`・`wanted`・`image` パートが無い、multipart が壊れている、本文が上限を超える | handler(`moveInput` / `imagePart` / `bodyLimitReader`) |
| `domain.ErrValidation` | 画像が 8 MiB を超える、デコードできない、寸法が範囲外 | `infra/storage` の加工 |
| `domain.ErrNotFound` | 商品・世帯・カタログ商品・変動が無い、操作者が世帯のメンバーでない、訂正の対象が補充・消費でない | `ProductRepository` / `MovementRepository.ProductOf` / `Household.RequireMember` ほか / `Stock.Correct` |
| `domain.ErrForbidden` | メンバーだが在庫の編集(`viewer`)・マスタの管理(`owner` 以外)が許されない | `Household.RequireCanEditStock` / `RequireCanManageMaster` |
| `domain.ErrConflict` | アーカイブ済みへの補充・消費、在庫不足の消費、訂正後に正味数量が負、補充・訂正後に正味数量が上限超え、正味数量が 0 でないアーカイブ、アーカイブ済みへの手動希望、世帯内の JAN 重複 | `Stock.Replenish` / `Consume` / `Correct` / `Archive`、`stock.Service.SetWanted`、`ProductRepository.Create` / `Save` |

inventory 専用のエラー型は無い。実行者の居住者が見つからない場合(データ破損)は `%v` で包み直し、`ErrNotFound` を外へ漏らさない(`500`)。

### HTTP ステータスへの変換

`httpapi.WriteError`(`errors.go` の `classify`)がエラーを `{"code", "message"}` に変換する。

| エラー | ステータス | `code` |
|---|---|---|
| `domain.ErrValidation`(パスパラメータの形式不正を含む) | 400 | `validation` |
| 未登録セッション(`errNotRegistered`) | 403 | `not_registered` |
| `domain.ErrForbidden` | 403 | `forbidden` |
| `domain.ErrNotFound` | 404 | `not_found` |
| `domain.ErrConflict` | 409 | `conflict` |
| `domain.ErrUnauthenticated` | 401 | `unauthorized` |
| その他(ストレージ・DB の障害、データ破損) | 500 | `internal`(メッセージは固定。原因はログにだけ出す) |

### フロントエンドでの扱い

- 補充・消費(`MoveSheet`)の `409`: 消費は「在庫が足りません」、補充は「この商品はアーカイブされています」。
- 訂正(`CorrectDialog`)の `409` は「訂正すると在庫がマイナスか上限超えになります」、`404` は「この記録は見つかりませんでした」。
- 手動希望の `409` は「この商品はアーカイブされています」と通知して在庫一覧を取り直す。
- アーカイブの `409` は「在庫が残っているためアーカイブできません」。
- 採用・独自追加・商品の設定の `409` は「このJANコードの商品はすでに在庫にあります。」。相手がアーカイブ済みなら、通知の代わりに `ArchivedJanDialog` を開く。
- 画像の `400` は「画像を読み込めませんでした」。
- それ以外は「保存できませんでした」または「エラーが発生しました」。`401` は `createApi` の `onUnauthorized` がウェルカム画面へ遷移させる(関連コンテキスト参照: session)。

## 制約事項・要確認

### 仕様として確認できる制約

- 訂正は上書き方式。同じ記録を訂正し直すと、最後に追記した訂正だけが効く。訂正の発生時刻はサーバが決め、さかのぼれない。
- アーカイブ済みの商品も訂正できる。補充・消費はできない。
- 正味数量が負の商品はアーカイブできない(ちょうど 0 のときだけ)。
- 変動履歴・活動履歴は新しい順(発生時刻の降順、同時刻は変動 ID の降順)で、ページングは無い。在庫一覧・アーカイブ済み一覧も全件を返す。
- 活動履歴とお知らせは、アーカイブ済みの商品を含まない。
- 手動希望は現在値だけを持ち、履歴は残さない。補充・アーカイブ・復元で外れ、消費・訂正では外れない。
- 買い物の完了チェックは保存しない(画面を開き直すと消える)。
- お知らせはクライアントで導出する(在庫切れ・残りわずか・予測 5 日以内、在庫一覧の順で先頭 6 件)。既読の管理と端末への通知は無い。
- 商品の設定・手動希望は上書きで持ち、変更の履歴は残さない。
- 商品を削除する手段は無い。不要な商品はアーカイブする。商品名はオーナーが設定で変えられる。
- JAN の無い商品は重複を判定しない。同じ名前でも何件でも追加できる。
- アーカイブ済みの商品と同じ JAN は追加できない(`409`)。画面は、新しく作らずにアーカイブ済みの商品を復元するよう誘導する。
- 補充・消費の発生時刻はさかのぼって指定できる。サーバは未来日を拒まない(画面が未来日を選ばせない)。
- ストレージ上の画像は、取り外し・差し替えでも消さない。保存キーが内容のハッシュなので、同じ画像は複数の商品で同じ実体を指しうる。
- 画像の URL は取り直すたびに変わる。在庫一覧を取り直すたび(SSE の通知のたびを含む)にサムネイルを取り直す。
- アーカイブに確認のダイアログは無い。
- 入力の検証がメンバー確認より先に走る。非メンバーが不正な値を送ると `404` ではなく `400` になる。
- 数量・最低在庫・正味数量の上限は 999,999(int32 のあふれを防ぐため)。上限を設ける前に保存された値は DB から読むときに拒まない(`RestoreQuantity` / `RestoreMinimumStock` は下限だけを確かめる)。上限を超えた在庫でも、減らす訂正は通る。
- 画面: 数量のステッパーは 999,999 で「増やす」が押せない。補充シートは補充後に上限を超えるなら「在庫の上限(999,999)を超えます」と出して確定させない。訂正の `409` は「訂正すると在庫がマイナスか上限超えになります」。最低在庫の入力欄は 999,999 を超えると確定できない。
- 商品・在庫の更新(商品の作成・設定・画像、補充・消費・訂正、手動希望、アーカイブ・復元)は、認可に使う世帯の行を共有ロック(`FOR SHARE`)で読む。役割の変更・除外(世帯を `FOR UPDATE`)と重なると、そのコミットを待ってから新しい役割で判定する。更新どうしは待ち合わせない。
- 画像のデコードは各辺 4096px・2 Mi 画素(1920x1080 が収まる)まで許す。画像処理 1 件のヒープは、読み込んだ原画像(最大 8 MiB)を含めて 192 MiB(Pod の上限 256 MiB の 3/4)に収める。寸法だけでは展開後の大きさが決まらない形式(プログレッシブ JPEG・インターレース PNG・16bit・CMYK)があるので、形式を見分けず、常に最悪の形式として見積もって上限を決めている。WebP(VP8L)はハフマン木が画素数と関係なく 150 MiB ほどまで増えうるので、その分を残してある。上限を変えるときは `image_memory_test.go` が予算に収まることを確かめる。サーバのプロセスごとに同時 1 件までにして、メモリを使い切らないようにしている。Web は送信前に最大辺 512px へ縮小するので通常は影響しないが、縮小に失敗して原ファイルを送ったときは、大きな写真(スマートフォンの 12 メガピクセルなど)が `400` になる。サーバは EXIF の向きを見ない。向きはクライアントの縮小で反映し、縮小に失敗して原ファイルを送ったときだけ向きがずれうる。
- コミット後の画像 URL の発行に失敗すると、更新は済んでいるのに `500` を返す。発行はサーバ内での署名だけで通信をしないので、失敗するのは資格情報などの設定が誤っているときに限られ、その場合はどの画面の画像も出ない。
- どの商品からも参照されなくなった画像の実体は消さない(取り外し・差し替えでも残る)。保存キーは内容のハッシュで、同じ実体を複数の商品が共有しうるため、消すには参照の有無を確かめる必要があり、掃除が複雑になる。
