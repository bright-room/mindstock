---
paths:
  - "web/src/**/*.{ts,tsx}"
---

# Web Architecture

`web/`(React + Vite + TypeScript)のディレクトリ構成、サーバ状態の扱い、依存の注入。

## Rule

### ディレクトリ

- `features/<ctx>/`: 画面(`*Page.tsx`・`*Dialog.tsx`・`*Sheet.tsx`)と、その画面のデータ取得 hooks(`useStocks.ts` 等)・純粋な補助関数。今ある ctx は `stock` / `shopping` / `activity` / `catalog` / `household` / `settings` / `onboarding` / `notification` / `session` / `welcome`。一緒に変わるものを一緒に置く。
- `app/`: 画面をまたぐもの。シェル(`AppShell.tsx`)、ルーティング(`router.tsx` の `createAppRouter`、TanStack Router)、認証(`auth.ts`、oidc-client-ts)、SSE(`householdEvents.ts` / `useHouseholdEvents.ts`)、通知(`notice.ts` / `NoticeHost.tsx`)、依存の注入(`AppProviders.tsx`)。
- `api/`: 生成型 `schema.gen.ts`(手で直さない。`server-http-api.md`)と、openapi-fetch のクライアント `client.ts`(`createApi`・`ApiError`)。
- `ui/`・`theme/`: 部品とデザイントークン(`web-ui.md`)。`testing/`: テストと Story で共有する偽の `Api`(`fakeApi.ts`)とサンプルデータ。

### サーバ状態は TanStack Query

- サーバのデータは `useQuery` で取り、コンポーネントの state に写して持たない。複数の画面で使う取得・更新は `features/<ctx>/` の hook(`useStocks.ts` 等)にまとめる。1 つの画面やダイアログでしか使わない呼び出しは、その中で `useQuery` / `useMutation` や async 関数から `api` を直接呼んでよい(`InviteDialog.tsx`、`SettingsPage.tsx` 等)。
- 世帯に属するクエリのキーは `[リソース名, householdId, ...]` の形にし、**2 番目を必ず `householdId` にする**(`useHouseholdEvents` の再接続時の一括無効化がこれに依存する)。世帯に属さないクエリのキーには `householdId` を入れない(例: `["households"]`、`["session"]`、`["invitation-preview", code]`、`["catalog-search", q]`)。
- 更新が成功したら、影響するクエリを無効化する(`useMutation` の `onSuccess` か、async 関数の中で `queryClient.invalidateQueries`。例: `useInvalidateStock`)。SSE が遅れても自分の画面はすぐ更新される。
- 他の人の変更は SSE のイベントで無効化する。イベントとクエリキーの対応は `app/useHouseholdEvents.ts` に集め、新しいクエリを足したらここにも足す。再接続時は該当世帯のクエリをすべて無効化する。

### ドメインロジックを TS に複製しない

- 在庫状態・正味数量・消費予測・買い物の要否はサーバが返す値(`status` / `quantity` / `forecastDays` / `need`)を使い、TS で計算し直さない。web は返された値での絞り込み・並べ替え・表示文言への変換だけを行う(例: `notification/alerts.ts` の `stockAlerts`)。
- 例外は入力欄の即時チェック(`catalog/jan.ts` の `parseJan`、`household/inviteCode.ts` の `isValidCode`)。ボタンの活性などの使い勝手のためで、判定の正本はサーバの検証。
- 既知の逸脱: `features/shopping/shopping.ts` の `shortageOf` は不足数(最低在庫 − 数量)を TS で計算している。サーバが返す値に置き換える予定(フェーズ 6 申し送り)。これを前例にして TS に計算を足さない。

### 依存の注入とエラー

- `api`(`Api`)・`auth`(`Auth`)・`events`(`ConnectHouseholdEvents`)は `AppProviders` / `AppContextProvider` で渡し、コンポーネントと hook は `useApp()` で受け取る。モジュールのトップレベルで生成したものを直接 import しない。
- テストと Story は `AppContextProvider` に偽の `Api`(`fakeApi`)を渡して差し替える。`events` を省くと `noopEvents`(何も接続しない)になる。
- API のエラーは `ApiError`(`status` と `code`)で届く。画面で個別に扱うのは意味のある場合だけ(例: 409 で専用文言、404 で世帯一覧を取り直す)。401 は `createApi` の `onUnauthorized` がまとめてウェルカム画面へ戻す。
- 画面遷移をまたいでも見せたいアプリ共通の通知は `app/notice.ts` の `showNotice` で出す。画面ごとに通知の仕組みを作らない。

### 画面は部品で組む

- 画面は `web/src/ui/` の部品を組み合わせて作り、画面固有のスタイルは配置(レイアウト)に限る。Radix UI を画面から直接 import しない(必要なら `ui/` に部品を足す)。アイコンの `lucide-react` は画面から直接使ってよい。
- 画面には Story(`*.stories.tsx`)を置く(`web-ui.md`)。

## Why

- サーバ状態をキャッシュ 1 か所に集め、無効化だけで取り直すと、どの画面も同じデータを見て食い違わない。キーの形を揃えるのは、世帯単位の一括無効化を 1 行で書けるようにするため。
- ドメインロジックを TS に書き写すと、サーバと規則がずれる。計算はサーバの domain の 1 か所に置く。
- 依存を Context で渡すと、テストと Story がネットワーク無しで同じ画面を描ける。

## How to apply

✅ `const { api } = useApp();` を hook の中で使い、`useMutation({ ..., onSuccess: invalidate })`
❌ `stock.quantity <= stock.product.minimumStock` で状態を判定する / 画面ごとに `useState` で一覧を持って手で更新する / `queryKey: [householdId, "stocks"]` のように順を変える。

## 関連

- spec: [docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md](../../docs/superpowers/specs/2026-11-29-go-react-full-replace-design.md) §6.4〜6.6
- rule: [web-ui](web-ui.md) / [server-http-api](server-http-api.md) / [testing](testing.md)
