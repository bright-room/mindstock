# カメラによるバーコード読み取り 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 商品追加画面と在庫ホームにカメラボタンを足し、読み取った JAN で「追加の検索」と「世帯の在庫の呼び出し(使った/補充した/詳細)」をできるようにする。

**Architecture:** web だけの変更(サーバ・`api/openapi.yaml` は触らない)。読み取りは新しい `features/barcode/` に置き、ブラウザ標準の `BarcodeDetector` があればそれを、無ければ `barcode-detector` ponyfill(zxing-wasm)をカメラを開いたときだけ動的 import する。在庫ホームは読み込み済みの `listStocks` の `product.jan` と手元で照合し、無ければ `/products/new?jan=…` に遷移して既存の JAN 検索を自動実行する。

**Tech Stack:** React 19 / TanStack Router / TanStack Query / Vitest + Testing Library / Storybook / `barcode-detector@3.2.5`(依存 `zxing-wasm@3.1.8`)

**Spec:** `docs/superpowers/specs/2026-12-06-barcode-camera-scan-design.md`

## Global Constraints

- 読み取る対象は JAN(EAN-13 / EAN-8)だけ。読み取った値は `parseJan`(`web/src/features/catalog/jan.ts`)で検証し、通らない値は捨てて読み取りを続ける。
- 在庫ホームでの読み取りはサーバへ問い合わせない。新しい API を作らない。
- WASM は自前配信する(CDN から読まない)。`zxing-wasm/reader/zxing_reader.wasm?url` を Vite で `assets/` に出力し、`prepareZXingModule` の `locateFile` で指す。
- 読み取りの部品(ponyfill / WASM)は初期バンドルに入れない(動的 import)。
- 在庫を編集できない役割(`canEditStock` が偽)には [使った] [補充した] を出さない。
- 画面は `web/src/ui/` の部品で組む。アイコンは `lucide-react` の `ScanBarcode`、ボタンのラベル(アクセシブルネーム)は「バーコードを読み取る」。
- 依存の追加は `web/package.json` に固定バージョン(既存と同じく `^` なし)。
- コミットメッセージは日本語、issue/PR 番号を書かない、末尾に `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。

## Review Focus

1. **ダイアログを閉じてもカメラが点いたまま** — 閉じる・JAN 検出・アンマウントのどれでも `MediaStreamTrack.stop()` が呼ばれること(Task 2 のテストで固定)。
2. **同じバーコードで `onDetected` が 2 回呼ばれる** — 1 回目で読み取りループを止め、以降は呼ばない(Task 2)。
3. **在庫一覧が読み込み中・失敗中に読み取る** — 照合の母集団が無いので「世帯にない」と誤判定して追加画面へ飛ぶ。在庫が読めるまでカメラボタンを無効にする(Task 3)。
4. **閲覧者が世帯にない JAN を読み取る** — 追加画面には入れない(ルートが `/` に戻す)。遷移せず「この世帯に見つかりませんでした」と通知する(Task 3)。
5. **`?jan=` に不正な値が入った URL を直接開く** — `parseJan` を通らなければ無視して通常の検索画面を出す(Task 4)。

---

### Task 1: JAN 検出器(標準 / ponyfill の切り替え)

**Files:**
- Modify: `web/package.json`(`dependencies` に `"barcode-detector": "3.2.5"`)、`web/package-lock.json`(`npm install` で更新)
- Create: `web/src/features/barcode/detector.ts`
- Test: `web/src/features/barcode/detector.test.ts`

**Interfaces:**
- Produces:
  - `export type JanDetector = { detect(source: HTMLVideoElement): Promise<string[]> }` — 検出した生の文字列(未検証)を返す
  - `export async function createJanDetector(): Promise<JanDetector>`

- [ ] **Step 1: 失敗するテストを書く**(`globalThis.BarcodeDetector` を `vi.stubGlobal` で差し替え、ponyfill は `vi.mock("barcode-detector/ponyfill", …)` で偽物にする)
  - `標準の BarcodeDetector が ean_13 と ean_8 に対応していればそれを使う`: `getSupportedFormats` が `["ean_13","ean_8","qr_code"]` → 標準のコンストラクタが `{ formats: ["ean_13","ean_8"] }` で呼ばれ、ponyfill は呼ばれない。`detect` の結果 `[{ rawValue: "4901234567894" }]` → `["4901234567894"]`。
  - `標準が無ければ ponyfill を使う`: `BarcodeDetector` 未定義 → ponyfill のコンストラクタが `{ formats: ["ean_13","ean_8"] }` で呼ばれ、`prepareZXingModule` が `overrides.locateFile` 付きで呼ばれる。
  - `標準が EAN に対応していなければ ponyfill を使う`: `getSupportedFormats` が `["qr_code"]` → ponyfill。
- [ ] **Step 2: 失敗を確認** — Run: `cd web && npx vitest run src/features/barcode/detector.test.ts` / Expected: FAIL(モジュールが無い)
- [ ] **Step 3: 実装** — `npm install barcode-detector@3.2.5 --save-exact` のあと `detector.ts` を書く。ponyfill は `await import("barcode-detector/ponyfill")`、WASM の URL は `await import("zxing-wasm/reader/zxing_reader.wasm?url")` の `default`。`locateFile(path, prefix)` は `.wasm` で終わるときだけその URL、それ以外は `prefix + path`。標準 API の型は `globalThis` から `unknown` 経由で取り出す(TS の lib に無いため)。
- [ ] **Step 4: 通過を確認** — 同じコマンドで PASS。`npm run build` が通り、`../server/web/dist/assets/` に `zxing_reader-*.wasm` が出て、`index-*.js`(初期チャンク)に `zxing` の文字列が含まれないこと(`grep -L zxing ../server/web/dist/assets/index-*.js` が該当ファイルを出す)。
- [ ] **Step 5: コミット** — `feat(web): バーコードの JAN 検出器を追加する`

### Task 2: 読み取りダイアログ `ScanDialog`

**Files:**
- Create: `web/src/features/barcode/ScanDialog.tsx`、`web/src/features/barcode/ScanDialog.stories.tsx`
- Test: `web/src/features/barcode/ScanDialog.test.tsx`

**Interfaces:**
- Consumes: `createJanDetector`(Task 1)、`parseJan`
- Produces: `export function ScanDialog(props: { open: boolean; onClose: () => void; onDetected: (jan: string) => void }): JSX.Element`
  - `open` が真の間だけカメラを起動する。`parseJan` を通った最初の値で `onDetected(jan)` を 1 回だけ呼び、カメラを止める(閉じるのは呼び出し側)。

- [ ] **Step 1: 失敗するテストを書く**(`navigator.mediaDevices.getUserMedia` を `vi.stubGlobal`/`Object.defineProperty` で偽物にし、`stop` を `vi.fn()` にした track を返す。`./detector` は `vi.mock`。ループは fake timers で進める)
  - `読み取った有効な JAN で onDetected を 1 回だけ呼び、カメラを止める`: detect が `["123"]` → `["4901234567894"]` → `["4901234567894"]` と返す → `onDetected` は `"4901234567894"` で 1 回、`stop` が呼ばれる。
  - `閉じるとカメラを止める`: 起動後に「閉じる」ボタン → `onClose` が呼ばれ、`open=false` で再描画すると `stop` が呼ばれる。
  - `アンマウントでカメラを止める`。
  - `getUserMedia` が `DOMException("", "NotAllowedError")` → 「カメラの使用が許可されていません」を表示。`"NotFoundError"` → 「カメラが見つかりません」。それ以外 → 「カメラを起動できませんでした」。`navigator.mediaDevices` 自体が無い → 「カメラを起動できませんでした」。
- [ ] **Step 2: 失敗を確認** — Run: `cd web && npx vitest run src/features/barcode/ScanDialog.test.tsx` / Expected: FAIL
- [ ] **Step 3: 実装** — `ui/Dialog` に `title="バーコードを読み取る"`、中に `<video autoPlay muted playsInline>`(背面カメラ: `{ video: { facingMode: "environment" }, audio: false }`)、案内文「バーコードを枠に合わせてください」、`actions` に「閉じる」(`Button variant="ghost"`)。検出は `setTimeout` で 200ms ごと。起動・ループ・停止は 1 つの `useEffect`(依存 `open`)にまとめ、cleanup で止める。エラー文言は上記の 3 種そのまま。
- [ ] **Step 4: 通過を確認** — 同じコマンドで PASS。
- [ ] **Step 5: Story** — 「通常」(カメラ起動中の見た目)と「許可されていない」(エラー表示)を置く。Story では `getUserMedia` を decorator で差し替える。`npm run build-storybook` が通ること。
- [ ] **Step 6: コミット** — `feat(web): バーコードの読み取りダイアログを追加する`

### Task 3: 在庫ホームからの読み取り

**Files:**
- Modify: `web/src/features/stock/stockLabels.ts`(関数追加)、`web/src/features/stock/StockHomePage.tsx`、`web/src/app/router.tsx`(`IndexPage`)
- Create: `web/src/features/stock/ScanResultSheet.tsx`、`web/src/features/stock/ScanResultSheet.stories.tsx`
- Test: `web/src/features/stock/stockLabels.test.ts`、`web/src/features/stock/ScanResultSheet.test.tsx`、`web/src/features/stock/StockHomePage.test.tsx`

**Interfaces:**
- Consumes: `ScanDialog`(Task 2)、既存の `MoveSheet`
- Produces:
  - `export function findStockByJan(stocks: Stock[], jan: string): Stock | undefined`(`stockLabels.ts`)
  - `export function ScanResultSheet(props: { stock: Stock | null; canEdit: boolean; onClose: () => void; onMove: (mode: "replenish" | "consume") => void; onOpenProduct: (productId: string) => void }): JSX.Element` — `stock !== null` のとき開く
  - `StockHomePage` の Props に `onScanUnknown: (jan: string) => void` を追加

- [ ] **Step 1: 失敗するテストを書く**
  - `findStockByJan`: `product.jan` が一致する在庫を返す / 無ければ `undefined` / `jan` 未設定の商品には一致しない。
  - `ScanResultSheet`: 商品名と「残り {quantity} {unit}」を表示。`canEdit` 真で「使った」「補充した」→ `onMove("consume")` / `onMove("replenish")`。`canEdit` 偽ではその 2 つが無い。「詳細を見る」→ `onOpenProduct(product.id)`。
  - `StockHomePage`(`ScanDialog` は `vi.mock` で「押すと `onDetected(jan)` を呼ぶボタン」に置き換える):
    - 一致する JAN → 結果シートに商品名が出る。「使った」→ `MoveSheet`(消費)が開く。
    - 一致しない JAN、owner → `onScanUnknown(jan)` が呼ばれる。
    - 一致しない JAN、viewer → `onScanUnknown` は呼ばれず「この世帯に見つかりませんでした」が通知される(`showNotice`)。
    - 在庫の読み込み中・失敗中は「バーコードを読み取る」ボタンが無効。
- [ ] **Step 2: 失敗を確認** — Run: `cd web && npx vitest run src/features/stock` / Expected: FAIL
- [ ] **Step 3: 実装**
  - `StockHomePage`: `SearchField` と `IconButton`(`tone="surface"`, label「バーコードを読み取る」, `ScanBarcode`)を横並び(`flex gap-2`, 検索欄 `flex-1`)。`disabled={!stocks.isSuccess}`。検出時はダイアログを閉じ、`findStockByJan` → 見つかれば結果シート、無ければ編集可なら `onScanUnknown`、不可なら通知。結果シートの `onMove` でシートを閉じて `MoveSheet` を開く。
  - `IndexPage`: `onScanUnknown={(jan) => void navigate({ to: "/products/new", search: { jan } })}`(型は Task 4 の `validateSearch` で通る。Task 4 と同じ PR に入るので、先に Task 4 を入れてもよい)。
- [ ] **Step 4: 通過を確認** — `npx vitest run src/features/stock` PASS。
- [ ] **Step 5: Story** — `ScanResultSheet`: 「編集可」「閲覧のみ」。`StockHomePage` の既存 Story が壊れていないこと(`npm run build-storybook`)。
- [ ] **Step 6: コミット** — `feat(web): 在庫ホームでバーコードを読み取って在庫を呼び出せるようにする`

### Task 4: 商品追加画面での読み取りと `?jan=` の自動検索

**Files:**
- Modify: `web/src/features/catalog/AddProductPage.tsx`、`web/src/app/router.tsx`(`addProductRoute`・`AddProductRoutePage`)
- Test: `web/src/features/catalog/AddProductPage.test.tsx`、`web/src/app/router.test.tsx`

**Interfaces:**
- Consumes: `ScanDialog`(Task 2)
- Produces:
  - `AddProductPage` の Props に `initialJan?: string` を追加
  - `addProductRoute` に `validateSearch: (search) => ({ jan?: string })`(`parseJan(String(search.jan ?? ""))` が null なら `jan` を持たない)

- [ ] **Step 1: 失敗するテストを書く**
  - `AddProductPage`(`ScanDialog` は Task 3 と同じく `vi.mock`):
    - 検索画面で「バーコードを読み取る」→ 検出 `"4901234567894"` → `GET /api/catalog/items/by-jan/{jan}` が `jan: "4901234567894"` で呼ばれ、ヒットすれば採用フォーム(商品名の初期値)が出る。確認の行(「JANコード『…』で商品を探す」)を押さなくてよい。
    - `initialJan="4901234567894"` で描画 → 同じ照会が自動で 1 回だけ呼ばれる。404 なら JAN を引き継いだ独自追加フォーム。
    - 「検索に戻る」で戻ると検索欄に読み取った JAN が残っている。
  - `router.test.tsx`: `/products/new?jan=4901234567894` で照会が走る。`/products/new?jan=123` は照会せず通常の検索画面。
- [ ] **Step 2: 失敗を確認** — Run: `cd web && npx vitest run src/features/catalog/AddProductPage.test.tsx src/app/router.test.tsx` / Expected: FAIL
- [ ] **Step 3: 実装** — `SearchStep` に `onScan` を足し、検索欄の横にカメラボタン(Task 3 と同じ並び)。`AddProductPage` で検出時に `setInput(jan)` して `lookup(jan)`。`initialJan` はマウント時の 1 回だけ同じ処理(StrictMode の二重実行で 2 回照会しないよう `useRef` で抑える)。`AddProductRoutePage` は `addProductRoute.useSearch()` の `jan` を渡す。
- [ ] **Step 4: 通過を確認** — 同じコマンドで PASS。
- [ ] **Step 5: コミット** — `feat(web): 商品追加画面でバーコードを読み取って検索できるようにする`

### Task 5: 仕様書の更新と全体の検証

**Files:**
- Modify: `docs/specs/barcode.md`、`docs/knowledge/barcode.md`(「カメラによる読み取りは無い」「後から入れる」の記述を、今回の 2 つの入口と手元照合の判断に書き換える)。`docs/specs/inventory.md` に在庫ホームの読み取り(UC)を追記。

- [ ] **Step 1: 文書を更新** — 「カメラ」「読み取り」で grep して該当箇所をすべて直す。設計判断(在庫ホームはサーバに問い合わせない理由、標準 API と WASM の切り替え)を knowledge に残す。
- [ ] **Step 2: 全体検証** — Run: `cd web && npm run lint && npm test && npm run build && npm run build-storybook` / Expected: すべて成功。
- [ ] **Step 3: 実機確認** — `mise` の開発サーバで、スマートフォン(HTTPS もしくは localhost 転送)から 2 つの入口で JAN を読み取れることを確かめる。iOS Safari(ponyfill 経路)と Android Chrome(標準経路)の両方。
- [ ] **Step 4: コミット** — `docs: カメラによるバーコード読み取りを仕様と業務知識に反映する`
