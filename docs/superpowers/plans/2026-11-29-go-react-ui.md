# UI フェーズ(B' パントリーオレンジ + Storybook + MUI 撤去)実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** web の全画面を B' パントリーオレンジのトーンで自前部品層 `web/src/ui/` に置き換え、Storybook で部品と画面を目視レビューできるようにし、MUI と emotion を依存から外す。

**Architecture:** 見た目の値は Tailwind v4 の `@theme` トークンに一本化する。振る舞い(フォーカス管理・キーボード・ARIA)は Radix UI、見た目は Tailwind で `web/src/ui/` に部品を作る。画面(`web/src/features/**`)は部品の組み合わせと配置だけを書く。移行中は MUI と共存させ、最後のタスクで撤去する。

**Tech Stack:** React 19 / Vite 8 / Tailwind CSS v4 / Radix UI(`@radix-ui/react-dialog` `react-radio-group` `react-checkbox` `react-toast`)/ `lucide-react` / `@fontsource/m-plus-rounded-1c` / Storybook 10(`storybook` `@storybook/react-vite` `@storybook/addon-a11y`)/ Vitest + Testing Library

**Spec:** `docs/superpowers/specs/2026-11-29-go-react-ui-design.md`(モック原本 `docs/superpowers/ui-mock/stock-home-pantry-orange.html`)

## Global Constraints

- 操作の流れ(画面遷移・手順・文言)は変えない。見た目と配置だけを変える。
- 既存テストは原則そのまま通す。変えてよいのは MUI 固有の構造に依存していた箇所だけで、テストの意味(守っている振る舞い)は変えない。書き換えたら commit メッセージ本文に理由を書く。
- 画面(`src/features/**`, `src/app/**`)に色・角丸・影の生値(`#xxxxxx`、`rounded-[..px]`、`bg-gray-100` 等の Tailwind 既定パレット)を書かない。トークン名のクラス(`bg-band`、`text-ink-sub`、`rounded-card` 等)か `src/ui` の部品を使う。
- トークン値は設計書の表どおり。特に `band` = `#B5521A`、`band-sub` = `#FFF1E6`(モックの値ではない)。
- フォントは M PLUS Rounded 1c(400/500/700/800)を @fontsource で自前配信。Google Fonts CDN は使わない。
- 入力欄の文字は 16px、触れる対象は 44px 以上、本文コントラストは 4.5:1 以上。
- ダークモードは作らない。
- 無関係な整形差分を出さない(web に Prettier 設定は無い)。
- 新しく作る部品・画面にはすべて `*.stories.tsx` を隣に置く。
- 各タスクの完了条件: `npm run lint` / `npm test` / `npm run build` / `npm run build-storybook`(Task 1 以降)がすべて通る。
- コミットメッセージに issue/PR 番号を書かない。末尾に `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。

## Review Focus

1. ダイアログ・シートを開いている間に Tab を押し続ける → フォーカスが中に留まり、Esc で閉じ、閉じたら開いたボタンへフォーカスが戻る。(Task 5 のテストで固定)
2. 長い商品名(全角 30 文字)と大きな数量・長い単位(`12345ロール`)→ タイル・行が横にはみ出さず省略表示される。390px 幅でページに横スクロールが出ない。(Task 7 の Story「長い名前」で目視、Task 7 のテストで `truncate` を確認)
3. viewer 権限 → 追加・補充・消費・希望などの操作ボタンが置き換え後も出ない。(既存テストが固定。消さないこと)
4. 読み込み中・失敗・空の 3 状態 → 全画面で `Spinner`(role=progressbar)/`ErrorState`(再試行)/`EmptyState` に置き換わり、失敗時に空表示が出ない。(各画面タスクの既存テスト + Story)
5. 840px 以上 → 下部ナビが消えサイドバーになり、在庫ホームの帯から世帯名ボタンとお知らせが消える。(既存の AppShell / StockHomePage テストが固定)

---

## ファイル構成

```
web/
  .storybook/main.ts            Storybook 設定(react-vite、addon-a11y、stories は src/**/*.stories.tsx)
  .storybook/preview.tsx        index.css とフォントを読み込み、既定ビューポート 390px
  src/theme/index.css           @theme トークン(色・角丸・フォント)
  src/theme/Tokens.stories.tsx  トークン一覧
  src/testing/fakeApi.ts        Story/テスト共用の偽 Api(vitest に依存しない)
  src/testing/samples.ts        サンプルデータ(世帯・在庫・活動など)
  src/testing/StoryProviders.tsx 画面 Story 用 decorator
  src/ui/cx.ts                  クラス結合ヘルパ
  src/ui/<Component>.tsx        部品(1 ファイル 1 部品)+ <Component>.stories.tsx + 必要なら <Component>.test.tsx
  src/features/**               画面を部品で組み直す(各画面に *.stories.tsx を追加)
```

---

### Task 1: 土台(トークン・フォント・Storybook・依存)

**Files:**
- Modify: `web/package.json`(依存と scripts)、`web/src/theme/index.css`、`web/src/main.tsx`(フォント import 差し替え)、`web/eslint.config.js`(`storybook-static` を ignore)、`.github/workflows/ci.yml`(web ジョブに build-storybook)、`web/.gitignore` または ルート `.gitignore`(`storybook-static`)
- Create: `web/.storybook/main.ts`、`web/.storybook/preview.tsx`、`web/src/theme/Tokens.stories.tsx`

**Interfaces:**
- Produces: Tailwind クラスとして使えるトークン名(以降の全タスクが使う):
  - 色: `ground` `surface` `ink` `ink-sub` `band` `band-sub` `primary` `primary-ink` `tint` `tint-strong` `tint-muted` `line` `status-out` `status-out-ink` `status-low` `status-low-ink` `status-ok` `status-ok-ink` `dot` `nav` `nav-ink`
  - 角丸: `rounded-sm`=12px(`--radius-sm`)、`rounded-card`=20px、`rounded-row`=18px、`rounded-band`=28px、`rounded-full`
  - フォント: `font-sans` = `"M PLUS Rounded 1c", system-ui, sans-serif`
- Produces: scripts `storybook`(`storybook dev -p 6006`)、`build-storybook`(`storybook build`)

- [ ] **Step 1:** 依存を追加する。`npm i @radix-ui/react-dialog @radix-ui/react-radio-group @radix-ui/react-checkbox @radix-ui/react-toast lucide-react @fontsource/m-plus-rounded-1c` と `npm i -D storybook @storybook/react-vite @storybook/addon-a11y`(版は 10.6 系。Vite 8 対応は peerDependencies で確認済み)。
- [ ] **Step 2:** `index.css` に `@theme` を追加する。値は設計書「トークン」の表どおり(`status-out`=`#D93A2B`/`status-out-ink`=`#FFFFFF`、`status-low`=`#FFC46B`/`-ink`=`#2A1A10`、`status-ok`=`#FBE6D6`/`-ink`=`#8A3A0B`、`nav`=`#2A1A10`/`nav-ink`=`#F3DCCB`)。`body` に `bg-ground text-ink font-sans`。既存の `@layer theme, base, mui, components, utilities;` は Task 13 まで残す。
- [ ] **Step 3:** `main.tsx` の `@fontsource/noto-sans-jp/*` を `@fontsource/m-plus-rounded-1c/{400,500,700,800}.css` に差し替える。`theme.ts` の `fontFamily` も同じ値に揃える(MUI 部品が残る間の見た目を揃えるため)。
- [ ] **Step 4:** `.storybook/main.ts`(framework `@storybook/react-vite`、addons `@storybook/addon-a11y`、stories `../src/**/*.stories.@(ts|tsx)`)と `preview.tsx`(`../src/theme/index.css` とフォント 4 ウェイトを import、viewport の既定を 390×844、選択肢に 1280×800)を作る。
- [ ] **Step 5:** `Tokens.stories.tsx` に色見本(名前・値・その上の文字色見本)、角丸見本、文字サイズ見本(30/800、16、13、11)を 1 Story で並べる。
- [ ] **Step 6:** CI の web ジョブで `npm run build` の後に `npm run build-storybook` を実行するステップを足す。
- [ ] **Step 7:** 検証。Run: `npm run lint && npm test && npm run build && npm run build-storybook` → すべて成功。`npm run storybook` で Tokens が表示されることを目視。
- [ ] **Step 8:** Commit(`feat(web): Storybook とデザイントークンを導入`)。

---

### Task 2: Story/テスト共用の土台(偽 Api・サンプル・decorator)

**Files:**
- Create: `web/src/testing/fakeApi.ts`、`web/src/testing/samples.ts`、`web/src/testing/StoryProviders.tsx`、`web/src/testing/fakeApi.test.ts`

**Interfaces:**
- Produces:
  - `type FakeRoute = (init: unknown) => Promise<unknown> | unknown` — 戻り値は openapi-fetch の `{ data }` / `{ error, response }` 形をそのまま返す。
  - `type FakeRoutes = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", Record<string, FakeRoute>>>` — キーは openapi のパス文字列(例 `"/api/households/{householdId}/stocks"`)。
  - `function fakeApi(routes: FakeRoutes): Api` — 未定義のパスを呼ぶと `Error("fakeApi: GET /api/... is not defined")` を throw。
  - `const pendingRoute: FakeRoute`(解決しない Promise。読み込み中 Story 用)と `const failingRoute: FakeRoute`(reject。失敗 Story 用)。
  - `samples.ts`: `households`(owner の世帯「わが家」・viewer の世帯「実家」)、`stocks`(モックの 6 品: 牛乳 0本 out / トイレットペーパー 2ロール low 予測5日 / シャンプー 1本 low 予測9日 / お米 3kg ok 予測20日 / 洗濯洗剤 2本 ok / ティッシュ 5箱 ok 予測30日)、`session`(registered、displayName「たろう」)、および以降の画面タスクが必要に応じて足す。型は `src/api/schema.gen.ts` の components から取る。
  - `function StoryProviders(props: { api: Api; children: ReactNode }): JSX.Element` — Story ごとに新しい `QueryClient({ defaultOptions: { queries: { retry: false } } })`、`AppContextProvider`(auth は `getToken` が `"story"` を返す偽物)。
  - `function withApi(routes: FakeRoutes): Decorator` — Storybook の decorator を返す。
- 既存テストを共用版へ移すのは任意(移すならテストの意味を変えない)。

- [ ] **Step 1:** `fakeApi.test.ts` に失敗するテストを書く: `fakeApi({ GET: { "/api/households": () => ({ data: { households } }) } }).GET("/api/households")` が `{ data: { households } }` を返す / 未定義パスで `fakeApi: GET /api/x is not defined` を含むエラーで reject する。
- [ ] **Step 2:** Run: `npx vitest run src/testing/fakeApi.test.ts` → FAIL(モジュール無し)。
- [ ] **Step 3:** `fakeApi.ts`・`samples.ts`・`StoryProviders.tsx` を実装する。`fakeApi.ts` と `samples.ts` は `vitest` を import しない(Storybook でも使うため)。
- [ ] **Step 4:** Run: `npx vitest run src/testing` → PASS。
- [ ] **Step 5:** Commit(`test(web): Story とテストで共用する偽 Api を追加`)。

---

### Task 3: 基本部品

**Files:**
- Create: `web/src/ui/cx.ts`、`web/src/ui/Button.tsx`、`web/src/ui/IconButton.tsx`、`web/src/ui/Spinner.tsx`、`web/src/ui/StatusChip.tsx`、`web/src/ui/Avatar.tsx`、`web/src/ui/Thumbnail.tsx`、各 `*.stories.tsx`、`web/src/ui/basic.test.tsx`

**Interfaces:**
- Produces:
  - `cx(...parts: Array<string | false | null | undefined>): string`
  - `Button(props: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "md" | "sm"; loading?: boolean; icon?: ReactNode })` — 既定 `type="button"`、`variant="primary"`。primary は `bg-primary text-ink`、secondary は `bg-surface border border-line text-ink`、ghost は地なし `text-primary-ink`、danger は `bg-status-out text-status-out-ink`。高さ md=44px / sm=36px(sm は行内の補助操作だけに使う)、`rounded-full`、700。`loading` のとき `disabled` + `Spinner` を表示し `aria-busy="true"`。disabled は `opacity-45`。
  - `IconButton(props: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; tone?: "surface" | "onBand" | "inverse"; children: ReactNode })` — 44×44 の円。`aria-label={label}`。`onBand` は `bg-white/16 text-white`(帯の上)、`inverse` は `bg-surface text-band`。
  - `Spinner(props: { label?: string; className?: string })` — `role="progressbar"`、`aria-label` 既定「読み込み中」。
  - `StatusChip(props: { status: "out" | "low" | "ok" })` — 文言は既存 `statusLabel`(`src/features/stock/stockLabels.ts`)を使う。11px/800、`rounded-full`、色は `status-*` トークン。
  - `Avatar(props: { name: string; size?: 32 | 40 })` — 頭文字 1 文字、`bg-tint text-primary-ink`。
  - `Thumbnail(props: { name: string; imageUrl?: string; size?: 36 | 40 | 48 })` — 画像があれば `alt={`${name}の画像`}` の `<img>`(既存テストが role=img で探す)、無ければ頭文字(`aria-hidden`)。角丸 12px、`bg-tint text-primary-ink`。

- [ ] **Step 1:** `basic.test.tsx` に失敗するテストを書く:
  - `Button` に `loading` を渡すと `getByRole("button")` が disabled で `aria-busy="true"`、中に `progressbar` がある。
  - `Button` の既定 type が `"button"`。
  - `IconButton label="お知らせ"` が `getByRole("button", { name: "お知らせ" })` で見つかる。
  - `Spinner` が `getByRole("progressbar", { name: "読み込み中" })` で見つかる。
  - `StatusChip status="low"` が「そろそろ」を表示する。
  - `Thumbnail` に `imageUrl` を渡すと `getByRole("img", { name: "牛乳の画像" })`、渡さないと img が無く「牛」が出る。
- [ ] **Step 2:** Run: `npx vitest run src/ui/basic.test.tsx` → FAIL。
- [ ] **Step 3:** 部品を実装する。アイコンは `lucide-react`。
- [ ] **Step 4:** Run: `npx vitest run src/ui` → PASS。
- [ ] **Step 5:** Story を書く: Button は variant × {通常, disabled, loading} の一覧、IconButton は 3 tone(onBand は `bg-band` の上に置く)、StatusChip は 3 状態、Thumbnail は画像あり/なし。
- [ ] **Step 6:** Run: `npm run lint && npm run build-storybook` → 成功。
- [ ] **Step 7:** Commit(`feat(web): 基本部品を追加`)。

---

### Task 4: 入力部品

**Files:**
- Create: `web/src/ui/TextField.tsx`、`web/src/ui/SearchField.tsx`、`web/src/ui/RadioGroup.tsx`、`web/src/ui/Checkbox.tsx`、`web/src/ui/ViewToggle.tsx`、各 `*.stories.tsx`、`web/src/ui/inputs.test.tsx`
- Move: `web/src/features/stock/QuantityStepper.tsx` → `web/src/ui/QuantityStepper.tsx`(呼び出し元 `MoveSheet.tsx`・`CorrectDialog.tsx` の import を更新)

**Interfaces:**
- Produces:
  - `TextField(props: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string; multiline?: boolean })` — `<label>` で関連付け(`getByLabelText(label)` で見つかる)、`error` は `aria-invalid` と `aria-describedby`。入力 16px、高さ 48px、`rounded-sm`、`border-line`、focus で `border-primary`。`multiline` は `<textarea>`。
  - `SearchField(props: { value: string; onChange: (v: string) => void; placeholder: string })` — 46px の `rounded-full`、左に検索アイコン。placeholder は呼び出し側が渡す(既存テストが `getByPlaceholderText("在庫を検索")` で探す)。
  - `RadioGroup<T extends string>(props: { label: string; value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string; description?: string }> })` — Radix RadioGroup。各項目は role=radio、矢印キーで移動。
  - `Checkbox(props: { checked: boolean; onCheckedChange: (v: boolean) => void; label: string; className?: string })` — Radix Checkbox。`getByRole("checkbox", { name: label })` で見つかる。
  - `ViewToggle(props: { value: "list" | "grid"; onChange: (v: "list" | "grid") => void })` — **Radix ToggleGroup は使わない**(single モードで role=radio になり、既存テストの `getByRole("button", { name: "グリッド" })` と `aria-pressed` を壊すため。設計書からの逸脱としてここに記録)。2 つの `<button aria-pressed>`、`aria-label` は「リスト」「グリッド」、アイコンのみ。選択中は `bg-surface text-primary-ink`、地は `bg-tint-muted rounded-full`。
  - `QuantityStepper(props: { value: number; min: number; onChange: (v: number) => void })` — 既存と同じ props と aria-label(「減らす」「増やす」)、数値は `aria-live="polite"`。見た目は ± を 44px の円ボタン、数値 40px/800。

- [ ] **Step 1:** `inputs.test.tsx` に失敗するテストを書く:
  - `TextField label="世帯名" error="入力してください"` → `getByLabelText("世帯名")` が `aria-invalid="true"`、エラー文が `aria-describedby` で指される。
  - `RadioGroup` で 2 つ目の radio をクリックすると `onChange` が 2 つ目の値で呼ばれ、`aria-checked` が付く。
  - `Checkbox label="牛乳"` をクリックすると `onCheckedChange(true)`。
  - `ViewToggle value="list"` で `getByRole("button", { name: "グリッド" })` の `aria-pressed` が `"false"`、クリックで `onChange("grid")`。
  - `QuantityStepper value={0} min={0}` で「減らす」が disabled。
- [ ] **Step 2:** Run: `npx vitest run src/ui/inputs.test.tsx` → FAIL。
- [ ] **Step 3:** 実装し、QuantityStepper を移して import を直す。
- [ ] **Step 4:** Run: `npx vitest run` → 全 PASS(MoveSheet / CorrectDialog の既存テスト含む)。
- [ ] **Step 5:** Story を書く(TextField は通常/エラー/複数行、RadioGroup は説明文あり、ViewToggle は操作できる状態)。
- [ ] **Step 6:** Run: `npm run lint && npm run build-storybook` → 成功。
- [ ] **Step 7:** Commit(`feat(web): 入力部品を追加`)。

---

### Task 5: 重ね表示(Dialog・Sheet・Toast)

**Files:**
- Create: `web/src/ui/Dialog.tsx`、`web/src/ui/Sheet.tsx`、`web/src/ui/Toast.tsx`、各 `*.stories.tsx`、`web/src/ui/overlay.test.tsx`
- Modify: `web/src/app/NoticeHost.tsx`(MUI Snackbar → `Toast`)

**Interfaces:**
- Produces:
  - `Dialog(props: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode; actions?: ReactNode })` — Radix Dialog(modal)。中央、`max-w-sm`、`rounded-card bg-surface`、背景 `bg-ink/40`。`title` は `Dialog.Title`(role=dialog の accessible name になる)。`actions` は下部に右寄せ。
  - `Sheet(props: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode })` — Radix Dialog ベース。画面下端に固定、上端だけ `rounded-band`、上部に取っ手、最大高 85vh でスクロール、下端に `env(safe-area-inset-bottom)` の余白。840px 以上では中央の Dialog と同じ見た目にする。
  - `Toast(props: { message: string | null; onClose: () => void })` — Radix Toast(Provider と Viewport を内包)、6 秒で閉じる(現行の `autoHideDuration={6000}`)。下部ナビの上に出す。`bg-nav text-white rounded-full`。

- [ ] **Step 1:** `overlay.test.tsx` に失敗するテストを書く:
  - `Dialog open title="世帯を作成"` → `getByRole("dialog", { name: "世帯を作成" })`。
  - 開くボタン → Dialog を開く小さなテスト用コンポーネントで、`user.keyboard("{Escape}")` で `onClose` が呼ばれる。
  - 中にボタン 2 つを置き、`user.tab()` を 3 回押してもフォーカスが dialog の内側にある(`dialog.contains(document.activeElement)`)。
  - 閉じたら開いたボタンにフォーカスが戻る。
  - `Sheet open title="お知らせ"` → `getByRole("dialog", { name: "お知らせ" })`。
  - `Toast message="保存しました"` → テキストが表示される。
- [ ] **Step 2:** Run: `npx vitest run src/ui/overlay.test.tsx` → FAIL。
- [ ] **Step 3:** 実装する。`NoticeHost` は `<Toast message={useNotice()} onClose={clearNotice} />` にする。
- [ ] **Step 4:** Run: `npx vitest run` → 全 PASS。
- [ ] **Step 5:** Story を書く(Dialog は actions あり、Sheet は長い中身でスクロール、Toast)。
- [ ] **Step 6:** Run: `npm run lint && npm run build-storybook` → 成功。
- [ ] **Step 7:** Commit(`feat(web): ダイアログ・シート・通知の部品を追加`)。

---

### Task 6: 骨組み部品とシェル

**Files:**
- Create: `web/src/ui/PageHeader.tsx`、`web/src/ui/BottomNav.tsx`、`web/src/ui/Sidebar.tsx`、`web/src/ui/ListGroup.tsx`(`ListGroup` と `ListRow`)、`web/src/ui/EmptyState.tsx`、`web/src/ui/ErrorState.tsx`、`web/src/ui/useWide.ts`、各 `*.stories.tsx`、`web/src/ui/frame.test.tsx`、`web/src/app/AppShell.stories.tsx`
- Modify: `web/src/app/AppShell.tsx`(MUI Drawer/BottomNavigation → `Sidebar`/`BottomNav`)

**Interfaces:**
- Produces:
  - `useWide(): boolean` — `matchMedia("(min-width:840px)")` を購読(既存テストの `stubWidth` がそのまま効くこと)。`useMediaQuery` の置き換え。
  - `PageHeader(props: { title: string; onBack?: () => void; household?: { name: string; onClick: () => void }; actions?: ReactNode; children?: ReactNode })` — `bg-band text-white`、下端 `rounded-b-band`、padding 24/20/20(モック準拠)。見出しは `<h1>` 30px/800。`household` は見出しの上に 13px `text-band-sub` のボタン(名前 + chevron)。`onBack` は左に `IconButton tone="onBand" label="戻る"`。`children` は帯の中・見出しの下(サマリカード等)。帯の中身は `max-w-xl mx-auto`。
  - `BottomNav(props: { items: Array<{ to: string; label: string }>; current: string; onSelect: (to: string) => void })` — `<nav aria-label="メイン">`、`bg-nav rounded-full` の浮いたピル(左右下 20/16px、下は safe-area 加算)、選択中は `bg-primary text-ink` のピル + `aria-current="page"`、非選択は `text-nav-ink`。
  - `Sidebar(props: { householdName?: string; onSwitchHousehold: () => void; items; current; onSelect; onOpenNotifications: () => void })` — 幅 240px の白地 `<nav aria-label="メイン">`、右境界 `border-line`、選択中 `bg-tint text-primary-ink`。項目の文言は現行どおり(世帯名・在庫・買い物・履歴・設定・お知らせ)。
  - `ListGroup(props: { title?: string; children })`、`ListRow(props: { title: ReactNode; subtitle?: ReactNode; leading?: ReactNode; trailing?: ReactNode; onClick?: () => void })` — `onClick` があれば `<button>`、無ければ `<div>`。`rounded-row bg-surface`。
  - `EmptyState(props: { title: string; description?: string; action?: ReactNode })`、`ErrorState(props: { message: string; onRetry: () => void; retrying?: boolean })` — ErrorState の再試行ボタン文言は「再試行」。
- AppShell の外部 API(`AppShell`、`useOpenNotifications`)は変えない。

- [ ] **Step 1:** `frame.test.tsx` に失敗するテストを書く:
  - `PageHeader title="在庫"` が `getByRole("heading", { level: 1, name: "在庫" })`。`onBack` を渡すと「戻る」ボタン、押すと呼ばれる。
  - `BottomNav` の current 項目が `aria-current="page"`、他は無し。項目クリックで `onSelect(to)`。
  - `ErrorState` の「再試行」で `onRetry`。
- [ ] **Step 2:** Run: `npx vitest run src/ui/frame.test.tsx` → FAIL。
- [ ] **Step 3:** 部品を実装し、AppShell を置き換える(本文側の余白: 狭い画面は下部ナビの高さ分 `pb-28`、広い画面は `ml-60`)。
- [ ] **Step 4:** Run: `npx vitest run` → 全 PASS(`AppShell.test.tsx`・`router.test.tsx` を含む)。
- [ ] **Step 5:** Story を書く: 各部品、`AppShell` は狭い/広い(viewport 切替)。AppShell は `useNavigate` を使うので、Story 内でメモリ履歴の TanStack Router を作り、その root で AppShell を描く。
- [ ] **Step 6:** Run: `npm run lint && npm run build-storybook` → 成功。
- [ ] **Step 7:** Commit(`feat(web): ヘッダ・ナビ・一覧の部品を追加しシェルを置き換え`)。

---

### Task 7: 在庫部品と在庫ホーム

**Files:**
- Create: `web/src/ui/StockTile.tsx`、`web/src/ui/StockRow.tsx`、`web/src/ui/SummaryCard.tsx`、各 `*.stories.tsx`、`web/src/features/stock/StockHomePage.stories.tsx`
- Modify: `web/src/features/stock/StockHomePage.tsx`
- Delete: `web/src/features/stock/StockCard.tsx`
- Test: `web/src/features/stock/StockHomePage.test.tsx`(既存。1 件追加)

**Interfaces:**
- Consumes: Task 3〜6 の部品、`Stock` 型と `statusLabel` / `forecastLabel`(`stockLabels.ts`)。
- Produces:
  - `StockTile(props: { stock: Stock; onOpen: () => void })` / `StockRow(props: { stock: Stock; onOpen: () => void })` — 寸法・余白・文字はモック原本の grid / list 部分どおり。商品名は `truncate`。補助行は予測があれば `forecastLabel`、無ければ空。全体が 1 つの `<button>`。
  - `SummaryCard(props: { needCount: number; outCount: number; lowCount: number; wantCount: number; onClick: () => void })` — needCount > 0 のときボタン(件数タイル `bg-tint-strong` + 「N点 買い物リストにあります」+ 内訳)。内訳文言は現行どおり(wantCount > 0 なら「自分で追加」を含む)。needCount = 0 のときはボタンでない表示で「在庫はぜんぶ足りています / いまのところ補充は不要です」。`<button>` の中に `<p>` を入れない(現行の不正な入れ子を直す)。

- [ ] **Step 1:** `StockHomePage.test.tsx` に失敗するテストを 1 件追加する: 長い商品名(「とても長い商品名のトイレットペーパー超吸収ダブル十二ロール入り」)の在庫で、その名前の要素の `className` が `truncate` を含む。
- [ ] **Step 2:** Run: `npx vitest run src/features/stock/StockHomePage.test.tsx` → 追加分だけ FAIL。
- [ ] **Step 3:** 部品を作り、`StockHomePage` を組み直す。配置はモック: `PageHeader`(household = 狭い画面のみ、actions = 狭い画面のみのお知らせ IconButton(未読点は `data-testid="notification-dot"` を保つ)+ 編集可能なら「商品を追加」IconButton、children = SummaryCard)→ SearchField → 予測の一文 → 「すべて · N点」/「N件 見つかりました」+ ViewToggle → 一覧。読み込み中/失敗/空は Task 3・6 の部品。localStorage のキー `mindstock.stock_view.v1` と既定 `list` は変えない。
- [ ] **Step 4:** Run: `npx vitest run src/features/stock` → 全 PASS。
- [ ] **Step 5:** Story を書く: 部品(3 状態 × タイル/行、長い名前、画像あり)、画面(通常グリッド・通常リスト・viewer・空・読み込み中・失敗・長い名前)。データは `samples.ts`、Api は `withApi`。
- [ ] **Step 6:** Run: `npm run lint && npm run build && npm run build-storybook` → 成功。Storybook で 390px のモックと見比べ、寸法の差があれば直す。
- [ ] **Step 7:** Commit(`feat(web): 在庫ホームを新しい見た目に置き換え`)。

---

### Task 8〜12: 残りの画面の置き換え

各タスクは同じ手順で進める。

1. 画面ファイルの MUI import をすべて `src/ui` の部品に置き換える。上部は `PageHeader`、`*Sheet.tsx` は `Sheet`、`*Dialog.tsx` は `Dialog`。
2. Run: `npx vitest run <画面のディレクトリ>` → 既存テストが全 PASS。落ちたら、まず部品の role や名前を直す。テストを直すのは MUI 固有の構造に依存していた場合だけ。
3. 画面 Story(通常・空・失敗。権限で表示が変わる画面は viewer も)を追加し、必要なサンプルを `samples.ts` に足す。
4. Run: `npm run lint && npm run build && npm run build-storybook` → 成功。
5. `grep -rn "@mui" <置き換えたファイル>` が 0 件。
6. Commit。

| Task | 対象ファイル(`web/src/features/` 配下) | 画面固有の注意 | Commit |
|---|---|---|---|
| 8 | `stock/ProductDetailPage.tsx`、`stock/MoveSheet.tsx`、`stock/CorrectDialog.tsx` | 商品詳細は `PageHeader onBack`。帯の中に数量と `StatusChip`。補充/消費は Sheet の中に `QuantityStepper`。消費で在庫超過なら確定ボタン disabled(現行の決定)を保つ | `feat(web): 商品詳細と補充・消費・訂正を置き換え` |
| 9 | `shopping/ShoppingPage.tsx`、`shopping/AddToListSheet.tsx`、`activity/ActivityPage.tsx`、`notification/NotificationSheet.tsx` | 買い物の行は `Checkbox` + `ListRow`。チェック済みの行の `<li>` に `opacity-50` を付ける現行仕様を保つ(既存テストが見ている)。「在庫から探して追加」は破線の `border-line` のボタン | `feat(web): 買い物・履歴・お知らせを置き換え` |
| 10 | `settings/SettingsPage.tsx`、`settings/RenameDialog.tsx`、`household/*Dialog.tsx`(5 つ)、`household/NeedHouseholdPage.tsx` | メンバーは `Avatar` + `ListRow`。権限の選択は `RadioGroup`。参加コード入力は `TextField`(16px のまま、等幅・字間広め) | `feat(web): 設定と世帯まわりを置き換え` |
| 11 | `onboarding/OnboardingPage.tsx`、`welcome/WelcomePage.tsx`、`app/router.tsx`(Loading・SessionError) | ウェルカムは全面 `bg-band` に白文字のサインインボタン(`Button variant="secondary"`)。Loading は `Spinner`、SessionError は `ErrorState` | `feat(web): オンボーディング・ウェルカム・起動画面を置き換え` |
| 12 | `catalog/AddProductPage.tsx`、`catalog/ImageField.tsx`、`catalog/UnitField.tsx`、`catalog/ProductMasterPage.tsx`、`catalog/ArchivedPage.tsx`、`catalog/ProductSettingsDialog.tsx` | 単位の選択肢は現行の UI 形式(選択肢 + 自由入力)を保ち、部品で組む。アーカイブ済みの行は `opacity-70` | `feat(web): 商品追加・商品マスタ・アーカイブを置き換え` |

---

### Task 13: MUI の撤去と後始末

**Files:**
- Modify: `web/package.json`(`@mui/material` `@emotion/react` `@emotion/styled` `@fontsource/noto-sans-jp` を削除)、`web/src/main.tsx`(`StyledEngineProvider` `ThemeProvider` `CssBaseline` を外す)、`web/src/theme/index.css`(`@layer` 行から `mui` を外す)、`docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md`(UI 部品の行・CSS の行を「Radix UI + Tailwind(UI フェーズで MUI から変更)」に書き換え)
- Delete: `web/src/theme/theme.ts`
- Create: `docs/superpowers/plans/2026-11-29-go-react-ui-followups.md`(申し送り)

- [ ] **Step 1:** Run: `grep -rn "@mui\|@emotion" web/src` → 0 件であることを確認(残っていれば該当タスクに戻る)。
- [ ] **Step 2:** 依存と Provider を外し、`theme.ts` を消す。
- [ ] **Step 3:** Run: `npm run lint && npm test && npm run build && npm run build-storybook` → すべて成功。
- [ ] **Step 4:** ビルド後の JS 合計サイズ(gzip)を撤去前の main と比べて申し送りに記録する。Run: `wc -c ../server/web/dist/assets/*.js` と `gzip -c <file> | wc -c`。
- [ ] **Step 5:** 親設計書を書き換え、申し送り(Storybook で目視した画面、モックとの差で残したもの、実機で未確認のもの)を書く。
- [ ] **Step 6:** Commit(`chore(web): MUI を依存から外す`)。
