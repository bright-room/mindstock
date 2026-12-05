# barcode(バーコード)機能仕様書

## 機能概要

barcode は、商品パッケージの JAN コード(13 桁の標準タイプ EAN-13 と 8 桁の短縮タイプ EAN-8)を扱うための最小のドメインである。`server/internal/domain/barcode` に含まれる型は次の 2 つだけで、集約もリポジトリも持たない。

| 型 | 役割 |
|---|---|
| `barcode.JAN` | 13 桁または 8 桁の JAN コードを表す値オブジェクト。桁数・数字のみ・チェックディジットを検証する |
| `barcode.Barcode` | 商品が JAN と紐づいているかを表す値。`Unlinked()`(JAN 無し)/ `LinkedTo(jan)`(JAN 有り) |

この 2 型は 2 つの用途で使われる。

1. **カタログ商品の一意キー**: `catalog.Item` が `JAN` を持ち、JAN でカタログ商品を引く(`GET /api/catalog/items/by-jan/{jan}`)。詳細は [catalog.md](catalog.md)。
2. **世帯内の商品への紐づけ**: `product.Product` が `Barcode` を持ち、同じ世帯での JAN の二重登録を防ぐ判定キーになる。詳細は [inventory.md](inventory.md)。

JAN の入力経路は、**商品追加画面と商品の設定のテキスト入力**と、**カメラによるバーコードの読み取り**(商品追加画面と在庫ホーム)である。読み取りは JAN の検証(`parseJan`)を通った EAN-13・EAN-8 の値だけを採る。カタログに無い JAN は、Yahoo!ショッピング 商品検索(v3)API で商品名を引く(サーバ側。見つかればカタログに保存する)。

## ユースケース

### UC-1: JAN コードで商品を探す

- **アクター**: 登録済みの居住者
- **基本フロー**:
  1. 利用者が商品追加画面(`AddProductPage`)の検索欄に数字を入力する。カメラで読み取る場合は UC-4 を参照(入力と 3 の確認の行を省いて 4 から始まる)。
  2. フロントエンドが入力を trim し、`parseJan` で JAN として解釈する。13 桁か 8 桁の数字でチェックディジットが合っていれば JAN と判定する。JAN と判定された入力では、名前検索の API を呼ばない。
  3. JAN と判定されると「JANコード『…』で商品を探す」の行が出る。
  4. 利用者がその行を押すと、フロントエンドが `GET /api/catalog/items/by-jan/{jan}` を呼ぶ。画面は「JANコードから商品情報を取得中…」の表示になる。
  5. サーバが `barcode.NewJAN` で検証し、`catalog_items` を JAN で引く。無ければ Yahoo!ショッピング 商品検索 API で引き、見つかればカタログに保存する。ヒットすれば `CatalogItem` を返し、画面は商品名を初期値に入れた採用フォームへ進む(商品名は編集できる)。
- **代替・例外フロー**:
  - カタログにも Yahoo にも無い → `domain.ErrNotFound` → `404`(見つからなかった JAN は保存しない)。フロントエンドはこれをエラー扱いにせず、その JAN を読み取り専用で引き継いだ独自追加フォーム(商品名は空で編集可)へ進む。
  - Yahoo の呼び出しの失敗(通信・利用制限・応答の形の不正)は、ログに出して `404` と同じに扱う。`YAHOO_CLIENT_ID` が未設定なら外部を引かない(詳細は [catalog.md](catalog.md))。
  - `404` 以外の失敗 → 画面は「エラーが発生しました」と通知し、検索画面へ戻る。
  - JAN の形式が不正 → `400`(`code: validation`)。画面は事前に `parseJan` で弾くので、画面からは届かない。
  - 未登録 → `403`(`code: not_registered`)。

### UC-2: JAN 付きで商品を世帯に登録する

- **アクター**: 対象世帯で在庫を編集できる居住者(`owner` / `member`。`viewer` は不可)
- **基本フロー(カタログからの採用)**:
  1. 利用者が採用フォームで商品名(初期値はカタログ商品名)・単位・最低在庫を決めて確定する。
  2. フロントエンドが `POST /api/households/{householdId}/products/adoptions` に `{catalogItemId, name, unit, minimumStock}` を送る。
  3. 商品の `Service.Adopt` が在庫編集の権限を確かめ、カタログ商品を引き、`product.Adopt` で指定された名前と、`barcode.LinkedTo(item.JAN)` を持つ商品を作る。
  4. `ProductRepository.Create` が `products` に登録する。
- **基本フロー(独自追加)**:
  1. 利用者が独自追加フォームで商品名・単位・最低在庫を入力して確定する。JAN 照会から進んできた場合は JAN が引き継がれている。
  2. フロントエンドが `POST /api/households/{householdId}/products` に `{name, unit, minimumStock}` を送る。JAN があるときだけ `jan` を加える。
  3. ハンドラが `jan` があれば `barcode.NewJAN` で検証して `barcode.LinkedTo`、無ければ `barcode.Unlinked()` を組み立て、`Service.AddCustom` に渡す。
  4. `ProductRepository.Create` が登録する。JAN 無しの商品は `products.jan` が NULL になる。
- **代替・例外フロー**:
  - 同じ世帯に同一 JAN の商品が既にある(アーカイブ済みを含む) → `domain.ErrConflict` → `409`。登録は行われない。画面は入力を保ったまま「このJANコードの商品はすでに在庫にあります。」と通知する。相手がアーカイブ済みなら、通知の代わりに復元へ誘導する(詳細は [inventory.md](inventory.md) の UC-INV-17)。
  - 世帯が存在しない、または操作者がメンバーでない → `404`。メンバーだが `viewer` → `403`(`code: forbidden`)。
  - `jan` の形式が不正 → `400`。
  - JAN 無しの商品には重複の判定が無い。同じ名前の商品を何件でも追加できる。
- 商品側の振る舞いの詳細は [inventory.md](inventory.md) を参照。

### UC-3: 商品の JAN を変更する

- **アクター**: 対象世帯のオーナー(マスタを管理できる役割)
- **基本フロー**: 商品の設定(`ProductSettingsDialog`)の「JANコード」欄で JAN を差し替える・付ける・空にして外す。`PUT /api/products/{productId}/settings` に `jan` を入れて送り(省くと JAN なし)、`Product.ChangeSettings` が `Barcode` を差し替える。由来は変えない。
- **代替・例外フロー**: 同じ世帯に同一 JAN の別の商品がある(アーカイブ済みを含む) → `409`。相手がアーカイブ済みなら画面は復元へ誘導する([inventory.md](inventory.md) の UC-INV-17)。`jan` の形式が不正 → `400`。オーナーでない → `403`。
- 詳細は [inventory.md](inventory.md) の UC-INV-3 を参照。

### UC-4: カメラでバーコードを読み取る

- **アクター**: 商品追加画面からの読み取りは `owner` / `member` のみ(`viewer` は `/` へ戻される)。在庫ホームからの読み取りは対象世帯の全メンバー(`viewer` を含む)
- **基本フロー(商品追加画面)**:
  1. 利用者が検索欄の隣の「バーコードを読み取る」ボタンを押す。読み取りダイアログ(`ScanDialog`)が背面カメラのプレビューを出す。
  2. `detector.ts` が、ブラウザ標準の `BarcodeDetector` が EAN-13・EAN-8 に対応していればそれを使う。対応していなければ `barcode-detector/ponyfill`(zxing-wasm)を動的に読み込む。WASM は SPA の `assets/` から配信し、外部の CDN は使わない。初期バンドルには含めない。検出器の準備はカメラの起動と並行して始め、準備が終わるまでは「読み取りの準備中…」、終われば「バーコードを枠に合わせてください」と案内する。一度作った ponyfill の検出器はページを開いている間使い回し、準備に失敗したときだけ次に開いたときに作り直す。
  3. `parseJan` を通った最初の値を採る。カメラは検出・閉じる・アンマウントのいずれでも止める。
  4. 確認の行を挟まず、UC-1 の 4 以降(`by-jan` の照会)をそのまま実行する。`/products/new?jan=<JAN>` を開いても同じ照会が自動で走る(不正な `jan` は無視する)。
- **基本フロー(在庫ホーム)**: 手順は [inventory.md](inventory.md) の UC-INV-18 を参照。
- **代替・例外フロー**: カメラの使用が拒否された → 「カメラの使用が許可されていません」。カメラが無い → 「カメラが見つかりません」。それ以外の起動失敗 → 「カメラを起動できませんでした」。いずれもダイアログ内に出し、ダイアログを閉じれば画面に戻る。

## API

barcode 専用のエンドポイントは無い。`JAN` / `Barcode` は catalog と product の API の引数・戻り値に現れる。いずれも Bearer JWT 認証で、登録済みの居住者だけが呼べる(`RequireRegistered`。未登録は `403 not_registered`)。

| API | operationId | barcode の関わり | JAN 関連のエラー |
|---|---|---|---|
| `GET /api/catalog/items/by-jan/{jan}` | `lookupCatalogByJan` | パスの `jan` を `barcode.NewJAN` で検証する。戻り値の `CatalogItem.jan` も JAN | `400 validation`(形式不正)/ `404 not_found`(カタログに無い) |
| `GET /api/catalog/items` | `searchCatalog` | 戻り値の各 `CatalogItem.jan`(引数には現れない) | — |
| `POST /api/households/{householdId}/products` | `addCustomProduct` | 任意のリクエスト項目 `jan`。あれば `LinkedTo`、無ければ `Unlinked` | `400 validation`(形式不正)/ `409 conflict`(世帯内で重複) |
| `POST /api/households/{householdId}/products/adoptions` | `adoptProduct` | リクエストに JAN は無い。サーバがカタログ商品から複写する | `409 conflict`(世帯内で重複) |
| `PUT /api/products/{productId}/settings` | `changeProductSettings` | 任意のリクエスト項目 `jan`。あれば `LinkedTo`、省けば `Unlinked`(JAN を外す) | `400 validation`(形式不正)/ `409 conflict`(世帯内で重複) |
| 商品を返す API 全般 | — | `Product.jan`(JAN 無しの商品では項目ごと省く) | — |

## データモデル

### `barcode.JAN`(値オブジェクト)

`server/internal/domain/barcode/barcode.go`

- `JAN` は `string` を非公開フィールドに持つ struct。`NewJAN(raw)` でだけ作れ、`String()` で取り出す。
- `NewJAN` は trim しない。前後に空白があれば不正。
- 検証(違反は `domain.ErrValidation`):
  1. 文字列長が 13(`janLength`、標準タイプ)か 8(`shortJANLength`、短縮タイプ)であること
  2. 全文字が `0`〜`9` の数字であること
  3. チェックディジット(末尾の桁)が一致すること
- チェックディジット: 末尾を除いた桁を、末尾の直前の桁から左へ 3 倍・1 倍・3 倍…と交互にかけて合計 `sum` を求め、`(10 - sum % 10) % 10` が末尾の桁と一致するかを見る(EAN-13・EAN-8 共通。13 桁なら左から 0 起点の偶数位置が 1 倍・奇数位置が 3 倍、8 桁なら偶数位置が 3 倍・奇数位置が 1 倍になる)。
- 短縮タイプは 13 桁に変換できないので、8 桁のまま持つ。同じ商品の 13 桁と 8 桁は別の JAN として扱う。
- 受理例 `4901234567894` / `49012347`(8 桁) / 拒否例 `4901234567890`・`49012340`(チェックディジット不一致)、`490123456789`(12 桁)、`49012345678AB`(非数字)、` 4901234567894`(前に空白)

### `barcode.Barcode`(値)

- `Barcode` は `jan` と `linked` を非公開フィールドに持つ struct。
- ファクトリ: `Unlinked()`(JAN 無し)/ `LinkedTo(j)`(JAN 有り)。
- 参照: `IsLinked()` / `JAN()`(紐づいているときだけ 2 つ目の戻り値 `ok` が `true`)。
- 「JAN が無い」を `*JAN` や空文字で表さず、型で区別する。

### 対応規格

対応するのは **EAN-13(JAN 標準タイプ)と EAN-8(JAN 短縮タイプ)だけ**。UPC-A、ITF、CODE128 などを表す型は無い。

### 永続化(GORM モデル)

| テーブル | カラム | 内容 |
|---|---|---|
| `catalog_items`(`catalogItemRow`) | `jan varchar(13) NOT NULL` | カタログ商品の JAN。一意インデックスでカタログ全体で一意 |
| `products`(`productRow`) | `jan varchar(13)`(NULL 可) | 商品の JAN。NULL なら `Unlinked`。`(household_id, jan)` の部分一意インデックス `products_household_jan`(`jan IS NOT NULL` の行だけ)で、世帯内で一意 |

- 復元: `productRow.jan` が NULL でなければ `barcode.NewJAN` を通して `LinkedTo`、NULL なら `Unlinked()`。DB の値が不正なら復元エラー(`500`)。
- 書き込み: `Barcode.JAN()` が `ok` のときだけ `jan` に値を入れる。
- 商品の更新(`ProductRepository.Save`)は `jan` も書き換える。JAN を外すと NULL に戻る。

### 世帯内の重複判定

重複は、アプリケーションが事前に調べるのではなく、`products` の部分一意インデックスで判定する。`ProductRepository.Create` は `ON CONFLICT DO NOTHING` で登録し、影響行数が 0 なら `domain.ErrConflict` を返す(一意制約違反を起こすと PostgreSQL がトランザクションを中断させるため)。`ProductRepository.Save` は一意制約違反(`gorm.ErrDuplicatedKey`)を `domain.ErrConflict` に包む(更新はユースケースの最後の書き込みなので、中断されても困らない)。インデックスは商品の状態で絞らないので、アーカイブ済みの商品も重複の対象になる。同じ JAN の商品を新しく作らず、復元して使い続けてもらうためで、画面は復元へ誘導する。JAN が NULL の行は対象外。

## エラー・例外

| 発生源 | エラー | HTTP | 契機 |
|---|---|---|---|
| `barcode.NewJAN` | `domain.ErrValidation` | `400`(`code: validation`) | 桁数不一致 / 非数字混在 / チェックディジット不一致 / 前後の空白 |
| `CatalogRepository.FindByJAN` | `domain.ErrNotFound` | `404`(`code: not_found`) | カタログに当該 JAN が無い(現行は常に) |
| `ProductRepository.Create` / `Save` | `domain.ErrConflict` | `409`(`code: conflict`) | 同じ世帯に同一 JAN の商品が既にある |
| 登録済みの確認(`RequireRegistered`) | 未登録 | `403`(`code: not_registered`) | 居住者として登録されていない |

エラーからレスポンスへの変換は `httpapi.WriteError`(`classify`)が一括で行う(詳細は [catalog.md](catalog.md) と `server/internal/http/errors.go`)。フロントエンドでは、JAN 照会の `404` だけが独自追加フォームへの切り替えとして扱われ、エラー表示はしない。

## 制約事項・要確認

### 制約事項

- **カメラによる読み取りは、HTTPS(または localhost)でカメラの使用が許可されたブラウザでだけ使える**。読み取れるのは EAN-13・EAN-8 だけで、JAN として正しくない値は無視して読み取りを続ける。商品の設定の JAN 欄にはカメラの入口が無く、テキスト入力だけ。
- **外部の商品 API は Yahoo!ショッピング 商品検索(v3)API だけ**を使う。照会の順序はカタログ → Yahoo で、利用者は本人と家族だけ(非商用目的の範囲)。画面にクレジット表示を出す(詳細は [catalog.md](catalog.md))。
- **カタログの初期データは無い**。カタログは JAN 照会のたびに Yahoo から取得した商品が保存されて増える(詳細は [catalog.md](catalog.md))。
- **1 つの商品に JAN は最大 1 件**。複数のバーコード(型番違い・リニューアル後の JAN など)の紐づけは表現できない。
- **EAN-13・EAN-8 以外の規格は対応しない**。12 桁の UPC-A などを入力しても `barcode.NewJAN` が拒み、画面では単なる商品名の検索として扱われる。
- **登録後の JAN は、商品の設定(オーナーだけ)で変更・追加・削除できる**。世帯内の重複は登録時と同じく `409` になる。カタログから採用した商品の JAN を変えても、由来のカタログ商品はそのまま残り、カタログにも書き戻さない(詳細は [inventory.md](inventory.md) の UC-INV-3)。
