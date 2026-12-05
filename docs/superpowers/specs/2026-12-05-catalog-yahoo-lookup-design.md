# カタログの外部照会(Yahoo!ショッピング)設計

## 背景

カタログ(`catalog_items`、全世帯共通の JAN→商品名の辞書)には商品を入れる経路が無く、JAN 照会は常に `404`、名前検索は常に空だった(catalog.md「要確認: カタログの供給方法」)。

JAN 照会でカタログに無ければ外部の商品検索 API を引き、見つかった商品をカタログに保存して、2 回目以降はカタログから返す。

## 決定事項(2026-12-05 ユーザ確認済み)

- 外部 API は **Yahoo!ショッピング 商品検索(v3)API** だけを使う。楽天は規約が確認できるまで入れない(公式サイトが 503。2026-05-14 以降は `openapi.rakuten.co.jp` に移行済みで、アプリの再登録が要る)。
- 照会の順序: カタログ → Yahoo。どちらにも無ければ `404`。**見つからなかった JAN は保存しない**(後から出品されたときに引けるようにする)。
- カタログには取得した名前を保存する。**採用フォームでは名前を初期値に入れて編集できるようにし、直した名前は世帯の商品にだけ残す**(カタログへは書き戻さない)。
- 利用者は本人と家族だけで、不特定多数には公開しない。Yahoo の「利用者自身の便宜をはかる非商用目的」の範囲で使う。
- **商品名の上限を 60 文字から 150 文字に広げる**(カタログ商品名と世帯の商品名の両方。ドメインの検証・DB の列・web の検証)。検索語の上限(60 文字)は変えない。
- **世帯の商品名を後から変えられるようにする**(商品の設定ダイアログ。権限は単位・最低在庫の変更と同じ)。

## 規約上の要件(調査結果)

- 商品検索 API には「出店 API 利用約款」ではなく、LINEヤフー共通利用規約とデベロッパーガイドラインが適用されると読める。保存期間の明文の規定は無い。
- **クレジット表示が必須**: 「Webサービス by Yahoo! JAPAN」を `https://developer.yahoo.co.jp/sitemap/` へのリンクとして、画面の下部に、規定の HTML を改変せずに出す。最も目立つ要素にしない。
- 利用制限: 1 クエリ/秒(同一 URL への大量アクセスで一時的に止められる)。家庭の利用頻度では届かないが、サーバ側で 1 秒 1 件に抑える。

## 設計

### server

- `app/catalog` に外部照会の interface を置く:

  ```go
  // ProductSource は JAN から商品名を引く外部の情報源。見つからなければ domain.ErrNotFound を包んで返す。
  type ProductSource interface {
      LookupByJAN(ctx context.Context, j barcode.JAN) (dcatalog.ItemName, error)
  }
  ```

- `Repository` に `Create(ctx, dcatalog.Item) error` を足す。JAN の一意制約違反は `domain.ErrConflict`。
- `Service.LookupByJAN`:
  1. `repo.FindByJAN` で見つかれば返す。`ErrNotFound` 以外のエラーは返す。
  2. `source.LookupByJAN`。`ErrNotFound` ならそのまま返す(`404`)。それ以外の失敗(通信・`429`・応答の形の不正)はログに出し、`ErrNotFound` を返す。外部の障害で商品追加が止まらないよう、画面は独自追加へ進む。
  3. 見つかったら `dcatalog.Item{ID: NewItemID(), JAN, Name}` を `repo.Create`。同時に同じ JAN が保存されて `ErrConflict` になったら、`FindByJAN` で引き直して返す。
- `infra/yahoo`(新規)に `ProductSource` の実装を置く。
  - `GET https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch?appid=…&jan_code=…&results=1`。タイムアウト 3 秒。
  - 1 秒 1 件の制限(`golang.org/x/time/rate` は足さず、前回の呼び出し時刻を `sync.Mutex` で持つだけ)。
  - `hits` が空なら `ErrNotFound`。
  - 名前の整形: 店の出品名は「【送料無料】…」のような装飾が多い。`【…】` と `［…］`・`[…]` の区間と、名前の先頭の丸括弧の区間(`（…）`・`(…)`)を取り除き、連続する空白を 1 つにまとめる。150 文字(rune)を超えれば 150 文字で切る。整形後に空なら `ErrNotFound`。
- 設定 `YAHOO_CLIENT_ID`(任意)。未設定なら外部照会をしない実装(常に `ErrNotFound`)を渡す。`main.go` で選ぶ。
- 商品名の上限: `domain/catalog` の `ItemName` と `domain/product` の `Name` を 150 文字にし、`catalog_items.name` / `products.name` を `varchar(150)` にする(AutoMigrate が列を広げる)。
- 採用で名前を変えられるようにする:
  - `AdoptProductRequest` に `name`(**必須**)を足す。web は採用フォームの名前(初期値はカタログの名前)を必ず送る。
  - `product.Adopt(hid, item, name, unit, minimum)` は `Name` を受け取る。
- 商品名の変更:
  - `ProductSettingsRequest` に `name`(**必須**)を足す。
  - `Product.ChangeSettings(name, unit, minimum)`。`Service.ChangeSettings` も名前を受け取る。

### web

- 商品名の検証を 1〜150 文字にする。
- 採用フォーム(`AdoptForm`)の商品名を、読み取り専用から編集可能な入力欄にする。初期値はカタログの名前。
- 商品の設定ダイアログ(`ProductSettingsDialog`)に商品名の入力欄を足す。
- 商品追加画面(`AddProductPage`)の最下部に、Yahoo のクレジットを規定の HTML で出す。

### 文書

- `api/openapi.yaml`: `AdoptProductRequest.name`、`ProductSettingsRequest.name`、`lookupCatalogByJan` の説明。
- `docs/specs/catalog.md` / `inventory.md` / `docs/knowledge/catalog.md`: 外部照会と保存、採用時の名前の編集、クレジット表示。「要確認: カタログの供給方法」を解消する。「要確認: 検索性能」は、カタログが JAN 照会のたびに少しずつ増える前提で、件数が家庭の規模に留まるため現状(インデックス無しの `ILIKE`)のままとする旨を書いて解消する。

## テスト

- `app/catalog`: カタログにある / 無くて Yahoo にある(保存される)/ どちらにも無い(保存されない)/ Yahoo の失敗は `404` 扱い / 保存の競合で引き直す。
- `infra/yahoo`: `httptest` で応答を返し、パラメータ(`appid`・`jan_code`)、0 件、名前の整形、HTTP エラー、レート制限を確かめる。
- domain: 商品名・カタログ商品名の 150 / 151 文字の境界。`ChangeSettings` で名前が変わる。
- infra/db: 150 文字の名前を保存して読める。
- `app/product` / http: 採用で指定した名前になる。設定で名前が変わる。
- web: 採用フォームで名前を編集して送れる。設定ダイアログで名前を変えられる。クレジットが出る。

## 対象外

- 楽天市場 API(規約の確認後)。
- 8 桁の短縮 JAN(別の要確認項目として扱う)。
- 名前検索で外部 API を引くこと(名前検索はカタログだけ)。
